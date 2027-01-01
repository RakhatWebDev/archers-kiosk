// The kiosk's only Supabase glue: re-reads the menu into a localStorage cache and flushes the outbox one job at a time.
// Every decision lives in the tested pure modules (menuRows.ts, outbox.ts).
import { build } from './build'
import { supabase } from './lib/supabase'
import { serverNow, setClockOffset, setMenu, type CartLine } from './data'
import type { Hours, Override } from './hours'
import { MENU_KEY, discountRows, rowsToMenu, type MenuRows } from './menuRows'
import {
  OUTBOX_KEY, REQUEST_MS, callJob, drain, pendingOrders, pushJob, readOutbox as readStored, rpcArgs, uuid, within, writeOutbox as writeStored,
  type Answer, type EventArgs, type Job,
} from './outbox'
import { follow } from './orders'
import { isPinLocal, type PinLocal } from './pin'
import type { Splash } from './splash'
import { themesOf, type ThemeId, type ThemeRule } from './themes'

// pending = place_order jobs in the outbox; hours/override: the opening hours as last read (null hours = always open)
/** oldPause: the old admin «Пауза» (kiosk_paused), which only the admin lifts; a «Закрыть сейчас» is in override.
 *  splash: what the owner chose for the splash; null = what the build shows by itself. themes: the holiday themes' switches and days. */
export type KioskStatus = { ready: boolean; oldPause: boolean; pending: number; hours: Hours | null; override: Override; splash: Splash | null; themes: Record<ThemeId, ThemeRule> }
export const SYNC_MS = 300_000
/** How often a kiosk with nobody at it asks whether the owner has changed a setting (glance). */
export const GLANCE_MS = 30_000
/** The one kiosk's id in devices (ops_tick watches it). */
export const DEVICE_ID = 'kiosk-1'
export const PIN_KEY = 'ak.pin.v1'

// Throws when storage is blocked: accept and logEvent take their failure path, a flush stops without writing.
const readOutbox = (): Job[] => readStored(localStorage)
function storedPending(): number {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]')
    return Array.isArray(raw) ? pendingOrders(raw) : 0
  } catch {
    return 0
  }
}

const subs = new Set<() => void>()
let status: KioskStatus = { ready: false, oldPause: false, pending: storedPending(), hours: null, override: null, splash: null, themes: themesOf(null) }
function setStatus(next: KioskStatus) {
  status = next
  subs.forEach((f) => f())
}
export function subscribe(cb: () => void): () => void {
  subs.add(cb)
  return () => subs.delete(cb)
}
/** Same object until something changes (useSyncExternalStore). */
export const getStatus = (): KioskStatus => status

// Throws: a write that fails must not look like a queued order (accept and logEvent catch it themselves).
// pending counts the orders this build cannot read too: they still wait for a newer build to send them.
function writeOutbox(list: Job[]) {
  const pending = pendingOrders(writeStored(localStorage, list))
  if (pending !== status.pending) setStatus({ ...status, pending })   // same count: same object, no re-render
}

// Module load: the last menu read, so the kiosk opens with it before (or without) a re-read.
try {
  const { menu, oldPause, hours, override, splash, themes } = rowsToMenu(JSON.parse(localStorage.getItem(MENU_KEY) ?? ''))
  setMenu(menu)
  status = { ...status, ready: true, oldPause, hours, override, splash, themes }
} catch { /* no or corrupt cache: SEED stays, ready false, until a re-read */ }


const SETTINGS = ['kiosk_paused', 'hours', 'hours_override', 'splash', 'splash_own', 'shop_discount', 'themes']
const SELECTS = {
  products: 'id, category_id, name, description, badge, art, sort, available, archived, photo, ticket_name, product_sizes(id, ml, price, sort, archived), product_modifier_groups(group_id)',
  modifiers: 'id, group_id, name, price, available, archived, sort',
}
// Before 20261209000000_menu_editor.sql: no archived, photo or ticket_name (rowsToMenu reads them as absent).
const OLD_SELECTS = {
  products: 'id, category_id, name, description, badge, art, sort, available, product_sizes(id, ml, price, sort), product_modifier_groups(group_id)',
  modifiers: 'id, group_id, name, price, available, sort',
}

/**
 * The six selects in parallel; throws Error(message) on any select error. product_discounts missing (an old DB) is
 * discounts: null; the menu editor's columns missing (42703, an old DB) is one more try without them. db: the admin's
 * client, or the dev fake.
 */
export async function fetchMenuRows(db: Pick<typeof supabase, 'from'> = supabase): Promise<MenuRows> {
  const read = (cols: typeof SELECTS) => Promise.all([
    db.from('categories').select('id, sort, name'),
    db.from('products').select(cols.products),
    db.from('modifier_groups').select('id, name, max_select, sort'),
    db.from('modifiers').select(cols.modifiers),
    db.from('settings').select('key, value').in('key', SETTINGS),
    db.from('product_discounts').select('product_id, enabled, pct, mode, days, from_min, to_min'),
  ])
  let rs = await read(SELECTS)
  if (rs.some((r) => r.error?.code === '42703')) rs = await read(OLD_SELECTS)
  const failed = rs.slice(0, 5).find((r) => r.error)?.error
  if (failed) throw Object.assign(new Error(failed.message), { code: failed.code })   // errText needs the code
  const discounts = discountRows(rs[5])
  const [categories, products, groups, modifiers, settings] = rs.map((r) => r.data)
  return { categories, products, groups, modifiers, settings, discounts } as MenuRows
}

// With no session supabase-js sends the anon key (selects answer [], RPCs 42501), and the auth step has no time limit.
async function guarded<T>(run: () => PromiseLike<T>): Promise<T | 'no_session' | 'timeout'> {
  try {
    return await within(REQUEST_MS, (async () => (await supabase.auth.getSession()).data.session ? run() : 'no_session' as const)())
  } catch {
    return 'timeout'
  }
}

// One run in flight; any calls during it schedule exactly one more.
function singleFlight(run: () => Promise<void>): () => void {
  let busy = false, again = false
  const go = () => {
    if (busy) return void (again = true)
    busy = true
    run().catch(console.error).finally(() => {
      busy = false
      if (again) {
        again = false
        go()
      }
    })
  }
  return go
}

// The server clock: the offset from the middle of the round trip; a slow answer (3 s or more) is too vague to use.
async function readClock() {
  const t0 = Date.now()
  const r = await guarded(() => supabase.rpc('server_now'))
  const t1 = Date.now()
  if (typeof r !== 'object' || r.error || typeof r.data !== 'string' || t1 - t0 >= 3000) return
  const srv = Date.parse(r.data)
  if (Number.isFinite(srv)) setClockOffset(srv - (t0 + t1) / 2)
}

/** The staff PIN's PBKDF2 record as last read; null = no PIN set (or none read yet). Never throws. */
export function getPinLocal(): PinLocal | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PIN_KEY) ?? 'null')
    return isPinLocal(v) ? v : null
  } catch {
    return null
  }
}

// The cache the staff pad checks offline. A failed read (no network, an old DB without the function) keeps the PIN
// the kiosk knows; an answer without a usable record (no PIN set) removes it, so a removed PIN stops working.
function savePin(r: { data: unknown; error: unknown }) {
  if (r.error) return
  try {
    if (isPinLocal(r.data)) localStorage.setItem(PIN_KEY, JSON.stringify(r.data))
    else localStorage.removeItem(PIN_KEY)
  } catch { /* storage blocked: the pad says «PIN не задан» */ }
}

// The orders the owner cancelled or put back in the admin. Only the newest question counts, and none asked before this iPad
// cancelled one itself. A failed read (no network, an old DB without the function) leaves the history as it is.
let asked = 0
async function followOwner(ask: () => PromiseLike<Answer>) {
  const mine = ++asked, r = await ask()
  if (typeof r === 'object' && !r.error && Array.isArray(r.data) && mine === asked && follow(r.data)) setStatus({ ...status })
}

// The settings of the last whole re-read, to tell whether a glance finds others.
let seen = ''
const sigOf = (rows: readonly { key: string; value: unknown }[]) => JSON.stringify(rows.map((r) => [r.key, r.value]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)))

const refresh = singleFlight(async () => {
  // The offline #/dev-kiosk: on the dev server and a demo preview only, the menu is SEED with sample discounts (src/dev/seedRows.ts)
  // and no request leaves the page. __FAKE__ (vite.config.ts) is false in any other build, so Vite drops the branch and the module.
  if (__FAKE__ && location.hash === '#/dev-kiosk') {
    const [dev, fake] = await Promise.all([import('./dev/seedRows'), import('./dev/fakeDb')])
    setClockOffset(dev.devOffset())
    savePin(await fake.devDb().rpc('staff_pin_local'))
    await followOwner(() => fake.devDb().rpc('cancelled_orders'))
    // the fake #/dev-admin writes to: its hours, «Закрыть сейчас» and menu edits show here after a hash change
    const next = rowsToMenu(fake.devDb().rows())
    setMenu(next.menu)
    return setStatus({ ...status, ready: true, oldPause: next.oldPause, hours: next.hours, override: next.override, splash: next.splash, themes: next.themes })
  }
  readClock().catch(() => { /* the device clock stays */ })
  guarded(() => supabase.rpc('staff_pin_local')).then((r) => typeof r === 'object' && savePin(r), () => {})
  followOwner(() => guarded(() => supabase.rpc('cancelled_orders'))).catch(() => { /* the next re-read asks again */ })
  const rows = await guarded(() => fetchMenuRows())   // a select error counts as 'timeout'
  if (rows === 'no_session' || rows === 'timeout') return
  let next: ReturnType<typeof rowsToMenu>
  try {
    next = rowsToMenu(rows)
  } catch {
    return   // an empty answer never replaces the menu or its cache
  }
  setMenu(next.menu)
  seen = sigOf(rows.settings)
  try { localStorage.setItem(MENU_KEY, JSON.stringify(rows)) } catch { /* the cache is only a head start for the next load */ }
  // a new object re-renders the kiosk with the new menu
  setStatus({ ...status, ready: true, oldPause: next.oldPause, hours: next.hours, override: next.override, splash: next.splash, themes: next.themes })
})

// The last reportError() of this page load (ISO, server clock), for the devices row.
let lastError: string | null = null
let reported = 0

/** The devices row ops_tick watches: alive, its build, its outbox, its last client error. */
async function beat() {
  const args = { p_device: DEVICE_ID, p_version: build(), p_pending: status.pending, p_error: lastError }
  if (__FAKE__ && location.hash === '#/dev-kiosk') return void (await import('./dev/fakeDb')).devDb().rpc('heartbeat', args)
  await guarded(() => supabase.rpc('heartbeat', args))   // a failed beat is only a missed one: ops_tick waits 15 minutes
}

const flush = singleFlight(async () => {
  // the offline #/dev-kiosk sends into the shared fake, so its orders and events reach #/dev-admin's report. A browser
  // set offline (DevTools, e2e/order.spec.ts) gets no answer, as a real request would not: the job stays queued.
  const fake = __FAKE__ && location.hash === '#/dev-kiosk' ? (await import('./dev/fakeDb')).devDb() : null
  await drain({ read: readOutbox, write: writeOutbox,
    call: (job) => callJob(job, async (fn, args) => (fake ? (navigator.onLine ? await fake.rpc(fn, args) : 'timeout') : guarded(() => supabase.rpc(fn, args)))) })
})

/**
 * Has the owner switched something (a theme, a discount, the hours, «Закрыть сейчас», the splash)? One small read, and the whole
 * re-read only when it has: between two of those (SYNC_MS) the owner would stand before the kiosk for minutes and wonder.
 */
export async function glance(): Promise<void> {
  if (__FAKE__ && location.hash === '#/dev-kiosk') return refresh()
  if (!seen) return   // the first whole re-read has not come yet, and asks by itself
  const r = await guarded(() => supabase.from('settings').select('key, value').in('key', SETTINGS))
  if (typeof r === 'object' && !r.error && r.data?.length && sigOf(r.data) !== seen) refresh()
}

/** Re-read the menu and flush the outbox. */
export function sync(): void {
  refresh()
  flush()
}

/** Returns the cleanup (StrictMode mounts twice in dev). */
export function start(): () => void {
  const run = () => {
    sync()
    beat().catch(() => { /* the next tick beats again */ })
  }
  run()
  const tick = setInterval(run, SYNC_MS)
  addEventListener('online', sync)
  return () => {
    clearInterval(tick)
    removeEventListener('online', sync)
  }
}

/**
 * Queues the order and returns its id at once; the outbox sends it in the background. null: the outbox write failed
 * (storage full or blocked), so the order is NOT queued and must not look accepted (orderFlow.ts acceptOrder). A
 * recovered order from «Последние заказы» passes its own id, so place_order sees the same p_id and records it once.
 * Throws only when the order cannot be built (a size without an id: rpcArgs), before anything is written.
 */
export function accept(o: { id?: string; lines: CartLine[]; name: string; here: boolean; note: string; total?: number; no?: number }): string | null {
  // accepted: now, the moment «Бариста: удерживайте» or «Принять» queues it (server clock when known)
  const args = rpcArgs({ ...o, id: o.id ?? uuid(), accepted: serverNow() })
  try {
    writeOutbox(pushJob(readOutbox(), { id: args.p_id, fn: 'place_order', args }))
  } catch {
    return null
  }
  flush()
  return args.p_id
}

/** Order `id` still waits in the outbox (no answer from the server yet). Storage blocked: false, the server tells. */
export function queued(id: string): boolean {
  try {
    return readOutbox().some((j) => j.fn === 'place_order' && j.args.p_id === id)
  } catch {
    return false
  }
}

/**
 * A staff screen write, PIN included: the server's own answer ('ok', 'pin' = wrong PIN, 'pin_locked'), 'offline' (no
 * answer, or the request never reached it) or 'error' (refused, or an answer this build does not know). Never queued:
 * a stop-list switch or «Закрыть сейчас» that did not happen must say so at once. An 'ok' re-reads the menu.
 */
export type StaffAnswer = 'ok' | 'pin' | 'pin_locked' | 'offline' | 'error'
export async function staffCall(fn: 'staff_set_available' | 'staff_set_override' | 'staff_cancel_order', args: Record<string, unknown>): Promise<StaffAnswer> {
  const r = __FAKE__ && location.hash === '#/dev-kiosk'
    ? await (await import('./dev/fakeDb')).devDb().rpc(fn, args)
    : await guarded(() => supabase.rpc(fn, args))
  if (r === 'timeout') return 'offline'
  if (r === 'no_session') return 'error'
  if (r.error) return r.error.code ? 'error' : 'offline'
  const status = (r.data as { status?: unknown } | null)?.status
  if (status === 'ok') {
    asked++
    refresh()
  }
  return status === 'ok' || status === 'pin' || status === 'pin_locked' ? status : 'error'
}

/**
 * Queues a kiosk event (e.g. 'not_accepted': a Show that timed out or was reset unaccepted) and flushes. Best effort,
 * never throws: it runs in effects and handlers, and a full storage must not crash the kiosk. False: not queued.
 */
export function logEvent(p_kind: EventArgs['p_kind'], p_order: string | null, p_detail: Record<string, unknown>): boolean {
  try {
    writeOutbox(pushJob(readOutbox(), { id: uuid(), fn: 'log_kiosk_event', args: { p_kind, p_order, p_detail } }))
  } catch {
    return false
  }
  flush()
  return true
}

/**
 * An unhandled error on the kiosk: one client_error event (where it happened and the message, never the order), at
 * most 5 per page load so a failing loop cannot flood the outbox, and its time for the next heartbeat. extra.reason:
 * a known failure (e.g. 'storage_full' from acceptOrder). Never throws: it runs inside error handlers. Staff pages report nothing: their roles cannot write kiosk events.
 */
export function reportError(e: unknown, where: string, extra?: { reason: string }): void {
  try {
    if (/^#\/(admin|login|dev-admin)/.test(location.hash)) return
    lastError = new Date(serverNow()).toISOString()
    if (reported >= 5) return
    reported++
    // storage full or blocked: not queued, but the heartbeat still carries the time
    logEvent('client_error', null, { where, msg: String(e).slice(0, 200), ...extra })
  } catch { /* never from an error handler */ }
}

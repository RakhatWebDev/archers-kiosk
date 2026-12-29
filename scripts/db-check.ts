import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { cleanTestData } from './clean-test-data.ts'
import { loadEnv } from './env.ts'
import { readOnlyFetch } from './read-only-fetch.ts'
import { splashOf } from '../src/splash.ts'
import { isDay } from '../src/themes.ts'

loadEnv()
const url = process.env.VITE_SUPABASE_URL ?? ''
const anonKey = process.env.VITE_SUPABASE_ANON_KEY ?? ''
const STARTED = new Date(Date.now() - 60_000).toISOString() // a minute of slack for clock skew with the server

// `npm run db:check`: read-only. It signs in as nobody and changes nothing: env, anon refusals, reads with the service
// role, the pure SQL functions against the shared vectors, settings sane. Every client goes through readOnlyFetch,
// which refuses any request that could write before it is sent.
// `npm run db:check -- --write`: the full suite as before. It signs in as each role, places test orders, round-trips
// settings and cleans up after itself. The same writing scenarios run on a throwaway database in CI (npm run test:sql).
const WRITE = process.argv.slice(2).includes('--write')

type Fn = () => Promise<void>
const checks: [string, Fn][] = []
const finals: [string, Fn][] = []

export const check = (name: string, fn: Fn): void => void checks.push([name, fn])
// Runs after every check(), whatever order later tasks register them in.
export const finalCheck = (name: string, fn: Fn): void => void finals.push([name, fn])
// Checks that sign in or write: only with --write.
const writeCheck = (name: string, fn: Fn): void => void (WRITE && checks.push([name, fn]))
const writeFinalCheck = (name: string, fn: Fn): void => void (WRITE && finals.push([name, fn]))

const opts = { auth: { persistSession: false, autoRefreshToken: false }, ...(WRITE ? {} : { global: { fetch: readOnlyFetch } }) }

export function service(): SupabaseClient {
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', opts)
}

type Role = 'kiosk' | 'barista' | 'admin' | 'testkiosk' | 'anon'
// One sign-in per role per run: Auth allows 30 sign-ins per 5 minutes per IP, and reruns add up.
const clients = new Map<Role, Promise<SupabaseClient>>()
export function as(role: Role): Promise<SupabaseClient> {
  let c = clients.get(role)
  if (!c) clients.set(role, (c = signIn(role)))
  return c
}

async function signIn(role: Role): Promise<SupabaseClient> {
  const sb = createClient(url, anonKey, opts)
  if (role === 'anon') return sb
  // a sign-in creates an Auth session row
  if (!WRITE) throw new Error(`read-only run: no sign-in as ${role}`)
  const R = role.toUpperCase()
  const { error } = await sb.auth.signInWithPassword({
    email: process.env[`${R}_EMAIL`] ?? '',
    password: process.env[`${R}_PASSWORD`] ?? '',
  })
  if (error) throw new Error(`sign-in as ${role} failed: ${error.message}`)
  return sb
}

export function expectEq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`)
}

// Passes only if the call returns an error (or rejects); with `code`, the error's code or message must match.
export async function expectError(
  p: PromiseLike<{ error: { code?: string; message?: string } | null }>,
  code?: string,
): Promise<void> {
  const { error } = await p
  if (!error) throw new Error('expected an error, got none')
  if (code && error.code !== code && !error.message?.includes(code))
    throw new Error(`expected error ${code}, got ${error.code}: ${error.message}`)
}

// The menu and the pure functions: as the role with --write (its read access is part of the check), with the service
// role in a read-only run.
const readAs = (role: Role): Promise<SupabaseClient> => (WRITE ? as(role) : Promise.resolve(service()))

async function run(): Promise<void> {
  if (WRITE) {
    // cleanTestData(STARTED) deletes every drink and add-on the admin account creates during the run
    console.log('Не добавляйте напитки и добавки в админке, пока идёт проверка: она удалит их вместе со своими.')
  } else {
    console.log('Только чтение: база не меняется. Полная проверка с тестовыми заказами: npm run db:check -- --write')
  }
  let failed = 0
  for (const [name, fn] of [...checks, ...finals]) {
    try {
      await fn()
      console.log(`PASS ${name}`)
    } catch (e) {
      failed++
      console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  process.exit(failed ? 1 : 0)
}

check('env has project url and anon key', async () => {
  if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is empty')
})

// Settings at launch. A run killed mid-check skips its finally blocks, so the first and the last check
// fail on any leftover value instead of letting it reach the pilot. Keys in sorted order.
const LAUNCH: Record<string, unknown> = { day_cutoff_hour: 5, kiosk_paused: false, max_orders_per_min: 6, splash_own: 20, unpaid_expire_min: 15 }
// The owner's own settings have no launch value: the first check notes them, the checks that touch them put back
// what they found, and the last check compares with the first.
const OWNER_KEYS = ['hours', 'hours_override', 'shop_discount', 'splash', 'telegram_chat_id', 'themes']
let ownerAtStart: string | undefined
async function readSettings(): Promise<Record<string, unknown>> {
  const { data, error } = await service().from('settings').select('key, value').order('key')
  if (error) throw new Error(`read settings: ${error.message}`)
  return Object.fromEntries(data.map((r) => [r.key, r.value]))
}
async function expectLaunchSettings(): Promise<void> {
  const all = await readSettings()
  const owner = JSON.stringify(OWNER_KEYS.map((k) => all[k]))
  ownerAtStart ??= owner
  expectEq(Object.fromEntries(Object.entries(all).filter(([k]) => !OWNER_KEYS.includes(k))), LAUNCH, 'settings')
  if (owner !== ownerAtStart) throw new Error(`owner settings: expected ${ownerAtStart}, got ${owner}`)
}
check('settings at launch values', expectLaunchSettings)

// --- Task 3: roles and read access ---

// A real order row, so a read check cannot pass on an empty table. Past biz_day and negative number keep it
// clear of place_order numbering; the fixed id lets upsert reuse a row left by a crashed run.
const SENTINEL = '00000000-0000-4000-8000-000000000001'
async function withSentinelOrder(fn: () => Promise<void>): Promise<void> {
  const svc = service()
  const { error } = await svc.from('orders')
    .upsert({ id: SENTINEL, biz_day: '2000-01-01', number: -1, here: true, total: 0 })
  if (error) throw new Error(`sentinel order: ${error.message}`)
  try {
    await fn()
  } finally {
    await svc.from('orders').delete().eq('id', SENTINEL)
  }
}

async function readSentinel(role: 'testkiosk' | 'barista'): Promise<unknown> {
  const { data, error } = await (await as(role)).from('orders').select('id').eq('id', SENTINEL)
  if (error) throw new Error(error.message)
  return data
}

writeCheck('kiosk cannot read orders', () => withSentinelOrder(async () => {
  expectEq(await readSentinel('testkiosk'), [], 'orders visible to kiosk')
}))

writeCheck('barista can read orders table', () => withSentinelOrder(async () => {
  expectEq(await readSentinel('barista'), [{ id: SENTINEL }], 'orders visible to barista')
}))

check('anon reads nothing', async () => {
  const anon = await as('anon')
  for (const table of ['settings', 'products', 'orders', 'kiosk_events', 'admin_events', 'devices']) {
    const { data, error } = await anon.from(table).select().limit(1)
    if (error) throw new Error(`${table}: ${error.message}`)
    expectEq(data, [], `${table} visible to anon`)
  }
  // no grant at all: the PIN hashes
  await expectError(anon.from('staff_pin').select('bcrypt'), '42501')
})

// The privilege error itself, so a missing revoke cannot hide behind a role check. Only functions that read: the
// writing RPCs are refused to anon in the SQL suite and in --write.
check('anon cannot call RPCs', async () => {
  const anon = await as('anon')
  const calls: [string, object][] = [
    ['server_now', {}],
    ['staff_pin_local', {}],
    ['cancelled_orders', {}],
    ['biz_day', { ts: '2026-12-01T05:00:00+05:00', cutoff_hour: 5 }],
    ['discounted', { p_price: 1290, p_pct: 20 }],
    ['hours_open', { p_hours: null, p_override: null, p_at: '2026-12-01T12:00:00+05:00' }],
  ]
  for (const [fn, args] of calls) {
    const { error } = await anon.rpc(fn, args)
    expectEq([error?.code, error?.message], ['42501', `permission denied for function ${fn}`], fn)
  }
})

// The owner's settings, as the kiosk will read them: valid hours (else the kiosk falls back to «always open»), an
// override and a splash it understands, a chat id the bot can use.
check('owner settings sane', async () => {
  const all = await readSettings()
  expectEq(await call(service(), 'hours_valid', { p: all.hours }), true, 'hours valid')
  const o = all.hours_override as { kind?: unknown; until?: unknown } | null
  if (o !== null && !(typeof o === 'object' && ['closed', 'open_until'].includes(String(o.kind))
    && (o.until === null || (typeof o.until === 'string' && !Number.isNaN(Date.parse(o.until))))))
    throw new Error(`hours_override: ${JSON.stringify(o)}`)
  if (all.splash !== null && !splashOf(all.splash)) throw new Error(`splash: ${JSON.stringify(all.splash)}`)
  if (all.themes !== null && !Object.values(all.themes as Record<string, { on?: unknown; from?: unknown; to?: unknown }>)
    .every((r) => typeof r.on === 'boolean' && isDay(r.from) && isDay(r.to))) throw new Error(`themes: ${JSON.stringify(all.themes)}`)
  const chat = all.telegram_chat_id
  if (!(chat === null || (typeof chat === 'string' && /^-?\d{5,20}$/.test(chat)))) throw new Error(`telegram_chat_id: ${JSON.stringify(chat)}`)
})

// Storage: public buckets with the size and type limits (only the admin uploads: the SQL suite and --write).
for (const [name, bytes, types] of [
  ['menu-photos', 2097152, ['image/webp', 'image/jpeg']],
  ['splash', 52428800, ['video/mp4', 'video/quicktime', 'image/webp', 'image/jpeg']],
] as const) {
  check(`${name} bucket`, async () => {
    const { data: bucket, error } = await service().storage.getBucket(name)
    if (error) throw new Error(`${name} bucket: ${error.message}`)
    expectEq([bucket.public, bucket.file_size_limit, bucket.allowed_mime_types], [true, bytes, types], 'bucket')
  })
}

check('migration D: Telegram messages closed to anon', async () => {
  const { error } = await service().from('tg_messages').select('id').limit(1)
  if (error) throw new Error(`tg_messages (migration D applied?): ${error.code} ${error.message}`)
  await expectError((await as('anon')).from('tg_messages').select('id'), '42501')
})

writeCheck('nobody can write tables directly', async () => {
  const svc = service()
  const { data: orig, error: readError } = await svc.from('settings').select('value').eq('key', 'kiosk_paused').single()
  if (readError) throw new Error(`read kiosk_paused: ${readError.message}`)
  try {
    const { data, error } = await (await as('admin'))
      .from('settings').update({ value: true }).eq('key', 'kiosk_paused').select()
    // 42501 = no UPDATE grant; a missing table must not count as "refused"
    if (error) return expectEq(error.code, '42501', 'error code')
    expectEq(data, [], 'rows updated by admin')
  } finally {
    // a write hole must not leave the kiosk paused for every later check
    await svc.from('settings').update({ value: orig.value }).eq('key', 'kiosk_paused')
  }
})

// --- Task 6: menu seed ---

check('menu is seeded', async () => {
  const sb = await readAs('kiosk')
  const [products, categories, modifiers, sizes, groups, extra] = await Promise.all([
    sb.from('products').select('id, ticket_name, available'),
    sb.from('categories').select('id'),
    sb.from('modifiers').select('id, available'),
    sb.from('product_sizes').select('ml, price').eq('product_id', 'latte').order('sort'),
    sb.from('product_modifier_groups').select('group_id').eq('product_id', 'latte').order('group_id'),
    sb.from('modifier_groups').select('name').eq('id', 'extra'),
  ])
  for (const r of [products, categories, modifiers, sizes, groups, extra]) if (r.error) throw new Error(r.error.message)
  // the owner adds drinks and add-ons in the admin and archives instead of deleting: the seed only grows
  if (!(products.data && products.data.length >= 35)) throw new Error(`products: ${products.data?.length}`)
  expectEq(categories.data?.length, 7, 'categories')
  if (!(modifiers.data && modifiers.data.length >= 11)) throw new Error(`modifiers: ${modifiers.data?.length}`)
  // A check that stop-lists a drink and dies before switching it back must not reach the pilot.
  expectEq(products.data?.filter((p) => !p.available).map((p) => p.id), [], 'stop-listed products')
  expectEq(modifiers.data?.filter((m) => !m.available).map((m) => m.id), [], 'stop-listed modifiers')
  expectEq(sizes.data, [{ ml: 350, price: 1290 }, { ml: 450, price: 1390 }], 'latte sizes')
  expectEq(groups.data, [{ group_id: 'milk' }, { group_id: 'syrup' }], 'latte groups')
  expectEq(products.data?.find((p) => p.id === 'tea-kazakh')?.ticket_name, 'Чай Казахский', 'tea-kazakh ticket_name')
  expectEq(extra.data?.[0]?.name?.ru, 'Дополнительно', 'extra group name')
})

// --- Task 4: biz_day and place_order ---

type Line = { product_id: string; size_id: number; modifier_ids: string[]; qty: number }
type Placed = {
  status: 'ok' | 'price_changed' | 'rate_limited'
  id?: string
  number?: number
  total?: number
  biz_day?: string
  lines?: { index: number; unit_price: number }[]
}

// Sets a settings row for the duration of fn, then puts the launch value back (not the value found at the
// start, which may be a leftover of an interrupted run).
async function withSetting(key: string, value: unknown, fn: Fn): Promise<void> {
  const svc = service()
  const set = async (v: unknown): Promise<void> => {
    const { error } = await svc.from('settings').update({ value: v }).eq('key', key)
    if (error) throw new Error(`set ${key}: ${error.message}`)
  }
  await set(value)
  try {
    await fn()
  } finally {
    await set(LAUNCH[key])
  }
}

// Checks that place orders lift the per-minute limit; 'rate limit' runs last with the real one.
const orderCheck = (name: string, fn: Fn): void =>
  writeCheck(name, () => withSetting('max_orders_per_min', 1000, fn))

// Real size ids, read with the service role so the checks follow the seed.
async function line(product_id: string, ml: number, modifier_ids: string[] = [], qty = 1): Promise<Line> {
  const { data, error } = await service().from('product_sizes').select('id')
    .eq('product_id', product_id).eq('ml', ml).single()
  if (error) throw new Error(`size ${product_id} ${ml}: ${error.message}`)
  return { product_id, size_id: data.id, modifier_ids, qty }
}

const LATTE_TOTAL = 1390 + 690 + 150 // latte 450 ml + oat milk + caramel
const latte = (): Promise<Line> => line('latte', 450, ['m-oat', 's-caramel'])

const orderArgs = (p_lines: Line[], p_expected_total: number, p_id: string = randomUUID()) =>
  ({ p_id, p_lines, p_name: 'db-check', p_here: true, p_comment: null, p_expected_total })

async function place(sb: SupabaseClient, p_lines: Line[], p_expected_total: number, p_id?: string): Promise<Placed> {
  const { data, error } = await sb.rpc('place_order', orderArgs(p_lines, p_expected_total, p_id))
  if (error) throw new Error(`place_order: ${error.code} ${error.message}`)
  return data as Placed
}

// [order rows, item rows] stored under this id
async function stored(id: string): Promise<[number, number]> {
  const svc = service()
  const [o, i] = await Promise.all([
    svc.from('orders').select('id', { count: 'exact', head: true }).eq('id', id),
    svc.from('order_items').select('id', { count: 'exact', head: true }).eq('order_id', id),
  ])
  const error = o.error ?? i.error
  if (error) throw new Error(`count rows: ${error.message}`)
  return [o.count ?? 0, i.count ?? 0]
}

// place_order must raise 22023 'invalid_input: <what>…' and store nothing.
async function expectInvalid(lines: Line[], what: string): Promise<void> {
  const id = randomUUID()
  const { error } = await (await as('testkiosk')).rpc('place_order', orderArgs(lines, 0, id))
  if (error?.code !== '22023' || !error.message.startsWith(`invalid_input: ${what}`))
    throw new Error(`expected 22023 invalid_input: ${what}, got ${error?.code}: ${error?.message}`)
  expectEq(await stored(id), [0, 0], 'stored rows')
}

check('biz_day switches at 05:00 Almaty', async () => {
  const sb = await readAs('testkiosk')
  for (const [ts, day] of [['2026-12-01T04:59:00+05:00', '2026-11-30'], ['2026-12-01T05:00:00+05:00', '2026-12-01']]) {
    const { data, error } = await sb.rpc('biz_day', { ts, cutoff_hour: 5 })
    if (error) throw new Error(`biz_day: ${error.code} ${error.message}`)
    expectEq(data, day, ts)
  }
})

orderCheck('places an order', async () => {
  const r = await place(await as('testkiosk'), [await latte()], LATTE_TOTAL)
  expectEq([r.status, r.total], ['ok', LATTE_TOTAL], 'status, total')
  if (!(r.number && r.number >= 1)) throw new Error(`number: got ${r.number}`)
  const [{ data: order, error }, { data: product }] = await Promise.all([
    (await as('barista')).from('orders').select('status, order_items(title, size_ml, mods)').eq('id', r.id).single(),
    service().from('products').select('ticket_name').eq('id', 'latte').single(),
  ])
  if (error) throw new Error(`read order: ${error.message}`)
  expectEq(order.status, 'unpaid', 'status')
  expectEq(order.order_items.length, 1, 'items')
  const [item] = order.order_items
  expectEq([item.title, item.size_ml], [product?.ticket_name, 450], 'title, size_ml')
  expectEq(item.mods.map((m: { id: string }) => m.id), ['m-oat', 's-caramel'], 'mods')
})

orderCheck('same id returns the original order', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const first = await place(sb, [await latte()], LATTE_TOTAL, id)
  const again = await place(sb, [await line('latte', 350)], 1290, id)
  expectEq([again.status, again.number, again.total], ['ok', first.number, LATTE_TOTAL], 'retry')
  expectEq(await stored(id), [1, 1], 'stored rows')
})

orderCheck('price change round-trip', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const lines = [await latte()]
  const changed = await place(sb, lines, LATTE_TOTAL - 1, id)
  expectEq([changed.status, changed.total, changed.lines], ['price_changed', LATTE_TOTAL,
    [{ index: 0, unit_price: LATTE_TOTAL }]], 'first send')
  expectEq(await stored(id), [0, 0], 'stored rows after price_changed')
  const ok = await place(sb, lines, changed.total ?? -1, id)
  expectEq([ok.status, ok.total], ['ok', LATTE_TOTAL], 'resend')
})

orderCheck('rejects qty 0', async () => expectInvalid([{ ...await latte(), qty: 0 }], 'qty'))

orderCheck('rejects size of another product', async () =>
  expectInvalid([{ ...await latte(), size_id: (await line('tea-kazakh', 350)).size_id }], 'size'))

orderCheck('rejects unknown or repeated modifier', async () => {
  await expectInvalid([await line('latte', 450, ['no-such'])], 'modifier')
  await expectInvalid([await line('latte', 450, ['s-caramel', 's-caramel'])], 'modifier')
})

writeCheck('kiosk role required', async () => {
  const lines = [await latte()]
  await expectError((await as('barista')).rpc('place_order', orderArgs(lines, LATTE_TOTAL)), '42501')
  // The privilege error itself: without the revoke, anon would reach the body and get 42501 'forbidden'.
  const { error } = await (await as('anon')).rpc('place_order', orderArgs(lines, LATTE_TOTAL))
  expectEq([error?.code, error?.message], ['42501', 'permission denied for function place_order'], 'anon')
})

orderCheck('parallel orders get distinct consecutive numbers', async () => {
  const sb = await as('testkiosk')
  const lines = [await latte()]
  const rs = await Promise.all(Array.from({ length: 5 }, () => place(sb, lines, LATTE_TOTAL)))
  expectEq(rs.map((r) => r.status), Array(5).fill('ok'), 'statuses')
  const nums = rs.map((r) => r.number ?? 0).sort((a, b) => a - b)
  expectEq(nums, nums.map((_, i) => nums[0] + i), 'numbers')
})

orderCheck('concurrent same id returns one order', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const lines = [await latte()]
  const [a, b] = await Promise.all([place(sb, lines, LATTE_TOTAL, id), place(sb, lines, LATTE_TOTAL, id)])
  expectEq([a.status, b.status, b.number], ['ok', 'ok', a.number], 'both sends')
  expectEq(await stored(id), [1, 1], 'stored rows')
})

// Last, with the real limit, sent all at once: the limit must hold for overlapping calls (a looping client,
// a lifted kiosk token), not only for calls that arrive one by one.
writeFinalCheck('rate limit', async () => {
  const sb = await as('testkiosk')
  const lines = [await latte()]
  let accepted = ''
  await withSetting('max_orders_per_min', 1000, async () => {
    accepted = (await place(sb, lines, LATTE_TOTAL)).id ?? ''
  })
  // Move this kiosk's orders out of the last minute, so exactly the full allowance is left.
  const before = new Date(Date.parse(await call<string>(await as('barista'), 'server_now')) - 120_000).toISOString()
  const { data: { session } } = await sb.auth.getSession()
  const { error } = await service().from('orders').update({ created_at: before })
    .eq('kiosk_user', session?.user.id).gt('created_at', before)
  if (error) throw new Error(`backdate orders: ${error.message}`)
  await withSetting('max_orders_per_min', 6, async () => {
    // Open connections first and send 30-line orders, so the calls truly overlap inside the database.
    await Promise.all(Array.from({ length: 10 }, () => call(sb, 'server_now')))
    const ids = Array.from({ length: 10 }, () => randomUUID())
    const rs = await Promise.all(ids.map((id) => place(sb, Array(30).fill(lines[0]), 30 * LATTE_TOTAL, id)))
    expectEq(rs.map((r) => r.status).sort(), [...Array(6).fill('ok'), ...Array(4).fill('rate_limited')], 'statuses')
    expectEq(await stored(ids[rs.findIndex((r) => r.status === 'rate_limited')]), [0, 0], 'stored rows when limited')
    // a kiosk retrying an accepted order must still get it back
    expectEq((await place(sb, lines, LATTE_TOTAL, accepted)).status, 'ok', 'retry while limited')
  })
})

// --- Task 5: operations RPCs (set_status, mark_seen and expire_unpaid went with the barista screen: migration D) ---

async function call<T = unknown>(sb: SupabaseClient, fn: string, args: object = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`)
  return data as T
}

async function rows(table: string, match: Record<string, string> = {}): Promise<number> {
  const { count, error } = await service().from(table).select('*', { count: 'exact', head: true }).match(match)
  if (error) throw new Error(`count ${table}: ${error.message}`)
  return count ?? 0
}

// The role check itself ('forbidden'), not a missing grant; the arguments change nothing if a role slips through.
writeCheck('kiosk cannot call barista or admin RPCs', async () => {
  const kiosk = await as('testkiosk')
  const calls: [string, object][] = [
    ['set_available', { p_kind: 'modifier', p_id: 'm-oat', p_available: true }],
    ['set_paused', { p_paused: false }],
    ['set_price', { p_kind: 'modifier', p_id: 'm-oat', p_price: 690 }],
  ]
  for (const [fn, args] of calls) {
    const { error } = await kiosk.rpc(fn, args)
    expectEq([error?.code, error?.message], ['42501', 'forbidden'], fn)
  }
})

writeCheck('barista cannot change prices', async () => {
  const { size_id } = await line('latte', 350)
  await expectError((await as('barista'))
    .rpc('set_price', { p_kind: 'size', p_id: String(size_id), p_price: 1290 }), '42501')
})

// The privilege error itself, so a missing revoke cannot hide behind the functions' own role checks.
writeCheck('anon cannot call operations RPCs', async () => {
  const anon = await as('anon')
  const calls: [string, object][] = [
    ['set_available', { p_kind: 'product', p_id: 'latte', p_available: true }],
    ['set_price', { p_kind: 'modifier', p_id: 'm-oat', p_price: 690 }],
    ['set_paused', { p_paused: false }],
    ['heartbeat', { p_device: 'anon', p_version: 'dev' }],
    ['server_now', {}],
    ['log_kiosk_event', { p_kind: 'send_failed', p_order: null, p_detail: {} }],
  ]
  for (const [fn, args] of calls) {
    const { error } = await anon.rpc(fn, args)
    expectEq([error?.code, error?.message], ['42501', `permission denied for function ${fn}`], fn)
  }
})

orderCheck('stop-list, price, pause round-trip', async () => {
  const [admin, barista, kiosk] = await Promise.all([as('admin'), as('barista'), as('testkiosk')])
  const { size_id } = await line('latte', 350)
  const price = (p_price: number) => call(admin, 'set_price', { p_kind: 'size', p_id: String(size_id), p_price })
  const oat = (p_available: boolean) => call(barista, 'set_available', { p_kind: 'modifier', p_id: 'm-oat', p_available })
  const pause = (p_paused: boolean) => call(barista, 'set_paused', { p_paused })
  const events = await rows('admin_events')

  await price(1350)
  try {
    const { data, error } = await kiosk.from('product_sizes').select('price').eq('id', size_id).single()
    if (error) throw new Error(`read price: ${error.message}`)
    expectEq(data.price, 1350, 'menu price')
  } finally {
    await price(1290)
  }

  await oat(false)
  try {
    const { data, error } = await kiosk.from('modifiers').select('available').eq('id', 'm-oat').single()
    if (error) throw new Error(`read m-oat: ${error.message}`)
    expectEq(data.available, false, 'm-oat available')
  } finally {
    await oat(true)
  }

  // only for the journal rows: the pause itself is pinned in 'accepted order is stored while paused…'
  await pause(true)
  await pause(false)

  // price ×2, availability ×2, pause ×2
  expectEq(await rows('admin_events') - events, 6, 'admin_events rows')
})

writeCheck('heartbeat and server time', async () => {
  const barista = await as('barista')
  try {
    await call(await as('testkiosk'), 'heartbeat', { p_device: 'test-kiosk', p_version: 'dev' })
    const [now, { data, error }] = await Promise.all([
      call<string>(barista, 'server_now'),
      barista.from('devices').select('kind, last_seen, app_version').eq('id', 'test-kiosk').single(),
    ])
    if (error) throw new Error(`read device: ${error.message}`)
    expectEq([data.kind, data.app_version], ['kiosk', 'dev'], 'device')
    const lag = Math.abs(Date.parse(now) - Date.parse(data.last_seen))
    if (!(lag <= 10_000)) throw new Error(`last_seen is ${lag} ms from server_now`)
  } finally {
    // a leftover test device would show as a dead kiosk after launch
    await service().from('devices').delete().eq('id', 'test-kiosk')
  }
})

writeCheck('kiosk event', async () => {
  const kiosk = await as('testkiosk')
  await call(kiosk, 'log_kiosk_event', { p_kind: 'send_failed', p_order: null, p_detail: {} })
  await expectError(kiosk.rpc('log_kiosk_event', { p_kind: 'hacked', p_order: null, p_detail: {} }), '22023')
})

// --- Discounts (20261208000000_discounts.sql): run by the owner after applying the migration ---
// The SQL half of the rule against the same vectors as src/discount.test.ts. Latte's discount is changed for the
// run and put back as it was in a finally block; «Скидка на все напитки» is off meanwhile, or it would answer for latte's.

const V = JSON.parse(readFileSync(new URL('../src/discount.vectors.json', import.meta.url), 'utf8')) as {
  discounted: [number, number, number][]
  windows: { name: string; rule: Record<string, unknown>; at: string; pct: number }[]
  bizDay: { at: string; day: string }[]
}
type DiscRule = { on: boolean; pct: number; mode: string; days: number[]; from: number; to: number }

async function withLatteDiscount(fn: Fn): Promise<void> {
  const { data, error } = await service().from('product_discounts')
    .select('enabled, pct, mode, days, from_min, to_min').eq('product_id', 'latte').maybeSingle()
  if (error) throw new Error(`read latte discount: ${error.message}`)
  const before = data && { on: data.enabled, pct: data.pct, mode: data.mode, days: data.days, from: data.from_min, to: data.to_min }
  const shop = (await readSettings()).shop_discount
  try {
    await call(await as('admin'), 'set_shop_discount', { p_rule: null })
    await fn()
  } finally {
    await call(await as('admin'), 'set_shop_discount', { p_rule: shop })
    await call(await as('admin'), 'set_discount', { p_product_ids: ['latte'], p_rule: before })
  }
}
const setLatte = async (rule: DiscRule | Record<string, unknown> | null) =>
  call(await as('admin'), 'set_discount', { p_product_ids: ['latte'], p_rule: rule })
const ALWAYS_20: DiscRule = { on: true, pct: 20, mode: 'always', days: [], from: 1200, to: 1320 }

check('discount: discounted() and biz_day() match the vectors', async () => {
  const sb = await readAs('testkiosk')
  for (const [p_price, p_pct, want] of V.discounted) expectEq(await call(sb, 'discounted', { p_price, p_pct }), want, `discounted(${p_price}, ${p_pct})`)
  for (const b of V.bizDay) expectEq(await call(sb, 'biz_day', { ts: b.at, cutoff_hour: 5 }), b.day, `biz_day(${b.at})`)
})

writeCheck('discount: discount_pct() windows match the vectors', () => withLatteDiscount(async () => {
  const sb = await as('testkiosk')
  for (const w of V.windows) {
    await setLatte(w.rule)
    expectEq(await call(sb, 'discount_pct', { p_product: 'latte', p_at: w.at }), w.pct, w.name)
  }
}))

writeCheck('discount: set_discount validates, logs admin_events, and only for the admin', () => withLatteDiscount(async () => {
  const admin = await as('admin')
  const bad: [Record<string, unknown> | unknown[], string][] = [
    [{ ...ALWAYS_20, pct: 0 }, 'pct'], [{ ...ALWAYS_20, pct: 91 }, 'pct'], [{ ...ALWAYS_20, pct: '20' }, 'pct'], [{ ...ALWAYS_20, pct: 20.5 }, 'pct'],
    [{ ...ALWAYS_20, on: 'yes' }, 'on'], [{ ...ALWAYS_20, mode: 'often' }, 'mode'],
    [{ ...ALWAYS_20, mode: 'schedule', days: [] }, 'days'], [{ ...ALWAYS_20, mode: 'schedule', days: [1, 1] }, 'days'],
    [{ ...ALWAYS_20, mode: 'schedule', days: [7] }, 'days'], [{ ...ALWAYS_20, mode: 'schedule', days: [1], from: 1200, to: 1200 }, 'time'],
    [{ ...ALWAYS_20, mode: 'schedule', days: [1], from: 1320, to: 301 }, 'time'], [{ ...ALWAYS_20, from: '20:00' }, 'time'], [[1], 'rule'],
  ]
  for (const [p_rule, what] of bad) await expectError(admin.rpc('set_discount', { p_product_ids: ['latte'], p_rule }), `invalid_input: ${what}`)
  await expectError(admin.rpc('set_discount', { p_product_ids: ['latte', 'no-such-drink'], p_rule: null }), 'invalid_input: product_ids')
  await expectError(admin.rpc('set_discount', { p_product_ids: [], p_rule: null }), 'invalid_input: product_ids')
  await expectError((await as('testkiosk')).rpc('set_discount', { p_product_ids: ['latte'], p_rule: null }), '42501')
  await expectError((await as('anon')).rpc('set_discount', { p_product_ids: ['latte'], p_rule: null }))
  await expectError((await as('admin')).from('product_discounts').delete().eq('product_id', 'latte'))
  const since = new Date().toISOString()
  await setLatte(null)
  // jsonb's own key order (shorter keys first), as the row comes back
  const rule = { on: true, to: 120, pct: 15, days: [0, 4], from: 1320, mode: 'schedule' }
  await setLatte({ ...rule, days: [4, 0] })   // stored sorted
  const { data, error } = await service().from('admin_events').select('kind, ref, before, after')
    .eq('ref', 'product:latte').gte('at', since).order('id')
  if (error) throw new Error(`admin_events: ${error.message}`)
  expectEq(data?.at(-1), { kind: 'discount', ref: 'product:latte', before: null, after: rule }, 'admin_events row')
}))

writeCheck('discount: the shop\'s holds for a drink without its own, the larger of two wins, and only the admin sets it', () => withLatteDiscount(async () => {
  const kiosk = await as('testkiosk')
  const latteNow = () => call(kiosk, 'discount_pct', { p_product: 'latte', p_at: new Date().toISOString() })
  await setLatte(null)
  await call(await as('admin'), 'set_shop_discount', { p_rule: ALWAYS_20 })
  expectEq(await latteNow(), 20, 'the shop\'s alone')
  await setLatte({ ...ALWAYS_20, pct: 30 })
  expectEq(await latteNow(), 30, 'the drink\'s own is larger')
  await expectError((await as('admin')).rpc('set_shop_discount', { p_rule: { ...ALWAYS_20, pct: 0 } }), 'invalid_input: pct')
  await expectError(kiosk.rpc('set_shop_discount', { p_rule: null }), '42501')
  await expectError((await as('anon')).rpc('set_shop_discount', { p_rule: null }))
}))

orderCheck('discount: old lines pay full price, priced_at lines the discount of their moment', () => withLatteDiscount(async () => {
  await setLatte(ALWAYS_20)
  const kiosk = await as('testkiosk')
  const l = await latte()   // 450 ml 1390 → 1110, + oat 690 + caramel 150 at full price
  const DISC_TOTAL = 1110 + 690 + 150
  // an old cached kiosk: no priced_at, no discount; its discounted total would be refused as before
  expectEq((await place(kiosk, [l], LATTE_TOTAL)).status, 'ok', 'old shape, full price')
  expectEq((await place(kiosk, [l], DISC_TOTAL)).status, 'price_changed', 'old shape, discounted total')
  // a new kiosk
  const r = await place(kiosk, [{ ...l, priced_at: new Date().toISOString() } as Line], DISC_TOTAL)
  expectEq([r.status, r.total], ['ok', DISC_TOTAL], 'new shape')
  const { data: item } = await service().from('order_items').select('unit_price, base_price, discount_pct').eq('order_id', r.id).single()
  expectEq(item, { unit_price: DISC_TOTAL, base_price: 1390, discount_pct: 20 }, 'stored item')
}))

orderCheck('discount: a mismatch from a new kiosk is stored with its total and price_mismatch', () => withLatteDiscount(async () => {
  await setLatte(null)
  const l = { ...(await latte()), priced_at: new Date().toISOString() } as Line
  const r = await place(await as('testkiosk'), [l], LATTE_TOTAL - 100) as Placed & { mismatch?: boolean }
  expectEq([r.status, r.total, r.mismatch], ['ok', LATTE_TOTAL - 100, true], 'answer')
  const svc = service()
  const { data: order } = await svc.from('orders').select('total, price_mismatch').eq('id', r.id).single()
  expectEq(order, { total: LATTE_TOTAL - 100, price_mismatch: true }, 'stored order')
  const { data: ev } = await svc.from('kiosk_events').select('kind, detail').eq('order_id', r.id).single()
  expectEq(ev, { kind: 'price_changed', detail: { kept: true, kiosk: LATTE_TOTAL - 100, server: LATTE_TOTAL } }, 'kiosk event')
}))

writeCheck('discount: the kiosk logs not_accepted', async () => {
  await call(await as('testkiosk'), 'log_kiosk_event', { p_kind: 'not_accepted', p_order: randomUUID(), p_detail: { reason: 'db-check' } })
})

// --- Menu editor (20261209000000_menu_editor.sql): run by the owner after applying the migration ---
// Drinks and add-ons made here are archived at once, so the kiosk hides them; cleanTestData(STARTED)
// deletes them with their journal rows. Real drinks are never archived: cleanup finds test rows by their journal.

type Sized = { id?: number; ml: number | null; price: number }
type Drink = {
  id?: string; category_id: string; name: Record<string, string | null>; description: Record<string, string>
  badge: string | null; ticket_name?: string; photo?: string | null; sizes: Sized[]; groups: string[]
}
const L = (ru: string) => ({ ru, kk: '', en: '' })
const TEST_DRINK: Drink = {
  category_id: 'tea', name: L('db-check'), description: L('Проверка редактора'), badge: 'hit',
  sizes: [{ ml: 350, price: 900 }, { ml: 450, price: 1100 }], groups: ['syrup'],
}

const saveDrink = async (p: Drink): Promise<string> => call<string>(await as('admin'), 'save_product', { p })
const archive = async (p_kind: 'product' | 'modifier', p_id: string, p_archived: boolean) =>
  call(await as('admin'), 'set_archived', { p_kind, p_id, p_archived })

async function newTestDrink(): Promise<string> {
  const id = await saveDrink(TEST_DRINK)
  await archive('product', id, true)
  return id
}

async function sizesOf(id: string): Promise<{ id: number; ml: number | null; price: number; archived: boolean }[]> {
  const { data, error } = await service().from('product_sizes').select('id, ml, price, archived')
    .eq('product_id', id).order('sort')
  if (error) throw new Error(`read sizes: ${error.message}`)
  return data
}

async function journalSince(since: string, kind: string): Promise<{ ref: string; before: unknown; after: unknown }[]> {
  const { data, error } = await service().from('admin_events').select('ref, before, after')
    .eq('kind', kind).gte('at', since).order('id')
  if (error) throw new Error(`admin_events: ${error.message}`)
  return data
}

writeCheck('menu editor: save, archive, move, modifiers, group max', async () => {
  const admin = await as('admin')
  const svc = service()
  const since = new Date(Date.parse(await call<string>(admin, 'server_now')) - 1000).toISOString()

  const bad: [Drink, string][] = [
    [{ ...TEST_DRINK, name: L('') }, 'name'], [{ ...TEST_DRINK, name: L(' ') }, 'name'],
    [{ ...TEST_DRINK, sizes: [] }, 'sizes'], [{ ...TEST_DRINK, sizes: Array(4).fill({ ml: 350, price: 900 }) }, 'sizes'],
    [{ ...TEST_DRINK, sizes: [{ ml: 350, price: 0 }] }, 'price'], [{ ...TEST_DRINK, sizes: [{ ml: 350, price: 100001 }] }, 'price'],
    [{ ...TEST_DRINK, photo: 'javascript:alert(1)' }, 'photo'], [{ ...TEST_DRINK, photo: 'https://example.com/a.webp' }, 'photo'],
  ]
  for (const [p, what] of bad) await expectError(admin.rpc('save_product', { p }), `invalid_input: ${what}`)

  const id = await newTestDrink()
  if (!/^p-[0-9a-f]{8}$/.test(id)) throw new Error(`new id: ${id}`)
  const tea = () => svc.from('products').select('art, sort').eq('category_id', 'tea').neq('id', id)
  const [{ data: drink, error }, { data: first }, { data: last }, { data: prev }] = await Promise.all([
    svc.from('products').select('category_id, ticket_name, art, sort, photo, badge, archived, available').eq('id', id).single(),
    tea().order('sort').limit(1).single(),
    tea().order('sort', { ascending: false }).limit(1).single(),
    tea().eq('archived', false).order('sort', { ascending: false }).limit(1).single(),
  ])
  if (error) throw new Error(`read drink: ${error.message}`)
  expectEq(drink, { category_id: 'tea', ticket_name: 'Чай db-check', art: first?.art, sort: (last?.sort ?? 0) + 1,
    photo: null, badge: 'hit', archived: true, available: true }, 'new drink')

  // re-save: the first size keeps its id with a new price, the second is left out → archived, a third is added
  const [s1, s2] = await sizesOf(id)
  // a json null kk/en is an empty one, as a missing key is
  expectEq(await saveDrink({ ...TEST_DRINK, id, badge: null, ticket_name: 'Чай проверка',
    name: { ru: 'db-check', kk: null, en: null }, sizes: [{ id: s1.id, ml: 350, price: 950 }, { ml: 500, price: 1200 }] }), id, 'saved id')
  const after = await sizesOf(id)
  // archived sizes are parked after the live ones (sort ≥ 100)
  expectEq(after.map((s) => [s.ml, s.price, s.archived]), [[350, 950, false], [500, 1200, false], [450, 1100, true]], 'sizes')
  expectEq([after[0].id, after[2].id], [s1.id, s2.id], 'size ids kept')
  const { data: saved } = await svc.from('products').select('ticket_name, badge, name').eq('id', id).single()
  expectEq(saved, { ticket_name: 'Чай проверка', badge: null, name: L('db-check') }, 'resaved drink')
  // a size of another drink cannot be taken over
  const { size_id } = await line('latte', 350)
  await expectError(admin.rpc('save_product', { p: { ...TEST_DRINK, id, sizes: [{ id: size_id, ml: 350, price: 900 }] } }), 'invalid_input: sizes')

  // move: the test drink is last, so +1 is a no-op without a journal row; -1 and +1 swap back
  const sortOf = async () => (await svc.from('products').select('sort').eq('id', id).single()).data?.sort
  const s0 = await sortOf()
  await call(admin, 'move_product', { p_id: id, p_dir: 1 })
  expectEq(await sortOf(), s0, 'move past the end')
  await call(admin, 'move_product', { p_id: id, p_dir: -1 })
  expectEq(await sortOf(), prev?.sort, 'moved up')
  await call(admin, 'move_product', { p_id: id, p_dir: 1 })
  expectEq(await sortOf(), s0, 'moved back')
  await expectError(admin.rpc('move_product', { p_id: id, p_dir: 2 }), 'invalid_input: dir')

  // add-ons
  await expectError(admin.rpc('save_modifier', { m: { group_id: 'syrup', name: L(''), price: 150 } }), 'invalid_input: name')
  await expectError(admin.rpc('save_modifier', { m: { group_id: 'syrup', name: L('db-check'), price: 0 } }), 'invalid_input: price')
  await expectError(admin.rpc('save_modifier', { m: { group_id: 'no-such', name: L('db-check'), price: 150 } }), 'invalid_input: group')
  const mod = await call<string>(admin, 'save_modifier', { m: { group_id: 'syrup', name: L('db-check'), price: 150 } })
  await archive('modifier', mod, true)
  if (!/^m-[0-9a-f]{8}$/.test(mod)) throw new Error(`new modifier id: ${mod}`)
  expectEq(await call(admin, 'save_modifier', { m: { id: mod, group_id: 'syrup', name: L('db-check 2'), price: 170 } }), mod, 'resaved modifier')
  const { data: m } = await svc.from('modifiers').select('name, price, archived').eq('id', mod).single()
  expectEq(m, { name: L('db-check 2'), price: 170, archived: true }, 'modifier')

  // group max, put back as found
  const { data: extra } = await svc.from('modifier_groups').select('max_select').eq('id', 'extra').single()
  for (const p_max of [0, 6]) await expectError(admin.rpc('set_group_max', { p_group: 'extra', p_max }), 'invalid_input: max')
  await call(admin, 'set_group_max', { p_group: 'extra', p_max: 3 })
  try {
    const { data: g } = await (await as('kiosk')).from('modifier_groups').select('max_select').eq('id', 'extra').single()
    expectEq(g?.max_select, 3, 'max_select')
  } finally {
    await call(admin, 'set_group_max', { p_group: 'extra', p_max: extra?.max_select })
  }

  // one journal row per write: create, archive, re-save, two moves (the no-op logs none)
  const products = await journalSince(since, 'product')
  expectEq(products.map((r) => r.ref), Array(5).fill(`product:${id}`), 'product journal')
  expectEq(products[0].before, null, 'create has no before')
  expectEq([products[1].before, products[1].after], [false, true], 'archive journal')
  expectEq((products[2].before as { badge: string }).badge, 'hit', 're-save before')
  expectEq((await journalSince(since, 'modifier')).map((r) => r.ref), Array(3).fill(`modifier:${mod}`), 'modifier journal')
  expectEq((await journalSince(since, 'group')).map((r) => [r.ref, r.after]), [['group:extra', 3], ['group:extra', extra?.max_select]], 'group journal')
})

writeCheck('menu editor: non-admin refused', async () => {
  const calls: [string, object][] = [
    ['save_product', { p: TEST_DRINK }],
    ['set_archived', { p_kind: 'product', p_id: 'latte', p_archived: false }],
    ['move_product', { p_id: 'latte', p_dir: 1 }],
    ['save_modifier', { m: { group_id: 'syrup', name: L('db-check'), price: 150 } }],
    ['set_group_max', { p_group: 'extra', p_max: 2 }],
  ]
  for (const role of ['barista', 'testkiosk'] as const) {
    const sb = await as(role)
    for (const [fn, args] of calls) {
      const { error } = await sb.rpc(fn, args)
      expectEq([error?.code, error?.message], ['42501', 'forbidden'], `${role} ${fn}`)
    }
  }
  const anon = await as('anon')
  for (const [fn, args] of calls) {
    const { error } = await anon.rpc(fn, args)
    expectEq([error?.code, error?.message], ['42501', `permission denied for function ${fn}`], `anon ${fn}`)
  }
  // Storage: only the admin uploads (the buckets' limits: 'menu-photos bucket', 'splash bucket')
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
  for (const bucket of ['menu-photos', 'splash']) {
    const { error } = await (await as('barista')).storage.from(bucket).upload(`db-check-${randomUUID()}.jpg`, jpeg)
    if (!error) throw new Error(`barista uploaded to ${bucket}`)
  }
})

// After «Бариста: принято» the order is stored whatever the menu says now; a stop-listed or archived drink is
// noted as an 'unavailable' event with kept = true.
orderCheck('accepted order is stored while paused, stop-listed or archived', async () => {
  const kiosk = await as('testkiosk')
  const expectKept = async (r: Placed, product_ids: string[]) => {
    expectEq(r.status, 'ok', 'status')
    expectEq(await stored(r.id ?? ''), [1, 1], 'stored rows')
    const { data } = await service().from('kiosk_events').select('kind, detail').eq('order_id', r.id ?? '')
    expectEq(data, product_ids.length ? [{ kind: 'unavailable', detail: { kept: true, product_ids, modifier_ids: [] } }] : [], 'kiosk events')
  }

  await withSetting('kiosk_paused', true, async () => {
    await expectKept(await place(kiosk, [await latte()], LATTE_TOTAL), [])
  })

  await redArrow(false)
  try {
    await expectKept(await place(kiosk, [await line('red-arrow', 450)], 1390), ['red-arrow'])
  } finally {
    await redArrowBack()
  }

  const id = await newTestDrink()
  await expectKept(await place(kiosk, [await line(id, 350)], 900), [id])
})

// The menu changed after the kiosk read it: an add-on outside the drink's groups, or more add-ons in a group than its
// max_select now allows, is stored and noted with the add-ons' ids.
orderCheck('accepted order is stored after its add-ons changed', async () => {
  const [admin, kiosk] = await Promise.all([as('admin'), as('testkiosk')])
  const expectNoted = async (lines: Line[], total: number, modifier_ids: string[]) => {
    const r = await place(kiosk, lines, total)
    expectEq([r.status, r.total], ['ok', total], 'order')
    expectEq(await stored(r.id ?? ''), [1, 1], 'stored rows')
    const { data } = await service().from('kiosk_events').select('kind, detail').eq('order_id', r.id ?? '')
    expectEq(data, [{ kind: 'unavailable', detail: { kept: true, product_ids: [], modifier_ids } }], 'kiosk events')
  }

  await expectNoted([await line('tea-kazakh', 350, ['m-oat'])], 990 + 690, ['m-oat'])
  await expectNoted([await line('latte', 450, ['s-vanilla', 's-caramel', 's-hazel'])], 1390 + 3 * 150,
    ['s-caramel', 's-hazel', 's-vanilla'])

  // the owner lowers «Дополнительно» to 1 while the guest has two in the cart
  const { data: extra } = await service().from('modifier_groups').select('max_select').eq('id', 'extra').single()
  await call(admin, 'set_group_max', { p_group: 'extra', p_max: 1 })
  try {
    await expectNoted([await line('americano', 350, ['e-milk', 'e-lemon'])], 1190 + 2 * 200, ['e-lemon', 'e-milk'])
  } finally {
    await call(admin, 'set_group_max', { p_group: 'extra', p_max: extra?.max_select })
  }
})

orderCheck('place_order stores kiosk_no', async () => {
  const { data, error } = await (await as('testkiosk'))
    .rpc('place_order', { ...orderArgs([await latte()], LATTE_TOTAL), p_kiosk_no: 7 })
  if (error) throw new Error(`place_order: ${error.code} ${error.message}`)
  const { data: order } = await service().from('orders').select('kiosk_no').eq('id', (data as Placed).id ?? '').single()
  expectEq(order?.kiosk_no, 7, 'kiosk_no')
  // out of range: stored without the number, never refused
  const { data: odd, error: oddError } = await (await as('testkiosk'))
    .rpc('place_order', { ...orderArgs([await latte()], LATTE_TOTAL), p_kiosk_no: 0 })
  if (oddError) throw new Error(`place_order: ${oddError.code} ${oddError.message}`)
  const { data: oddOrder } = await service().from('orders').select('kiosk_no').eq('id', (odd as Placed).id ?? '').single()
  expectEq(oddOrder?.kiosk_no, null, 'kiosk_no 0')
})

// --- Hours and operations (20261209000100_hours_ops.sql): run by the owner after applying the migration ---
// The owner's override, PIN and the red-arrow stop-list are changed for seconds and put back as found.

const HV = JSON.parse(readFileSync(new URL('../src/hours.vectors.json', import.meta.url), 'utf8')) as {
  open: { name: string; hours: unknown; override: unknown; at: string; open: boolean }[]
  next: { name: string; hours: unknown; at: string; next: string | null }[]
  valid: { name: string; hours: unknown; ok: boolean }[]
}

// Sets an owner setting (service role, no journal row; `keep` leaves it) for the duration of fn, then puts back the
// value found.
async function withOwnerSetting(key: string, value: unknown, fn: Fn): Promise<void> {
  const svc = service()
  const { data, error } = await svc.from('settings').select('value').eq('key', key).single()
  if (error) throw new Error(`read ${key}: ${error.message}`)
  const set = async (v: unknown): Promise<void> => {
    // PostgREST sends a JSON null as SQL NULL (the column is not null): «no override» goes back through the RPC
    const { error: e } = v === null && key === 'hours_override'
      ? await (await as('admin')).rpc('set_override', { p_override: null })
      : await svc.from('settings').update({ value: v }).eq('key', key)
    if (e) throw new Error(`set ${key}: ${e.message}`)
  }
  if (value !== keep) await set(value)
  try {
    await fn()
  } finally {
    await set(data.value)
  }
}
const keep = Symbol('keep')

const ms = (iso: string | null) => (iso === null ? null : Date.parse(iso))
// red-arrow's availability as the owner had it before the first check that changed it; redArrowBack() restores it
let redArrowFound: boolean | undefined
const redArrow = async (p_available: boolean) => {
  if (redArrowFound === undefined) {
    const { data, error } = await service().from('products').select('available').eq('id', 'red-arrow').single()
    if (error) throw new Error(`read red-arrow: ${error.message}`)
    redArrowFound = data.available
  }
  return call(await as('admin'), 'set_available', { p_kind: 'product', p_id: 'red-arrow', p_available })
}
const redArrowBack = () => redArrow(redArrowFound ?? true)

check('hours: hours_open(), next_opening() and hours_valid() match the vectors', async () => {
  const sb = await readAs('testkiosk')
  for (const v of HV.open)
    expectEq(await call(sb, 'hours_open', { p_hours: v.hours, p_override: v.override, p_at: v.at }), v.open, v.name)
  for (const v of HV.next)
    expectEq(ms(await call<string | null>(sb, 'next_opening', { p_hours: v.hours, p_at: v.at })), ms(v.next), v.name)
  for (const v of HV.valid) expectEq(await call(sb, 'hours_valid', { p: v.hours }), v.ok, v.name)
})

writeCheck('hours: set_hours validates and is admin-only', () => withOwnerSetting('hours_override', keep, async () => {
  const admin = await as('admin')
  const since = new Date(Date.parse(await call<string>(admin, 'server_now')) - 1000).toISOString()
  const open = (from: number, to: number) => ({ mode: 'open', from, to })
  const week = (first: unknown) => ({ days: [first, ...Array(6).fill({ mode: '24h', from: 0, to: 0 })] })
  const bad = [null, [1], { days: Array(6).fill({ mode: '24h', from: 0, to: 0 }) }, week(open(240, 1320)), week(open(720, 330)),
    week(open(480.5, 1320)), week({ mode: 'open', from: '08:00', to: 1320 }), week({ mode: 'sometimes', from: 0, to: 0 })]
  for (const p_hours of bad) await expectError(admin.rpc('set_hours', { p_hours }), 'invalid_input: hours')

  // the owner's schedule saved as it is: a journal row and no change for the kiosk
  const { data, error } = await service().from('settings').select('value').eq('key', 'hours').single()
  if (error) throw new Error(`read hours: ${error.message}`)
  await withOwnerSetting('hours', data.value, async () => {
    await call(admin, 'set_hours', { p_hours: data.value })
    expectEq((await journalSince(since, 'hours')).map((r) => [r.ref, r.before, r.after]), [['hours', data.value, data.value]], 'hours journal')
  })

  const bads: [unknown, string][] = [[{ kind: 'paused', until: null }, 'override'], [[1], 'override'],
    [{ kind: 'open_until', until: null }, 'until'], [{ kind: 'closed', until: 'tomorrow' }, 'until'],
    [{ kind: 'closed', until: new Date(Date.now() + 9 * 86400_000).toISOString() }, 'until'],
    [{ kind: 'open_until', until: new Date(Date.now() + 25 * 3600_000).toISOString() }, 'until'],
    [{ kind: 'closed', until: '2030-01-07T10:00:00+05' }, 'until']]
  for (const [p_override, what] of bads) await expectError(admin.rpc('set_override', { p_override }), `invalid_input: ${what}`)
  // an until already passed: stored and journaled, the kiosk goes by the schedule
  const until = new Date(Date.now() - 60_000).toISOString()
  await call(admin, 'set_override', { p_override: { kind: 'closed', until } })
  const { data: o } = await service().from('settings').select('value').eq('key', 'hours_override').single()
  expectEq(ms(o?.value?.until), ms(until), 'stored until')
  await call(admin, 'set_override', { p_override: null })
  const rows = await journalSince(since, 'hours')
  expectEq(rows.slice(1).map((r) => [r.ref, (r.after as { kind?: string } | null)?.kind ?? null]),
    [['override', 'closed'], ['override', null]], 'override journal')
  expectEq(ms((rows[2].before as { until: string }).until), ms(until), 'override journal before')

  for (const role of ['barista', 'testkiosk'] as const) {
    const sb = await as(role)
    for (const [fn, args] of [['set_hours', { p_hours: week(open(480, 1320)) }], ['set_override', { p_override: null }]] as const) {
      const { error: e } = await sb.rpc(fn, args)
      expectEq([e?.code, e?.message], ['42501', 'forbidden'], `${role} ${fn}`)
    }
  }
}))

// No valid chat id is written and no test message is sent: the group belongs to the owner.
writeCheck('telegram: set_telegram_chat validates, Telegram RPCs are admin-only', async () => {
  const admin = await as('admin')
  for (const p_chat of ['abc', '123', '-100123456789012345678']) await expectError(admin.rpc('set_telegram_chat', { p_chat }), 'invalid_input: chat')
  const barista = await as('barista')
  for (const [fn, args] of [['set_telegram_chat', { p_chat: '-1001234567890' }], ['tg_test', {}]] as const) {
    const { error } = await barista.rpc(fn, args)
    expectEq([error?.code, error?.message], ['42501', 'forbidden'], `barista ${fn}`)
  }
  for (const fn of ['ops_tick', 'tg_send']) await expectError(admin.rpc(fn, fn === 'tg_send' ? { p_text: 'db-check' } : { p_dry: true }), 'permission denied')
})

writeCheck('pin: set, wrong pin refused, lock after 5, staff RPCs', async () => {
  const svc = service()
  const [admin, kiosk] = await Promise.all([as('admin'), as('testkiosk')])
  const { data: { user } } = await kiosk.auth.getUser()
  if (!user) throw new Error('no testkiosk user')
  const { data: saved, error } = await svc.from('staff_pin').select('id, bcrypt, local').maybeSingle()
  if (error) throw new Error(`read staff_pin: ${error.message}`)
  const clearAttempts = async () => {
    const { error: e } = await svc.from('staff_attempts').delete().eq('kiosk_user', user.id)
    if (e) throw new Error(`clear staff_attempts: ${e.message}`)
  }
  const LOCAL = { salt: 'ZGItY2hlY2stc2FsdA==', iterations: 210000, hash: 'ZGItY2hlY2staGFzaC1ub3QtcmVhbA==' }
  const since = new Date(Date.parse(await call<string>(admin, 'server_now')) - 1000).toISOString()
  const stop = (p_pin: string, p_available: boolean) =>
    call(kiosk, 'staff_set_available', { p_pin, p_kind: 'product', p_id: 'red-arrow', p_available })
  const available = async () => (await svc.from('products').select('available').eq('id', 'red-arrow').single()).data?.available
  let restore: { message: string } | null = null
  try {
    await redArrow(true)
    for (const p_pin of ['12', '1234567', 'abcd']) await expectError(admin.rpc('set_staff_pin', { p_pin, p_local: LOCAL }), 'invalid_input: pin')
    await expectError(admin.rpc('set_staff_pin', { p_pin: '4321', p_local: { ...LOCAL, iterations: 1000 } }), 'invalid_input: local')
    await call(admin, 'set_staff_pin', { p_pin: '4321', p_local: LOCAL })
    // jsonb comes back with its keys in its own order
    expectEq(Object.entries(await call<object>(kiosk, 'staff_pin_local')).sort(), Object.entries(LOCAL).sort(), 'staff_pin_local')
    expectEq((await journalSince(since, 'pin')).map((r) => [r.ref, r.before, r.after]), [['pin', null, null]], 'pin journal')

    await clearAttempts()
    for (let i = 1; i <= 4; i++) expectEq(await stop('0000', false), { status: 'pin' }, `wrong pin ${i}`)
    expectEq(await stop('0000', false), { status: 'pin_locked' }, 'wrong pin 5')
    expectEq(await stop('4321', false), { status: 'pin_locked' }, 'right pin while locked')
    expectEq(await available(), true, 'nothing changed by a refused pin')

    await clearAttempts()
    expectEq(await stop('4321', false), { status: 'ok' }, 'right pin')
    expectEq(await available(), false, 'stop-listed by pin')
    expectEq(await stop('4321', true), { status: 'ok' }, 'back by pin')
    const until = new Date(Date.now() - 60_000).toISOString()   // passed: no effect on the kiosk
    await withOwnerSetting('hours_override', keep, async () => {
      expectEq(await call(kiosk, 'staff_set_override', { p_pin: '4321', p_override: { kind: 'closed', until } }), { status: 'ok' }, 'override by pin')
    })
    const { data: rows, error: e } = await svc.from('admin_events').select('kind, ref, after')
      .eq('actor', user.id).gte('at', since).order('id')
    if (e) throw new Error(`admin_events: ${e.message}`)
    expectEq(rows.map((r) => [r.kind, r.ref, r.after.via]), [['available', 'product:red-arrow', 'pin'], ['available', 'product:red-arrow', 'pin'],
      ['hours', 'override', 'pin']], 'journal via pin')
    expectEq(rows[0].after.available, false, 'journal after')

    // the hashes are read only through staff_pin_local, by the kiosk
    await expectError(admin.from('staff_pin').select('bcrypt'), '42501')
    await expectError(admin.rpc('staff_pin_local'), 'forbidden')
    await expectError((await as('barista')).rpc('staff_set_available', { p_pin: '4321', p_kind: 'product', p_id: 'red-arrow', p_available: true }), 'forbidden')
    await expectError(kiosk.rpc('set_staff_pin', { p_pin: '4321', p_local: LOCAL }), 'forbidden')
    const anon = await as('anon')
    for (const [fn, args] of [['staff_pin_local', {}], ['staff_set_override', { p_pin: '4321', p_override: null }], ['set_staff_pin', { p_pin: '4321', p_local: LOCAL }]] as const) {
      const { error: ae } = await anon.rpc(fn, args)
      expectEq([ae?.code, ae?.message], ['42501', `permission denied for function ${fn}`], `anon ${fn}`)
    }
  } finally {
    await clearAttempts()
    await redArrowBack()
    const { error: e } = saved
      ? await svc.from('staff_pin').upsert(saved)
      : await svc.from('staff_pin').delete().eq('id', true)
    restore = e
  }
  // the owner's PIN must come back: a failed restore fails the check
  if (restore) throw new Error(`restore staff_pin: ${restore.message}`)
})

// Dry runs on a Monday in 2030: no ops_state row is about that day yet, no order is on it, and the run's own
// device is watched instead of the real kiosk's. The run goes by Mon–Sun 08:00–22:00 given as p_hours: the owner's
// hours stay as they are under the real cron tick.
writeCheck('ops_tick dry run: offline, pending, opening, summary', async () => {
  const svc = service()
  const tick = async (p_now: string) => {
    const { data, error } = await svc.rpc('ops_tick', { p_now, p_dry: true, p_device: 'db-check-kiosk',
      p_hours: { days: Array(7).fill({ mode: 'open', from: 480, to: 1320 }) } })
    if (error) throw new Error(`ops_tick: ${error.code} ${error.message}`)
    return (data as { messages: { key: string; text: string }[] }).messages
  }
  const { error } = await svc.from('devices').upsert({ id: 'db-check-kiosk', kind: 'kiosk', app_version: 'db-check',
    last_seen: '2030-01-07T11:40:00+05:00', pending: 2, pending_since: '2030-01-07T11:49:00+05:00' })
  if (error) throw new Error(`device: ${error.message}`)
  await redArrow(false)
  try {
    const { data: arrow } = await svc.from('products').select('name').eq('id', 'red-arrow').single()
    const noon = await tick('2030-01-07T12:00:00+05:00')
    // Sunday's summary too: the first tick of a day sends the day before when nothing sent it yet
    expectEq(noon.map((m) => m.key), ['offline', 'pending', 'opening', 'summary'], 'keys at 12:00')
    expectEq(noon[0].text, '⚠️ Киоск не на связи с 11:40', 'offline text')
    expectEq(noon[1].text, '⚠️ Неотправленные заказы: 2', 'pending text')
    if (!noon[2].text.startsWith('☕ Открылись. Сегодня нет: ') || !noon[2].text.includes(arrow?.name.ru))
      throw new Error(`opening text: ${noon[2].text}`)
    expectEq(noon[3].text.split('\n')[0], '📊 Итоги дня 06.01, воскресенье', 'summary title')

    // closed after 22:00: no offline alert, Monday's summary; a dry run recorded nothing, so Sunday's comes again
    const night = await tick('2030-01-07T23:00:00+05:00')
    expectEq(night.map((m) => m.key), ['pending', 'summary', 'summary'], 'keys at 23:00')
    expectEq(night[2].text.split('\n').slice(0, 2), ['📊 Итоги дня 07.01, понедельник', 'Заказов не было'], 'summary text')

    // silence while closed does not count: unseen since Monday's closing, no alert at Tuesday's opening, one 15 open
    // minutes later
    const { error: seenError } = await svc.from('devices').update({ last_seen: '2030-01-07T22:00:00+05:00' }).eq('id', 'db-check-kiosk')
    if (seenError) throw new Error(`device: ${seenError.message}`)
    expectEq((await tick('2030-01-08T08:05:00+05:00')).map((m) => m.key), ['pending', 'opening', 'summary'], 'keys at Tue 08:05')
    const late = await tick('2030-01-08T08:15:00+05:00')
    expectEq(late.map((m) => m.key), ['offline', 'pending', 'opening', 'summary'], 'keys at Tue 08:15')
    expectEq(late[0].text, '⚠️ Киоск не на связи с 22:00', 'offline text after the night')
    const { count } = await svc.from('ops_state').select('key', { count: 'exact', head: true }).like('key', '%db-check-kiosk')
    expectEq(count, 0, 'dry run state rows')
  } finally {
    await redArrowBack()
    await svc.from('devices').delete().eq('id', 'db-check-kiosk')
  }
})

// --- Migration D (20261209000300_quality.sql) ---

writeCheck('migration D: barista RPCs gone, Telegram messages closed to the API roles', async () => {
  const admin = await as('admin')
  for (const [fn, args] of [['set_status', { p_order: randomUUID(), p_to: 'preparing' }], ['mark_seen', { p_ids: [] }],
    ['expire_unpaid', {}]] as const) await expectError(admin.rpc(fn, args), 'PGRST202')
  await expectError(admin.from('tg_messages').select('id'), '42501')
  for (const fn of ['tg_retry', 'refused_order']) await expectError(admin.rpc(fn, fn === 'tg_retry' ? { p_now: new Date().toISOString() } : { p_order: randomUUID() }), 'permission denied')
})

// Registered last, so it runs after 'rate limit'.
writeFinalCheck('settings back at launch values', expectLaunchSettings)
// The working database is shared with the real kiosk: leave no test orders, events or journal rows behind.
writeFinalCheck('test data removed', async () => console.log(`  removed: ${await cleanTestData(STARTED)}`))

setTimeout(run) // deferred so checks appended anywhere in this file still register

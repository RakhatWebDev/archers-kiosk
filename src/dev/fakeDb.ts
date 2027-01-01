// fake-db-dev-only: an in-memory Supabase stand-in for the offline #/dev-admin and #/dev-kiosk (and tests).
// It answers exactly the calls the app makes: from(t).select(...) with eq / in / gte / lte / lt / order / range / limit, thenable to
// {data, error}; rpc() for every write RPC with the same 22023 checks, answers and journal rows as the SQL
// (20261208000000_discounts.sql, 20261209000000_menu_editor.sql, 20261209000100_hours_ops.sql, 20261209000400_pilot.sql,
// 20261210000100_cancel_order.sql, 20261225130000_splash.sql, 20261226000000_splash_own.sql, 20261226000100_waiting.sql, 20261226000200_shop_discount.sql, 20261229000000_themes.sql; 20261209000300_quality.sql drops only
// RPCs the fake never had); and storage.from('menu-photos' or 'splash') with object URLs. A
// refused call changes nothing, like a rolled-back transaction. The seeded kiosk events include refused orders (send_failed), so the report's
// «Не сохранены сервером» has something to count.
// Not mirrored: roles (one fake serves the admin and the kiosk), the place_order rate limit, ops_tick and Telegram
// itself (its retry included). DEV and tests only: no production code imports it.
import { addDays } from '../admin/period'
import type { Db } from '../admin/ui'
import { healthcheckUrlOk } from '../adminMath'
import { build } from '../build'
import { serverNow, type L } from '../data'
import { acceptanceTime, bizDay, discounted, pctOf, ruleFromRow, ruleToRow, type DiscountRow, type Rule } from '../discount'
import { keptClosed, validateHours } from '../hours'
import type { MenuRows } from '../menuRows'
import { EVERY_MAX, type OwnFilm, type Splash } from '../splash'
import { isDay } from '../themes'
import { DAY, dayId } from './day'
import { readDev, sampleDiscounts, seedRows, writeDev } from './seedRows'

type Row = Record<string, unknown>
type Err = { code: string; message: string; details: string; hint: string }
type Result = { data: unknown; error: Err | null }
type ProductRow = MenuRows['products'][number]
type ModRow = MenuRows['modifiers'][number]

const err = (code: string, message: string): Err => ({ code, message, details: '', hint: '' })
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const ISO = /^\d{4}-\d{2}-\d{2}T/
const cmp = (a: unknown, b: unknown) => {
  if (typeof a === 'string' && typeof b === 'string' && ISO.test(a) && ISO.test(b)) return Date.parse(a) - Date.parse(b)
  return a === b ? 0 : (a as number) < (b as number) ? -1 : 1
}

class Query implements PromiseLike<Result> {
  private where: ((r: Row) => boolean)[] = []
  private sort?: [string, boolean]
  private span = [0, Infinity]
  private rows: () => Row[] | Err
  private delay: number
  constructor(rows: () => Row[] | Err, delay: number) { this.rows = rows; this.delay = delay }
  select(_cols?: string) { return this }
  eq(c: string, v: unknown) { this.where.push((r) => r[c] === v); return this }
  in(c: string, v: unknown[]) { this.where.push((r) => v.includes(r[c])); return this }
  gte(c: string, v: unknown) { this.where.push((r) => cmp(r[c], v) >= 0); return this }
  lte(c: string, v: unknown) { this.where.push((r) => cmp(r[c], v) <= 0); return this }
  lt(c: string, v: unknown) { this.where.push((r) => cmp(r[c], v) < 0); return this }
  order(c: string, o: { ascending?: boolean } = {}) { this.sort = [c, o.ascending !== false]; return this }
  range(from: number, to: number) { this.span = [from, to + 1]; return this }
  limit(n: number) { return this.range(0, n - 1) }
  private run(): Result {
    const all = this.rows()
    if (!Array.isArray(all)) return { data: null, error: all }
    let out = all.filter((r) => this.where.every((f) => f(r)))
    if (this.sort) {
      const [c, up] = this.sort
      out = [...out].sort((a, b) => cmp(a[c], b[c]) * (up ? 1 : -1))
    }
    return { data: clone(out.slice(...this.span)), error: null }
  }
  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return new Promise<Result>((res) => setTimeout(() => res(this.run()), this.delay)).then(ok, no)
  }
}

/** The dev routes' staff PIN (Task 7's PIN pad), and its PBKDF2-SHA256 record as the admin client would make it. */
export const DEV_PIN = '4321'
const DEV_PIN_LOCAL = { salt: 'LxVsw6aJzZx9/c141wajgQ==', iterations: 210000, hash: 'fbL+Do9oMf/AJmr6w9fEgFc0uohj5UwhPUcZfI4HP9U=' }

const PREVIEW = 'preview' // an iPad there is not: nobody speaks for it, so it was always heard of just now, with the build of this very page

export type FakeOptions = {
  /** An old database: no product_discounts table, no set_discount (the client must hide discounts), no place_order
   *  p_accepted_at (PGRST202, as PostgREST answers an unknown argument). */
  oldDb?: boolean
  /** Stop-listed product or modifier ids at the start. */
  off?: string[]
  /** Answer delay in ms, so «saving» states can be seen. */
  delay?: number
  /** Called after every successful call. */
  onChange?: () => void
  /** The clock of the seeded orders and events. */
  now?: number
  /** How many days before today have orders too (the report's 7 and 30 days, and what they are compared with). */
  past?: number
  /** Today is the made-up day of the previews (day.ts), and the iPad is online; else three plain orders. */
  live?: boolean
  /** The server's now() for the RPCs; default serverNow(), so the dev clock moves the fake too. */
  clock?: () => number
  /** tg_test finds a bot token in Vault. */
  tgToken?: boolean
}

export type FakeDb = Db & {
  /** The menu rows as fetchMenuRows would return them, synchronously (the dev kiosk sets its menu from this). */
  rows(): MenuRows
}

/** A thrown refusal: the call answers {data: null, error} and its changes are undone. */
class Refused extends Error {
  err: Err
  constructor(e: Err) { super(e.message); this.err = e }
}

// ---- the SQL's checks, value by value ----

/** jsonb_typeof: undefined is a missing key (SQL NULL). */
const jt = (v: unknown) => (v === undefined ? undefined : v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
const isObj = (v: unknown): v is Row => jt(v) === 'object'
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi
const chars = (s: string) => [...s].length
const btrim = (s: string) => s.replace(/^ +| +$/g, '')   // btrim(text) trims spaces only
const hex8 = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')
const PREFIX: Record<string, string> = { tea: 'Чай ', lemonade: 'Лимонад ', smoothie: 'Смузи ', shake: 'Милкшейк ' }
const BASE64 = /^[A-Za-z0-9+/]{8,200}={0,2}$/

/** public.menu_text: {ru, kk, en} trimmed, ru 1..max, kk/en up to max; null when invalid. */
function menuText(p: unknown, max: number): L | null {
  if (!isObj(p)) return null
  const out = {} as L
  for (const k of ['ru', 'kk', 'en'] as const) {
    if (k in p && p[k] !== null && typeof p[k] !== 'string') return null
    const v = btrim(typeof p[k] === 'string' ? (p[k] as string) : '')
    if (chars(v) > max || (k === 'ru' && v === '')) return null
    out[k] = v
  }
  return out
}

/** public.iso_time: an ISO moment with its offset (ms), or null. */
function isoTime(s: string): number | null {
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:?\d\d)$/.test(s)) return null
  const t = Date.parse(s.replace(' ', 'T').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
  return Number.isFinite(t) ? t : null
}

/** A fresh fake: SEED, the sample discounts and hours, PIN 4321, a few orders, kiosk events and admin events of today's business day. */
export function createFakeDb(o: FakeOptions = {}): FakeDb {
  const delay = o.delay ?? 120
  const clock = o.clock ?? serverNow
  const at = () => new Date(clock()).toISOString()
  const menu = seedRows({ discounts: o.oldDb ? null : sampleDiscounts(), off: o.off })
  menu.settings.push({ key: 'telegram_chat_id', value: null }, ...(o.oldDb ? [] : [{ key: 'splash', value: null }, { key: 'splash_own', value: 20 }, { key: 'shop_discount', value: null }, { key: 'themes', value: null }]))
  const seedAt = o.now ?? clock()   // the dev clock: the seeded day is the day the dev routes show
  const day = bizDay(seedAt)
  const iso = (minAgo: number) => new Date(seedAt - minAgo * 60_000).toISOString()
  const size = (pid: string, i = 0) => menu.products.find((p) => p.id === pid)!.product_sizes[i]
  const item = (pid: string, i: number, qty: number, pct = 0, with_: string[] = []) => {
    const s = size(pid, i), mods = menu.modifiers.filter((m) => with_.includes(m.id))
    return { product_id: pid, size_id: s.id, qty, unit_price: discounted(s.price, pct) + mods.reduce((n, m) => n + m.price, 0),
      title: menu.products.find((p) => p.id === pid)!.ticket_name, size_ml: s.ml, mods: mods.map((m) => ({ id: m.id, name_ru: m.name.ru, price: m.price })),
      ...(o.oldDb ? {} : { base_price: s.price, discount_pct: pct }) }
  }
  const order = (id: string, minAgo: number, items: ReturnType<typeof item>[], mismatch = false) => ({
    id, biz_day: day, number: 0, status: 'unpaid', here: true, name: 'Гость', comment: null, created_at: iso(minAgo),
    total: items.reduce((s, x) => s + x.unit_price * x.qty, 0), ...(o.oldDb ? {} : { price_mismatch: mismatch, accepted_at: iso(minAgo) }),
    order_items: items,
  })
  const made = DAY.map((d, i) => ({ ...d, id: dayId(i), no: i + 1, items: d.cups.map(([pid, at, mods, qty]) => item(pid, at, qty, pid === 'raf' ? 15 : 0, mods)) }))
  const lost = made.find((d) => d.status === 'missed')!
  const orders: Row[] = o.live ? made.filter((d) => d !== lost).map((d) => ({
    ...order(d.id, d.ago, d.items), number: d.no, kiosk_no: d.no, name: d.name || null, here: d.here, comment: d.note ?? null,
    ...(d.status === 'cancelled' ? { status: 'cancelled', cancel_reason: 'no_show' } : {}),
  })) : [
    order('00000000-0000-4000-8000-000000000001', 90, [item('latte', 0, 2), item('espresso', 0, 1)]),
    order('00000000-0000-4000-8000-000000000002', 60, [item('raf', 1, 1, 15), item('iced-latte', 0, 2, 20)]),
    order('00000000-0000-4000-8000-000000000003', 30, [item('americano', 0, 1)], true),
  ].map((r, i) => ({ ...r, number: i + 1, ...(o.oldDb ? {} : { kiosk_no: i + 1 }) }))
  // the days before: some 8 to 16 orders each, more in the morning, after lunch and on days off; the same ones at every start
  let seed = 7
  const any = <T,>(list: T[]): T => list[(seed = (seed * 16807) % 2147483647) % list.length]
  for (let ago = 1; ago <= (o.past ?? 0); ago++) {
    const biz_day = addDays(day, -ago), off = [0, 6].includes(new Date(biz_day).getUTCDay())
    const times = Array.from({ length: any([8, 9, 11, 12]) + (off ? 4 : 0) }, () => any([8, 8, 9, 9, 9, 10, 11, 12, 13, 13, 14, 15, 16, 17, 17, 18, 18, 19, 20, 21]) * 60 + any([2, 9, 17, 24, 31, 38, 46, 55]))
    orders.push(...times.sort((a, b) => a - b).map((min, i) => {
      const items = Array.from({ length: any([1, 1, 1, 2, 2, 3]) }, () => any(['cappuccino', 'cappuccino', 'latte', 'latte', 'americano', 'raf', 'flatwhite', 'iced-latte', 'tea-tashkent', 'berry-target', 'shake-choc']))
        .filter((pid, k, all) => all.indexOf(pid) === k)
        .map((pid) => item(pid, any([0, 0, 1]) % menu.products.find((p) => p.id === pid)!.product_sizes.length, any([1, 1, 1, 2]), pid === 'raf' ? 15 : pid === 'iced-latte' && min >= 1200 ? 20 : 0,
          ['cappuccino', 'latte', 'flatwhite'].includes(pid) ? any([[], [], [], ['m-oat'], ['m-coco'], ['s-vanilla'], ['s-caramel']]) : []))
      const sold = new Date(Date.parse(`${biz_day}T00:00:00+05:00`) + min * 60_000).toISOString(), no = i + 1, cancelled = any([...Array(39).fill(false), true])
      return { ...order(`00000000-0000-4000-9000-${String(ago * 100 + no).padStart(12, '0')}`, 0, items), biz_day, number: no, created_at: sold,
        name: any(['Айгерим', 'Данияр', 'Сауле', 'Тимур', 'Оля', 'Ерлан', 'Мадина', 'Арман', 'Жанар', 'Нурлан', 'Катя', null, null]), here: any([true, true, false]),
        ...(cancelled ? { status: 'cancelled', cancel_reason: 'no_show' } : {}), ...(o.oldDb ? {} : { kiosk_no: no, accepted_at: sold }) }
    }))
  }
  const kioskEvents: Row[] = o.oldDb ? [] : o.live ? [
    // as orderFlow.ts notAccepted() words it
    { id: 1, at: iso(lost.ago - 1), kiosk_user: null, kind: 'not_accepted', order_id: lost.id, detail: { reason: 'timeout', shown_s: 60, no: lost.no,
      total: lost.items.reduce((n, x) => n + x.unit_price * x.qty, 0), cups: lost.items.reduce((n, x) => n + x.qty, 0),
      items: lost.items.map((x) => ({ id: x.product_id, ml: x.size_ml, qty: x.qty })) } },
    // accepted later from the barista's window: in neither number of those lost
    { id: 2, at: iso(20), kiosk_user: null, kind: 'not_accepted', order_id: dayId(6), detail: { reason: 'timeout', total: 4330, cups: 3 } },
    { id: 3, at: iso(3 * 1440), kiosk_user: null, kind: 'client_error', order_id: null, detail: { message: 'Load failed' } },
  ] : [
    { id: 1, at: iso(45), kiosk_user: null, kind: 'not_accepted', order_id: '00000000-0000-4000-8000-0000000000aa', detail: { reason: 'timeout', total: 2780 } },
    // accepted later from «Последние заказы»: the report leaves it out
    { id: 2, at: iso(31), kiosk_user: null, kind: 'not_accepted', order_id: '00000000-0000-4000-8000-000000000003', detail: { reason: 'idle' } },
    // refused by the server (22023): the only copy of the order is here, so the report counts it as not saved
    { id: 3, at: iso(20), kiosk_user: null, kind: 'send_failed', order_id: '00000000-0000-4000-8000-0000000000bb',
      detail: { reason: '22023 invalid_input: name', order: { p_id: '00000000-0000-4000-8000-0000000000bb', p_lines: [{ product_id: 'latte',
        size_id: size('latte').id, modifier_ids: [], qty: 1 }], p_name: null, p_here: true, p_comment: null,
        p_expected_total: size('latte').price, p_kiosk_no: 4 } } },
    // its fifth refusal, then stored after all: not counted
    { id: 4, at: iso(35), kiosk_user: null, kind: 'send_failed', order_id: '00000000-0000-4000-8000-000000000003', detail: { reason: '42501 forbidden' } },
  ]
  if (o.live && !o.oldDb) {
    // how long each ticket waited for the barista, and every other day a guest who chose two cups and walked away
    const took = [14, 32, 21, 45, 18, 27, 24, 36, 12, 52, 30, 78, 23, 19, 110]
    const note = (at: unknown, kind: string, order_id: unknown, detail: Row) => kioskEvents.push({ id: kioskEvents.length + 1, at, kiosk_user: null, kind, order_id, detail })
    orders.forEach((r, i) => note(r.accepted_at, 'accepted', r.id, { shown_s: took[i % took.length] }))
    for (let ago = 0; ago <= (o.past ?? 0); ago += 2) note(iso(ago * 1440 + 35), 'left', null, { cups: 2, total: 2580 })
  }

  // Everything a call may change: copied before each call and put back when it is refused.
  let st = {
    menu, orders, kioskEvents,
    discounts: menu.discounts ?? [] as DiscountRow[],
    adminEvents: [] as Row[],
    devices: (o.live ? [{ id: 'kiosk-1', kind: 'kiosk', last_seen: iso(2), app_version: PREVIEW, pending: 0, pending_since: null, last_error: null }] : []) as Row[],
    pin: { pin: DEV_PIN, local: DEV_PIN_LOCAL } as { pin: string; local: typeof DEV_PIN_LOCAL } | null,
    attempts: null as { fails: number; last: number } | null,   // the one kiosk user's wrong PINs
    healthcheck: null as string | null,   // public.healthcheck: the watchdog's ping URL
    orderEvents: [] as Row[],             // public.order_events: what a restore puts back
  }
  const files = new Map<string, { url: string; at: string }>()   // Storage: bucket/path → its object URL and when it came

  const log = (kind: string, ref: string, before: unknown, after: unknown, when = at()) =>
    st.adminEvents.push({ id: st.adminEvents.length + 1, at: when, actor: null, kind, ref, before: before ?? null, after: after ?? null })
  const latte = size('latte')
  log('price', `size:${latte.id}`, latte.price - 60, latte.price, iso(240))
  log('available', 'product:red-arrow', null, true, iso(200))
  log('pause', 'kiosk_paused', null, true, iso(180))
  log('pause', 'kiosk_paused', null, false, iso(175))
  const event = (kind: string, order_id: unknown, detail: unknown) =>
    st.kioskEvents.push({ id: Math.max(0, ...st.kioskEvents.map((e) => e.id as number)) + 1, at: at(), kiosk_user: null, kind, order_id, detail })

  const tables: Record<string, () => Row[] | Err> = {
    categories: () => st.menu.categories,
    products: () => st.menu.products,
    modifier_groups: () => st.menu.groups,
    modifiers: () => st.menu.modifiers,
    settings: () => st.menu.settings,
    product_discounts: () => (o.oldDb ? err('PGRST205', "Could not find the table 'public.product_discounts' in the schema cache") : st.discounts),
    orders: () => st.orders,
    kiosk_events: () => st.kioskEvents,
    admin_events: () => st.adminEvents,
    devices: () => (o.live ? st.devices.map((d) => (d.app_version === PREVIEW ? { ...d, last_seen: new Date(clock() - 90_000).toISOString(), app_version: build() } : d)) : st.devices),
  }

  // public.discount_rule: the clean rule, or invalid_input
  const cleanRuleOf = (v: unknown): Rule => {
    if (!isObj(v)) return bad('rule')
    const r = v as Row, days = r.days
    if (typeof r.on !== 'boolean') return bad('on')
    if (!int(r.pct, 1, 90)) return bad('pct')
    if (r.mode !== 'always' && r.mode !== 'schedule') return bad('mode')
    if (!Array.isArray(days) || !days.every((d) => int(d, 0, 6)) || new Set(days).size !== days.length) return bad('days')
    if (r.mode === 'schedule' && !days.length) return bad('days')
    if (!int(r.from, 0, 1439) || !int(r.to, 0, 1439)) return bad('time')
    const from = r.from as number, to = r.to as number
    if (r.mode === 'schedule' && (from === to || (from > to && to > 300))) return bad('time')
    return { on: r.on, pct: r.pct as number, mode: r.mode, days: [...days].sort((x, y) => x - y), from, to }
  }
  const ruleOf = (d: DiscountRow | undefined) => (d ? { on: d.enabled, pct: d.pct, mode: d.mode, days: d.days, from: d.from_min, to: d.to_min } : null)
  const bad = (what: string): never => { throw new Refused(err('22023', `invalid_input: ${what}`)) }
  const setting = (key: string) => st.menu.settings.find((s) => s.key === key)!
  const productOf = (id: unknown) => st.menu.products.find((p) => p.id === id)
  const sizesOf = (p: ProductRow) => [...p.product_sizes].sort((a, b) => a.sort - b.sort || a.id - b.id)
  const maxSort = (rows: { sort: number }[]) => (rows.length ? Math.max(...rows.map((r) => r.sort)) + 1 : 0)
  // public.product_json: the save_product input shape with the live sizes
  const productJson = (p: ProductRow) => ({
    id: p.id, category_id: p.category_id, name: p.name, description: p.description, badge: p.badge, ticket_name: p.ticket_name,
    photo: p.photo, archived: p.archived, available: p.available, sort: p.sort,
    sizes: sizesOf(p).filter((s) => !s.archived).map((s) => ({ id: s.id, ml: s.ml, price: s.price })),
    groups: p.product_modifier_groups.map((g) => g.group_id).sort(),
  })

  // public.write_override: the one writer of hours_override (set_override, and staff_set_override with via 'pin')
  function writeOverride(p: unknown, via: string | null) {
    let value: { kind: string; until: string | null } | null = null
    if (p != null) {
      const kind = isObj(p) && typeof p.kind === 'string' ? p.kind : null
      if (kind !== 'closed' && kind !== 'open_until') bad('override')
      const o = p as Row
      let until: number | null = null
      if ((jt(o.until) ?? 'null') !== 'null') {
        until = typeof o.until === 'string' ? isoTime(o.until) : null
        // «Работать дольше» is the next occurrence of a time, so a day at most even from a tampered client
        if (until === null || until > clock() + 8 * 86_400_000 || (kind === 'open_until' && until > clock() + 86_400_000)) bad('until')
      } else if (kind === 'open_until') bad('until')
      value = { kind: kind!, until: until === null ? null : new Date(until).toISOString() }
    }
    const row = setting('hours_override')
    const before = row.value
    row.value = value
    log('hours', 'override', before, via === null ? value : { ...(value ?? {}), via })
  }

  // public.staff_check: 'ok' | 'pin' | 'pin_locked'; a counted failure is kept (an answer, not a refusal)
  function staffCheck(pin: unknown): 'ok' | 'pin' | 'pin_locked' {
    const now = clock()
    const a = st.attempts ?? { fails: 0, last: now }
    // a minute without a wrong PIN ends a lock and forgets earlier failures
    const fails = a.last < now - 60_000 ? 0 : a.fails
    if (fails >= 5) return 'pin_locked'
    if (st.pin && typeof pin === 'string' && pin === st.pin.pin) {
      st.attempts = null
      return 'ok'
    }
    st.attempts = { fails: fails + 1, last: now }
    return fails + 1 >= 5 ? 'pin_locked' : 'pin'
  }

  // public.splash_own: the list as it is kept, null when it is not one. blob: the fake's own Storage
  function ownFilms(p: unknown, max: number): OwnFilm[] | null {
    const file = (v: unknown) => typeof v === 'string' && /^(https?:\/\/[^\s/]+\/storage\/v1\/object\/public\/splash\/[^\s/?#]+|blob:\S+#\S+)$/.test(v)
    if (!Array.isArray(p) || p.length > max || new Set(p.map((f) => f?.id)).size !== p.length) return null
    const good = p.every((f) => isObj(f) && typeof f.id === 'string' && /^own-[a-z0-9]{1,50}$/.test(f.id) && (f.kind === 'video' || f.kind === 'photo')
      && typeof f.name === 'string' && int([...btrim(f.name)].length, 1, 40) && file(f.src) && file(f.pic) && int(f.secs, 1, 999)
      && (f.at === null || Array.isArray(f.at) && f.at.length === 2 && f.at.every((x) => int(x, 0, 100))))
    return good ? p.map(({ id, kind, name, src, pic, secs, at }: OwnFilm) => ({ id, kind, name: btrim(name), src, pic, secs, at })) : null
  }

  function setAvailable(a: Row, via: 'pin' | null) {
    if (typeof a.p_available !== 'boolean') bad('available')
    const list = a.p_kind === 'product' ? st.menu.products : a.p_kind === 'modifier' ? st.menu.modifiers : bad('kind')
    const x = (list as { id: string; available: boolean }[]).find((y) => y.id === a.p_id) ?? bad('id')
    x.available = a.p_available as boolean
    log('available', `${a.p_kind}:${a.p_id}`, null, via ? { available: a.p_available, via } : a.p_available)
  }

  // public.write_cancel: cancel (with a reason) or put back an order; through the PIN only an order of today's business day
  function writeCancel(a: Row, via: 'admin' | 'pin') {
    if (typeof a.p_cancel !== 'boolean') bad('cancel')
    if (a.p_cancel && !['no_show', 'out_of_stock', 'mistake'].includes(a.p_reason as string)) bad('reason')
    const x = st.orders.find((y) => y.id === a.p_id) ?? bad('order')
    if (via === 'pin' && x.biz_day !== bizDay(clock())) bad('day')
    if (a.p_cancel === (x.status === 'cancelled')) return   // a repeat changes and logs nothing
    const back = [...st.orderEvents].reverse().find((e) => e.order_id === x.id && e.to_status === 'cancelled')
    const to = a.p_cancel ? 'cancelled' : (back?.from_status ?? 'unpaid')
    st.orderEvents.push({ order_id: x.id, from_status: x.status, to_status: to, note: via })
    Object.assign(x, { status: to, status_at: at(), cancel_reason: a.p_cancel ? a.p_reason : null })
    log('order', `order:${x.id}`, null, { cancelled: a.p_cancel, ...(a.p_cancel ? { reason: a.p_reason } : {}), no: x.kiosk_no ?? x.number,
      ...(via === 'pin' ? { via } : {}) })
  }

  const calls: Record<string, (a: Row) => unknown> = {
    set_price(a) {
      if (!int(a.p_price, 0, 100000)) bad('price')
      const price = a.p_price as number
      let before: number | undefined
      if (a.p_kind === 'size') {
        const s = st.menu.products.flatMap((p) => p.product_sizes).find((x) => String(x.id) === a.p_id)
        if (s) { before = s.price; s.price = price }
      } else if (a.p_kind === 'modifier') {
        const m = st.menu.modifiers.find((x) => x.id === a.p_id)
        if (m) { before = m.price; m.price = price }
      } else bad('kind')
      if (before === undefined) bad('id')
      log('price', `${a.p_kind}:${a.p_id}`, before, price)
    },
    set_available: (a) => setAvailable(a, null),
    // an old cached admin's «Пауза»: only its own row (hours_override took its place)
    set_paused(a) {
      if (typeof a.p_paused !== 'boolean') bad('paused')
      setting('kiosk_paused').value = a.p_paused
      log('pause', 'kiosk_paused', null, a.p_paused)
    },
    set_discount(a) {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.set_discount'))
      const ids = a.p_product_ids
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || new Set(ids).size !== ids.length
          || !ids.every((id) => productOf(id))) bad('product_ids')
      const next = a.p_rule == null ? null : cleanRuleOf(a.p_rule)
      for (const id of ids as string[]) {
        const before = ruleOf(st.discounts.find((d) => d.product_id === id))
        st.discounts = st.discounts.filter((d) => d.product_id !== id)
        if (next) st.discounts.push({ product_id: id, ...ruleToRow(next) })
        log('discount', `product:${id}`, before, next)
      }
    },
    // ---- 20261226000200_shop_discount.sql ----
    set_shop_discount({ p_rule }) {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.set_shop_discount'))
      const next = p_rule == null ? null : cleanRuleOf(p_rule), row = setting('shop_discount'), before = row.value
      if (JSON.stringify(before) === JSON.stringify(next)) return
      row.value = next
      log('discount', 'shop', before, next)
    },

    // ---- 20261209000000_menu_editor.sql ----
    save_product({ p }) {
      if (!isObj(p)) bad('product')
      const x = p as Row
      const isNew = jt(x.id) === undefined || jt(x.id) === 'null'
      const old = isNew ? undefined : productOf(typeof x.id === 'string' ? x.id : undefined) ?? bad('id')
      const cat = typeof x.category_id === 'string' && st.menu.categories.some((c) => c.id === x.category_id) ? x.category_id : bad('category')
      const name = menuText(x.name, 40) ?? bad('name')
      const desc = menuText(x.description, 200) ?? bad('description')
      const badge = x.badge == null ? null : x.badge === 'hit' || x.badge === 'season' ? x.badge : bad('badge')
      if ('ticket_name' in x && x.ticket_name !== null && typeof x.ticket_name !== 'string') bad('ticket_name')
      const typed = btrim(typeof x.ticket_name === 'string' ? x.ticket_name : '')
      if (chars(typed) > 60) bad('ticket_name')
      const ticket = typed || (PREFIX[cat] ?? '') + name.ru
      let photo = old?.photo ?? null
      if ('photo' in x) {
        // a bundled photo's name, a public menu-photos URL, or (the fake's own Storage) an object URL
        const v = x.photo
        if (v !== null && (typeof v !== 'string' || chars(v) > 500
            || !(/^[a-z0-9][a-z0-9-]*$/.test(v) || /^https?:\/\/[^\s/]+\/storage\/v1\/object\/public\/menu-photos\/[^\s/?#]+$/.test(v)
                 || /^blob:\S+$/.test(v)))) bad('photo')
        photo = v as string | null
      }
      const sizes = Array.isArray(x.sizes) ? x.sizes as unknown[] : []
      if (sizes.length < 1 || sizes.length > 3) bad('sizes')
      const kept: number[] = []
      for (const s of sizes) {
        if (!isObj(s) || (jt(s.ml) !== undefined && s.ml !== null && !int(s.ml, 1, 2000))) bad('sizes')
        const z = s as Row
        if (!int(z.price, 1, 100000)) bad('price')
        if (jt(z.id) !== undefined && z.id !== null) {
          // only this drink's own sizes, each once
          if (isNew || !int(z.id, 0, Number.MAX_SAFE_INTEGER) || kept.includes(z.id as number)
              || !old!.product_sizes.some((y) => y.id === z.id)) bad('sizes')
          kept.push(z.id as number)
        }
      }
      if (!Array.isArray(x.groups) || !x.groups.every((g) => typeof g === 'string')) bad('groups')
      const groups = [...new Set(x.groups as string[])]
      if (!groups.every((g) => st.menu.groups.some((y) => y.id === g))) bad('groups')

      const inCat = () => st.menu.products.filter((y) => y.category_id === cat)
      let row: ProductRow
      let before: unknown = null
      if (!old) {
        let id: string
        do id = `p-${hex8()}`; while (productOf(id))
        const first = [...inCat()].sort((a, b) => a.sort - b.sort || (a.id < b.id ? -1 : 1))[0]
        row = { id, category_id: cat, name, description: desc, photo, badge, art: first ? first.art : { v: 'cup' }, sort: maxSort(inCat()),
          ticket_name: ticket, available: true, archived: false, product_sizes: [], product_modifier_groups: [] }
        st.menu.products.push(row)
      } else {
        row = old
        before = productJson(old)
        // a drink moved to another category goes to its end
        const sort = cat === old.category_id ? old.sort : maxSort(inCat())
        Object.assign(row, { category_id: cat, name, description: desc, photo, badge, ticket_name: ticket, sort })
      }
      // sizes: never deleted; listed ones take 0..2, the rest are archived at 100+ in their old order
      sizesOf(row).forEach((s, n) => { s.sort = -(n + 1); s.archived = s.archived || !kept.includes(s.id) })
      let next = Math.max(0, ...st.menu.products.flatMap((y) => y.product_sizes.map((s) => s.id))) + 1
      sizes.forEach((s, i) => {
        const z = s as Row
        const ml = typeof z.ml === 'number' ? z.ml : null
        const own = row.product_sizes.find((y) => y.id === z.id)
        if (own) Object.assign(own, { ml, price: z.price, sort: i, archived: false })
        else row.product_sizes.push({ id: next++, ml, price: z.price as number, sort: i, archived: false })
      })
      for (const s of row.product_sizes) if (s.sort < 0) s.sort = 99 - s.sort
      row.product_modifier_groups = groups.map((g) => ({ group_id: g }))
      log('product', `product:${row.id}`, before, productJson(row))
      return row.id
    },
    set_archived(a) {
      if (typeof a.p_archived !== 'boolean') bad('archived')
      const list: { id: string; archived: boolean }[] = a.p_kind === 'product' ? st.menu.products : a.p_kind === 'modifier' ? st.menu.modifiers : bad('kind')
      const x = list.find((y) => y.id === a.p_id) ?? bad('id')
      const before = x.archived
      x.archived = a.p_archived as boolean
      log(a.p_kind as string, `${a.p_kind}:${a.p_id}`, before, a.p_archived)
    },
    move_product(a) {
      if (a.p_dir !== -1 && a.p_dir !== 1) bad('dir')
      const self = productOf(a.p_id) ?? bad('id')
      const up = a.p_dir === -1
      const other = st.menu.products
        .filter((y) => y.category_id === self.category_id && !y.archived && y.id !== self.id && (up ? y.sort < self.sort : y.sort > self.sort))
        .sort((p, q) => (up ? q.sort - p.sort : p.sort - q.sort))[0]
      if (!other) return
      const s = self.sort
      self.sort = other.sort
      other.sort = s
      log('product', `product:${self.id}`, { sort: s }, { sort: self.sort, swapped: other.id })
    },
    save_modifier({ m }) {
      if (!isObj(m)) bad('modifier')
      const x = m as Row
      let old: ModRow | undefined
      if (jt(x.id) !== undefined && x.id !== null) old = st.menu.modifiers.find((y) => typeof x.id === 'string' && y.id === x.id) ?? bad('id')
      const group = typeof x.group_id === 'string' && st.menu.groups.some((g) => g.id === x.group_id) ? x.group_id : bad('group')
      const name = menuText(x.name, 30) ?? bad('name')
      if (!int(x.price, 1, 100000)) bad('price')
      const price = x.price as number
      const shape = (r: ModRow) => ({ id: r.id, group_id: r.group_id, name: r.name, price: r.price })
      const before = old ? shape(old) : null
      let row: ModRow
      if (!old) {
        let id: string
        do id = `m-${hex8()}`; while (st.menu.modifiers.some((y) => y.id === id))
        row = { id, group_id: group, name, price, available: true, archived: false, sort: maxSort(st.menu.modifiers) }
        st.menu.modifiers.push(row)
      } else {
        row = old
        Object.assign(row, { group_id: group, name, price })
      }
      log('modifier', `modifier:${row.id}`, before, shape(row))
      return row.id
    },
    // ---- 20261225130000_splash.sql, 20261226000000_splash_own.sql ----
    set_splash({ p_splash: p }) {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.set_splash'))
      let after: Omit<Splash, 'own'> & { own?: OwnFilm[] } | null = null
      if (p != null) {
        if (!isObj(p)) bad('splash')
        const x = p as Row
        const list = (v: unknown, max: number, what: string): string[] =>
          Array.isArray(v) && v.length <= max && v.every((i) => typeof i === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(i)) && new Set(v).size === v.length ? v : bad(what)
        const drinks = list(x.drinks, 40, 'drinks')
        if (!drinks.every((id) => productOf(id))) bad('drinks')
        const films = list(x.films, 100, 'films'), off = list(x.off, 100, 'films')
        if (!off.every((id) => films.includes(id))) bad('films')
        if (!int(x.every, 1, EVERY_MAX)) bad('every')
        const own = x.own === undefined ? [] : ownFilms(x.own, setting('splash_own').value as number)
        if (!own || !own.every((f) => films.includes(f.id)) || films.filter((id) => id.startsWith('own-')).length !== own.length) return bad('own')
        after = { drinks, films, off, every: x.every as number, ...(own.length ? { own } : {}) }
      }
      const row = setting('splash'), before = row.value
      if (JSON.stringify(before) === JSON.stringify(after)) return
      row.value = after
      log('splash', 'splash', before, after)
    },
    // ---- 20261229000000_themes.sql ----
    set_theme({ p_theme: id, p_rule: p }) {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.set_theme'))
      if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,29}$/.test(id)) return bad('theme')
      let after: Row | null = null
      if (p != null) {
        if (!isObj(p) || typeof (p as Row).on !== 'boolean') return bad('rule')
        const { on, from, to } = p as Row
        if (!isDay(from) || !isDay(to)) return bad('days')
        after = { on, from, to }
      }
      const row = setting('themes'), { [id]: before = null, ...rest } = (row.value ?? {}) as Row
      if (JSON.stringify(before) === JSON.stringify(after)) return
      const all: Row = after ? { ...(row.value as Row | null), [id]: after } : rest
      row.value = Object.keys(all).length ? all : null
      log('theme', `theme:${id}`, before, after)
    },
    set_group_max(a) {
      if (!int(a.p_max, 1, 5)) bad('max')
      const g = st.menu.groups.find((y) => y.id === a.p_group) ?? bad('group')
      const before = g.max_select
      g.max_select = a.p_max as number
      log('group', `group:${a.p_group}`, before, a.p_max)
    },
    log_kiosk_event(a) {
      if (!['send_failed', 'offline_screen', 'price_changed', 'unavailable', 'not_accepted', 'client_error', ...(o.oldDb ? [] : ['accepted', 'left'])].includes(a.p_kind as string)) bad('kind')
      // shortcut: JSON.stringify has no spaces after ':' and ',' like jsonb's text; a few bytes either way at the limit
      if (new TextEncoder().encode(JSON.stringify(a.p_detail ?? null)).length > 2000) bad('detail')
      event(a.p_kind as string, a.p_order ?? null, a.p_detail ?? null)
    },
    // Stores every accepted order: stop-listed, archived, or over a group's max only leave an 'unavailable' note.
    // shortcut: no rate limit (max_orders_per_min).
    place_order(a) {
      if (typeof a.p_id !== 'string') bad('id')
      // an old database has no such argument: PostgREST finds no function to call
      if ('p_accepted_at' in a && o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.place_order(p_accepted_at, ...)'))
      // idempotency first: a retry of an accepted order gets the same answer
      const found = st.orders.find((y) => y.id === a.p_id)
      if (found) return { status: 'ok', id: found.id, number: found.number, total: found.total, biz_day: found.biz_day }
      if (typeof a.p_here !== 'boolean') bad('here')
      if (typeof a.p_name === 'string' && chars(a.p_name) > 24) bad('name')
      if (typeof a.p_comment === 'string' && chars(a.p_comment) > 80) bad('comment')
      const lines = Array.isArray(a.p_lines) ? a.p_lines as Row[] : []
      if (lines.length < 1 || lines.length > 30) bad('lines')
      const now = clock()
      // timestamptz: text Postgres cannot read is refused before the call (22007); null or absent is none
      const given = a.p_accepted_at ?? null
      const atMs = given === null ? null : typeof given === 'string' ? isoTime(given) : null
      if (given !== null && atMs === null) throw new Refused(err('22007', 'invalid input syntax for type timestamp with time zone'))
      const accepted = acceptanceTime(atMs, now)
      let total = 0, priced = false
      const prices: { index: number; unit_price: number }[] = []
      const items: Row[] = []
      const offProducts = new Set<string>(), offMods = new Set<string>()
      lines.forEach((l, i) => {
        const p = productOf(l?.product_id) ?? bad(`product at lines[${i}]`)
        const s = p.product_sizes.find((y) => int(l.size_id, 0, Number.MAX_SAFE_INTEGER) && y.id === l.size_id) ?? bad(`size at lines[${i}]`)
        if (!int(l.qty, 1, 20)) bad(`qty at lines[${i}]`)
        if (!Array.isArray(l.modifier_ids)) bad(`modifier at lines[${i}]`)
        const ids = l.modifier_ids as unknown[]
        const mods = st.menu.modifiers.filter((m) => ids.includes(m.id)).sort((x, y) => x.sort - y.sort)
        // equal only if every element is a distinct known modifier
        if (mods.length !== ids.length) bad(`modifier at lines[${i}]`)
        for (const m of mods) {
          const max = st.menu.groups.find((g) => g.id === m.group_id)!.max_select
          if (!m.available || m.archived || !p.product_modifier_groups.some((g) => g.group_id === m.group_id)
              || mods.filter((y) => y.group_id === m.group_id).length > max) offMods.add(m.id)
        }
        if (!p.available || p.archived || s.archived) offProducts.add(p.id)
        let pct = 0
        if ('priced_at' in l) {
          priced = true
          const t = Date.parse(String(l.priced_at))
          const when = Math.min(Math.max(Number.isFinite(t) ? t : now, now - 86_400_000), now + 300_000)
          const d = st.discounts.find((y) => y.product_id === p.id)
          pct = Math.max(pctOf(d && ruleFromRow(d), when), pctOf(setting('shop_discount')?.value as Rule | null, when))
        }
        const modsPrice = mods.reduce((sum, m) => sum + m.price, 0)
        const unit = discounted(s.price, pct) + modsPrice
        total += unit * (l.qty as number)
        prices.push({ index: i, unit_price: unit })
        items.push({ product_id: p.id, size_id: s.id, qty: l.qty, unit_price: unit, title: p.ticket_name, size_ml: s.ml,
          mods: mods.map((m) => ({ id: m.id, name_ru: m.name.ru, price: m.price })), base_price: s.price, discount_pct: pct })
      })
      const expected = a.p_expected_total
      let mismatch = false
      if (total !== expected) {
        if (priced && int(expected, 0, 100_000_000)) mismatch = true
        else return { status: 'price_changed', total, lines: prices }
      }
      const stored = mismatch ? expected as number : total
      const biz = bizDay(accepted)
      const number = Math.max(0, ...st.orders.filter((y) => y.biz_day === biz).map((y) => y.number as number)) + 1
      st.orders.push({ id: a.p_id, biz_day: biz, number, status: 'unpaid', here: a.p_here, name: a.p_name ?? null, comment: a.p_comment ?? null,
        created_at: at(), total: stored, kiosk_user: null, price_mismatch: mismatch, order_items: items,
        kiosk_no: int(a.p_kiosk_no, 1, 9999) ? a.p_kiosk_no : null, accepted_at: new Date(accepted).toISOString() })
      if (mismatch) event('price_changed', a.p_id, { server: total, kiosk: expected, kept: true })
      if (offProducts.size || offMods.size) {
        event('unavailable', a.p_id, { product_ids: [...offProducts].sort(), modifier_ids: [...offMods].sort(), kept: true })
      }
      return { status: 'ok', id: a.p_id, number, total: stored, biz_day: biz, ...(mismatch ? { mismatch: true } : {}) }
    },

    // ---- 20261209000100_hours_ops.sql ----
    set_hours({ p_hours: h }) {
      if (!validateHours(h).ok) bad('hours')
      // a closed or 24h day keeps its whole-minute from/to, so the form can bring the times back
      const keep = (v: unknown) => (int(v, 0, 1440) ? v : 0)
      const row = setting('hours')
      // 20261209000400_pilot.sql: closed dates before yesterday's business day drop off; without the key (an old cached
      // admin) the stored ones stay; an empty list is not stored
      const before = row.value as Row | null
      const given = 'closed' in (h as Row) ? (h as Row).closed : validateHours(before).ok ? before?.closed : undefined
      const today = new Date(clock()).toISOString().slice(0, 10)   // the business day: its 05:00 Almaty is 00:00 UTC
      const closed = keptClosed((given ?? []) as string[], today)
      const after = { days: ((h as Row).days as Row[]).map((d) => ({ mode: d.mode, from: keep(d.from), to: keep(d.to) })),
        ...(closed.length ? { closed } : {}) }
      log('hours', 'hours', row.value, after)
      row.value = after
    },
    set_override: (a) => writeOverride(a.p_override, null),
    set_staff_pin({ p_pin, p_local: l }) {
      if (typeof p_pin !== 'string' || !/^\d{4,6}$/.test(p_pin)) bad('pin')
      const x = (isObj(l) ? l : {}) as Row
      if (!isObj(l) || typeof x.salt !== 'string' || !BASE64.test(x.salt) || typeof x.hash !== 'string' || !BASE64.test(x.hash)
          || !int(x.iterations, 100000, 10000000)) bad('local')
      st.pin = { pin: p_pin as string, local: { salt: x.salt as string, iterations: x.iterations as number, hash: x.hash as string } }
      st.attempts = null   // a new PIN starts with a clean slate
      log('pin', 'pin', null, null)   // never the PIN, nor its hashes
    },
    staff_pin_local: () => st.pin?.local ?? null,
    // 20261209000400_pilot.sql: hours_valid knows closed dates (the admin asks before it shows them)
    hours_valid: ({ p }) => validateHours(p).ok,
    staff_set_available(a) {
      const status = staffCheck(a.p_pin)
      if (status === 'ok') setAvailable(a, 'pin')
      return { status }
    },
    staff_set_override(a) {
      const status = staffCheck(a.p_pin)
      if (status === 'ok') writeOverride(a.p_override, 'pin')
      return { status }
    },
    heartbeat(a) {
      if (typeof a.p_device !== 'string' || chars(a.p_device) < 1 || chars(a.p_device) > 40
          || (typeof a.p_version === 'string' && chars(a.p_version) > 40)) bad('device')
      if (a.p_pending != null && !int(a.p_pending, 0, 100000)) bad('pending')
      const now = clock()
      let error: number | null = null
      if (a.p_error != null) {
        const t = Date.parse(String(a.p_error))
        if (!Number.isFinite(t)) throw new Refused(err('22007', `invalid input syntax for type timestamp with time zone: "${a.p_error}"`))
        error = Math.min(t, now)   // a device clock ahead of the server must not leave an error «from the future»
      }
      const pending = (a.p_pending ?? null) as number | null
      const d = st.devices.find((y) => y.id === a.p_device)
      const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString())
      if (!d) {
        st.devices.push({ id: a.p_device, kind: 'kiosk', last_seen: iso(now), app_version: a.p_version ?? null, pending,
          pending_since: pending !== null && pending > 0 ? iso(now) : null, last_error: iso(error) })
        return
      }
      const lastError = [error, d.last_error === null ? null : Date.parse(d.last_error as string)].filter((t) => t !== null) as number[]
      Object.assign(d, {
        last_seen: iso(now), app_version: a.p_version ?? null,
        pending: pending ?? d.pending,
        pending_since: pending === null ? d.pending_since : pending === 0 ? null : !d.pending ? iso(now) : d.pending_since ?? iso(now),
        last_error: lastError.length ? iso(Math.max(...lastError)) : null,
      })
    },
    set_telegram_chat({ p_chat }) {
      const chat = typeof p_chat === 'string' ? btrim(p_chat) || null : null
      if (chat !== null && !/^-?\d{5,20}$/.test(chat)) bad('chat')
      const row = setting('telegram_chat_id')
      log('telegram', 'telegram_chat_id', row.value, chat)
      row.value = chat
    },
    tg_test: () => ({ token: !!o.tgToken, chat: typeof setting('telegram_chat_id').value === 'string' }),
    // 20261209000400_pilot.sql: the outside watchdog's ping URL; the journal says only whether one is set
    healthcheck_url() {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.healthcheck_url'))
      return st.healthcheck
    },
    set_healthcheck_url({ p_url }) {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.set_healthcheck_url'))
      const url = typeof p_url === 'string' ? btrim(p_url) || null : null
      if (url !== null && !healthcheckUrlOk(url)) bad('url')
      if (url === st.healthcheck) return
      log('healthcheck', 'healthcheck_url', st.healthcheck !== null, url !== null)
      st.healthcheck = url
    },
    // ---- 20261210000100_cancel_order.sql ----
    cancel_order: (a) => writeCancel(a, 'admin'),
    staff_cancel_order(a) {
      const status = staffCheck(a.p_pin)
      if (status === 'ok') writeCancel(a, 'pin')
      return { status }
    },
    // ---- 20261226000100_waiting.sql ----
    cancelled_orders() {
      if (o.oldDb) throw new Refused(err('PGRST202', 'Could not find the function public.cancelled_orders'))
      return st.orders.filter((y) => (y.biz_day as string) >= addDays(bizDay(clock()), -1)
        && (y.status === 'cancelled' || st.orderEvents.some((e) => e.order_id === y.id && e.to_status === 'cancelled')))
        .map((y) => ({ id: y.id, cancelled: y.status === 'cancelled' }))
    },
  }

  const MB = 1024 * 1024
  const BUCKETS: Record<string, { max: number; types: string[] }> = {
    'menu-photos': { max: 2 * MB, types: ['image/webp', 'image/jpeg'] },
    ...(o.oldDb ? {} : { splash: { max: 50 * MB, types: ['video/mp4', 'video/quicktime', 'image/webp', 'image/jpeg'] } }),
  }
  const storage = (bucket: string) => {
    const fail = (message: string, statusCode: string) => ({ data: null, error: { name: 'StorageApiError', message, statusCode } })
    const wait = () => new Promise((res) => setTimeout(res, delay)), key = (path: string) => `${bucket}/${path}`
    return {
      // the type of a Blob is its own: the client leaves contentType out then
      async upload(path: string, body: Blob, opts: { upsert?: boolean } = {}) {
        await wait()
        const has = BUCKETS[bucket]
        if (!has) return fail('Bucket not found', '404')
        if (body.size > has.max) return fail('The object exceeded the maximum allowed size', '413')
        if (!has.types.includes(body.type)) return fail(`mime type ${body.type} is not supported`, '415')
        if (files.has(key(path)) && !opts.upsert) return fail('The resource already exists', '409')
        files.set(key(path), { url: URL.createObjectURL(body), at: at() })
        return { data: { id: path, path, fullPath: key(path) }, error: null }
      },
      async copy(from: string, to: string) {
        await wait()
        const file = files.get(key(from))
        if (!file) return fail('Object not found', '404')
        if (files.has(key(to))) return fail('The resource already exists', '409')
        files.set(key(to), { ...file, at: at() })
        return { data: { path: to }, error: null }
      },
      async download(path: string) {
        const file = files.get(key(path))
        return file ? { data: await (await fetch(file.url)).blob(), error: null } : fail('Object not found', '404')
      },
      async list() {
        await wait()
        return { data: [...files].filter(([k]) => k.startsWith(key(''))).map(([k, f]) => ({ name: k.slice(key('').length), created_at: f.at })), error: null }
      },
      async remove(paths: string[]) {
        await wait()
        return { data: paths.filter((x) => files.delete(key(x))).map((name) => ({ name })), error: null }
      },
      // the name goes along after «#», which a blob URL ignores: how a cut-out drink stands is in it (next/own.ts)
      getPublicUrl: (path: string) => ({ data: { publicUrl: `${files.get(key(path))?.url ?? `blob:${bucket}/`}#${path}` } }),
    }
  }

  const fake = {
    from: (t: string) => new Query(tables[t] ?? (() => err('PGRST205', `Could not find the table 'public.${t}'`)), delay),
    rpc: (fn: string, args: Row = {}) => new Promise<Result>((res) => setTimeout(() => {
      const call = calls[fn]
      if (!call) return res({ data: null, error: err('PGRST202', `Could not find the function public.${fn}`) })
      const saved = clone(st)
      try {
        const data = call(clone(args))
        o.onChange?.()
        res({ data: data === undefined ? null : clone(data), error: null })
      } catch (e) {
        if (!(e instanceof Refused)) throw e
        st = saved
        res({ data: null, error: e.err })
      }
    }, delay)),
    storage: { from: storage },
    rows: (): MenuRows => clone({
      ...st.menu,
      settings: st.menu.settings.filter((s) => ['kiosk_paused', 'hours', 'hours_override', 'splash', 'splash_own', 'shop_discount', 'themes'].includes(s.key)),
      discounts: o.oldDb ? null : st.discounts,
    }),
  }
  return fake as unknown as FakeDb
}

// ---- the one fake the dev routes share (a hash change keeps it; a reload starts over) ----

let shared: FakeDb | undefined
/** The dev routes' fake. Its stop-list is mirrored into ak.dev.v1, so a reload of #/dev-kiosk keeps it. */
export function devDb(): FakeDb {
  shared ??= createFakeDb({
    off: readDev().off, past: 60, live: true,
    onChange: () => {
      const r = shared!.rows()
      writeDev({ ...readDev(), off: [...r.products.filter((p) => !p.available).map((p) => p.id), ...r.modifiers.filter((m) => !m.available).map((m) => m.id)] })
    },
  })
  return shared
}

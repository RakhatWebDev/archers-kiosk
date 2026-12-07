// fake-db-dev-only: an in-memory Supabase stand-in for the offline #/dev-admin and #/dev-kiosk (and the admin tests).
// It answers exactly the calls Admin.tsx and fetchMenuRows make: from(t).select(...) with eq / gte / lt / order /
// limit, thenable to {data, error}, and rpc() for set_price, set_available, set_paused and set_discount with the
// same 22023 checks as the SQL, each writing admin_events. DEV and tests only: no production code imports it.
import type { Db } from '../admin/ui'
import { SEED } from '../data'
import { bizDay, discounted, type DiscountRow } from '../discount'
import type { MenuRows } from '../menuRows'
import { readDev, sampleDiscounts, seedRows, writeDev } from './seedRows'

type Row = Record<string, unknown>
type Err = { code: string; message: string; details: string; hint: string }
type Result = { data: unknown; error: Err | null }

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
  private max?: number
  private rows: () => Row[] | Err
  private delay: number
  constructor(rows: () => Row[] | Err, delay: number) { this.rows = rows; this.delay = delay }
  select(_cols?: string) { return this }
  eq(c: string, v: unknown) { this.where.push((r) => r[c] === v); return this }
  gte(c: string, v: unknown) { this.where.push((r) => cmp(r[c], v) >= 0); return this }
  lt(c: string, v: unknown) { this.where.push((r) => cmp(r[c], v) < 0); return this }
  order(c: string, o: { ascending?: boolean } = {}) { this.sort = [c, o.ascending !== false]; return this }
  limit(n: number) { this.max = n; return this }
  private run(): Result {
    const all = this.rows()
    if (!Array.isArray(all)) return { data: null, error: all }
    let out = all.filter((r) => this.where.every((f) => f(r)))
    if (this.sort) {
      const [c, up] = this.sort
      out = [...out].sort((a, b) => cmp(a[c], b[c]) * (up ? 1 : -1))
    }
    if (this.max !== undefined) out = out.slice(0, this.max)
    return { data: clone(out), error: null }
  }
  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return new Promise<Result>((res) => setTimeout(() => res(this.run()), this.delay)).then(ok, no)
  }
}

export type FakeOptions = {
  /** An old database: no product_discounts table and no set_discount (the client must hide discounts). */
  oldDb?: boolean
  /** Stop-listed product or modifier ids at the start. */
  off?: string[]
  /** Answer delay in ms, so «saving» states can be seen. */
  delay?: number
  /** Called after every successful write. */
  onChange?: () => void
  /** The clock of the seeded orders and events. */
  now?: number
}

export type FakeDb = Db & {
  /** The menu rows as fetchMenuRows would return them, synchronously (the dev kiosk sets its menu from this). */
  rows(): MenuRows
}

/** A fresh fake: SEED, the sample discounts, a few orders, kiosk events and admin events of today's business day. */
export function createFakeDb(o: FakeOptions = {}): FakeDb {
  const delay = o.delay ?? 120
  const menu = seedRows({ discounts: o.oldDb ? null : sampleDiscounts(), off: o.off })
  let discounts: DiscountRow[] = menu.discounts ?? []
  const now = o.now ?? Date.now()
  const day = bizDay(now)
  const iso = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString()
  const size = (pid: string, i = 0) => menu.products.find((p) => p.id === pid)!.product_sizes[i]
  const title = (pid: string) => SEED.products.find((p) => p.id === pid)!.name.ru
  const item = (pid: string, i: number, qty: number, pct = 0) => {
    const s = size(pid, i)
    return { product_id: pid, size_id: s.id, qty, unit_price: discounted(s.price, pct), title: title(pid), size_ml: s.ml, mods: [],
      ...(o.oldDb ? {} : { base_price: s.price, discount_pct: pct }) }
  }
  const order = (id: string, minAgo: number, items: ReturnType<typeof item>[], mismatch = false) => ({
    id, biz_day: day, number: 0, status: 'unpaid', here: true, name: 'Гость', comment: null, created_at: iso(minAgo),
    total: items.reduce((s, x) => s + x.unit_price * x.qty, 0), ...(o.oldDb ? {} : { price_mismatch: mismatch }), order_items: items,
  })
  const orders: Row[] = [
    order('00000000-0000-4000-8000-000000000001', 90, [item('latte', 0, 2), item('espresso', 0, 1)]),
    order('00000000-0000-4000-8000-000000000002', 60, [item('raf', 1, 1, 15), item('iced-latte', 0, 2, 20)]),
    order('00000000-0000-4000-8000-000000000003', 30, [item('americano', 0, 1)], true),
  ].map((r, i) => ({ ...r, number: i + 1 }))
  let seq = 0
  const kioskEvents: Row[] = o.oldDb ? [] : [
    { id: ++seq, at: iso(45), kiosk_user: null, kind: 'not_accepted', order_id: '00000000-0000-4000-8000-0000000000aa', detail: { reason: 'timeout' } },
    // accepted later from «Последние заказы»: the report leaves it out
    { id: ++seq, at: iso(31), kiosk_user: null, kind: 'not_accepted', order_id: '00000000-0000-4000-8000-000000000003', detail: { reason: 'idle' } },
  ]
  const adminEvents: Row[] = []
  const log = (kind: string, ref: string, before: unknown, after: unknown, at = new Date().toISOString()) =>
    adminEvents.push({ id: adminEvents.length + 1, at, actor: null, kind, ref, before: before ?? null, after: after ?? null })
  const latte = size('latte')
  log('price', `size:${latte.id}`, latte.price - 60, latte.price, iso(240))
  log('available', 'product:red-arrow', null, true, iso(200))
  log('pause', 'kiosk_paused', null, true, iso(180))
  log('pause', 'kiosk_paused', null, false, iso(175))

  const tables: Record<string, () => Row[] | Err> = {
    categories: () => menu.categories,
    products: () => menu.products,
    modifier_groups: () => menu.groups,
    modifiers: () => menu.modifiers,
    settings: () => menu.settings,
    product_discounts: () => (o.oldDb ? err('PGRST205', "Could not find the table 'public.product_discounts' in the schema cache") : discounts),
    orders: () => orders,
    kiosk_events: () => kioskEvents,
    admin_events: () => adminEvents,
  }

  const ruleOf = (d: DiscountRow | undefined) => (d ? { on: d.enabled, pct: d.pct, mode: d.mode, days: d.days, from: d.from_min, to: d.to_min } : null)
  const bad = (what: string) => err('22023', `invalid_input: ${what}`)
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi

  const calls: Record<string, (a: Row) => Err | null> = {
    set_price(a) {
      if (!int(a.p_price, 0, 100000)) return bad('price')
      const price = a.p_price as number
      let before: number | undefined
      if (a.p_kind === 'size') {
        const s = menu.products.flatMap((p) => p.product_sizes).find((x) => String(x.id) === a.p_id)
        if (s) { before = s.price; s.price = price }
      } else if (a.p_kind === 'modifier') {
        const m = menu.modifiers.find((x) => x.id === a.p_id)
        if (m) { before = m.price; m.price = price }
      } else return bad('kind')
      if (before === undefined) return bad('id')
      log('price', `${a.p_kind}:${a.p_id}`, before, price)
      return null
    },
    set_available(a) {
      if (typeof a.p_available !== 'boolean') return bad('available')
      const list = a.p_kind === 'product' ? menu.products : a.p_kind === 'modifier' ? menu.modifiers : null
      if (!list) return bad('kind')
      const x = (list as { id: string; available: boolean }[]).find((y) => y.id === a.p_id)
      if (!x) return bad('id')
      x.available = a.p_available
      log('available', `${a.p_kind}:${a.p_id}`, null, a.p_available)
      return null
    },
    set_paused(a) {
      if (typeof a.p_paused !== 'boolean') return bad('paused')
      menu.settings = [{ key: 'kiosk_paused', value: a.p_paused }]
      log('pause', 'kiosk_paused', null, a.p_paused)
      return null
    },
    set_discount(a) {
      if (o.oldDb) return err('PGRST202', 'Could not find the function public.set_discount')
      const ids = a.p_product_ids
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || new Set(ids).size !== ids.length
          || !ids.every((id) => menu.products.some((p) => p.id === id))) return bad('product_ids')
      const r = a.p_rule as Row | null | undefined
      let next: Omit<DiscountRow, 'product_id'> | null = null
      if (r != null) {
        if (typeof r !== 'object' || Array.isArray(r)) return bad('rule')
        if (typeof r.on !== 'boolean') return bad('on')
        if (!int(r.pct, 1, 90)) return bad('pct')
        if (r.mode !== 'always' && r.mode !== 'schedule') return bad('mode')
        const days = r.days
        if (!Array.isArray(days) || !days.every((d) => int(d, 0, 6)) || new Set(days).size !== days.length) return bad('days')
        if (r.mode === 'schedule' && !days.length) return bad('days')
        if (!int(r.from, 0, 1439) || !int(r.to, 0, 1439)) return bad('time')
        const f = r.from as number, t = r.to as number
        if (r.mode === 'schedule' && (f === t || (f > t && t > 300))) return bad('time')
        next = { enabled: r.on, pct: r.pct as number, mode: r.mode, days: [...(days as number[])].sort((x, y) => x - y), from_min: f, to_min: t }
      }
      for (const id of ids as string[]) {
        const before = ruleOf(discounts.find((d) => d.product_id === id))
        discounts = discounts.filter((d) => d.product_id !== id)
        if (next) discounts.push({ product_id: id, ...next })
        log('discount', `product:${id}`, before, next && ruleOf({ product_id: id, ...next }))
      }
      return null
    },
  }

  const fake = {
    from: (t: string) => new Query(tables[t] ?? (() => err('PGRST205', `Could not find the table 'public.${t}'`)), delay),
    rpc: (fn: string, args: Row = {}) => new Promise<Result>((res) => setTimeout(() => {
      const call = calls[fn]
      const e = call ? call(clone(args)) : err('PGRST202', `Could not find the function public.${fn}`)
      if (!e) o.onChange?.()
      res({ data: null, error: e })
    }, delay)),
    rows: (): MenuRows => clone({ ...menu, discounts: o.oldDb ? null : discounts }),
  }
  return fake as unknown as FakeDb
}

// ---- the one fake the dev routes share (a hash change keeps it; a reload starts over) ----

let shared: FakeDb | undefined
/** The dev routes' fake. Its stop-list is mirrored into ak.dev.v1, so a reload of #/dev-kiosk keeps it. */
export function devDb(): FakeDb {
  shared ??= createFakeDb({
    off: readDev().off,
    onChange: () => {
      const r = shared!.rows()
      writeDev({ ...readDev(), off: [...r.products.filter((p) => !p.available).map((p) => p.id), ...r.modifiers.filter((m) => !m.available).map((m) => m.id)] })
    },
  })
  return shared
}

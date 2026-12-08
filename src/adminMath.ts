// Admin decisions, pure: price input checks, the business-day report, the journal's words and its «Вернуть», plain
// error texts. Admin.tsx and src/admin/* are the glue.
import { tenge, type L, type Menu } from './data'
import { describeRule, discounted, type Rule } from './discount'
import type { MenuRows } from './menuRows'

export { bizDay, DAY_CUTOFF_HOUR } from './discount'

/** Whole tenge 0–100000 (the set_price range) after dropping spaces and ₸; anything else is null. */
export function parsePrice(s: string): number | null {
  const t = s.replace(/[\s₸]/g, '')   // \s covers the no-break spaces tenge() prints
  return /^\d{1,6}$/.test(t) && +t <= 100_000 ? +t : null
}

/** More than 50% up or down: likely a typo (13900 for 1390), so the admin confirms it. Any change from 0 is big. */
export const bigChange = (before: number, after: number): boolean => after > before * 1.5 || after < before * 0.5

/** A price field's text: «1 290» (plain spaces; parsePrice takes them back out). */
export const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

// ---- add-on editor ----

export type ModDraft = { name: L; price: string }

/** The add-on form's own checks, the same limits save_modifier applies; {} = fine. Field → what to say there. */
export function modChecks(d: ModDraft): { name?: string; price?: string } {
  const out: { name?: string; price?: string } = {}
  const len = (s: string) => [...s.trim()].length
  if (!d.name.ru.trim()) out.name = 'Введите название по-русски'
  else if ((['ru', 'kk', 'en'] as const).some((k) => len(d.name[k] ?? '') > 30)) out.name = 'Не длиннее 30 знаков'
  const p = parsePrice(d.price)
  if (p === null || p < 1) out.price = 'Цена — целое число от 1 до 100 000'
  return out
}

/** save_modifier's input for the add-on as it is now: what «Отменить» saves back. */
export function modInput(r: MenuRows['modifiers'][number]) {
  return { id: r.id, group_id: r.group_id, name: { ru: r.name.ru, kk: r.name.kk ?? '', en: r.name.en ?? '' }, price: r.price }
}

// ---- report ----

export type ReportItem = { product_id: string; title: string; qty: number; base_price?: number | null; discount_pct?: number | null }
/** An orders row with its items (select '*, order_items(*)'); the discount columns are absent on an old DB. */
export type ReportRow = { id?: string; total: number; price_mismatch?: boolean | null; order_items: ReportItem[] }
/** A kiosk_events row of kind 'not_accepted'. */
export type NotAccepted = { order_id: string | null }

export type Report = {
  count: number; sum: number; avg: number | null; top: { title: string; qty: number }[]
  discount: number      // Σ (base − discounted base)·qty: what the guests saved
  discountCups: number  // cups sold with a discount
  mismatch: number      // orders whose server sum differed from the kiosk's (kept with the kiosk's total)
  notAccepted: number   // Shows that ended without «Бариста: принято», less those accepted later
}

/**
 * Accepted orders, their sum, the average check (null with no orders), the five drinks with the most cups, the
 * discounts given, the price mismatches, and the Shows nobody accepted. An unaccepted Show whose order is among the
 * day's orders was accepted later («Последние заказы»), so it does not count; one Show is one order id.
 */
export function report(rows: ReportRow[], notAccepted: NotAccepted[] = []): Report {
  const sum = rows.reduce((s, r) => s + r.total, 0)
  const byProduct = new Map<string, { title: string; qty: number }>()
  let discount = 0, discountCups = 0
  for (const it of rows.flatMap((r) => r.order_items)) {
    const t = byProduct.get(it.product_id)
    if (t) t.qty += it.qty
    else byProduct.set(it.product_id, { title: it.title, qty: it.qty })
    const pct = it.discount_pct ?? 0
    if (pct > 0 && typeof it.base_price === 'number') {
      discount += (it.base_price - discounted(it.base_price, pct)) * it.qty
      discountCups += it.qty
    }
  }
  const top = [...byProduct.values()].sort((a, b) => b.qty - a.qty || a.title.localeCompare(b.title, 'ru')).slice(0, 5)
  const ids = new Set(rows.map((r) => r.id))
  const missed = new Set<string>()
  let anonymous = 0
  for (const e of notAccepted) {
    if (e.order_id === null) anonymous++
    else if (!ids.has(e.order_id)) missed.add(e.order_id)
  }
  return {
    count: rows.length, sum, avg: rows.length ? Math.round(sum / rows.length) : null, top,
    discount, discountCups, mismatch: rows.filter((r) => r.price_mismatch === true).length,
    notAccepted: missed.size + anonymous,
  }
}

/** The kiosk_events interval of a business day: [day 00:00Z, day+1 00:00Z) is exactly 05:00–05:00 in Almaty. */
export function dayRange(day: string): [string, string] {
  const t = Date.parse(`${day}T00:00:00Z`)
  return [new Date(t).toISOString(), new Date(t + 86_400_000).toISOString()]
}

// ---- journal (admin_events) ----

export type AdminEvent = { id: number; at: string; kind: string; ref: string | null; before: unknown; after: unknown }
export type Call = { fn: 'set_price' | 'set_available' | 'set_paused' | 'set_discount' | 'save_product' | 'set_archived' | 'move_product' | 'save_modifier' | 'set_group_max'; args: Record<string, unknown> }
/** What the journal entry's thing is now: a price, a boolean (available / paused) or a discount rule (null = none). */
export type Current = number | boolean | Rule | null | undefined

const ref = (e: AdminEvent) => {
  const i = (e.ref ?? '').indexOf(':')
  return i < 0 ? { kind: '', id: '' } : { kind: (e.ref ?? '').slice(0, i), id: (e.ref ?? '').slice(i + 1) }
}

const isRule = (v: unknown): v is Rule => !!v && typeof v === 'object' && typeof (v as Rule).pct === 'number'
const sameRule = (a: unknown, b: unknown) => {
  const k = (r: unknown) => (isRule(r) ? JSON.stringify([!!r.on, r.pct, r.mode, [...r.days].sort(), r.from, r.to]) : 'null')
  return k(a) === k(b)
}
const same = (a: unknown, b: unknown) => (isRule(a) || isRule(b) ? sameRule(a, b) : (a ?? null) === (b ?? null))

/** The current value of the thing an entry changed, from the admin's copy of the menu. undefined: it is gone. */
export function currentOf(e: AdminEvent, menu: Menu, paused: boolean): Current {
  const r = ref(e)
  if (e.kind === 'pause') return paused
  if (e.kind === 'price') {
    if (r.kind === 'modifier') return menu.mods.find((m) => m.id === r.id)?.price
    for (const p of menu.products) for (const s of p.sizes) if (String(s.id) === r.id) return s.price
    return undefined
  }
  if (e.kind === 'available') {
    const x = r.kind === 'modifier' ? menu.mods.find((m) => m.id === r.id) : menu.products.find((p) => p.id === r.id)
    return x ? !x.off : undefined
  }
  if (e.kind === 'discount') {
    const p = menu.products.find((x) => x.id === r.id)
    return p ? (p.disc ?? null) : undefined
  }
  return undefined
}

/**
 * «Вернуть» for one entry: the RPC that puts back the value from before it. price → before; available and pause →
 * the opposite of after (they log no before); discount → before, or none. needsConfirm: the value was changed again
 * after this entry, so going back also undoes that. null: nothing to put back (unknown kind or thing, no before, or
 * the value already is the one it would set).
 */
export function revertPlan(e: AdminEvent, current: Current): (Call & { needsConfirm: boolean }) | null {
  if (current === undefined) return null
  const r = ref(e)
  let call: Call, target: unknown
  if (e.kind === 'price') {
    if (typeof e.before !== 'number' || (r.kind !== 'size' && r.kind !== 'modifier')) return null
    call = { fn: 'set_price', args: { p_kind: r.kind, p_id: r.id, p_price: e.before } }
    target = e.before
  } else if (e.kind === 'available') {
    if (typeof e.after !== 'boolean' || (r.kind !== 'product' && r.kind !== 'modifier')) return null
    call = { fn: 'set_available', args: { p_kind: r.kind, p_id: r.id, p_available: !e.after } }
    target = !e.after
  } else if (e.kind === 'pause') {
    if (typeof e.after !== 'boolean') return null
    call = { fn: 'set_paused', args: { p_paused: !e.after } }
    target = !e.after
  } else if (e.kind === 'discount') {
    if (r.kind !== 'product' || (e.before != null && !isRule(e.before))) return null
    const before = isRule(e.before) ? e.before : null
    call = { fn: 'set_discount', args: { p_product_ids: [r.id], p_rule: before } }
    target = before
  } else return null
  if (same(current, target)) return null
  return { ...call, needsConfirm: !same(current, e.after) }
}

const ruleText = (v: unknown) => (isRule(v) ? `${describeRule(v)}${v.on ? '' : ' (выключена)'}` : 'без скидки')

/** The entry in Russian: «Латте 350 мл: 1 290 → 1 350 ₸», «Эспрессо: сегодня нет», «Пауза: вкл», «Раф: −15% · всегда → без скидки». */
export function eventText(e: AdminEvent, menu: Menu): string {
  const r = ref(e)
  const product = (id: string) => menu.products.find((p) => p.id === id)?.name.ru ?? id
  const what = () => {
    if (r.kind === 'modifier') return `${menu.mods.find((m) => m.id === r.id)?.name.ru ?? r.id} (добавка)`
    if (r.kind === 'product') return product(r.id)
    for (const p of menu.products) {
      const s = p.sizes.find((x) => String(x.id) === r.id)
      if (s) return s.ml ? `${p.name.ru} ${s.ml} мл` : p.name.ru
    }
    return `размер ${r.id}`
  }
  switch (e.kind) {
    case 'price': return `${what()}: ${typeof e.before === 'number' ? tenge(e.before) : '—'} → ${typeof e.after === 'number' ? tenge(e.after) : '—'}`
    case 'available': return `${what()}: ${e.after ? 'в наличии' : 'сегодня нет'}`
    case 'pause': return `Пауза: ${e.after ? 'вкл' : 'выкл'}`
    case 'discount': return `${what()}: ${ruleText(e.before)} → ${ruleText(e.after)}`
    default: return `${e.kind}: ${e.ref ?? ''}`
  }
}

// ---- errors ----

/** A server or network error in plain Russian: never the raw Postgres text. */
export function errText(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return 'Не сохранилось. Попробуйте ещё раз'
  if (err.code === '42501') return 'Нет прав: войдите как администратор'
  if (err.code === '22023') return 'Сервер не принял значение'
  if (!err.code || /fetch|network|timeout|failed to/i.test(err.message ?? '')) return 'Нет связи с сервером'
  return 'Не сохранилось. Попробуйте ещё раз'
}

// An order of the database as the barista's card words it (../orders.ts snapshot does the same for an order on the iPad), so the
// owner reads the very ticket the barista had. Pure.
import type { ReportItem, ReportRow } from '../adminMath'
import { tenge, ticketMod, ticketName, type Menu } from '../data'
import { discounted } from '../discount'
import type { Entry, OrderLine } from '../orders'
import type { Sold } from './period'

export type Item = ReportItem & { id?: number; unit_price: number; size_ml?: number | null; mods?: { id: string; name_ru: string; price: number }[] | null }
/** An orders row with its items (kiosk_no, cancel_reason, accepted_at and the discounts are absent on an old database). */
export type DbOrder = ReportRow & Sold & {
  id: string; number: number; kiosk_no?: number | null; here?: boolean; name?: string | null; comment?: string | null; cancel_reason?: string | null; order_items: Item[]
}
export type Ticket = Pick<Entry, 'name' | 'here' | 'note' | 'total' | 'saving' | 'lines'> & { no: number; status: 'accepted' | 'cancelled' }

export function ticketOf(o: DbOrder, menu: Pick<Menu, 'mods'>): Ticket {
  let saving = 0
  const lines = [...o.order_items].sort((a, b) => (a.id ?? 0) - (b.id ?? 0)).map((i): OrderLine => {
    const pct = i.discount_pct ?? 0, base = i.base_price ?? 0, now = discounted(base, pct)
    if (pct) saving += (base - now) * i.qty
    return {
      qty: i.qty, name: i.title, ml: i.size_ml ?? null, sum: i.unit_price * i.qty,
      mods: (i.mods ?? []).map((m) => { const known = menu.mods.find((x) => x.id === m.id); return known ? ticketMod({ ...known, name: { ...known.name, ru: m.name_ru } }) : m.name_ru }),
      disc: pct ? `${tenge(base).slice(0, -2)} → ${tenge(now)} · скидка ${pct}%` : null,
    }
  })
  return { no: o.kiosk_no ?? o.number, name: o.name ?? '', here: o.here ?? true, note: o.comment ?? '', total: o.total, saving, lines, status: o.status === 'cancelled' ? 'cancelled' : 'accepted' }
}

/** Drinks in the orders that count. */
export const cupsOf = (rows: Pick<DbOrder, 'status' | 'order_items'>[]) =>
  rows.reduce((n, o) => (o.status === 'cancelled' ? n : o.order_items.reduce((k, i) => k + i.qty, n)), 0)

type LostItem = { id: string; ml?: unknown; qty: number; mods?: unknown }
const isItem = (v: unknown): v is LostItem => !!v && typeof v === 'object' && typeof (v as LostItem).id === 'string' && Number.isInteger((v as LostItem).qty)
  && (v as LostItem).qty > 0 && (v as LostItem).qty <= 20
/** The items of a not_accepted event as they came (../orderFlow.ts notAccepted), by the names of today's menu. Not a list of drinks: none. */
export const lostItems = (items: unknown): LostItem[] => (Array.isArray(items) && items.every(isItem) ? items.slice(0, 30) : [])
export const lostLines = (items: unknown, menu: Pick<Menu, 'products' | 'mods'>): OrderLine[] => lostItems(items).map((i) => {
  const p = menu.products.find((x) => x.id === i.id)
  return {
    qty: i.qty, name: p ? ticketName(p) : 'Напитка уже нет в меню', ml: p && typeof i.ml === 'number' ? i.ml : null, disc: null,
    mods: Array.isArray(i.mods) ? i.mods.flatMap((id) => { const m = menu.mods.find((x) => x.id === id); return m ? [ticketMod(m)] : [] }) : [],
  }
})

// «Последние заказы»: every order that reaches the barista card is kept on this iPad (today's business day only, the
// newest 30) with its status, so staff can find and accept one the barista missed. A port of the storage half of
// prototype/motion/core/orders.js. Pure apart from localStorage; the outbox (ak.outbox.v1) only holds orders until the
// server answers, so it cannot be this history.
import { PCT_MAX, PRICE_MAX, bizDay, discounted } from './discount'
import {
  cartSaving, cartTotal, lineBase, linePct, lineSize, modById, productById, serverNow, tenge, ticketMod, ticketName, unitPrice, type CartLine,
} from './data'

export const ORDERS_KEY = 'ak.orders.v1'
export const ORDERS_MAX = 30
export const KIOSKNO_KEY = 'ak.kioskno.v1'

export type Status = 'shown' | 'accepted' | 'missed' | 'changed' | 'cancelled'
export const STATUS_RU: Record<Status, string> = { shown: 'на экране', accepted: 'принят', missed: 'не принят', changed: 'изменён', cancelled: 'отменён' }
// missed and changed can still be accepted by staff; an accepted order can be cancelled on the server
// (staff_cancel_order) and a cancelled one put back, which is 'accepted' again
const NEXT: Record<Status, Status[]> = {
  shown: ['accepted', 'missed', 'changed'], missed: ['accepted'], changed: ['accepted'], accepted: ['cancelled'], cancelled: ['accepted'],
}

/** Why an order was cancelled (orders.cancel_reason): the button on the staff screen and in «Отчёт», and the short
 *  words of the journal and the report's list. */
export const CANCEL_REASONS = {
  no_show: { label: 'Гость передумал / не оплатил', short: 'гость передумал' },
  out_of_stock: { label: 'Закончился напиток', short: 'закончился напиток' },
  mistake: { label: 'Ошибка', short: 'ошибка' },
} as const
export type CancelReason = keyof typeof CANCEL_REASONS

/**
 * One line of the barista card as it was shown. disc: «1 390 → 1 110 ₸ · скидка 20%» (per cup, size price only).
 * sum: what the line costs (qty × the cup with its add-ons, discount in); the sums add up to the card's total. Lines
 * saved before it have none (the card then shows no price on them).
 */
export type OrderLine = { qty: number; name: string; ml: number | null; mods: string[]; disc: string | null; sum?: number }
/**
 * id: the place_order p_id. day: the business day it was shown. lines: the card's text (a later menu edit does not
 * change history). cart: the raw lines with their moments, so «Принять» sends the same order at the same prices.
 * saving: the card's «Скидка» (0 = none). no: the number the guest was shown (entries saved before it have none).
 */
export type Entry = {
  id: string; at: number; day: string; name: string; here: boolean; note: string; total: number; saving: number
  status: Status; lines: OrderLine[]; cart: CartLine[]; no?: number
}

// ---- validation: localStorage is a trust boundary (cart goes to the order path) ----
const str = (v: unknown): v is string => typeof v === 'string'
const int = (v: unknown, lo = 0) => Number.isInteger(v) && (v as number) >= lo
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isLine = (l: unknown) => isObj(l) && int(l.qty, 1) && str(l.name) && (l.ml === null || Number.isFinite(l.ml))
  && Array.isArray(l.mods) && l.mods.every(str) && (l.disc === null || str(l.disc)) && (l.sum === undefined || int(l.sum))
export const isCartLine = (c: unknown): c is CartLine => isObj(c) && str(c.key) && str(c.pid) && int(c.size) && int(c.qty, 1)
  && Array.isArray(c.mods) && c.mods.every(str) && Number.isFinite(c.at)
  && (c.pct === undefined || (int(c.pct) && (c.pct as number) <= PCT_MAX)) && (c.base === undefined || (int(c.base) && (c.base as number) <= PRICE_MAX))
  && (c.sid === undefined || int(c.sid))
export const isEntry = (o: unknown): o is Entry => isObj(o) && str(o.id) && Number.isFinite(o.at) && str(o.day) && str(o.name)
  && typeof o.here === 'boolean' && str(o.note) && int(o.total) && int(o.saving) && Object.hasOwn(NEXT, o.status as string)
  && Array.isArray(o.lines) && o.lines.length > 0 && o.lines.every(isLine) && Array.isArray(o.cart) && o.cart.length > 0 && o.cart.every(isCartLine)
  && (o.no === undefined || int(o.no, 1))

let keep = ORDERS_MAX
/** The new kiosk (src/next) keeps the whole day: its staff screen counts what was sold. An entry is about 1 KB. */
export const keepOrders = (n: number) => { keep = n }

let mem: Entry[] = []
let broken = false // the last write failed: this session's truth is `mem`

/** Every stored entry, of any day. Never throws. */
function readAll(): Entry[] {
  let raw: string | null = null
  try {
    if (!broken) raw = localStorage.getItem(ORDERS_KEY) ?? '[]'
  } catch { /* storage blocked: memory */ }
  if (raw !== null) {
    let v: unknown = []
    try { v = JSON.parse(raw) } catch { /* corrupted: empty; the next write replaces it */ }
    mem = Array.isArray(v) ? v.filter(isEntry) : []
  }
  return mem
}

/** Today's entries (the business day of `now`), newest first, at most `keep`. Never throws. */
export function list(now = serverNow()): Entry[] {
  const today = bizDay(now)
  mem = readAll().filter((o) => o.day === today).sort((a, b) => b.at - a.at).slice(0, keep)
  return mem
}

// A full storage retries with the newest 10; nothing else in storage is touched.
function write(next: Entry[]) {
  mem = next
  for (const l of [next, next.slice(0, 10)]) {
    try {
      localStorage.setItem(ORDERS_KEY, JSON.stringify(l))
      broken = false
      return
    } catch { /* full or blocked: smaller */ }
  }
  broken = true
}

/** The barista card's content, status 'shown'. lines must all be orderable (the Show is only reachable so). */
export function snapshot(o: { id: string; name: string; here: boolean; note: string; lines: CartLine[]; no?: number }, now = serverNow()): Entry {
  return {
    ...(o.no === undefined ? {} : { no: o.no }),
    id: o.id,
    at: now,
    day: bizDay(now),
    name: o.name.trim(),
    here: o.here,
    note: o.note.trim(),
    total: cartTotal(o.lines),
    saving: cartSaving(o.lines),
    status: 'shown',
    lines: o.lines.map((l) => {
      const p = productById[l.pid]
      const pct = linePct(l)
      const list = lineBase(l)
      return {
        qty: l.qty,
        name: ticketName(p),
        ml: lineSize(l)?.ml ?? null,
        mods: l.mods.map((m) => ticketMod(modById[m])),
        disc: pct ? `${tenge(list).slice(0, -2)} → ${tenge(discounted(list, pct))} · скидка ${pct}%` : null,
        sum: unitPrice(l) * l.qty,
      }
    }),
    cart: o.lines.map((l) => ({ ...l, mods: [...l.mods] })),
  }
}

/** Saves a new entry (the card is on screen); an older 'shown' becomes 'missed'. Returns its id, or null if malformed. */
export function record(e: Entry): string | null {
  if (!isEntry(e)) return null
  const rest = list(e.at).filter((o) => o.id !== e.id).map((o) => (o.status === 'shown' ? { ...o, status: 'missed' as const } : o))
  write([{ ...e }, ...rest].slice(0, keep))
  return e.id
}

/** Moves entry `id` to `status` if NEXT allows it. True when it moved (so a repeat is false). */
export function mark(id: string | null, status: Status, now = serverNow()): boolean {
  const all = list(now)
  const o = all.find((x) => x.id === id)
  if (!o || !NEXT[o.status].includes(status)) return false
  write(all.map((x) => (x === o ? { ...x, status } : x)))
  return true
}

/** What the owner did in the admin (cancelled_orders): an accepted order they cancelled is cancelled here too, one they put back
 *  is accepted again. True when something moved. */
export function follow(said: readonly { id: string; cancelled: boolean }[], now = serverNow()): boolean {
  const all = list(now), from = (c: boolean): Status => (c ? 'accepted' : 'cancelled')
  const next = all.map((o) => {
    const s = said.find((x) => x.id === o.id)
    return s && o.status === from(s.cancelled) ? { ...o, status: from(!s.cancelled) } : o
  })
  if (next.every((o, i) => o === all[i])) return false
  write(next)
  return true
}

/**
 * Page load: no order is on screen, so every 'shown' becomes 'missed', of any day (a Show at 04:58 cut by a reload at
 * 05:01 too). Returns those entries (a reload cut their Show) for the not_accepted note.
 */
export function settle(): Entry[] {
  const all = readAll()
  const cut = all.filter((o) => o.status === 'shown')
  if (cut.length) write(all.map((o) => (o.status === 'shown' ? { ...o, status: 'missed' as const } : o)))
  return cut
}

// The last number handed out, should storage fail: a number must never repeat within a day.
let lastNo = { day: '', last: 0 }

/**
 * The guest's order number: 1, 2, 3… within business day `day`, from 1 again on the next. The server's own number
 * exists only after the barista accepts, and the kiosk may be offline; with one kiosk, numbers never collide. Never throws.
 */
export function nextKioskNo(day: string): number {
  let stored: unknown = null
  try { stored = JSON.parse(localStorage.getItem(KIOSKNO_KEY) ?? 'null') } catch { /* corrupt or blocked: memory */ }
  const fromStore = isObj(stored) && stored.day === day && int(stored.last, 1) ? (stored.last as number) : 0
  lastNo = { day, last: Math.max(fromStore, lastNo.day === day ? lastNo.last : 0) + 1 }
  try { localStorage.setItem(KIOSKNO_KEY, JSON.stringify(lastNo)) } catch { /* full or blocked: memory carries on */ }
  return lastNo.last
}

/**
 * A stored order's cart against today's menu: a line whose size the editor moved since the card follows it by its id,
 * as pruneCart does for the guest's cart. Nothing is dropped (a line that cannot be sent is acceptBlock's to refuse),
 * and a line that needs no change is the same object.
 */
export function acceptCart(cart: CartLine[]): CartLine[] {
  return cart.map((l) => {
    const sizes = productById[l.pid]?.sizes
    if (l.sid === undefined || !Array.isArray(sizes) || sizes[l.size]?.id === l.sid) return l
    const size = sizes.findIndex((s) => s.id === l.sid)
    return size < 0 ? l : { ...l, size }
  })
}

/**
 * Why «Принять» cannot send a stored order now (null: it can). The order was already on the barista card, so the menu
 * is not checked again (spec: pause, hours and «Сегодня нет» only before the card): a drink stop-listed or archived
 * since is sent all the same and place_order keeps it (an `unavailable` note with kept: true). Refused only when the
 * kiosk cannot even name the size: an entry saved before sizes carried their id, of a drink this page load never saw.
 */
export function acceptBlock(cart: CartLine[]): string | null {
  return cart.some((l) => l.sid === undefined && productById[l.pid]?.sizes?.[l.size]?.id === undefined)
    ? 'Не удалось: напитка нет в меню'
    : null
}

/** What the full price would have been: «Без скидки» on the card. */
export const fullTotal = (e: Pick<Entry, 'total' | 'saving'>) => e.total + e.saving

/** Whose order: the number, then the name; «Без имени» only when there is neither. */
export const whoOf = (o: Entry) => ({ no: o.no ? `№\u00a0${o.no}` : '', name: o.name || (o.no ? '' : 'Без имени') })

// The orders of some business days and what went wrong with them: one read for «Заказы» and for «Отчёт», so both count the same.
import { useCallback, useEffect, useRef, useState } from 'react'
import { dayRange, errText, lostOrders, refusedToCheck, report, type Lost, type NotAccepted, type Report, type SendFailed } from '../adminMath'
import { serverNow } from '../data'
import type { DeviceRow } from './device'
import { allRows, earlier, soldAt, type Period, type Sold } from './period'
import type { DbOrder } from './ticket'
import type { Db } from './ui'
import { leftOf, waits, type Noted } from './wait'

/** unsaved: whether the server refused an order could be read at all. at: when all this was read. */
export type Sales = { p: Period; rows: DbOrder[]; lost: Lost[]; r: Report; unsaved: boolean; at: number }

const SOME = 'id, number, kiosk_no, status, total, price_mismatch, created_at, accepted_at, biz_day, here, order_items(product_id, title, qty, unit_price, base_price, discount_pct, mods)'
/** A failed read of the trouble loses its lines, never the orders. */
const quiet = <T,>(q: PromiseLike<T>): Promise<T | null> => Promise.resolve(q).catch(() => null)
const events = <T,>(db: Db, p: Period, kind: string, cols: string) => {
  const [from, to] = dayRange(p.from, p.to)
  return quiet(allRows<T>((a, b) => db.from('kiosk_events').select(cols).eq('kind', kind).gte('at', from).lt('at', to).order('id').range(a, b)))
}

/** One day comes whole, with what a ticket shows; more days only with what the sums need. */
export async function readSales(db: Db, p: Period, canDiscount?: boolean): Promise<Sales> {
  const [rows, missed, failed] = await Promise.all([
    allRows<DbOrder>((a, b) => db.from('orders').select(p.from === p.to || !canDiscount ? '*, order_items(*)' : SOME).gte('biz_day', p.from).lte('biz_day', p.to).order('id').range(a, b)),
    events<NotAccepted>(db, p, 'not_accepted', 'order_id, at, detail'),
    events<SendFailed>(db, p, 'send_failed', 'order_id'),
  ])
  rows.sort((a, b) => soldAt(b) - soldAt(a) || b.number - a.number)
  // a refused order the server stored after all, on another day, is not «не сохранён»
  const check = refusedToCheck(rows, failed ?? [])
  const stored = check.length ? await quiet(allRows<{ id: string }>((a, b) => db.from('orders').select('id').in('id', check).order('id').range(a, b))) : []
  return { p, rows, lost: lostOrders(rows, missed ?? []), unsaved: !!failed && !!stored, at: serverNow(),
    r: report(rows, missed ?? [], failed ?? [], (stored ?? []).map((x) => x.id)) }
}
/** The orders of the days this period is compared with. */
export async function readEarlier(db: Db, p: Period, canDiscount?: boolean): Promise<Sold[]> {
  const was = earlier(p)
  return await quiet(allRows<Sold>((a, b) => db.from('orders').select(canDiscount ? 'total, status, created_at, accepted_at' : '*').gte('biz_day', was.from).lte('biz_day', was.to).order('id').range(a, b))) ?? []
}
export const readErrors = async (db: Db, p: Period) => (await events(db, p, 'client_error', 'id'))?.length ?? 0
/** How long the guests waited for the barista, and those who chose drinks and walked away. */
export async function readGuests(db: Db, p: Period) {
  const [accepted, left] = await Promise.all([events<Noted>(db, p, 'accepted', 'detail'), events<Noted>(db, p, 'left', 'detail')])
  return { wait: waits(accepted ?? []), left: leftOf(left ?? []) }
}
export type Guests = Awaited<ReturnType<typeof readGuests>>
/** The shop's iPad, or undefined: an old database, or none has spoken yet. */
export const readDevice = async (db: Db): Promise<DeviceRow | undefined> =>
  (await quiet(db.from('devices').select('*').order('last_seen', { ascending: false }).limit(1)))?.data?.[0] as DeviceRow | undefined

/**
 * What `read` gives, read again on coming back to the page and, with `every`, each so many ms while it is in sight. A slower answer for
 * an earlier choice never overwrites this one. again(): at once; it ends when the page has the new state.
 */
export function useReading<T>(read: () => Promise<T>, every?: number): { got?: T; error: string | null; again: () => Promise<void> } {
  const [got, setGot] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const last = useRef<object>(null)   // the reading under way: its answer is the only one taken
  const again = useCallback(async () => {
    const mine = last.current = {}
    try {
      const g = await read()
      if (mine !== last.current) return
      setGot(g)
      setError(null)
    } catch (e) {
      if (mine === last.current) setError(errText(e as { code?: string; message?: string }))
    }
  }, [read])
  // oxlint-disable-next-line react/set-state-in-effect -- again() sets state only after its await
  useEffect(() => void again(), [again])
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible') void again() }
    const id = every ? setInterval(seen, every) : undefined
    document.addEventListener('visibilitychange', seen)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', seen) }
  }, [every, again])
  return { got, error, again }
}

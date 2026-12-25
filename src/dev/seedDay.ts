// The preview of the new kiosk: the made-up orders of today (day.ts), so the barista's screen has a day to show, and the fake
// database (made anew by every page load) told about those placed since, or «Отменить заказ» would find none there.
import { addLine, productById, serverNow, type CartLine } from '../data'
import { bizDay } from '../discount'
import { list, nextKioskNo, record, mark, snapshot } from '../orders'
import { rpcArgs } from '../outbox'
import { DAY, dayId } from './day'
import { DEV_PIN, devDb } from './fakeDb'

export function seedDay() {
  const now = serverNow(), day = bizDay(now)
  if (list().length) return
  for (const [i, o] of DAY.entries()) {
    const at = now - o.ago * 60_000
    if (bizDay(at) !== day) continue // just after 05:00 the day is short
    const lines = o.cups.reduce<CartLine[]>((c, [pid, size, mods, qty]) => (productById[pid]?.sizes[size] ? addLine(c, pid, size, mods, qty, at) : c), [])
    if (!lines.length) continue
    const e = snapshot({ id: dayId(i), name: o.name, here: o.here, note: o.note ?? '', lines, no: nextKioskNo(day) }, at)
    record(e)
    mark(e.id, o.status === 'missed' ? 'missed' : 'accepted')
    if (o.status === 'cancelled') mark(e.id, 'cancelled')
  }
}

export async function replayDay() {
  for (const e of list()) {
    if (e.status !== 'accepted' && e.status !== 'cancelled') continue
    await devDb().rpc('place_order', rpcArgs({ id: e.id, lines: e.cart, name: e.name, here: e.here, note: e.note, total: e.total, no: e.no, accepted: e.at }))
    if (e.status === 'cancelled') await devDb().rpc('staff_cancel_order', { p_pin: DEV_PIN, p_id: e.id, p_cancel: true, p_reason: 'no_show' })
  }
}

// The preview of the new kiosk: a few made-up orders of today, so the barista's screen has a day to show, and the fake
// database (made anew by every page load) told about the accepted ones, or «Отменить заказ» would find none there.
import { addLine, productById, serverNow, type CartLine } from '../data'
import { bizDay } from '../discount'
import { list, nextKioskNo, record, mark, snapshot, type Status } from '../orders'
import { rpcArgs, uuid } from '../outbox'
import { DEV_PIN, devDb } from './fakeDb'

type Cup = [pid: string, size: number, mods: string[], qty: number]
const DAY: { ago: number; name: string; here: boolean; status: Status; cups: Cup[]; note?: string }[] = [
  { ago: 170, name: 'Айгерим', here: true, status: 'accepted', cups: [['cappuccino', 1, ['m-oat'], 1], ['espresso', 0, [], 1]] },
  { ago: 121, name: 'Данияр', here: false, status: 'accepted', cups: [['latte', 1, [], 2]] },
  { ago: 84, name: '', here: false, status: 'cancelled', cups: [['berry-target', 0, [], 1]] },
  { ago: 52, name: 'Оля', here: true, status: 'accepted', cups: [['raf', 0, [], 1], ['tea-kazakh', 0, [], 2]], note: 'без сахара' },
  { ago: 26, name: 'Ерлан', here: false, status: 'accepted', cups: [['americano', 0, [], 1], ['latte', 0, ['s-caramel'], 1], ['shake-choc', 0, [], 1]] },
  { ago: 7, name: 'Мадина', here: true, status: 'missed', cups: [['iced-latte', 0, [], 1]] },
]

export function seedDay() {
  const now = serverNow(), day = bizDay(now)
  if (list().length) return
  for (const o of DAY) {
    const at = now - o.ago * 60_000
    if (bizDay(at) !== day) continue // just after 05:00 the day is short
    const lines = o.cups.reduce<CartLine[]>((c, [pid, size, mods, qty]) => (productById[pid]?.sizes[size] ? addLine(c, pid, size, mods, qty, at) : c), [])
    if (!lines.length) continue
    const e = snapshot({ id: uuid(), name: o.name, here: o.here, note: o.note ?? '', lines, no: nextKioskNo(day) }, at)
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

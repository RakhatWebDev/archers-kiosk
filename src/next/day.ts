// The day of the staff screen (Crew.tsx), counted from the orders kept on this iPad (orders.ts).
import type { Entry } from '../orders'

export type Sold = { qty: number; sizes: [ml: number | null, qty: number][] }
export type Day = { orders: number; cups: number; total: number; drinks: Map<string, Sold>; mods: Map<string, number> }

/** What was sold: the orders the barista accepted, by drink (with its sizes) and by add-on. */
export function dayOf(all: readonly Entry[]): Day {
  const d: Day = { orders: 0, cups: 0, total: 0, drinks: new Map(), mods: new Map() }
  for (const o of all) {
    if (o.status !== 'accepted') continue
    d.orders++
    d.total += o.total
    o.cart.forEach((l, i) => {
      d.cups += l.qty
      const s = d.drinks.get(l.pid) ?? { qty: 0, sizes: [] }, ml = o.lines[i]?.ml ?? null, size = s.sizes.find((x) => x[0] === ml)
      s.qty += l.qty
      if (size) size[1] += l.qty
      else s.sizes.push([ml, l.qty])
      s.sizes.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
      d.drinks.set(l.pid, s)
      for (const m of l.mods) d.mods.set(m, (d.mods.get(m) ?? 0) + l.qty)
    })
  }
  return d
}

const WAIT_MS = 30 * 60_000

/** Orders nobody accepted whose guest may still be standing there; an older one is only a line of the day. One the guest
 *  went back to change counts too, unless it came again under the same number. */
export const waiting = (all: readonly Entry[], now: number) => all.filter((o) => now - o.at < WAIT_MS
  && (o.status === 'missed' || (o.status === 'changed' && !all.some((x) => x !== o && x.no === o.no && x.at >= o.at && x.status !== 'changed'))))

// Yesterday's guests for the offline kiosk, one for every sign: «Уже были у нас?» has something to find on a first try.
import { PRODUCTS, serverNow } from '../data'
import { bizDay } from '../discount'
import { SIGNS, VISITS_KEY, visits, type Visit } from '../next/signs'

const PIDS = ['raf', 'iced-latte', 'cappuccino', 'mocha', 'lem-kiwi', 'cocoa', 'flatwhite', 'gluhwein', 'iced-matcha', 'americano', 'bumble', 'shake-choc']

export function seedVisits() {
  const now = serverNow(), at = now - 86_400_000
  if (visits(now).length) return
  const all: Visit[] = SIGNS.map((s, i) => ({
    id: `demo-${s.id}`, day: bizDay(at), at, sign: s.id, no: i + 1, goal: i, trail: [[], [true], [true, false], [true, true, true]][i % 4],
    cups: [{ pid: PIDS[i], size: 0, mods: [], qty: 1 }].filter((c) => PRODUCTS.some((p) => p.id === c.pid)),
  }))
  try { localStorage.setItem(VISITS_KEY, JSON.stringify(all.filter((v) => v.cups.length))) } catch { /* dev only */ }
}

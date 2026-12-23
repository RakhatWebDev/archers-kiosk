// «Мишень вкуса»: where each drink stands on the target the guest aims at. Pure (Taste.tsx draws it).
// x: −1 strong, bitter … +1 sweet, fruity. y: −1 hot … +1 iced (down, as on the screen). Unit disc.
// The places of the known drinks are a draft by taste: the owner or a barista may correct them.
import type { Product } from './data'

export type Pt = { x: number; y: number }

const PLACE: Record<string, [number, number]> = {
  espresso: [-0.95, -0.2], americano: [-0.8, -0.55], cappuccino: [-0.45, -0.7], latte: [-0.25, -0.45], raf: [0.05, -0.35], mocha: [0.1, -0.65], flatwhite: [-0.6, -0.3],
  hotchoc: [0.3, -0.9], cocoa: [0.4, -0.7], gluhwein: [0.65, -0.65], matchalatte: [0.25, -0.3],
  'tea-kazakh': [-0.1, -0.95], 'tea-tashkent': [0.5, -0.4], 'tea-orange': [0.8, -0.45], 'tea-pineapple': [0.95, -0.2], 'tea-fruit': [0.7, -0.2],
  'red-arrow': [0.6, 0.7], 'tropic-archer': [0.4, 0.9], 'lem-raspberry': [0.8, 0.5], 'lem-cherry': [0.15, 0.95], 'lem-kiwi': [0.45, 0.55],
  'iced-latte': [-0.4, 0.5], 'iced-americano': [-0.9, 0.3], bumble: [-0.35, 0.85], 'iced-urbech': [-0.1, 0.35], 'espresso-tonic': [-0.75, 0.6], 'iced-matcha': [0.1, 0.6], frappe: [-0.1, 0.75], glace: [-0.5, 0.2],
  'green-arrow': [0.95, 0.12], 'berry-target': [0.85, 0.3],
  'shake-plombir': [0.3, 0.35], 'shake-choc': [0.15, 0.2], 'shake-straw': [0.55, 0.3], 'shake-banana': [0.45, 0.15],
}
// a drink the owner added in the admin: its category's middle
const BY_CAT: Record<string, [number, number]> = {
  coffee: [-0.5, -0.5], hot: [0.35, -0.7], tea: [0.6, -0.4], lemonade: [0.55, 0.7], cold: [-0.35, 0.5], smoothie: [0.85, 0.2], shake: [0.35, 0.25],
}

export function tasteOf(p: Pick<Product, 'id' | 'cat'>): Pt {
  const [x, y] = (Object.hasOwn(PLACE, p.id) ? PLACE[p.id] : BY_CAT[p.cat]) ?? [0, 0]
  const n = Math.max(1, Math.hypot(x, y))
  return { x: x / n, y: y / n }
}

/** A photo's radius on the unit disc for n drinks: they fill about a third of it, never larger than .1. */
export const discR = (n: number) => Math.min(0.1, 0.56 / Math.sqrt(Math.max(1, n)))

/** Moves the points apart until no two circles of radius r overlap, each as near its own place as it can stay, all inside the disc. */
export function spread(home: readonly Pt[], r: number): Pt[] {
  const lim = 1 - r, gap = 2 * r * 1.04
  const inside = (p: Pt) => {
    const n = Math.hypot(p.x, p.y)
    if (n > lim) { p.x *= lim / n; p.y *= lim / n }
  }
  // two drinks on one spot need a direction to part in: a tiny fixed turn per index, so the layout never changes by itself
  const pts = home.map((p, i) => ({ x: p.x * lim + Math.cos(i * 2.4) * 1e-3, y: p.y * lim + Math.sin(i * 2.4) * 1e-3 }))
  for (let k = 0; k < 600; k++) {
    let moved = false
    if (k < 200) pts.forEach((p, i) => { p.x += (home[i].x * lim - p.x) * 0.03; p.y += (home[i].y * lim - p.y) * 0.03 })
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j]
      const dx = b.x - a.x, dy = b.y - a.y
      const d = Math.hypot(dx, dy) || 1e-6
      if (d >= gap - 1e-4) continue
      const s = (gap - d) / 2 / d
      a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s
      moved = true
    }
    pts.forEach(inside)
    if (k >= 200 && !moved) break
  }
  return pts
}

/** Indexes of the k points nearest to `at`, nearest first. */
export function nearest(pts: readonly Pt[], at: Pt, k: number): number[] {
  return pts.map((p, i) => [Math.hypot(p.x - at.x, p.y - at.y), i] as const).sort((a, b) => a[0] - b[0]).slice(0, k).map((e) => e[1])
}

/** The magnifier under the finger: a photo at distance d grows up to twice, its neighbours step aside (units of the disc). */
export function lens(d: number): { scale: number; push: number } {
  const f = Math.max(0, 1 - d / 0.38)
  return { scale: 1 + f * f * (3 - 2 * f), push: 0.075 * Math.sin(Math.PI * f) }
}

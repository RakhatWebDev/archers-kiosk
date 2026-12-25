// «Стекло»: how a drink's picture stands in its studio (Studio.tsx). The pictures were taken from different heights, and a cup
// seen from above floats in front of a podium seen from the side. So the grey studio is rendered from three heights, and
// every cup stands in the one of its own photographer, by the middle of its foot.
import type { CSSProperties } from 'react'
import type { Product } from '../data'
import CUTS from './cuts.json'
import { own } from './own'

export type Pose = 'low' | 'mid' | 'high'
const TILT = { low: Math.sin(9.5 * Math.PI / 180), mid: Math.sin(28 * Math.PI / 180), high: Math.sin(44 * Math.PI / 180) } // the cameras of the three sets

/** tall: the picture's height, 1 is the tallest glass. foot: the width of what it stands on (the bottom of a glass, a saucer,
 *  a tray) in the picture's width. x: how far the foot is from the picture's middle, in its width. */
export type Stand = [pose: Pose, tall: number, foot: number, x: number]
export const STANDS: Record<string, Stand> = {
  'iced-latte': ['low', 1, 0.56, 0.03], 'berry-target': ['low', 1, 0.6, 0.02], 'shake-choc': ['low', 1, 0.62, 0.01],
  'shake-banana': ['low', 1, 0.97, 0], 'shake-plombir': ['low', 1, 0.97, 0], 'shake-straw': ['low', 1, 0.97, 0],
  'bumble': ['low', 1, 0.8, -0.01], 'espresso-tonic': ['low', 1, 0.87, 0.02], 'frappe': ['low', 1, 0.75, 0], 'iced-matcha': ['low', 1, 0.7, 0],
  'green-arrow': ['low', 1, 0.75, -0.04], 'lem-cherry': ['low', 1, 0.72, 0], 'lem-kiwi': ['low', 0.95, 0.85, 0.05],
  'mocha': ['low', 0.98, 0.54, -0.11], 'raf': ['low', 0.94, 0.5, -0.02], 'hotchoc': ['low', 0.9, 0.5, 0],
  'tea-fruit': ['low', 0.86, 0.5, -0.2], 'tea-pineapple': ['low', 0.96, 0.62, -0.07], 'tea-tashkent': ['low', 0.86, 0.96, 0],
  'americano': ['mid', 0.72, 1, 0], 'cappuccino': ['mid', 0.68, 0.45, 0.11], 'latte': ['mid', 0.7, 0.58, -0.12], 'flatwhite': ['mid', 0.74, 0.6, 0],
  'glace': ['mid', 0.86, 1, 0], 'cocoa': ['mid', 0.8, 0.8, 0.02], 'iced-urbech': ['mid', 0.88, 0.54, 0.1], 'lem-raspberry': ['mid', 0.86, 0.5, -0.13],
  'tropic-archer': ['mid', 0.86, 0.85, -0.01], 'tea-kazakh': ['mid', 0.9, 0.85, 0.01],
  'espresso': ['high', 0.78, 1, 0], 'matchalatte': ['high', 0.8, 1, 0], 'gluhwein': ['high', 0.86, 0.52, 0.07], 'tea-orange': ['high', 0.8, 0.49, -0.03],
  'red-arrow': ['high', 0.88, 0.7, 0.02], 'iced-americano': ['high', 0.88, 0.7, 0],
}

const bundled: Record<string, { w: number; h: number }> = CUTS
/** The size of a drink's picture without its background: the owner's (own.ts), or the build's. None for a photo that kept its background. */
export const cutOf = (p: Pick<Product, 'id' | 'photo'>): { w: number; h: number } | null => (p.photo ? own(p.photo) : Object.hasOwn(bundled, p.id) ? bundled[p.id] : null)

/** An uploaded photo brings its own stand (own.ts). */
const known = (p: Product) => (p.photo ? own(p.photo)?.stand : STANDS[p.id])
const DRAWN: Stand = ['low', 0.9, 0.4, 0] // no picture at all, the drawn cup
const CARD: Stand = ['low', 0.9, 0.9, 0], CARD_WIDE = 0.8 // a photo that kept its background is a card on the podium, 4 to 5 (.nx-round in steklo.css)
export const poseOf = (p: Product): Pose => known(p)?.[0] ?? 'low'

/** In cups. tall, wide: the picture's height and width; sink: how far its lower edge is under the middle of the foot; x: its shift to the
 *  side; foot: the width of what it stands on. */
export function standOf(p: Product) {
  const at = known(p), [pose, tall, foot, x] = at ?? (p.photo ? CARD : DRAWN), c = at && cutOf(p)
  const wide = tall * (c ? c.w / c.h : p.photo ? CARD_WIDE : 1), base = foot * wide
  return { tall, wide, sink: (base / 2) * TILT[pose], x: -x * wide, foot: base, tilt: TILT[pose], saucer: foot === 1 }
}
/** The same for steklo.css. */
export function standing(p: Product): CSSProperties {
  const s = standOf(p), n = (v: number) => +v.toFixed(4)
  return { '--tall': s.tall, '--sink': n(s.sink), '--x': n(s.x), '--foot': n(s.foot * (s.saucer ? 0.8 : 1)), '--tilt': n(s.tilt), '--cast': n(Math.min(1.45, Math.max(1, s.foot / 0.4))) } as CSSProperties
}

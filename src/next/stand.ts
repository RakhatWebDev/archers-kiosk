// «Стекло»: how a drink's picture stands in its studio (Studio.tsx) and on its tile of the menu. The pictures were taken from
// different heights, and a cup seen from above floats in front of a podium seen from the side. So the grey studio is rendered
// from three heights, and every cup stands in the one of its own photographer, by the middle of its foot. What the guest sees
// on one line are the lower edges of the pictures: a saucer seen from above comes down far lower than its middle.
import type { CSSProperties } from 'react'
import type { Product } from '../data'
import CUTS from './cuts.json'
import { own } from './own'
import { set } from './pics'
import { hasSet, setOf } from './sets'
import { SHOTS, shotOf } from './shots'

export const POSES = ['low', 'mid', 'high'] as const
export type Pose = (typeof POSES)[number]
const TILT = { low: Math.sin(9.5 * Math.PI / 180), mid: Math.sin(28 * Math.PI / 180), high: Math.sin(44 * Math.PI / 180) } // the cameras of the three sets
const POD = 0.6 // the podium's radius in the pictures of the sets, in cups
const RIM = { low: 0.08, mid: 0.14, high: 0.16 } // how much of the podium is seen in front of a drink, in cups
const NEARER = 1.08 // the front edge of the podium is nearer to the camera than its middle, and so a little larger

/** tall: the picture's height, 1 is the tallest glass. A low wide cup is a little lower than a glass and looks as large. foot: the
 *  width of what it stands on (the bottom of a glass, a saucer, a tray) in the picture's width. x: how far the foot is from the
 *  picture's middle, in its width. */
export type Stand = [pose: Pose, tall: number, foot: number, x: number]
export const STANDS: Record<string, Stand> = {
  'iced-latte': ['low', 1, 0.56, 0.03],
  'shake-banana': ['low', 1, 0.97, 0], 'shake-plombir': ['low', 1, 0.97, 0],
  'espresso-tonic': ['low', 1, 0.87, 0.02], 'frappe': ['low', 1, 0.75, 0],
  'green-arrow': ['low', 1, 0.75, -0.04], 'lem-cherry': ['low', 1, 0.72, 0], 'lem-kiwi': ['low', 0.95, 0.85, 0.05],
  'mocha': ['low', 1, 0.54, -0.11], 'raf': ['low', 1, 0.5, -0.02], 'hotchoc': ['low', 0.95, 0.5, 0],
  'tea-fruit': ['low', 0.92, 0.5, -0.2], 'tea-pineapple': ['low', 1, 0.62, -0.07], 'tea-tashkent': ['low', 0.92, 0.96, 0],
  'americano': ['mid', 0.84, 1, 0], 'cappuccino': ['mid', 0.86, 0.45, 0.11], 'latte': ['mid', 0.86, 0.58, -0.12], 'flatwhite': ['mid', 0.86, 0.6, 0],
  'glace': ['mid', 1, 1, 0], 'cocoa': ['mid', 1, 0.8, 0.02], 'iced-urbech': ['mid', 0.92, 0.54, 0.1], 'lem-raspberry': ['mid', 0.9, 0.72, 0.04],
  'tropic-archer': ['mid', 0.9, 0.85, -0.01], 'tea-kazakh': ['mid', 0.92, 0.85, 0.01],
  'espresso': ['high', 0.88, 1, 0], 'matchalatte': ['high', 0.96, 1, 0], 'gluhwein': ['high', 0.9, 0.52, 0.07], 'tea-orange': ['high', 0.82, 0.49, -0.03],
  'red-arrow': ['high', 0.92, 0.7, 0.02], 'iced-americano': ['high', 0.98, 0.7, 0],
}
/** The shop's own photo session: one cup, one camera. */
const SESSION: Stand = ['low', 1, 0.61, 0]

const bundled: Record<string, { w: number; h: number }> = CUTS
/** The size of a drink's picture without its background: the owner's (own.ts), or the build's. None for a photo that kept its background. */
export const cutOf = (p: Pick<Product, 'id' | 'photo'>): { w: number; h: number } | null => (p.photo ? own(p.photo) : Object.hasOwn(bundled, shotOf(p.id)) ? bundled[shotOf(p.id)] : null)

/** An uploaded photo brings its own stand (own.ts). */
const known = (p: Product) => (p.photo ? own(p.photo)?.stand : Object.hasOwn(SHOTS, p.id) ? SESSION : STANDS[p.id])
/** No picture at all: a drawn cup (Drink.tsx). box: where it is in its drawing, x, y, width and height, so that it stands like any picture. */
const DRAWN: Record<Product['art']['v'], { box: number[]; stand: Stand }> = {
  cup: { box: [12, 90, 136, 96], stand: ['low', 0.72, 1, 0] }, espresso: { box: [28, 118, 104, 66], stand: ['low', 0.52, 1, 0] }, mug: { box: [37, 62, 112, 116], stand: ['low', 0.88, 0.6, -0.11] },
  glass: { box: [26, 16, 110, 170], stand: ['low', 0.95, 0.58, -0.01] }, tall: { box: [26, 0, 110, 186], stand: ['low', 1, 0.58, -0.01] },
}
export const drawn = (p: Product) => DRAWN[p.art.v]
const CARD: Stand = ['low', 0.9, 0.9, 0], CARD_WIDE = 0.8 // a photo that kept its background is a card on the podium, 4 to 5 (.nx-round in steklo.css)
export const poseOf = (p: Product): Pose => known(p)?.[0] ?? 'low'

/** In cups. tall, wide: the picture's height and width; sink: how far its lower edge is under the middle of the foot; x: its shift to the
 *  side; foot: the width of what it stands on. */
export function standOf(p: Product) {
  const at = known(p), [pose, tall, foot, x] = at ?? (p.photo ? CARD : drawn(p).stand), c = at && cutOf(p), [, , w, h] = drawn(p).box
  const wide = tall * (c ? c.w / c.h : p.photo ? CARD_WIDE : w / h), base = foot * wide
  return { tall, wide, sink: (base / 2) * TILT[pose], x: -x * wide, foot: base, tilt: TILT[pose], saucer: foot === 1 }
}
/** The same for steklo.css, with the pictures of its set. off: x in the picture's own width. pod: how much larger or smaller the grey
 *  podium is, so that every drink has as much of it in front; cast: the same for the long shadow. */
export function standing(p: Product): CSSProperties {
  const s = standOf(p), pose = poseOf(p), at = setOf(p, pose), mine = hasSet(p), n = (v: number) => +v.toFixed(4)
  return {
    '--tall': s.tall, '--sink': n(s.sink), '--x': n(s.x), '--off': n(s.x / s.wide), '--foot': n(s.foot * (s.saucer ? 0.8 : 1)), '--tilt': n(s.tilt),
    '--pod': mine ? 1 : n(within(0.8, (s.sink + RIM[pose]) / (s.tilt * NEARER * POD), 1.25)), '--cast': mine ? 1 : n(within(1, s.foot / 0.4, 1.45)),
    '--shade': `url(${set(`${at}-cast`)})`, '--seat': `url(${set(`${at}-s`)})`,
  } as CSSProperties
}
const within = (a: number, v: number, b: number) => Math.min(b, Math.max(a, v))

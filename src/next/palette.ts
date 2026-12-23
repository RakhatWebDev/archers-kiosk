// «Құрақ», the kiosk's one look: a patchwork quilt. Every drink has four cloths, picked by eye against its cut-out
// photo: the ground it is sewn on, two partners and a pale one that goes behind the cup.
import type { CSSProperties } from 'react'
import type { CatId, Product } from '../data'
import { MOD_COLOR } from '../fx/anchors'

/** The face of the big words (next.css --face). It has the Kazakh letters. */
export const FACE = { name: 'Montserrat', weight: 800, track: -0.04 }
export type Four = readonly [string, string, string, string]

const FAMILY = {
  amber: ['espresso', 'flatwhite', 'shake-banana'], red: ['americano', 'red-arrow', 'lem-cherry'], terra: ['cappuccino', 'hotchoc', 'iced-urbech'],
  sand: ['latte', 'iced-latte', 'glace'], plum: ['raf', 'frappe', 'berry-target', 'gluhwein'], cocoa: ['mocha', 'cocoa', 'iced-americano', 'shake-choc'],
  green: ['matchalatte', 'iced-matcha'], teal: ['tea-kazakh', 'tropic-archer', 'tea-pineapple'], pink: ['tea-fruit', 'lem-raspberry', 'shake-straw'],
  lime: ['lem-kiwi', 'green-arrow', 'tea-tashkent'], blue: ['espresso-tonic', 'shake-plombir'], orange: ['tea-orange', 'bumble'],
} as const
type Family = keyof typeof FAMILY
const OF = Object.fromEntries(Object.entries(FAMILY).flatMap(([f, ids]) => ids.map((id) => [id, f]))) as Record<string, Family>
const BY_CAT: Record<CatId, Family> = { coffee: 'terra', hot: 'cocoa', tea: 'teal', lemonade: 'pink', cold: 'blue', smoothie: 'lime', shake: 'plum' }

/** The ground, the partner, the pale cloth, the accent. */
const FOURS: Record<Family, Four> = {
  amber: ['#F2A541', '#C23A1E', '#FCE9C6', '#1E4E57'], red: ['#AE1E2B', '#F4B23E', '#FBE3CF', '#4A1230'], terra: ['#E8743F', '#1D5C63', '#FBE3C4', '#8A1F2E'],
  sand: ['#EDC58E', '#B5422C', '#FFF4E0', '#2F5D50'], plum: ['#6B2346', '#EE8A5B', '#F9DDD0', '#E0A92F'], cocoa: ['#6E2F20', '#E8A13C', '#F8E2C8', '#2C7A76'],
  green: ['#24644A', '#F0B93F', '#F5EDD2', '#D2502E'], teal: ['#0F656D', '#F28C4A', '#EAF1DD', '#F2C14E'], pink: ['#F4ABA3', '#A81E3A', '#FFF0E6', '#2B5F75'],
  lime: ['#CFD250', '#1F6B4B', '#FBF6D8', '#E0602E'], blue: ['#28659C', '#F4C04A', '#E6F1F4', '#D4452E'], orange: ['#F0842F', '#8C1D33', '#FFE9CC', '#1F5E6B'],
}
type Dyed = Pick<Product, 'id' | 'cat'>
export const fourOf = (p: Dyed): Four => FOURS[OF[p.id] ?? BY_CAT[p.cat] ?? 'terra']
const vars = (four: Four) => ({ '--c': four[0], '--c1': four[1], '--c2': four[2], '--c3': four[3], '--on': inkOn(four[0]) }) as CSSProperties
/** A drink's cloths as CSS variables: --c is its ground, --on the text on it, --c1..3 the partners. */
export const dye = (p: Dyed) => vars(fourOf(p))
/** The same for a patch with no drink on it: the cloths take turns. */
export const dyeAt = (i: number) => vars(Object.values(FOURS)[(i * 5) % 12])

/** Milk or syrup as it looks in a jug. */
export const modColor = (id: string) => MOD_COLOR[id] ?? '#CB832C'

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const CREAM = '#FFF6E6'
export const DARK = '#1D2430'
/** The text colour on a drink's ground: whichever of the two reads better (WCAG contrast). */
export function inkOn(hex: string) {
  const l = luminance(hex)
  return (luminance(CREAM) + 0.05) / (l + 0.05) >= (l + 0.05) / (luminance(DARK) + 0.05) ? CREAM : DARK
}

/** The splash's order: hits and the season first, then one drink a category at a time, so the colours keep changing. */
export function parade(products: readonly Product[]): Product[] {
  const on = products.filter((p) => !p.off)
  const lead = on.filter((p) => p.badge)
  const rest = new Map<CatId, Product[]>()
  for (const p of on) if (!p.badge) rest.set(p.cat, [...(rest.get(p.cat) ?? []), p])
  const out = [...lead]
  for (let i = 0; [...rest.values()].some((a) => i < a.length); i++) for (const a of rest.values()) if (a[i]) out.push(a[i])
  return out
}

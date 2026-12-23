// The kiosk's looks, side by side for the preview: one kiosk, four design systems. A look is a class on the root
// (looks.css), a face for the big words, a palette of four for every drink and a ground of its own (liquid.ts).
import type { CSSProperties } from 'react'
import type { Product } from '../data'
import { colorOf, inkOn } from './palette'

export const LOOKS = [
  { id: 'base', name: 'Прежний', face: 'Oswald', weight: 700, track: 0, upper: true },
  { id: 'kurak', name: 'Құрақ', face: 'Montserrat', weight: 800, track: -0.04, upper: false },
  { id: 'dala', name: 'Дала', face: 'Geologica', weight: 800, track: -0.035, upper: false },
  { id: 'glass', name: 'Стекло', face: 'Golos Text', weight: 600, track: -0.045, upper: false },
] as const
export type Look = (typeof LOOKS)[number]
export type LookId = Look['id']
export type Four = readonly [string, string, string, string]

const FAMILY = {
  amber: ['espresso', 'flatwhite', 'shake-banana'], red: ['americano', 'red-arrow', 'lem-cherry'], terra: ['cappuccino', 'hotchoc', 'iced-urbech'],
  sand: ['latte', 'iced-latte', 'glace'], plum: ['raf', 'frappe', 'berry-target', 'gluhwein'], cocoa: ['mocha', 'cocoa', 'iced-americano', 'shake-choc'],
  green: ['matchalatte', 'iced-matcha'], teal: ['tea-kazakh', 'tropic-archer', 'tea-pineapple'], pink: ['tea-fruit', 'lem-raspberry', 'shake-straw'],
  lime: ['lem-kiwi', 'green-arrow', 'tea-tashkent'], blue: ['espresso-tonic', 'shake-plombir'], orange: ['tea-orange', 'bumble'],
} as const
type Family = keyof typeof FAMILY
const OF = Object.fromEntries(Object.entries(FAMILY).flatMap(([f, ids]) => ids.map((id) => [id, f]))) as Record<string, Family>
const BY_CAT: Record<string, Family> = { coffee: 'terra', hot: 'cocoa', tea: 'teal', lemonade: 'pink', cold: 'blue', smoothie: 'lime', shake: 'plum' }

/** kurak: the cloth, its three partners. dala: the sky above, its glow, the sun, the land. glass: the deep, two lights, a glint. */
const FOURS: Record<Exclude<LookId, 'base'>, Record<Family, Four>> = {
  kurak: {
    amber: ['#F2A541', '#C23A1E', '#FCE9C6', '#1E4E57'], red: ['#AE1E2B', '#F4B23E', '#FBE3CF', '#4A1230'], terra: ['#E8743F', '#1D5C63', '#FBE3C4', '#8A1F2E'],
    sand: ['#EDC58E', '#B5422C', '#FFF4E0', '#2F5D50'], plum: ['#6B2346', '#EE8A5B', '#F9DDD0', '#E0A92F'], cocoa: ['#6E2F20', '#E8A13C', '#F8E2C8', '#2C7A76'],
    green: ['#24644A', '#F0B93F', '#F5EDD2', '#D2502E'], teal: ['#0F656D', '#F28C4A', '#EAF1DD', '#F2C14E'], pink: ['#F4ABA3', '#A81E3A', '#FFF0E6', '#2B5F75'],
    lime: ['#CFD250', '#1F6B4B', '#FBF6D8', '#E0602E'], blue: ['#28659C', '#F4C04A', '#E6F1F4', '#D4452E'], orange: ['#F0842F', '#8C1D33', '#FFE9CC', '#1F5E6B'],
  },
  dala: {
    amber: ['#D0682A', '#FFD48A', '#FFF3CF', '#6E2531'], red: ['#8E1F3B', '#F2694A', '#FFC98A', '#3A0F26'], terra: ['#CB4B3A', '#FFB784', '#FFE9C4', '#5C1F36'],
    sand: ['#B9703E', '#FCE0B5', '#FFF8E2', '#6B3A30'], plum: ['#4B2466', '#D9628A', '#FFC99A', '#27123F'], cocoa: ['#5B2A3C', '#D9774F', '#FFD79F', '#2B1524'],
    green: ['#1B665F', '#B9D98A', '#FFF5BE', '#103E3E'], teal: ['#0F5C78', '#7CCFC4', '#FFF2C8', '#0B3347'], pink: ['#CF4F78', '#FFC4B0', '#FFF2D8', '#5E1C4B'],
    lime: ['#3F8155', '#E9E58B', '#FFF9CF', '#1B4F42'], blue: ['#23509A', '#8FC4EA', '#FFF1CF', '#14295C'], orange: ['#D44A22', '#FFB65C', '#FFEFB8', '#641E32'],
  },
  glass: {
    amber: ['#8A3B12', '#F08A24', '#D9481C', '#FFC66B'], red: ['#6E0F2C', '#E0283E', '#FF6B3D', '#FFB08A'], terra: ['#8A2340', '#FF7F3F', '#E8406A', '#FFD3A6'],
    sand: ['#7A3B3F', '#E79A4F', '#D25C6A', '#FFE3B4'], plum: ['#3C1259', '#A0329B', '#E0487A', '#FFA6C4'], cocoa: ['#4A1838', '#C8463F', '#8A3392', '#FFB184'],
    green: ['#0C4A3C', '#1F9A68', '#0F7F8C', '#B6F0A0'], teal: ['#07405A', '#0E93A0', '#1C6BC4', '#9DF2E0'], pink: ['#7A1650', '#E84682', '#FF7E5C', '#FFC9D6'],
    lime: ['#2D5A17', '#6FA326', '#159A72', '#EEFF9C'], blue: ['#12256B', '#2D6BE4', '#6A3FD0', '#9FD8FF'], orange: ['#7D1E12', '#FF6A2B', '#E8306A', '#FFD08A'],
  },
}

export function fourOf(look: LookId, p: Pick<Product, 'id' | 'cat'>): Four {
  if (look !== 'base') return FOURS[look][OF[p.id] ?? BY_CAT[p.cat] ?? 'terra']
  const c = colorOf(p)
  return [c, c, c, c]
}
/** The text on a drink's ground. Glass and the steppe's sky are always dark enough for cream. */
export const inkFor = (look: LookId, p: Pick<Product, 'id' | 'cat'>) => (look === 'glass' ? '#FFFFFF' : look === 'dala' ? '#FFF8EC' : inkOn(fourOf(look, p)[0]))
/** A drink's colours as CSS variables: --c is its ground, --on the text on it, --c1..3 the partners. */
export function dye(look: LookId, p: Pick<Product, 'id' | 'cat'>): CSSProperties {
  const [c, c1, c2, c3] = fourOf(look, p)
  return { '--c': c, '--c1': c1, '--c2': c2, '--c3': c3, '--on': inkFor(look, p) } as CSSProperties
}

/** The look in the address (?look=dala), so a link opens the same one. */
export const lookNow = (): Look => LOOKS.find((l) => l.id === new URLSearchParams(location.search).get('look')) ?? LOOKS[0]
export function keepLook(id: LookId) {
  const u = new URL(location.href)
  u.searchParams.set('look', id)
  history.replaceState(history.state, '', u)
}

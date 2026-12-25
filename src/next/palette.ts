// The colours of a drink, four in every look (looks.ts), picked by eye against its cut-out photo.
import type { CSSProperties } from 'react'
import type { CatId, Product } from '../data'
import { MOD_COLOR } from '../fx/anchors'
import type { LookId } from './looks'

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

const KURAK: Record<Family, Four> = { // the ground, the partner, the pale cloth, the accent
  amber: ['#F2A541', '#C23A1E', '#FCE9C6', '#1E4E57'], red: ['#AE1E2B', '#F4B23E', '#FBE3CF', '#4A1230'], terra: ['#E8743F', '#1D5C63', '#FBE3C4', '#8A1F2E'],
  sand: ['#EDC58E', '#B5422C', '#FFF4E0', '#2F5D50'], plum: ['#6B2346', '#EE8A5B', '#F9DDD0', '#E0A92F'], cocoa: ['#6E2F20', '#E8A13C', '#F8E2C8', '#2C7A76'],
  green: ['#24644A', '#F0B93F', '#F5EDD2', '#D2502E'], teal: ['#0F656D', '#F28C4A', '#EAF1DD', '#F2C14E'], pink: ['#F4ABA3', '#A81E3A', '#FFF0E6', '#2B5F75'],
  lime: ['#CFD250', '#1F6B4B', '#FBF6D8', '#E0602E'], blue: ['#28659C', '#F4C04A', '#E6F1F4', '#D4452E'], orange: ['#F0842F', '#8C1D33', '#FFE9CC', '#1F5E6B'],
}
const VITRINA: Record<Family, Four> = { // the glaze, its lighter tile, the stone of the shelf, the dark tiles over it
  amber: ['#C2701B', '#E39C3A', '#FBEFD9', '#5E2A14'], red: ['#9C1F2A', '#BE3F3B', '#FBEBDD', '#3E0E1C'], terra: ['#AE432B', '#D06D48', '#FCEBDA', '#4F1B1B'],
  sand: ['#C99C65', '#DFBC88', '#FFF5E3', '#6E4328'], plum: ['#5B2447', '#803C66', '#F7E4E6', '#2A0F26'], cocoa: ['#5E2C20', '#84482F', '#F7E6D6', '#2C120E'],
  green: ['#1F5C46', '#3F8564', '#F3F0DC', '#0E3129'], teal: ['#0F5A66', '#2F858E', '#EAF3EC', '#07323C'], pink: ['#E09A95', '#EDB4AB', '#FFF1EC', '#8B2F49'],
  lime: ['#A4AE3E', '#BDC663', '#F8F6DC', '#37491B'], blue: ['#1F4E86', '#4279B2', '#E9F1F6', '#0F2A50'], orange: ['#B8481A', '#E27838', '#FFEEDC', '#5E1F17'],
}
const TAMGALY: Record<Family, Four> = { // the rock in the sun, in the shade, the pecked line, the desert varnish
  amber: ['#DE9230', '#9A4A2C', '#FFE3A8', '#4B2130'], red: ['#B8322B', '#6A1D3C', '#FFC08A', '#34102A'], terra: ['#CC5532', '#7E2B3F', '#FFD2A0', '#401A34'],
  sand: ['#DDB680', '#A66F55', '#FFF3D6', '#5B3A44'], plum: ['#7B3B6B', '#432259', '#FFC3BA', '#23123A'], cocoa: ['#8C4A35', '#4F2435', '#F3C79C', '#2A1322'],
  green: ['#377853', '#1B4A4E', '#DDEBA8', '#0E2E38'], teal: ['#1A757C', '#174A68', '#CFF0DA', '#0C2C46'], pink: ['#E28D90', '#95426C', '#FFE6D2', '#4E1F4B'],
  lime: ['#B4B848', '#5C7C44', '#FBF8BE', '#26443A'], blue: ['#34679F', '#2A3F80', '#CFE9F5', '#161F4E'], orange: ['#D35A20', '#8F2B34', '#FFDC9C', '#4A1530'],
}
const SVET: Record<Family, Four> = { // the wood of the wall, the light of the ring, its core, the dark lacquer of the ring
  amber: ['#3A2016', '#FF9A2A', '#FFE0A0', '#1E0E0A'], red: ['#3A1A16', '#FF5030', '#FFCBA6', '#1E0A0A'], terra: ['#3B1E17', '#FF7A2A', '#FFD49A', '#1F0D0A'],
  sand: ['#3C261A', '#FFB95E', '#FFEBC4', '#20120B'], plum: ['#381A1A', '#FF5B5E', '#FFCDB8', '#1E0B0C'], cocoa: ['#37201A', '#FF8736', '#FFD8A8', '#1D0E0A'],
  green: ['#2C2619', '#C6D64E', '#F6F3B4', '#16130B'], teal: ['#2A2620', '#7FDCB4', '#E6F6D2', '#13130F'], pink: ['#3A1E1B', '#FF806E', '#FFDCC6', '#200E0C'],
  lime: ['#302718', '#E8DC46', '#FFF6B4', '#19130A'], blue: ['#2A2526', '#9CC8F6', '#EEF3EC', '#141012'], orange: ['#3B1D12', '#FF8418', '#FFDC96', '#200E07'],
}
const STAKAN: Record<Family, Four> = { // the paper cup, its shaded side, the sticker, the print
  amber: ['#B4481C', '#8A3012', '#FFF3E2', '#6B1F12'], red: ['#8C1631', '#650C22', '#FFF1EC', '#650C22'], terra: ['#BE1E2D', '#8F1020', '#FFF4EA', '#7A1026'],
  sand: ['#F0DCBF', '#CFAE84', '#FFFAF2', '#7A1026'], plum: ['#4F1436', '#340A24', '#FFEFF2', '#4F1436'], cocoa: ['#6A2A1E', '#481710', '#FFF1E4', '#5A2016'],
  green: ['#2B6343', '#17432C', '#F8F6E2', '#1D4A32'], teal: ['#135C66', '#0A3E47', '#F1F7EE', '#0F4650'], pink: ['#F3A0A6', '#D36C7C', '#FFF7F4', '#8C1631'],
  lime: ['#CDD062', '#9DA338', '#FDFCEB', '#3F5420'], blue: ['#2A5A92', '#193D68', '#F1F6FA', '#1C4270'], orange: ['#F0922F', '#C96512', '#FFF6E6', '#8A2A10'],
}
const VECHER: Record<Family, Four> = { // the signboard, the light in the windows, the walls in it, the night
  amber: ['#4A1822', '#F0922E', '#FFE2AC', '#1E0A14'], red: ['#5C0F22', '#E8573A', '#FFD8BC', '#220812'], terra: ['#47102A', '#EA7A3E', '#FFDDB4', '#1E0818'],
  sand: ['#4B1B2C', '#EDA860', '#FFEBCB', '#200C17'], plum: ['#3C0F38', '#E8648C', '#FFD6D2', '#190719'], cocoa: ['#40161E', '#E0793C', '#FFDDB8', '#1C0A10'],
  green: ['#123A30', '#C8C24E', '#F6F0BE', '#081C1B'], teal: ['#0D3B4A', '#F0A052', '#EAF2D4', '#061C28'], pink: ['#5E1A3C', '#F58C8E', '#FFE4DA', '#260B1C'],
  lime: ['#2C3F1C', '#D8CC4C', '#FBF6C4', '#121D10'], blue: ['#17305E', '#F2B05E', '#E8EFF2', '#0A152E'], orange: ['#5E1E1C', '#F58A2C', '#FFE0A6', '#260C10'],
}
const STEKLO: Record<Family, Four> = { // the wall of the studio, its lit side, the light, the shade the glass is tinted with
  amber: ['#B8701C', '#EDA03A', '#FFE9C4', '#3A1C08'], red: ['#96202A', '#DE4B46', '#FFDCD2', '#33080C'], terra: ['#A84C28', '#E87F4C', '#FFE2CE', '#34120A'],
  sand: ['#AC6535', '#EBA262', '#FFEBD6', '#371A0C'], plum: ['#8A2350', '#D94E88', '#FFDCE8', '#300A1C'], cocoa: ['#7C3322', '#CF6242', '#FFE0D0', '#2A0D08'],
  green: ['#3F7440', '#74BC62', '#EAF5D6', '#0F2712'], teal: ['#1E6E74', '#46B3B3', '#DDF5F0', '#06262A'], pink: ['#B44A68', '#F07E98', '#FFE4E8', '#3C1020'],
  lime: ['#6F8026', '#B5C944', '#F8F8D2', '#222A08'], blue: ['#33689A', '#62A9E0', '#E2F0FA', '#0B2238'], orange: ['#BC5418', '#F58A3C', '#FFE6CC', '#3A1606'],
}
/** What is in the glass, from its top down: foam or crema, then the drink, then what lies at the bottom. */
const SLOI: Record<string, Four> = {
  espresso: ['#EDBE7A', '#A65A2A', '#5A2A17', '#2B120C'], americano: ['#E39A5C', '#8A3B1E', '#4A1D12', '#210C08'], cappuccino: ['#FBE9D0', '#E8B582', '#A9602F', '#4A1F12'],
  latte: ['#FFF1DC', '#F0C99B', '#C88750', '#6B3319'], raf: ['#FFE9DF', '#F3BE9F', '#D2875F', '#7E3E2A'], mocha: ['#F9E3CF', '#B96F47', '#6B2F1D', '#30110B'], flatwhite: ['#F6D9AE', '#D99C5C', '#97552A', '#4B2312'],
  hotchoc: ['#FAD9BE', '#B8623A', '#74301C', '#3A140D'], cocoa: ['#F6CDB0', '#C4734C', '#8B3F28', '#4D1D14'], gluhwein: ['#F9AE6C', '#C22B3F', '#7C1236', '#3E0A26'], matchalatte: ['#F1F4D5', '#BFD48A', '#6FA04B', '#24592F'],
  'tea-orange': ['#FFD37A', '#FF9A3D', '#E85D25', '#8E2119'], 'tea-pineapple': ['#FFF09B', '#FBCB3D', '#E99A1F', '#1C6E54'], 'tea-tashkent': ['#F7F0A6', '#D5D654', '#8FB03A', '#225A39'], 'tea-kazakh': ['#FBE3C0', '#E0A05C', '#B05A2C', '#5E2417'], 'tea-fruit': ['#FFD9CF', '#FF9A8C', '#E2476A', '#8A1C4E'],
  'red-arrow': ['#FFD0C9', '#FF7C78', '#E0314F', '#8E1139'], 'tropic-archer': ['#FFE27A', '#FFA63E', '#F0605A', '#0A6A73'], 'lem-raspberry': ['#FFD9E2', '#FF8FB0', '#E93A74', '#8E1450'], 'lem-cherry': ['#FFC9CF', '#F2566F', '#B5173F', '#5C0A2B'], 'lem-kiwi': ['#F2FAC0', '#BEE05A', '#5FAE46', '#175B3D'],
  'iced-latte': ['#FFF0DA', '#E9BE8C', '#B4703C', '#5A2A18'], 'iced-americano': ['#F2B36B', '#B4602C', '#64301B', '#2D130D'], bumble: ['#6E2A15', '#D9622A', '#FF9B2E', '#FFD05E'], 'iced-urbech': ['#F6E0C0', '#D3A064', '#8E5A33', '#43241A'],
  'espresso-tonic': ['#6A2A17', '#C77A3D', '#F2D7A0', '#D6EEF0'], 'iced-matcha': ['#2F7440', '#9CC66B', '#E9F0CF', '#FFFBEF'], frappe: ['#FFF3E2', '#DDAA7C', '#A4673F', '#5F3322'], glace: ['#FFF6E4', '#F0CF9F', '#A8653A', '#41190F'],
  'green-arrow': ['#EAF7A8', '#A9D94C', '#4FA84A', '#0F5A43'], 'berry-target': ['#FFC8DE', '#E76AA6', '#9B2F86', '#4B1766'],
  'shake-plombir': ['#FDFBF4', '#E2F0F8', '#B9DAEE', '#6FB0D8'], 'shake-choc': ['#FBE4D3', '#C98A66', '#8A4B34', '#4A2118'], 'shake-straw': ['#FFF0F0', '#FFB9C4', '#F47A95', '#B02C55'], 'shake-banana': ['#FFF9D9', '#FFE88C', '#FFCB45', '#F0992B'],
}
const SLOI_CAT: Record<CatId, string> = { coffee: 'latte', hot: 'cocoa', tea: 'tea-kazakh', lemonade: 'lem-raspberry', cold: 'iced-latte', smoothie: 'berry-target', shake: 'shake-straw' }
const BY_LOOK = { kurak: KURAK, vitrina: VITRINA, tamgaly: TAMGALY, svet: SVET, stakan: STAKAN, vecher: VECHER, steklo: STEKLO }

type Dyed = Pick<Product, 'id' | 'cat'>
export const fourOf = (look: LookId, p: Dyed): Four => (look === 'sloi' ? SLOI[p.id] ?? SLOI[SLOI_CAT[p.cat]] ?? SLOI.latte : BY_LOOK[look][OF[p.id] ?? BY_CAT[p.cat] ?? 'terra'])
export const vars = (four: Four) => ({
  '--c': four[0], '--c1': four[1], '--c2': four[2], '--c3': four[3], '--on': inkOn(four[0]), '--on3': inkOn(four[3]),
  '--lit': `color-mix(in oklab, ${four[0]}, ${four[1]} 72%)`, '--glass': `color-mix(in srgb, ${four[3]} 60%, transparent)`, // «Стекло»: the wall of a drink with no set of its own, a pane over it
}) as CSSProperties
/** A drink's colours as CSS variables: --c is its ground, --on the text on it, --c1..3 the partners, --on3 the text on --c3. */
export const dye = (look: LookId, p: Dyed) => vars(fourOf(look, p))
/** The same where there is no drink: the colours take turns. */
export const dyeAt = (look: LookId, i: number) => vars(look === 'sloi' ? SLOI[TURN[i % TURN.length]] : Object.values(BY_LOOK[look])[(i * 5) % 12])
const TURN = ['lem-raspberry', 'iced-latte', 'tropic-archer', 'matchalatte', 'berry-target', 'tea-orange', 'lem-kiwi', 'gluhwein', 'espresso', 'shake-banana', 'red-arrow', 'tea-pineapple']

/** The glass with milk and syrup in it: the milk colours the second layer, a syrup sinks to the bottom. */
export function stir(four: Four, mods: readonly string[], groupOf: (id: string) => string | undefined): Four {
  const milk = mods.find((m) => groupOf(m) === 'milk'), rest = mods.filter((m) => groupOf(m) !== 'milk')
  if (!mods.length) return four
  return [four[0], milk ? blend(four[1], modColor(milk), 0.55) : four[1], rest.length > 1 ? blend(four[2], modColor(rest[1]), 0.75) : four[2], rest.length ? blend(four[3], modColor(rest[0]), 0.8) : four[3]]
}
const blend = (a: string, b: string, k: number) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('')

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

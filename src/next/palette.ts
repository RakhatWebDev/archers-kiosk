// The colour each drink floods the stage with: picked by eye against its cut-out photo, so the cup always stands out.
import type { CatId, Product } from '../data'
import { MOD_COLOR } from '../fx/anchors'

const BY_ID: Record<string, string> = {
  espresso: '#E9A23B', americano: '#A3161D', cappuccino: '#E58A4E', latte: '#F0BE8C', raf: '#8C3B2A', mocha: '#BC4420', flatwhite: '#F2C14E',
  hotchoc: '#F4A259', cocoa: '#BE4A33', gluhwein: '#F29A2E', matchalatte: '#2F6B45',
  'tea-orange': '#CC3C1A', 'tea-pineapple': '#0E7C66', 'tea-tashkent': '#F1CF45', 'tea-kazakh': '#14606E', 'tea-fruit': '#F6B7A2',
  'red-arrow': '#FFC3B5', 'tropic-archer': '#0A7B87', 'lem-raspberry': '#FFD449', 'lem-cherry': '#F8C6D0', 'lem-kiwi': '#17683E',
  'iced-latte': '#E2B184', 'iced-americano': '#F5B52E', bumble: '#2B6C96', 'iced-urbech': '#A94E28', 'espresso-tonic': '#2B776D', 'iced-matcha': '#F6B3C1', frappe: '#CB3C29', glace: '#EBB49C',
  'green-arrow': '#F6D55C', 'berry-target': '#1F7A78',
  'shake-plombir': '#3F93BD', 'shake-choc': '#F5B49E', 'shake-straw': '#74C5C0', 'shake-banana': '#E4553F',
}
const BY_CAT: Record<CatId, string> = { coffee: '#E58A4E', hot: '#C9523A', tea: '#0E7C66', lemonade: '#FFD449', cold: '#2B6C96', smoothie: '#1F7A78', shake: '#74C5C0' }

export const colorOf = (p: Pick<Product, 'id' | 'cat'>) => BY_ID[p.id] ?? BY_CAT[p.cat] ?? '#A3161D'

/** Milk or syrup as it looks in a jug. */
export const modColor = (id: string) => MOD_COLOR[id] ?? '#CB832C'

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(lin)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const CREAM = '#FFF6E9'
export const DARK = '#2A0D10'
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

// The studio backdrop behind each drink: a deep tone of the drink itself, so the lit cup is the brightest thing on the
// screen and one text colour reads on all of them.
import type { CatId, Product } from '../data'

const BY_ID: Record<string, string> = {
  espresso: '#74461D', americano: '#5A1A1A', cappuccino: '#84492B', latte: '#80593A', raf: '#5C2D24', mocha: '#66301F', flatwhite: '#74562C',
  hotchoc: '#7C4526', cocoa: '#663027', gluhwein: '#701D2B', matchalatte: '#2D4D37', 'tea-orange': '#8F3D1A', 'tea-pineapple': '#20564A', 'tea-tashkent': '#6E5A18',
  'tea-kazakh': '#1F4650', 'tea-fruit': '#83373C', 'red-arrow': '#8E2234', 'tropic-archer': '#13505A', 'lem-raspberry': '#85243F', 'lem-cherry': '#6C1C30', 'lem-kiwi': '#315630',
  'iced-latte': '#745238', 'iced-americano': '#4A2F22', bumble: '#93491A', 'iced-urbech': '#70452B', 'espresso-tonic': '#264D53', 'iced-matcha': '#3D5837', frappe: '#743A2D', glace: '#64493C',
  'green-arrow': '#3E5A27', 'berry-target': '#49284C', 'shake-plombir': '#30526A', 'shake-choc': '#4D3027', 'shake-straw': '#933848', 'shake-banana': '#7F601C',
}
const BY_CAT: Record<CatId, string> = { coffee: '#74461D', hot: '#7C4526', tea: '#20564A', lemonade: '#85243F', cold: '#4A2F22', smoothie: '#3E5A27', shake: '#30526A' }

export const colorOf = (p: Pick<Product, 'id' | 'cat'>) => BY_ID[p.id] ?? BY_CAT[p.cat] ?? '#5A1A1A'

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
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

// The cart's «Добавить что-нибудь ещё?»: a few drinks unlike what is already in it. Pure; the live menu comes in.
import type { CatId, Product } from './data'

export const SUGGEST_MAX = 3

/**
 * Drinks a guest can order now that are not in the cart, one per category: categories the cart has nothing from come
 * first, within them the ones with a hit, then with a seasonal drink, then the menu's order. Empty for an empty cart.
 */
export function suggest(products: readonly Product[], inCart: readonly string[], max = SUGGEST_MAX): Product[] {
  if (!inCart.length) return []
  const mine = new Set(inCart)
  const has = new Set<CatId>(products.filter((p) => mine.has(p.id)).map((p) => p.cat))
  const rank = (p: Product) => (p.badge === 'hit' ? 0 : p.badge === 'season' ? 1 : 2)
  const best = new Map<CatId, Product>()
  for (const p of products) {
    if (p.off || mine.has(p.id)) continue
    const b = best.get(p.cat)
    if (!b || rank(p) < rank(b)) best.set(p.cat, p)
  }
  // sort is stable: equal ranks keep the menu's order
  return [...best.values()].sort((a, b) => Number(has.has(a.cat)) - Number(has.has(b.cat)) || rank(a) - rank(b)).slice(0, max)
}

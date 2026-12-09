// «Хиты и сезонное»: the drinks the menu's ribbon shows. Pure: Kiosk.tsx passes the live menu (PRODUCTS), so a stop-list,
// an archive or a badge change shows after the menu re-reads, like the rest of the menu; no copy is kept here.
import type { Product } from './data'

/** Fewer than this and the ribbon is not shown: one card is no row to swipe. */
export const RIBBON_MIN = 2

/**
 * The live menu's hits, then its seasonal drinks, each in the menu's own order; only drinks a guest can order now
 * (not stop-listed; an archived drink is not in the live menu at all). Empty when fewer than RIBBON_MIN.
 */
export function ribbonDrinks(products: readonly Product[]): Product[] {
  const live = products.filter((p) => !p.off)
  const picked = [...live.filter((p) => p.badge === 'hit'), ...live.filter((p) => p.badge === 'season')]
  return picked.length >= RIBBON_MIN ? picked : []
}

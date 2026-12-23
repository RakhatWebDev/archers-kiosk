// «Стекло»: which drinks have a studio set of their own (public/photos/set), made for the shop's own cups.
import type { Product } from '../data'

export const OWN = ['iced-latte', 'berry-target', 'shake-choc']

/** The drinks the splash shows: those with a set of their own, or all of them when none of those is on sale. */
export function stars(all: Product[]): Product[] {
  const own = all.filter((p) => OWN.includes(p.id) && !p.photo)
  return own.length ? own : all
}

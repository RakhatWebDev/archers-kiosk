// «Стекло»: which drinks have a studio set of their own (public/photos/set), made for the shop's own cups.
import type { Product } from '../data'

export const OWN = ['iced-latte', 'berry-target', 'shake-choc']

/** A picture of a set. NAME is the empty studio, NAME-near the same around the cup and sharper, NAME-cast the cup's long shadow. */
export const file = (name: string) => `${import.meta.env.BASE_URL}photos/set/${name}.webp`

export const hasSet = (p: Product) => OWN.includes(p.id) && !p.photo

/** The drinks the splash shows: those with a set of their own, or all of them when none of those is on sale. */
export function stars(all: Product[]): Product[] {
  const own = all.filter(hasSet)
  return own.length ? own : all
}

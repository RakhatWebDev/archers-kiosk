// «Стекло»: which drinks have a studio set of their own (photos/set, pics.ts), made for the shop's own cups. The others share
// a grey one, seen from the height their picture was taken from.
import type { Product } from '../data'
import type { Pose } from './stand'

export const OWN = ['iced-latte', 'berry-target', 'shake-choc']

export const hasSet = (p: Product) => OWN.includes(p.id) && !p.photo

const GREY: Record<Pose, string> = { low: 'plain', mid: 'plain-mid', high: 'plain-high' }
/** The name of the set's pictures (pics.ts). */
export const setOf = (p: Product, pose: Pose, own = hasSet(p)) => (own ? p.id : GREY[pose])

/** The drinks the splash shows: those with a set of their own, or all of them when none of those is on sale. */
export function stars(all: Product[]): Product[] {
  const real = ['red-arrow', 'bumble', 'shake-straw', 'iced-matcha', 'tropic-archer', 'berry-target', 'shake-choc'].flatMap((id) => all.filter((p) => p.id === id && !p.photo)) // a trial: the cups of the photo session
  if (real.length) return real
  const own = all.filter(hasSet)
  return own.length ? own : all
}

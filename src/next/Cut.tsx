// A drink cut out of its photo (public/photos/cut), so it stands on any colour. A drink the build has no cut-out for
// (new in the menu, or with an uploaded photo) shows its photo in a round frame instead.
import { useState } from 'react'
import type { Product } from '../data'
import { photoFiles } from '../photos'
import { Drink } from '../Drink'
import { SIGNS, type Sign } from './signs'
import CUTS from './cuts.json'

const cuts: Record<string, { w: number; h: number }> = CUTS
const hasCut = (p: Product) => !p.photo && Object.hasOwn(cuts, p.id)
const url = (id: string, small: boolean) => `${import.meta.env.BASE_URL}photos/cut/${id}${small ? '-s' : ''}.webp`

export function Cut({ p, small = false, className = '' }: { p: Product; small?: boolean; className?: string }) {
  const [bad, setBad] = useState(0)
  if (hasCut(p) && !bad) {
    const { w, h } = cuts[p.id]
    return <img src={url(p.id, small)} width={w} height={h} alt="" draggable={false} decoding="async" onError={() => setBad(1)} className={`nx-cut ${className}`} />
  }
  const src = photoFiles(p, !small)[Math.max(0, bad - 1)]
  if (src && bad < 4) return <img src={src} alt="" draggable={false} onError={() => setBad((n) => n + 1)} className={`nx-cut nx-round ${className}`} />
  return <Drink art={p.art} className={`nx-cut ${className}`} />
}

/** A sign as a flat picture: milk on coffee. */
export function SignArt({ sign = SIGNS[0], className = '' }: { sign?: Sign; className?: string }) {
  // the markup is this build's own constant (signs.ts), never data from outside
  return <svg viewBox="0 0 200 200" className={`nx-sign ${className}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: sign.art.replaceAll('#000', 'var(--hole)') }} />
}

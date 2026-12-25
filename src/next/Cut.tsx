// A drink cut out of its photo, so it stands on any colour: the build's own picture (photos/cut, pics.ts), or the owner's,
// cut out in the admin (own.ts). An uploaded photo that kept its background is shown whole, in a frame. A drink with no
// photo at all is drawn.
import { useState } from 'react'
import type { Product } from '../data'
import { photoFiles } from '../photos'
import { Drink } from '../Drink'
import { smallOf, srcOf } from './own'
import { cut } from './pics'
import { cutOf, drawn } from './stand'

type Props = { p: Product; small?: boolean; className?: string }

/** A new photo starts anew: what failed to load was the old one. */
export const Cut = (props: Props) => <Picture key={srcOf(props.p.photo ?? '')} {...props} />

function Picture({ p, small = false, className = '' }: Props) {
  const [bad, setBad] = useState(0)
  const next = () => setBad((n) => n + 1), size = cutOf(p)
  const files = size ? (p.photo ? [...(small ? [smallOf(p.photo)] : []), srcOf(p.photo)] : [cut(p.id, small)]) : []
  if (files[bad]) return <img src={files[bad]} width={size!.w} height={size!.h} alt="" draggable={false} decoding="async" onError={next} className={`nx-cut ${className}`} />
  const whole = size && p.photo ? [] : photoFiles(p, !small), src = whole[bad - files.length]
  if (src) return <img src={src} alt="" draggable={false} onError={next} className={`nx-cut nx-round ${className}`} />
  return <Drink art={p.art} box={drawn(p).box.join(' ')} className={`nx-cut nx-drawn ${className}`} />
}

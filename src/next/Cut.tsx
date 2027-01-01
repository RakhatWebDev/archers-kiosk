// A drink cut out of its photo, so it stands on any colour: the build's own picture (photos/cut, pics.ts), or the owner's,
// cut out in the admin (own.ts). An uploaded photo that kept its background is shown whole, in a frame. A drink with no
// photo at all is drawn.
import { useEffect, useState } from 'react'
import type { Product } from '../data'
import { photoFiles } from '../photos'
import { Drink } from '../Drink'
import { atRest, soon } from './busy'
import { smallOf, srcOf } from './own'
import { cut } from './pics'
import { cutOf, drawn } from './stand'

/** atOnce: somebody has just asked for this drink, and a large picture may not keep them waiting. later: it came with the finger,
 *  and the next may come right after it, so the large one waits till the finger rests. */
type Props = { p: Product; small?: boolean; atOnce?: boolean; later?: boolean; className?: string }
const AGAIN_MS = 30_000

/** A new photo starts anew: what failed to load was the old one. */
export const Cut = (props: Props) => <Picture key={srcOf(props.p.photo ?? '')} {...props} />

function Picture({ p, small = false, atOnce = false, later = false, className = '' }: Props) {
  const [bad, setBad] = useState(0)
  const next = () => setBad((n) => n + 1), size = cutOf(p)
  const [sharp, setSharp] = useState(!atOnce) // the large picture may be shown
  const files = size ? (p.photo ? [...(small ? [smallOf(p.photo)] : []), srcOf(p.photo)] : [cut(p.id, small)]) : []
  // The internet may have been gone for a moment, and the kiosk stays on for weeks: the picture that belongs here is asked for again, out of sight.
  const right = files[0] ?? (p.photo ? photoFiles(p, !small)[0] : undefined), lost = !!right && bad > 0 && bad >= files.length
  useEffect(() => {
    if (!lost) return
    const iv = setInterval(() => {
      const img = new Image()
      img.onload = () => setBad(0)
      img.src = right
    }, AGAIN_MS)
    return () => clearInterval(iv)
  }, [lost, right])
  // A large picture takes Safari a good part of a tenth of a second to unpack, and an empty podium is what the guest would see meanwhile. The small
  // one, which the menu has just shown, stands there at once; the large one takes its place when it is ready to be drawn.
  const large = small ? undefined : files[bad], quick = large && !bad ? (p.photo ? smallOf(p.photo) : cut(p.id, true)) : undefined
  useEffect(() => {
    if (sharp || !large || !quick) return
    let off = false
    const done = () => { if (!off) setSharp(true) } // one that fails fails in its place too, and goes the way of those (next)
    const load = () => { const img = new Image(); img.src = large; img.decode().then(done, done) }
    const stop = later ? atRest(load) : soon(load)
    return () => { off = true; stop() }
  }, [sharp, large, quick, later])
  const src0 = quick && !sharp ? quick : files[bad]
  if (src0) return <img src={src0} width={size!.w} height={size!.h} alt="" draggable={false} decoding="async" onError={src0 === files[bad] ? next : () => setSharp(true)} className={`nx-cut ${className}`} />
  const whole = size && p.photo ? [] : photoFiles(p, !small), src = whole[bad - files.length]
  if (src) return <img src={src} alt="" draggable={false} onError={next} className={`nx-cut nx-round ${className}`} />
  return <Drink art={p.art} box={drawn(p).box.join(' ')} className={`nx-cut nx-drawn ${className}`} />
}

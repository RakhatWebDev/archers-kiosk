// «Стекло»: the photo studio a drink stands in. A set is one rendered picture of a wall, a podium and a low sun
// (photos/set, pics.ts), measured in cups: `UP` over the foot of the cup, `DOWN` under it, `HALF` to each side. The cup and
// its set are one world that moves and scales as a whole, so from the splash to a drink's own screen it is the camera that
// steps back. A drink photographed for the kiosk has a set of its own with what it is made of; the others share a grey one,
// dyed in the drink's colour.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Product } from '../data'
import { atRest } from './busy'
import { Yurt } from './Nauryz'
import { Grounds, Tree } from './NewYear'
import { dye } from './palette'
import { set } from './pics'
import { useTheme } from './season'
import { hasSet, setOf } from './sets'
import { poseOf, standOf, standing } from './stand'

const UP = 1.9, DOWN = 2.8, HALF = 1.75
export const UNIT = 560 // the world's own size: px in one cup
const UNDER = 0.25 // what is kept free under a drink on its own screen, in cups: the podium is seen there
const REACH = 0.64 // how far to the side a drink reaches from the middle of its podium, in cups: the fruit tea with its spoon, and a little air

/** What lies around the cup once more, sharper: the heaviest picture of a set. later: the set came with the finger, and the next
 *  may come right after it, so this one waits till the finger rests, as the large photo of the drink does (Cut.tsx). */
function Near({ src, later = false }: { src: string; later?: boolean }) {
  const [here, setHere] = useState(!later)
  useEffect(() => {
    if (here) return
    let off = false
    const done = () => { if (!off) setHere(true) }
    const stop = atRest(() => { const img = new Image(); img.src = src; img.decode().then(done, done) })
    return () => { off = true; stop() }
  }, [here, src])
  return here && <img src={src} alt="" draggable={false} className="near" />
}

/** onCamera: the room changed and the camera went to another place, so a screen's width is another length in the world. */
export function Studio({ on, shelf, cupRef, onCamera, children }: {
  on: boolean; shelf: readonly { p: Product; at: number; kind: string; later?: boolean }[]; cupRef: RefObject<HTMLDivElement | null>; onCamera: () => void; children: ReactNode
}) {
  const told = useRef(onCamera)
  useEffect(() => void (told.current = onCamera))
  const now = shelf.find((s) => s.kind.startsWith('now'))?.p, sink = now ? standOf(now).sink : 0
  const theme = useTheme(), newYear = theme === 'newyear', yurt = theme === 'nauryz'
  const spot = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = spot.current, w = world.current, all = el?.parentElement
    if (!el || !w || !all) return
    const put = () => {
      // The world's middle is the line that the pictures' lower edges stand on (stand.ts). On a drink's own screen (--most: the most of the
      // screen that a cup may take) it depends on the screen alone: all the drinks stand on one line in one scale, and a swipe moves
      // the shelf, not the camera. On the splash the line is where it leaves the middle of the foot at the foot of the spot.
      const css = getComputedStyle(el), most = parseFloat(css.getPropertyValue('--most')), h = el.offsetHeight, W = all.offsetWidth, H = all.offsetHeight
      const x = el.offsetLeft + el.offsetWidth / 2, whole = most ? 1 + UNDER : 1, u = Math.min(h / whole, (most || 1) * H, most ? x / REACH : Infinity)
      const y = el.offsetTop + (h - u * whole) / 2 + u * (most ? 1 : 1 + sink)
      if (!u) return
      w.style.transform = `translate(${x}px,${y}px) scale(${u / UNIT})`
      w.style.setProperty('--beside', `${(W / u) * UNIT}px`) // the drinks beside this one stand a screen away (Stage.tsx)
      w.style.setProperty('--far', `${(W / 2 / u) * UNIT + 400}px`) // past the edge of the screen, for the cups that come and go
      // The set reaches the edges of the screen, however small the cup is there. Where it fades out on the right (--ends) it need not.
      const right = css.getPropertyValue('--ends') ? 0 : W - x, up = (most ? 0.35 : sink) * u // a set's own middle is this far over the line, or less
      w.style.setProperty('--wide', String(Math.max(x / HALF, right / HALF, y / UP, (H - y + up) / DOWN) / u))
    }
    put()
    const ro = new ResizeObserver(() => { put(); told.current() }) // with another drink the stage looks for itself
    ro.observe(el)
    ro.observe(all)
    return () => ro.disconnect()
  }, [on, sink])
  if (!on) return <div ref={cupRef} className="nx-cupbox">{children}</div>
  return (
    <>
      <div ref={spot} className="nx-spot" />
      <div ref={world} className="nx-world">
        {!yurt && shelf.map(({ p, at, kind, later }) => { const own = hasSet(p) && !newYear; return ( // berries and ice under the snow are lumps: the New Year look has the grey set for all, one for them together (Grounds)
          <div key={p.id} data-at={at} className={`nx-set ${kind} ${own ? '' : 'plain'}`} style={{ ...dye('steklo', p), ...standing(p) }}>
            {!newYear && <img src={set(setOf(p, poseOf(p), own))} alt="" draggable={false} />}
            {own && <Near src={set(`${p.id}-near`)} later={later} />}
          </div>
        ) })}
        {yurt && now && <Yurt pose={poseOf(now)} />}
        {newYear && now && <><Grounds pose={poseOf(now)} /><Tree /></>}
        <div ref={cupRef} className="nx-cupbox">{children}</div>
      </div>
    </>
  )
}

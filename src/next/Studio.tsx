// «Стекло»: the photo studio a drink stands in. A set is one rendered picture of a wall, a podium and a low sun
// (photos/set, pics.ts), measured in cups: `UP` over the foot of the cup, `DOWN` under it, `HALF` to each side. The cup and
// its set are one world that moves and scales as a whole, so from the splash to a drink's own screen it is the camera that
// steps back. A drink photographed for the kiosk has a set of its own with what it is made of; the others share a grey one,
// dyed in the drink's colour.
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { Product } from '../data'
import { dye } from './palette'
import { set } from './pics'
import { hasSet } from './sets'
import { poseOf, standOf } from './stand'

const UP = 1.9, DOWN = 2.8, HALF = 1.75
const UNIT = 560 // the world's own size: px in one cup
const PLAIN = { low: 'plain', mid: 'plain-mid', high: 'plain-high' }

/** onCamera: the room changed and the camera went to another place, so a screen's width is another length in the world. */
export function Studio({ on, shelf, cupRef, onCamera, children }: {
  on: boolean; shelf: readonly { p: Product; at: number; kind: string }[]; cupRef: RefObject<HTMLDivElement | null>; onCamera: () => void; children: ReactNode
}) {
  const told = useRef(onCamera)
  useEffect(() => void (told.current = onCamera))
  const now = shelf.find((s) => s.kind.startsWith('now'))?.p, { tall, sink } = now ? standOf(now) : { tall: 1, sink: 0 }
  const spot = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = spot.current, w = world.current, all = el?.parentElement
    if (!el || !w || !all) return
    const put = () => {
      // On a drink's own screen (--most) a cup takes the height its picture has and leaves the podium in sight under it, and
      // it never grows past --most of the screen: the drinks are of one size, whatever room their options leave.
      const most = parseFloat(getComputedStyle(el).getPropertyValue('--most')), h = el.offsetHeight, W = all.offsetWidth, H = all.offsetHeight
      const over = most ? tall - sink : 1, whole = over + (most ? sink + 0.23 : 0), u = Math.min(h / whole, (most || 1) * H)
      const x = el.offsetLeft + el.offsetWidth / 2, y = el.offsetTop + (h - u * whole) / 2 + u * over
      if (!u) return
      w.style.transform = `translate(${x}px,${y}px) scale(${u / UNIT})`
      w.style.setProperty('--beside', `${(W / u) * UNIT}px`) // the drinks beside this one stand a screen away (Stage.tsx)
      w.style.setProperty('--far', `${(W / 2 / u) * UNIT + 400}px`) // past the edge of the screen, for the cups that come and go
      // a small cup on a wide screen: the set alone grows, so its edge never shows
      w.style.setProperty('--wide', String(Math.max(1, x / HALF / u, (W - x) / HALF / u, y / UP / u, (H - y) / DOWN / u)))
    }
    put()
    const ro = new ResizeObserver(() => { put(); told.current() }) // with another drink the stage looks for itself
    ro.observe(el)
    ro.observe(all)
    return () => ro.disconnect()
  }, [on, tall, sink])
  if (!on) return <div ref={cupRef} className="nx-cupbox">{children}</div>
  return (
    <>
      <div ref={spot} className="nx-spot" />
      <div ref={world} className="nx-world">
        {shelf.map(({ p, at, kind }) => (
          <div key={p.id} data-at={at} className={`nx-set ${kind} ${hasSet(p) ? '' : 'plain'}`} style={dye('steklo', p)}>
            {hasSet(p)
              ? <><img src={set(p.id)} alt="" draggable={false} /><img src={set(`${p.id}-near`)} alt="" draggable={false} className="near" /></>
              : <img src={set(PLAIN[poseOf(p)])} alt="" draggable={false} />}
          </div>
        ))}
        <div ref={cupRef} className="nx-cupbox">{children}</div>
      </div>
    </>
  )
}

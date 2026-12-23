// «Стекло»: the photo studio a drink stands in. A set is one rendered picture of a wall, a podium and a low sun
// (public/photos/set), measured in cups: `UP` over the foot of the cup, `DOWN` under it, `HALF` to each side. The cup and
// its set are one world that moves and scales as a whole, so from the splash to a drink's own screen it is the camera that
// steps back. A drink photographed for the kiosk has a set of its own with what it is made of; the others share a grey one,
// dyed in the drink's colour.
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { Product } from '../data'
import { dye } from './palette'
import { OWN } from './sets'

const UP = 1.9, DOWN = 2.8, HALF = 1.75
const UNIT = 560 // the world's own size: px in one cup
const file = (name: string) => `${import.meta.env.BASE_URL}photos/set/${name}.webp`

export function Studio({ on, stack, cupRef, children }: {
  on: boolean; stack: readonly { p: Product; n: number }[]; cupRef: RefObject<HTMLDivElement | null>; children: ReactNode
}) {
  const spot = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = spot.current, w = world.current, all = el?.parentElement
    if (!el || !w || !all) return
    const put = () => {
      const u = el.offsetHeight, x = el.offsetLeft + el.offsetWidth / 2, y = el.offsetTop + u, W = all.offsetWidth, H = all.offsetHeight
      if (!u) return
      w.style.transform = `translate(${x}px,${y}px) scale(${u / UNIT})`
      w.style.setProperty('--far', `${(W / 2 / u) * UNIT + 400}px`) // past the edge of the screen, for the cups that come and go
      // a small cup on a wide screen: the set alone grows, so its edge never shows
      w.style.setProperty('--wide', String(Math.max(1, x / HALF / u, (W - x) / HALF / u, y / UP / u, (H - y) / DOWN / u)))
    }
    put()
    const ro = new ResizeObserver(put)
    ro.observe(el)
    ro.observe(all)
    return () => ro.disconnect()
  }, [on])
  // the next set is ready before its turn
  useEffect(() => { if (on) for (const id of OWN) for (const k of ['', '-near']) new Image().src = file(id + k) }, [on])
  if (!on) return <div ref={cupRef} className="nx-cupbox">{children}</div>
  return (
    <>
      <div ref={spot} className="nx-spot" />
      <div ref={world} className="nx-world">
        {stack.map(({ p, n }) => (
          <div key={n} className="nx-set" style={dye('steklo', p)}>
            {OWN.includes(p.id) && !p.photo
              ? <><img src={file(p.id)} alt="" draggable={false} /><img src={file(`${p.id}-near`)} alt="" draggable={false} className="near" /></>
              : <i style={{ backgroundImage: `url(${file('plain')})` }} />}
          </div>
        ))}
        <div ref={cupRef} className="nx-cupbox">{children}</div>
      </div>
    </>
  )
}

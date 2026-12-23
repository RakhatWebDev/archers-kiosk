// The stage: one drink at a time in front of its giant name. The same scene is the splash and the drink's own screen.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as PE, type RefObject } from 'react'
import type { Lang, Product } from '../data'
import { Cut } from './Cut'
import { fit, LINE } from './fit'
import { Herd, Ring, Sparks, Sun } from './Behind'
import { useLook } from './looks'
import { dye, fourOf, inkOn } from './palette'
import { Studio } from './Studio'
import { SLOGAN, TX } from './texts'

const HOT = new Set(['coffee', 'hot', 'tea'])
type Shown = { p: Product; n: number; dir: number; out?: boolean }

export function Stage({ p, dir, size, lang, splash, cupRef, onSwipe, onTap }: {
  p: Product; dir: number; size: number; lang: Lang; splash: boolean
  cupRef: RefObject<HTMLDivElement | null>; onSwipe: (d: 1 | -1) => void; onTap: () => void
}) {
  const look = useLook()
  // the drink on stage and the one leaving it
  const [stack, setStack] = useState<Shown[]>([{ p, n: 0, dir }])
  const top = stack[stack.length - 1]
  if (top.p.id !== p.id) setStack([{ ...top, dir, out: true }, { p, n: top.n + 1, dir }])
  else if (top.p !== p) setStack(stack.map((s) => (s === top ? { ...s, p } : s)))

  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [, fontIn] = useState(0)
  useEffect(() => void document.fonts?.load(`${look.weight} 100px "${look.face}"`, 'Аәқ').then(() => fontIn((n) => n + 1), () => {}), [look])

  // a finger moves the cup with it; past a third of a hand's width the next drink comes
  const drag = useRef<{ id: number; x: number; y: number; dx: number } | null>(null)
  const move = (dx: number, back: boolean) => {
    const el = cupRef.current
    if (!el) return
    el.style.transition = back ? 'transform .5s cubic-bezier(.2,1.4,.4,1)' : 'none'
    el.style.transform = dx ? `translateX(${dx}px) rotate(${dx * 0.03}deg)` : ''
  }
  const down = (e: PE<HTMLDivElement>) => {
    if (e.button > 0 || drag.current || (e.target as HTMLElement).closest('button')) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0 }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const drift = (e: PE<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || splash) return
    d.dx = e.clientX - d.x
    move(d.dx, false)
  }
  const up = (e: PE<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (e.type === 'pointercancel') return move(0, true)
    if (!splash && Math.abs(d.dx) > 60) {
      move(0, false)
      return onSwipe(d.dx < 0 ? 1 : -1)
    }
    move(0, true)
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) onTap()
  }

  const grow = p.sizes.length > 1 ? 0.86 + (0.14 * size) / (p.sizes.length - 1) : 1 // never past its box: the name above stays whole
  return (
    <div className="nx-stage" style={dye(look.id, p)} onPointerDown={down} onPointerMove={drift} onPointerUp={up} onPointerCancel={up}>
      <div ref={box} className="nx-namebox" aria-hidden="true">
        {stack.map((s) => {
          const f = fit(s.p.name[lang], room.w, room.h, look)
          let i = 0
          return room.w > 0 && (
            <div key={s.n} className={`nx-name ${s.out ? 'out' : ''}`} style={{ fontSize: f.size, lineHeight: LINE, color: inkOn(fourOf(look.id, s.p)[0]) }}>
              {f.lines.map((line) => (
                <div key={line} className="nx-line">
                  {[...line].map((ch, k) => <span key={k} style={{ '--i': i++ } as CSSProperties}>{ch === ' ' ? '\u00a0' : ch}</span>)}
                </div>
              ))}
            </div>
          )
        })}
      </div>
      {look.id === 'tamgaly' && <><Herd gait={p.id} /><div className="nx-cupbox nx-sunbox"><Sun key={p.id} /></div></>}
      {look.id === 'vecher' && splash && <p className="nx-slogan" lang="kk" aria-hidden="true">{SLOGAN}</p>}
      {look.id === 'svet' && <div className="nx-cupbox"><Ring /></div>}
      <Studio on={look.id === 'steklo'} stack={stack} cupRef={cupRef}>
        {stack.map((s) => (
          <div key={s.n} className={`nx-cup ${s.out ? 'out' : ''}`} style={{ '--dir': s.dir } as CSSProperties}
            onAnimationEnd={(e) => { if (s.out && e.target === e.currentTarget) setStack((a) => a.filter((x) => x.n !== s.n)) }}>
            {look.id === 'stakan' && <Ring sticker />}
            <div className="nx-shadow" />
            <div className="nx-size" style={{ transform: `scale(${s.out ? 1 : grow})` }}>
              {!s.out && HOT.has(s.p.cat) && <div className="nx-steam" aria-hidden="true"><i /><i /><i /></div>}
              <Cut p={s.p} />
            </div>
          </div>
        ))}
        {look.id === 'stakan' && splash && <><Sparks /><b className="nx-label" lang="kk" aria-hidden="true">{TX.tasty.kk}</b></>}
      </Studio>
    </div>
  )
}

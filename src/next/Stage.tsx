// The stage: one drink at a time in front of its giant name. The same scene is the splash and the drink's own screen.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as PE, type RefObject } from 'react'
import type { Lang, Product } from '../data'
import { Cut } from './Cut'
import { fit, LINE } from './fit'
import { reduced } from '../fx/loop'
import { Herd, Ring, Sparks, Sun } from './Behind'
import { useLook } from './looks'
import { dye, fourOf, inkOn } from './palette'
import { file, hasSet } from './sets'
import { poseOf, standing } from './stand'
import { Studio } from './Studio'
import { SLOGAN, TX } from './texts'

/** out: flying away. still: it came with the finger, so it does not fly in again. */
type Shown = { p: Product; dir: number; size: number; out?: boolean; still?: boolean }
const SETTLE_MS = 420
const SETTLE = 'cubic-bezier(.22, .8, .24, 1)'
/** The long shadow is a picture of one place: it lies on the podium and breaks at its edge. A few steps away from there it
 *  is a dark spot out of nowhere, so it is gone by 1 / CAST of a screen. */
const CAST = 9
const WAY = [0, 0.5, 0.7, 0.8, 0.9, 1] // how much of the way back is done, frame by frame
const START = 8 // px a finger may tremble before the cup follows it

/** near: the drink before (-1) and after (1) this one. With it the stage is a shelf that goes with the finger: both
 *  neighbours already stand beside the drink, one screen away. Without it (the splash, an edited line) the cup stays. */
export function Stage({ p, dir, size, lang, splash, cupRef, near, onSwipe, onTap }: {
  p: Product; dir: number; size: number; lang: Lang; splash: boolean
  cupRef: RefObject<HTMLDivElement | null>; near: ((d: 1 | -1) => Product | null) | null; onSwipe: (d: 1 | -1) => void; onTap: () => void
}) {
  const look = useLook()
  // the drink on stage, last, and those flying away
  const [stack, setStack] = useState<Shown[]>([{ p, dir, size }])
  const top = stack[stack.length - 1]
  if (top.p.id !== p.id) setStack([...(splash || !near ? [{ ...top, dir, out: true }] : []), { p, dir, size }])
  else if (top.p !== p || top.size !== size) setStack(stack.map((s) => (s === top ? { ...s, p, size } : s)))
  // a drink is one element through all of it (its id is the key): standing aside, on stage, aside again
  const sides = ([1, -1] as const).flatMap((at) => { const q = near?.(at); return q ? [{ p: q, dir: 1, size: 0, at, still: true, out: false }] : [] })
  const shelf = [...stack.map((s) => ({ ...s, at: 0 })), ...sides].filter((s, i, all) => all.findIndex((q) => q.p.id === s.p.id) === i).sort((q, r) => (q.p.id < r.p.id ? -1 : 1))
  const kind = (s: (typeof shelf)[number]) => (s.out ? 'out' : s.at ? 'side' : s.still ? 'now still' : 'now')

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

  // ---- the finger ----
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; dx: number; from: number; on: boolean; trace: [number, number][] } | null>(null)
  const at = useRef(0) // where the shelf is, px of the screen
  const running = useRef<Animation[]>([])
  /** Everything that goes with the shelf at x, as [element, style]. */
  const pose = (x: number): [HTMLElement, Record<string, string>][] => {
    const el = stage.current, track = cupRef.current
    if (!el || !track) return []
    const W = el.offsetWidth, k = track.getBoundingClientRect().width / track.offsetWidth || 1 // the studio is scaled
    const off = (e: HTMLElement) => +(e.dataset.at ?? 0) + x / W
    return [
      [track, { transform: `translateX(${x / k}px)` }],
      ...[...el.querySelectorAll<HTMLElement>('.nx-name:not(.out)')].map((e): [HTMLElement, Record<string, string>] => [e, { opacity: String(Math.max(0, 1 - Math.abs(off(e)) * 1.7)), transform: `translateX(${off(e) * W * 0.7}px)` }]),
      ...[...el.querySelectorAll<HTMLElement>('.nx-cup:not(.out) .nx-shadow')].map((e): [HTMLElement, Record<string, string>] => [e, { opacity: String(Math.max(0, 1 - Math.abs(off(e)) * CAST)) }]),
      ...[...el.querySelectorAll<HTMLElement>('.nx-set.side')].map((e): [HTMLElement, Record<string, string>] => [e, { opacity: String(Math.max(0.002, 1 - Math.abs(off(e)))) }]), // never quite 0: a picture nobody sees is not decoded, and would come in late
      ...[...el.querySelectorAll<HTMLElement>('.nx-set.now')].map((e): [HTMLElement, Record<string, string>] => [e, { opacity: '1' }]),
    ]
  }
  const lay = (x: number) => {
    running.current.forEach((a) => a.cancel())
    running.current = []
    at.current = x
    for (const [e, st] of pose(x)) Object.assign(e.style, st)
  }
  /** The shelf comes to rest at the drink on stage. The compositor moves it, so a busy page does not stop it. */
  const settle = () => {
    const x = at.current, way = WAY.map((k) => pose(x * (1 - k))) // the shadow comes in at the very end, so two frames are not enough
    lay(0)
    if (reduced()) return
    running.current = way[0].map(([e], i) => e.animate(way.map((w, k) => ({ ...w[i][1], offset: WAY[k] })), { duration: SETTLE_MS, easing: SETTLE }))
  }
  const stop = () => { // caught by a finger on its way: it stays where it is
    const track = cupRef.current
    if (!track || !running.current.some((a) => a.playState === 'running')) return 0
    const k = track.getBoundingClientRect().width / track.offsetWidth || 1
    const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41 * k
    lay(x)
    return x
  }
  // a swipe was let go: the neighbour is the drink on stage now, and the shelf goes on from where the finger left it
  const last = useRef(p.id), slid = useRef(false)
  useLayoutEffect(() => {
    if (last.current !== p.id && slid.current) { lay(at.current); settle() }
    else if (last.current !== p.id) lay(0)
    else if (!running.current.some((a) => a.playState === 'running')) lay(drag.current ? at.current : 0)
    last.current = p.id
    slid.current = false
  })
  const down = (e: PE<HTMLDivElement>) => {
    if (e.button > 0 || drag.current || (e.target as HTMLElement).closest('button')) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, from: stop(), on: false, trace: [] }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const drift = (e: PE<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || splash) return
    const raw = e.clientX - d.x
    if (!d.on && !d.from && Math.abs(raw) < START) return
    if (!d.on) { d.on = true; d.x += d.from ? 0 : Math.sign(raw) * START }
    d.dx = d.from + e.clientX - d.x
    const W = stage.current!.offsetWidth, no = !near || !near(d.dx < 0 ? 1 : -1)
    d.trace = [...d.trace.filter(([t]) => e.timeStamp - t < 100), [e.timeStamp, e.clientX]]
    lay(no ? d.dx * 0.22 : Math.max(-W, Math.min(W, d.dx)))
  }
  const up = (e: PE<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START && !d.on) {
      settle()
      if (e.type === 'pointerup') onTap()
      return
    }
    // a fifth of the screen, or a flick
    const [t0, x0] = d.trace[0] ?? [0, 0], speed = d.trace.length > 1 ? (e.clientX - x0) / Math.max(1, e.timeStamp - t0) : 0, W = stage.current!.offsetWidth
    const go = at.current < 0 ? 1 : -1, next = e.type === 'pointerup' ? near?.(go) : null
    if (!next || !(Math.abs(at.current) > W * 0.2 ? speed * -go > -0.2 : speed * -go > 0.35)) return settle()
    slid.current = true
    at.current += go * W
    setStack([{ p: next, dir: go, size: 0, still: true }])
    onSwipe(go)
  }

  const least = look.id === 'steklo' ? 0.92 : 0.86
  const grow = (s: Shown) => (s.p.sizes.length > 1 ? least + ((1 - least) * Math.min(s.size, s.p.sizes.length - 1)) / (s.p.sizes.length - 1) : 1) // never past its box: the name above stays whole
  return (
    <div ref={stage} className="nx-stage" style={dye(look.id, p)} onPointerDown={down} onPointerMove={drift} onPointerUp={up} onPointerCancel={up}>
      <div ref={box} className="nx-namebox" aria-hidden="true">
        {shelf.map((s) => {
          const f = fit(s.p.name[lang], room.w, room.h, look)
          let i = 0
          return room.w > 0 && (
            <div key={s.p.id} data-at={s.at} className={`nx-name ${kind(s)}`} style={{ fontSize: f.size, lineHeight: LINE, color: inkOn(fourOf(look.id, s.p)[0]) }}>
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
      <Studio on={look.id === 'steklo'} shelf={shelf.map((s) => ({ p: s.p, at: s.at, kind: kind(s) }))} cupRef={cupRef}>
        {shelf.map((s) => (
          <div key={s.p.id} className={`nx-cup ${kind(s)}`} data-pose={hasSet(s.p) ? 'own' : poseOf(s.p)} style={{ '--dir': s.dir, '--at': s.at, ...standing(s.p), ...(hasSet(s.p) && { '--shade': `url(${file(`${s.p.id}-cast`)})` }) } as CSSProperties}
            onAnimationEnd={(e) => { if (s.out && e.target === e.currentTarget) setStack((a) => a.filter((x) => !x.out || x.p.id !== s.p.id)) }}>
            {look.id === 'stakan' && <Ring sticker />}
            <div data-at={s.at} className="nx-shadow" />
            <div className="nx-size" style={{ transform: `scale(${grow(s)})` }}>
              <Cut p={s.p} />
            </div>
          </div>
        ))}
        {look.id === 'stakan' && splash && <><Sparks /><b className="nx-label" lang="kk" aria-hidden="true">{TX.tasty.kk}</b></>}
      </Studio>
    </div>
  )
}

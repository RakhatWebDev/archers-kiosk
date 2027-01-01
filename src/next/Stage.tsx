// The stage: one drink at a time in front of its giant name. The same scene is the splash and the drink's own screen.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as PE, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { UI, type Lang, type Product } from '../data'
import { Cut } from './Cut'
import { fit, LINE } from './fit'
import { Lean, leans } from './Lean'
import { reduced } from '../fx/loop'
import { Herd, Ring, Sparks, Sun } from './Behind'
import { useLook } from './looks'
import { roomOf } from './makeRoom'
import { dye, fourOf, inkOn } from './palette'
import { poseOf, standing, standOf } from './stand'
import { Studio, UNIT } from './Studio'
import { holdSnow } from './Snowfall'
import { SLOGAN, TX } from './texts'

/** out: flying away. still: it came with the finger, so it does not fly in again. */
type Shown = { p: Product; dir: number; size: number; out?: boolean; still?: boolean }
type Css = Record<string, string>
/** Everything that goes with the shelf, and how each of it looks with the shelf x px off its place, the camera at scale k. */
type Goes = { W: number; k: number; parts: [HTMLElement, (x: number, k: number) => Css][] }
const SETTLE_MS = 420
const LAND_MS = 900 // a drink picked in the menu stands in its place by then
const SETTLE = 'cubic-bezier(.22, .8, .24, 1)'
/** The long shadow is a picture of one place: it lies on the podium and breaks at its edge. A few steps away from there it
 *  is a dark spot out of nowhere, so it is gone by 1 / CAST of a screen. */
const CAST = 9
const WAY = [0, 0.5, 0.7, 0.8, 0.9, 1] // how much of the way back is done, frame by frame
const START = 8 // px a finger may tremble before the cup follows it

/** What the drink is, under its name, and how much of it there is when that is not chosen. The owner may write a long story: two
 *  lines of it are shown, smaller, and then the volume comes first. */
function About({ p, lang }: { p: Product; lang: Lang }) {
  const said = p.desc[lang], ml = p.sizes.length === 1 && p.sizes[0].ml ? `${p.sizes[0].ml} ${UI.ml[lang]}` : '', long = said.length + ml.length > 62
  return <p className={`nx-sub ${long ? 'long' : ''}`}>{(long ? [ml, said] : [said, ml]).filter(Boolean).join(' · ')}</p>
}

/** near: the drink before (-1) and after (1) this one. With it the stage is a shelf that goes with the finger: both
 *  neighbours already stand beside the drink, one screen away. Without it (the splash, an edited line) the cup stays. */
export function Stage({ p, dir, size, lang, splash, cupRef, near, onSwipe, onTap }: {
  p: Product; dir: number; size: number; lang: Lang; splash: boolean
  cupRef: RefObject<HTMLDivElement | null>; near: ((d: 1 | -1) => Product | null) | null; onSwipe: (d: 1 | -1) => void; onTap: () => void
}) {
  const look = useLook()
  const [taps, setTaps] = useState(0)
  // the drink on stage, last, and those flying away
  const [stack, setStack] = useState<Shown[]>([{ p, dir, size }])
  const top = stack[stack.length - 1]
  if (top.p.id !== p.id) setStack([...(splash || !near ? [{ ...top, dir, out: true }] : []), { p, dir, size }])
  else if (top.p !== p || top.size !== size) setStack(stack.map((s) => (s === top ? { ...s, p, size } : s)))
  // a drink is one element through all of it (its id is the key): standing aside, on stage, aside again
  // After a swipe the drink that was left stands on its side already. The one on the other side is put there when the shelf has come to
  // rest, or at the next touch: a large picture is not drawn for the first time in the middle of a movement.
  const [came, setCame] = useState<string | null>(null)
  useEffect(() => {
    if (!came) return
    const t = setTimeout(() => setCame(null), SETTLE_MS + 60)
    return () => clearTimeout(t)
  }, [came, p.id])
  // A drink has just been opened: its neighbours, with their own studios, come one by one after it has landed, or at the next touch.
  const [beside, setBeside] = useState(0), opened = !!near
  if (!opened && beside) setBeside(0)
  useEffect(() => {
    if (!opened || beside > 1) return
    const t = setTimeout(() => setBeside((n) => n + 1), beside ? 250 : LAND_MS)
    return () => clearTimeout(t)
  }, [opened, beside])
  const sides = ([1, -1] as const).flatMap((at) => { const q = near?.(at); return q && beside >= (at > 0 ? 1 : 2) && (!came || q.id === came) ? [{ p: q, dir: 1, size: 0, at, still: true, out: false }] : [] })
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
  const ride = useRef<{ from: number; all: Animation[] } | null>(null) // the shelf on its way to rest
  const riding = () => ride.current?.all.some((a) => a.playState === 'running')
  // Gathered once a gesture. A move then only writes styles: it never asks the page for its layout, and every part is a layer of its own
  // (steklo.css), so nothing is painted again on the way.
  const goes = useRef<Goes | null>(null)
  const seenAt = (track: HTMLElement) => track.getBoundingClientRect().width / track.offsetWidth || 1 // the scale of the camera on the screen now
  const gather = (): Goes => {
    const el = stage.current!, track = cupRef.current!, world = track.closest<HTMLElement>('.nx-world')
    const W = el.offsetWidth, k = world ? new DOMMatrixReadOnly(world.style.transform).a || 1 : 1 // where the camera is or goes to
    // the New Year's one studio for all the drinks (NewYear.tsx): on the way its podium grows or shrinks to the next drink's, or another of the three comes
    const stand = (at: number) => { const s = shelf.find((s) => !s.out && s.at === at); return s && { pose: poseOf(s.p), pod: Number((standing(s.p) as Css)['--pod']), sink: standOf(s.p).sink } }
    const here = stand(0), beside = { 1: stand(1), [-1]: stand(-1) } as Record<number, typeof here>
    const ground = (pose: string | undefined, off: number): Css => {
      const a = here!, b = beside[off < 0 ? 1 : -1] ?? a, t = Math.min(1, Math.abs(off)), same = a.pose === b.pose, s = !same && pose === b.pose ? b : a, go = (v: number, w: number) => (same ? v + (w - v) * t : v)
      return {
        transform: `translateY(${-UNIT * go(s.sink, b.sink)}px) scale(max(${go(s.pod, b.pod)}, var(--wide, 1)))`,
        opacity: String(pose === s.pose ? (same ? 1 : s === a ? 1 - t : t) : 0), // what is not seen is quite gone: a studio at next to nothing costs the iPad as much as the one it sees
      }
    }
    const all = (q: string, css: (off: number, place: number, k: number) => Css): Goes['parts'] =>
      [...el.querySelectorAll<HTMLElement>(q)].map((e) => { const place = +(e.dataset.at ?? 0); return [e, (x, k) => css(place + x / W, place, k)] })
    return { W, k, parts: [
      [track, (x, k) => ({ transform: `translate3d(${x / k}px, 0, 0)` })],
      ...all('.nx-cup:not(.out)', (_, place, k) => ({ transform: `translate3d(${(place * W) / k}px, 0, 0)` })), // the neighbours: a screen away, whatever the scale
      ...all('.nx-name:not(.out)', (off) => ({ opacity: String(Math.max(0, 1 - Math.abs(off) * 1.7)), transform: `translate3d(${off * W * 0.7}px, 0, 0)` })),
      ...all('.nx-cup:not(.out) .nx-shadow', (off) => ({ opacity: String(Math.max(0, 1 - Math.abs(off) * CAST)) })),
      ...all('.nx-set.side:has(img)', (off) => ({ opacity: Math.abs(off) > 1 ? '0' : String(Math.max(0.002, 1 - Math.abs(off))) })), // at rest not quite 0: a picture nobody sees is not drawn, and would come in late. On the way only the one that comes
      ...all('.nx-set.side:not(:has(img))', (off) => ({ opacity: String(Math.max(0, 1 - Math.abs(off))) })), // a wall and nothing more
      ...all('.nx-set.now', () => ({ opacity: '1' })),
      ...[...el.querySelectorAll<HTMLElement>('.ny-studio, .ny-ring')].map((e): Goes['parts'][number] => [e, (x) => ground(e.dataset.pose, x / W)]),
    ] }
  }
  const shelfNow = () => (goes.current ??= gather())
  const lay = (x: number) => {
    ride.current?.all.forEach((a) => a.cancel())
    ride.current = null
    at.current = x
    const { k, parts } = shelfNow()
    for (const [e, css] of parts) Object.assign(e.style, css(x, k))
  }
  /** The shelf goes to its rest at TO. The compositor moves it, so a busy page does not stop it. since: when it set out, if it is on its way already. */
  const glide = (from: number, to: number, since?: Animation['startTime']) => {
    const k0 = seenAt(cupRef.current!)
    lay(to)
    if (reduced() || from === to) return
    holdSnow(SETTLE_MS)
    const { k, parts } = shelfNow()
    const all = parts.map(([e, css]) => {
      const a = e.animate(WAY.map((s) => ({ ...css(from + (to - from) * s, k0 + (k - k0) * s), offset: s })), { duration: SETTLE_MS, easing: SETTLE }) // the shadow comes in at the very end, so two frames are not enough
      if (since != null) a.startTime = since
      return a
    })
    ride.current = { from, all }
  }
  const stop = () => { // caught by a finger on its way: it stays where it is
    const track = cupRef.current
    if (!track || !riding()) return 0
    const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41 * seenAt(track)
    lay(x)
    return x
  }
  // A swipe was let go. The shelf goes on to the neighbour at once, and only then the page learns of the new drink: its options, its
  // colours and its own neighbours take a slow iPad several frames, and the finger would feel them.
  const turn = useRef<(() => void) | null>(null)
  useEffect(() => () => void (turn.current = null), [])
  const last = useRef(p.id), slid = useRef(0)
  useLayoutEffect(() => {
    goes.current = null // another drink may have come or gone
    const r = ride.current
    if (last.current !== p.id && slid.current && r && riding()) glide(r.from + slid.current * shelfNow().W, 0, r.all[0].startTime) // the same way, told from the new drink's place
    else if (last.current !== p.id) lay(0)
    else if (!riding()) lay(drag.current ? at.current : 0)
    last.current = p.id
    slid.current = 0
  })
  const down = (e: PE<HTMLDivElement>) => {
    if (e.button > 0 || drag.current || (e.target as HTMLElement).closest('button')) return
    if (turn.current || came || (near && beside < 2)) flushSync(() => { turn.current?.(); setCame(null); if (near) setBeside(2) })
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
    holdSnow(150)
    const { W } = shelfNow(), no = !near || !near(d.dx < 0 ? 1 : -1)
    d.trace = [...d.trace.filter(([t]) => e.timeStamp - t < 100), [e.timeStamp, e.clientX]]
    lay(no ? d.dx * 0.22 : Math.max(-W, Math.min(W, d.dx)))
  }
  const up = (e: PE<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START && !d.on) {
      glide(at.current, 0)
      if (e.type === 'pointerup') { onTap(); if (!splash) setTaps((n) => n + 1) }
      return
    }
    // a fifth of the screen, or a flick
    const [t0, x0] = d.trace[0] ?? [0, 0], speed = d.trace.length > 1 ? (e.clientX - x0) / Math.max(1, e.timeStamp - t0) : 0, { W } = shelfNow()
    const go = at.current < 0 ? 1 : -1, next = e.type === 'pointerup' ? near?.(go) : null
    if (!next || !(Math.abs(at.current) > W * 0.2 ? speed * -go > -0.2 : speed * -go > 0.35)) return glide(at.current, 0)
    glide(at.current, -go * W)
    turn.current = () => {
      turn.current = null
      slid.current = go
      setStack([{ p: next, dir: go, size: 0, still: true }])
      setCame(p.id)
      onSwipe(go)
    }
    requestAnimationFrame(() => setTimeout(() => turn.current?.()))
  }

  const glass = look.id === 'steklo', least = glass ? 0.92 : 0.86, under = glass ? roomOf(p) : null
  const grow = (s: Shown) => (s.p.sizes.length > 1 ? least + ((1 - least) * Math.min(s.size, s.p.sizes.length - 1)) / (s.p.sizes.length - 1) : 1) // never past its box: the name above stays whole
  return (
    <div ref={stage} className={`nx-stage ${under?.['--groups'] ? 'with-mods' : ''}`} style={{ ...dye(look.id, p), ...under } as CSSProperties} onPointerDown={down} onPointerMove={drift} onPointerUp={up} onPointerCancel={up}>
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
              {glass && <About p={s.p} lang={lang} />}
            </div>
          )
        })}
      </div>
      {look.id === 'tamgaly' && <><Herd gait={p.id} /><div className="nx-cupbox nx-sunbox"><Sun key={p.id} /></div></>}
      {look.id === 'vecher' && splash && <p className="nx-slogan" lang="kk" aria-hidden="true">{SLOGAN}</p>}
      {look.id === 'svet' && <div className="nx-cupbox"><Ring /></div>}
      <Studio on={glass} shelf={shelf.map((s) => ({ p: s.p, at: s.at, kind: kind(s) }))} cupRef={cupRef} onCamera={() => { goes.current = null; if (!drag.current && !riding()) lay(0) }}>
        {shelf.map((s) => (
          <div key={s.p.id} data-at={s.at} className={`nx-cup ${kind(s)}`} style={{ '--dir': s.dir, '--at': s.at, ...standing(s.p) } as CSSProperties}
            onAnimationEnd={(e) => { if (s.out && e.target === e.currentTarget) setStack((a) => a.filter((x) => !x.out || x.p.id !== s.p.id)) }}>
            {look.id === 'stakan' && <Ring sticker />}
            <div data-at={s.at} className="nx-shadow" />
            <div className="nx-size" style={{ transform: `scale(${grow(s)})` }}>
              <Cut p={s.p} atOnce={!splash} later={s.still} />
              {!splash && !s.p.photo && kind(s).startsWith('now') && leans(s.p.id) && <Lean p={s.p} taps={taps} />}
            </div>
          </div>
        ))}
        {look.id === 'stakan' && splash && <><Sparks /><b className="nx-label" lang="kk" aria-hidden="true">{TX.tasty.kk}</b></>}
      </Studio>
    </div>
  )
}

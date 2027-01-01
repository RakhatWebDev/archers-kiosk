// The cup leans to the guest and shows what is inside: two photos of one cup, from the front and from above, and ten pictures
// between them (photos/lean). On its own screen it does so once by itself, and then whenever the guest taps.
import { useEffect, useRef, useState } from 'react'
import { reduced } from '../fx/loop'
import { shotOf } from './shots'
import { cutOf } from './stand'
import type { Product } from '../data'

const ALL = import.meta.glob<string>('./photos/lean/*.webp', { eager: true, query: '?url', import: 'default' })
const framesOf = (id: string) => Object.keys(ALL).filter((k) => k.startsWith(`./photos/lean/${shotOf(id)}-`)).sort().map((k) => ALL[k])
export const leans = (id: string) => framesOf(id).length > 0

const W = 660, H = 940, PAD = 20, CUP = H - 2 * PAD // a frame, and the cup in it
const LOAD_MS = 700, COME_MS = 400, GO_MS = 620, HOLD_MS = 1500
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** taps: how many times the guest has tapped the cup. */
export function Lean({ p, taps }: { p: Product; taps: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), at = useRef(0), first = useRef(taps)
  const [frames, setFrames] = useState<HTMLImageElement[]>([])
  useEffect(() => {
    let off = false
    // they load when the drink is on the stage, and are let go with it: an iPad has little memory for pictures
    // and only when it has stayed there: a guest who swipes past would pay for a dozen pictures of every drink on the way
    const t = setTimeout(() => {
      const all = framesOf(p.id).map((src) => Object.assign(new Image(), { src }))
      Promise.all(all.map((i) => i.decode())).then(() => { if (!off) setFrames(all) }, () => {})
    }, LOAD_MS)
    return () => { off = true; clearTimeout(t) }
  }, [p.id])
  useEffect(() => {
    if (!frames.length) return
    let raf = 0, tm: ReturnType<typeof setTimeout>
    const g = canvas.current!.getContext('2d')!, img = canvas.current!.parentElement!.querySelector<HTMLElement>('.nx-cut')
    const draw = (v: number) => {
      at.current = v
      const n = Math.round(v * (frames.length - 1))
      g.clearRect(0, 0, W, H)
      if (n > 0) g.drawImage(frames[n], 0, 0, W, H)
      if (img) img.style.visibility = n > 0 ? 'hidden' : '' // at rest it is the sharp picture itself
    }
    const to = (goal: number, then?: () => void) => {
      const from = at.current, t0 = performance.now(), ms = reduced() ? 1 : GO_MS
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - t0) / ms))
        draw(from + (goal - from) * ease(t))
        if (t < 1) raf = requestAnimationFrame(step)
        else then?.()
      }
      raf = requestAnimationFrame(step)
    }
    if (taps === first.current) { if (!reduced()) tm = setTimeout(() => to(1, () => { tm = setTimeout(() => to(0), HOLD_MS) }), COME_MS) }
    else to(at.current > 0.5 ? 0 : 1)
    return () => { cancelAnimationFrame(raf); clearTimeout(tm) }
  }, [frames, taps])
  // the guest swiped on while it was leaning: the cup beside the next one stands straight again
  useEffect(() => {
    const img = canvas.current!.parentElement!.querySelector<HTMLElement>('.nx-cut')
    return () => { if (img) img.style.visibility = '' }
  }, [])
  const c = cutOf(p)!, wide = (CUP * c.w) / c.h
  return <canvas ref={canvas} width={W} height={H} className="nx-lean" aria-hidden="true"
    style={{ position: 'absolute', left: '50%', bottom: `${(-PAD / CUP) * 100}%`, height: `${(H / CUP) * 100}%`, transform: `translateX(${(-(PAD + wide / 2) / W) * 100}%)`, pointerEvents: 'none' }} />
}

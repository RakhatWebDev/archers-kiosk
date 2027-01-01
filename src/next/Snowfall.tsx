// Quiet snow: a few dozen flakes on one canvas, 30 pictures a second. It never lies over a price or a button (z-index in
// newyear.css) and stands still when nobody sees it. It also keeps an eye on the pace: where the pictures come too slowly for a
// swipe to be smooth (an old or a hot iPad), the snow stops and the lamps stand still until the page is loaded again.
import { useEffect, useRef, useState } from 'react'
import { loop, reduced, type Loop } from '../fx/loop'

type Flake = { x: number; y: number; z: number; r: number; v: number; a: number; w: number; turn: number; spin: number; vx: number; vy: number; star: boolean }
const PER = 21_000 // px² of the screen for a flake
const MOST = 70
const SLOW = 80, TICKS = 60 // ms between two pictures on average, after so many of them: 30 a second is 33
let pace = 33, ticks = 0, calm = false
const LANDED_MS = 800 // it starts when the screen it falls on has come: drawing it on the way costs the way its smoothness
let quiet = 0
/** The flakes stand in the air for so many ms: while the shelf goes with the finger every picture is the shelf's. */
export const holdSnow = (ms: number) => { quiet = Math.max(quiet, performance.now() + ms) }
const SHARP = 1.5 // px of the canvas in a px of the page: soft flakes need no more

/** A soft disc, and a star of six rays for the near ones. Drawn once: they come and go with every drink. */
let drawn: { soft: HTMLCanvasElement; star: HTMLCanvasElement } | undefined
const sprites = () => (drawn ??= drawSprites())
function drawSprites() {
  const make = (n: number, draw: (c: CanvasRenderingContext2D) => void) => { const el = document.createElement('canvas'); el.width = el.height = n; const c = el.getContext('2d'); if (c) { c.translate(n / 2, n / 2); draw(c) } return el }
  const soft = make(48, (c) => { const g = c.createRadialGradient(0, 0, 0, 0, 0, 24); g.addColorStop(0, 'rgb(255 255 255 / .95)'); g.addColorStop(0.45, 'rgb(255 255 255 / .6)'); g.addColorStop(1, 'rgb(255 255 255 / 0)'); c.fillStyle = g; c.fillRect(-24, -24, 48, 48) })
  const star = make(96, (c) => {
    c.strokeStyle = '#fff'; c.lineCap = 'round'; c.shadowColor = 'rgb(255 255 255 / .8)'; c.shadowBlur = 6
    for (let i = 0; i < 6; i++) {
      c.rotate(Math.PI / 3); c.lineWidth = 3.6; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -38); c.stroke(); c.lineWidth = 2.8
      for (const [at, len] of [[15, 9], [25, 10]]) { c.beginPath(); c.moveTo(-len * 0.8, -at - len * 0.6); c.lineTo(0, -at); c.lineTo(len * 0.8, -at - len * 0.6); c.stroke() }
    }
  })
  return { soft, star }
}

export type Snow = { gust: (dx: number) => void; puff: (x: number, y: number, n?: number) => void }

/** on: it is seen. late: not before the screen has come. api: gust is a breath of wind, px a second; puff throws up n flakes at a place of the canvas. */
export function Snowfall({ on, late = false, api, className = '' }: { on: boolean; late?: boolean; api?: (s: Snow | null) => void; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const told = useRef(api)
  useEffect(() => void (told.current = api))
  const run = useRef<Loop | null>(null)
  const all = useRef<Flake[]>([])
  const [come, setCome] = useState(!late), falls = on && (come || !late)
  if (!on && come) setCome(false)
  useEffect(() => {
    if (!on || !late || come) return
    const t = setTimeout(() => setCome(true), LANDED_MS)
    return () => clearTimeout(t)
  }, [on, late, come])
  useEffect(() => {
    const el = cv.current!, c = el.getContext('2d')
    if (!falls || !c || calm || reduced()) return
    const { soft, star } = sprites(), flakes = all.current
    let w = 0, h = 0, wind = 0, t = 0, seen = performance.now()
    const fresh = (y: number): Flake => { const z = Math.random() ** 1.6, s = z > 0.8 && Math.random() < 0.6; return { x: Math.random() * w, y, z, r: s ? 7 + 5 * z : 1.6 + 4.6 * z, v: 26 + 58 * z, a: 0.35 + 0.5 * z, w: Math.random() * 6.3, turn: Math.random() * 6.3, spin: (Math.random() - 0.5) * 0.9, vx: 0, vy: 0, star: s } }
    const size = () => {
      w = el.clientWidth; h = el.clientHeight
      const k = Math.min(SHARP, devicePixelRatio)
      el.width = Math.round(w * k); el.height = Math.round(h * k)
      const n = Math.min(MOST, Math.round((w * h) / PER))
      while (flakes.length < n) flakes.push(fresh(Math.random() * h))
      flakes.length = n
    }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(el)
    const extra: (Flake & { life: number })[] = []
    const draw = (f: Flake, a: number) => {
      const s = f.star ? star : soft, r = f.r * (f.star ? 1.25 : 1.5)
      c.globalAlpha = a
      if (!f.star) return c.drawImage(s, f.x - r, f.y - r, r * 2, r * 2)
      c.save(); c.translate(f.x, f.y); c.rotate(f.turn); c.drawImage(s, -r, -r, r * 2, r * 2); c.restore()
    }
    const l = run.current = loop(el, (dt) => {
      t += dt
      const at = performance.now(), gap = at - seen
      seen = at
      if (at < quiet && !extra.length) return
      if (gap < 1000 && ++ticks) pace += (gap - pace) * 0.03 // a longer one: nobody was looking
      if (pace > SLOW && ticks > TICKS && !extra.length) {
        calm = true
        document.documentElement.classList.add('ny-calm')
        l.stop()
        return c.clearRect(0, 0, w, h)
      }
      wind *= Math.exp(-dt * 1.7)
      const k = el.width / Math.max(1, w)
      c.setTransform(k, 0, 0, k, 0, 0)
      c.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.x += (Math.sin(t * 0.7 + f.w) * (7 + 9 * f.z) + wind * (0.35 + f.z)) * dt
        f.y += f.v * dt
        f.turn += f.spin * dt
        if (f.y > h + 14) Object.assign(f, fresh(-14))
        if (f.x < -14) f.x = w + 13
        else if (f.x > w + 14) f.x = -13
        draw(f, f.a)
      }
      for (let i = extra.length - 1; i >= 0; i--) {
        const f = extra[i]
        f.life -= dt
        f.vx *= Math.exp(-dt * 1.6); f.vy = f.vy * Math.exp(-dt * 1.6) + 150 * dt
        f.x += f.vx * dt; f.y += f.vy * dt; f.turn += f.spin * 5 * dt
        if (f.life <= 0) extra.splice(i, 1)
        else draw(f, Math.min(1, f.life * 1.4))
      }
    }, 30)
    told.current?.({
      gust: (dx) => { wind = Math.max(-520, Math.min(520, wind + dx)) },
      puff: (x, y, n = 26) => {
        for (let i = 0; i < n; i++) { const a = Math.random() * 6.3, v = 90 + Math.random() * 420; extra.push({ ...fresh(y), x, y, r: 3 + Math.random() * 6, star: i % 3 === 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 130, spin: (Math.random() - 0.5) * 3, life: 1 + Math.random() * 1.3 }) }
        l.boost(2200)
      },
    })
    return () => { l.stop(); ro.disconnect(); run.current = null; told.current?.(null); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, el.width, el.height) }
  }, [falls])
  return <canvas ref={cv} className={`ny-snow ${className}`} aria-hidden="true" />
}

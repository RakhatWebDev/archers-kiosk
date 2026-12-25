// Coffee dust (from prototype/motion/fx/dust.js): a removed cart line crumbles into ground coffee, client px.
//   const job = crumble(row, { done, layer })   done() takes the row out of the layout; job.finish() jumps to the end
//   clearDust()                                 a screen change / reset: every running crumble finishes, the canvas goes
// done(rise) is called once: rise = true after the sweep (it must remove the row synchronously, flushSync: the rows
// below then rise into the gap), false when finished early or after the reduced fade (the gap closes at once).
// layer: a fixed, unscrolled layer (the kiosk's .fx-layer); the one shared canvas goes into it.
//
// How (one read pass at call time, then writes only):
//   read     the row's box, a 16 px thumbnail of each <img>, the rects of each text run, opaque fills that differ from
//            the row's ground → ~360 grains, each in one of ten coffee/wine/cream tones (never a rainbow).
//   0-220    the row is eaten left → right by a clip-path sweep (WAAPI); each grain is let go as the front passes it and
//            drifts left and up with turbulence, shrinking and fading (280-440 ms of life). Last grain ≈ 690 ms.
//   220      done(true); the rows below (up to 8) play translateY(h) → 0 as an additive WAAPI animation whose easing is
//            «посадка» baked into linear(): no JS per frame, and rapid removals stack.
//   canvas   one canvas sized to the union of the live bursts (+ room for the drift), DPR ≤ 2, one fx/loop; when the
//            last grain dies the loop stops and the canvas is removed (0 rAF when idle).
//   reduced  the row fades 200 ms, then done(false).
import { ease, reduced, SPRING, step } from './motion'
import { loop, type Loop } from './loop'

export const N = 360 // grains per row
const SWEEP = 220 // ms, the clip front crossing the row
const BELOW = 8 // rows below that rise
const PAD = { l: 120, t: 80, r: 12, b: 20 } // the canvas reaches this far past the row: the drift's room

// dark → light coffee ramp, then two wines
export const TONES = ['#1E1214', '#2B1B1E', '#3B2418', '#5A3A28', '#7A4E33', '#A88452', '#C9A97E', '#E7D9C4', '#650103', '#8A1A1C']
/** A source pixel → a tone index: reds read as wine, the rest by lightness (never the lightest cream, it would vanish). */
export function toneOf(r: number, g: number, b: number) {
  if (r > 70 && r > g * 1.6 && r > b * 1.4) return r > 150 ? 9 : 8
  return Math.min(6, Math.floor(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * 8))
}
/** A computed colour → [r, g, b, a]. lab()/oklab() values read as ink: fine for grains. */
export function rgba(s: string): [number, number, number, number] {
  const n = (s.match(/-?[\d.]+/g) || []).map(Number)
  if (s.startsWith('rgb')) return [n[0], n[1], n[2], n[3] ?? 1]
  if (s.startsWith('color(srgb')) return [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1]
  return [43, 27, 30, 1]
}

/** How many of the n grains each source gets: by its weighted area, at least one each. Pure. */
export function shares(weights: number[], n = N) {
  const sum = weights.reduce((a, w) => a + w, 0) || 1
  return weights.map((w) => Math.max(1, Math.round((n * w) / sum)))
}

/** «посадка» sampled at 60 Hz (the shell's own stepper) as linear() points, and how long it takes. Pure. */
export function gapCurve() {
  const s = { x: 0, v: 0 }
  const pts = [0]
  let t = 0
  while (t < 1.5) {
    for (let i = 0; i < 4; i++) step(s, 1, SPRING.settle.k, SPRING.settle.c, 1 / 240)
    t += 1 / 60
    pts.push(+s.x.toFixed(4))
    if (Math.abs(1 - s.x) < 0.002 && Math.abs(s.v) < 0.05) break
  }
  pts[pts.length - 1] = 1
  return { pts, duration: Math.round(t * 1000) }
}
let gap: { easing: string; duration: number } | null = null
const GAP = () => {
  if (gap) return gap
  const g = gapCurve()
  return (gap = CSS.supports('animation-timing-function', 'linear(0, 1)')
    ? { easing: `linear(${g.pts.join(',')})`, duration: g.duration }
    : { easing: ease.out, duration: 400 })
}

// ---- the shared canvas ------------------------------------------------------------------------------------------
type Grain = { x: number; y: number; t: number; delay: number; life: number; vx: number; vy: number; ax: number; ay: number; ph: number; size: number; tone: number; dead: boolean }
type Box = { x: number; y: number; w: number; h: number }
type Job = { finish(): void }
type Engine = { layer: HTMLElement; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; run: Loop; box: Box; s: number; buckets: Grain[][]; alive: number; jobs: Set<Job> }
let E: Engine | null = null

function engine(layer: HTMLElement): Engine {
  if (E && E.layer !== layer) clearDust()
  if (E) return E
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.className = 'dust'
  canvas.style.cssText = 'position:absolute;pointer-events:none;z-index:70;'
  layer.append(canvas)
  const e: Engine = { layer, canvas, ctx: canvas.getContext('2d')!, run: null!, box: { x: 0, y: 0, w: 0, h: 0 }, s: 1, buckets: TONES.map(() => []), alive: 0, jobs: new Set() }
  E = e
  e.run = loop(canvas, tick)
  return e
}

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
function fit(e: Engine, box: Box) {
  const b = e.alive ? union(e.box, box) : box
  e.box = b
  e.s = Math.min(2, devicePixelRatio || 1)
  const c = e.canvas
  Object.assign(c.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` })
  c.width = Math.ceil(b.w * e.s)
  c.height = Math.ceil(b.h * e.s)
  e.ctx.setTransform(e.s, 0, 0, e.s, -b.x * e.s, -b.y * e.s)
}

function tick(dt: number) {
  const e = E
  if (!e) return
  const { ctx, box, buckets } = e
  ctx.clearRect(box.x, box.y, box.w, box.h)
  for (let t = 0; t < buckets.length; t++) {
    const list = buckets[t]
    if (!list.length) continue
    ctx.fillStyle = TONES[t]
    for (const p of list) {
      if (p.dead) continue
      p.t += dt
      const age = p.t - p.delay
      if (age < 0) continue // the row still shows it
      const a = age / p.life
      if (a >= 1) {
        p.dead = true
        e.alive--
        continue
      }
      // wind left and up, a wobble, a little air drag
      p.vx += (p.ax + Math.sin(p.t * 9 + p.ph) * 240) * dt
      p.vy += (p.ay + Math.cos(p.t * 7 + p.ph) * 180) * dt
      p.vx *= 1 - 1.2 * dt
      p.vy *= 1 - 1.2 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      const z = p.size * (1 - 0.45 * a)
      ctx.globalAlpha = 1 - a * a
      ctx.fillRect(p.x - z / 2, p.y - z / 2, z, z)
    }
  }
  ctx.globalAlpha = 1
  if (e.alive <= 0 && !e.jobs.size) teardown()
}

function teardown() {
  if (!E) return
  E.run.stop()
  E.canvas.remove()
  E = null
}

/** Finishes every running crumble (their rows go) and drops the dust: a screen change, a reset. */
export function clearDust() {
  if (!E) return
  for (const j of [...E.jobs]) j.finish()
  teardown()
}

// ---- reading the row (once, before any write) ---------------------------------------------------------------------
type Src = { r: DOMRect; w: number; tone: (u: number, v: number) => number; box?: Box }
function sources(row: HTMLElement, R: DOMRect): Src[] {
  const out: Src[] = []
  const ground = (() => {
    for (let n: HTMLElement | null = row; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor)
      if (c[3] > 0.5) return c
    }
    return [255, 255, 255, 1]
  })()
  const seen = (el: Element) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  for (const el of row.querySelectorAll('*')) {
    if (!seen(el)) continue
    if (el instanceof HTMLImageElement) {
      const r = el.getBoundingClientRect()
      let px: Uint8ClampedArray | null = null
      const tw = 16, th = Math.max(1, Math.round((16 * r.height) / Math.max(1, r.width)))
      try { // object-fit: cover, as the kiosk draws its photos
        const c = document.createElement('canvas')
        c.width = tw
        c.height = th
        const g = c.getContext('2d', { willReadFrequently: true })!
        const sc = Math.max(tw / el.naturalWidth, th / el.naturalHeight)
        g.drawImage(el, (tw - el.naturalWidth * sc) / 2, (th - el.naturalHeight * sc) / 2, el.naturalWidth * sc, el.naturalHeight * sc)
        px = g.getImageData(0, 0, tw, th).data
      } catch {
        // not decoded: coffee tones
      }
      out.push({ r, w: 1.4, tone: (u, v) => {
        if (!px) return 2 + ((Math.random() * 4) | 0)
        const i = (Math.min(th - 1, (v * th) | 0) * tw + Math.min(tw - 1, (u * tw) | 0)) * 4
        return toneOf(px[i], px[i + 1], px[i + 2])
      } })
      continue
    }
    const bg = rgba(getComputedStyle(el).backgroundColor)
    if (bg[3] > 0.5 && Math.abs(bg[0] - ground[0]) + Math.abs(bg[1] - ground[1]) + Math.abs(bg[2] - ground[2]) > 18) {
      const t = toneOf(bg[0], bg[1], bg[2])
      out.push({ r: el.getBoundingClientRect(), w: 0.7, tone: () => t })
    }
  }
  // text runs: ink grains over each line box
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n: Node | null; (n = walk.nextNode());) {
    const t0 = n as Text
    if (!t0.data.trim() || !t0.parentElement || !seen(t0.parentElement)) continue
    const c = rgba(getComputedStyle(t0.parentElement).color)
    const t = toneOf(c[0], c[1], c[2])
    range.selectNodeContents(t0)
    for (const r of range.getClientRects()) out.push({ r, w: 0.45, tone: () => t })
  }
  // only what is inside the row's box
  return out.filter((s) => {
    const x = Math.max(s.r.left, R.left), y = Math.max(s.r.top, R.top)
    const w = Math.min(s.r.right, R.right) - x, h = Math.min(s.r.bottom, R.bottom) - y
    s.box = { x, y, w, h }
    return w > 1 && h > 1
  })
}

function grains(row: HTMLElement, layer: HTMLElement) {
  const L = layer.getBoundingClientRect()
  const R = row.getBoundingClientRect()
  const src = sources(row, R)
  const counts = shares(src.map((s) => s.box!.w * s.box!.h * s.w))
  const parts: Grain[] = []
  src.forEach((s, j) => {
    const b = s.box!
    for (let i = 0; i < counts[j]; i++) {
      const cx = b.x + Math.random() * b.w, cy = b.y + Math.random() * b.h
      parts.push({
        x: cx - L.left, y: cy - L.top, t: 0,
        delay: (((cx - R.left) / R.width) * SWEEP + Math.random() * 25) / 1000,
        life: (280 + Math.random() * 160) / 1000,
        vx: -(30 + Math.random() * 90), vy: -70 + Math.random() * 80,
        ax: -(150 + Math.random() * 200), ay: -(50 + Math.random() * 100),
        ph: Math.random() * 6.283, size: 1.8 + Math.random() * 1.6,
        tone: s.tone((cx - s.r.left) / s.r.width, (cy - s.r.top) / s.r.height), dead: false,
      })
    }
  })
  const box = { x: R.left - L.left - PAD.l, y: R.top - L.top - PAD.t, w: R.width + PAD.l + PAD.r, h: R.height + PAD.t + PAD.b }
  return { parts, box }
}

// ---- the public call ----------------------------------------------------------------------------------------------
const live = new WeakMap<HTMLElement, Job>() // row → its job: a second call returns the running one

export function crumble(row: HTMLElement, { done, layer }: { done: (rise: boolean) => void; layer: HTMLElement }): Job {
  const was = live.get(row)
  if (was) return was
  // reads
  const next = row.nextElementSibling as HTMLElement | null
  const h = next ? next.offsetTop - row.offsetTop : row.offsetHeight
  const below: HTMLElement[] = []
  for (let n = next; n && below.length < BELOW; n = n.nextElementSibling as HTMLElement | null) below.push(n)
  const rm = reduced()
  const g = rm ? null : grains(row, layer)

  let fired = false
  let anim: Animation | null = null
  let mine: Grain[] | null = null
  const job: Job = {
    finish() {
      if (mine) for (const p of mine) if (!p.dead) {
        p.dead = true
        if (E) E.alive--
      }
      anim?.cancel()
      out(false)
    },
  }
  function out(rise: boolean) {
    if (fired) return
    fired = true
    live.delete(row)
    E?.jobs.delete(job)
    if (E && E.alive <= 0 && !E.jobs.size) teardown()
    done(rise)
    if (!rise) return
    const gp = GAP()
    for (const n of below) if (n.isConnected) n.animate([{ transform: `translateY(${h}px)` }, { transform: 'translateY(0)' }], { ...gp, composite: 'add' })
  }
  live.set(row, job)
  row.style.pointerEvents = 'none' // a leaving row takes no second tap

  // writes
  if (!g) {
    anim = row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: ease.out, fill: 'forwards' })
    anim.finished.then(() => out(false), () => {})
    return job
  }
  const e = engine(layer)
  for (let t = 0; t < e.buckets.length; t++) e.buckets[t] = e.buckets[t].filter((p) => !p.dead) // drop the last burst's dead grains
  fit(e, g.box)
  mine = g.parts
  for (const p of mine) e.buckets[p.tone].push(p)
  e.alive += mine.length
  e.jobs.add(job)
  anim = row.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: SWEEP, easing: 'linear', fill: 'forwards' })
  anim.finished.then(() => out(true), () => {})
  return job
}

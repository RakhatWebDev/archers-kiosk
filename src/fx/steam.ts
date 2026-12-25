// Steam as a layer over a hot drink's photo, ported from the living-drink prototype (its critic's version), level «заметно».
// Puffs are 4 streaky noise textures stretched upward (strands, not blobs); they leave the whole rim, centre-weighted,
// in breaths and gather into one column a little above the cup; every puff samples one shared flow field by its height,
// so the column snakes as one body, and a slow draft leans it. Many faint puffs, never a few bright ones.
// Ambient at 30 fps on a half-resolution canvas; display rate for 2 s after a tap. Reduced motion: one static frame.
import { cover, type Rim } from './anchors'
import { loop, reduced, type Loop } from './loop'

export const MAX_PUFFS = 260 // hard cap on live puffs
const RES = 0.5 // backing store per CSS px: steam is soft, half resolution upscaled looks the same at a fraction of the cost
const TINT = ['255,216,172', '250,236,214', '238,228,214'] // warm near the cup, cooler as it climbs
// over a bright ground warm-white steam vanishes and a dark veil reads as smoke: a cool near-white, drawn denser, reads as haze
const TINT_LIGHT = ['222,218,212', '234,231,226', '242,240,237']
const GAIN_LIGHT = 1.8

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (a: number, b: number, v: number) => {
  v = clamp01((v - a) / (b - a))
  return v * v * (3 - 2 * v)
}

/** The plume in canvas px: cx, rimY = centre of the rim, u = rim width, hs = how high it climbs. */
export type Geom = { cx: number; rimY: number; u: number; hs: number }
type Puff = {
  x: number; y: number; vx: number; kx: number; ky: number; vy: number; age: number; life: number; haze: boolean
  s0: number; s1: number; a: number; ph: number; r0: number; spin: number; k: number
}

/** How high the plume climbs: about 1.45 rim widths, never past the ceiling (px from the top), never under 40 px. */
export const plumeHeight = (rimY: number, u: number, ceil = 0) => Math.max(40, Math.min((rimY - ceil) * 0.96, u * 1.45))

/** The steam's physics without a canvas: pure, so a test can run it for minutes. */
export function plume(rnd = Math.random) {
  const P: Puff[] = []
  let rep: { x: number; y: number; r: number; k: number } | null = null // m1: a finger held over the steam pushes the puffs near it away
  let t = rnd() * 100
  let acc = 0

  function emit(g: Geom, burst: boolean) {
    if (P.length >= MAX_PUFFS) return
    const u = g.u
    const haze = rnd() < 0.22
    const life = (haze ? 8 : 5.5) * (0.75 + rnd() * 0.5) * (burst ? 0.7 : 1)
    P.push({
      // anywhere along the rim, more from the middle: fixed vents read as two chimneys
      x: g.cx + ((rnd() + rnd() - 1) * 0.42 + Math.sin(t * 0.21) * 0.05) * u,
      y: g.rimY + (rnd() - 0.5) * u * 0.05,
      vx: 0, kx: 0, ky: 0,
      vy: (g.hs / life) * (1.15 + rnd() * 0.3) * (burst ? 1.45 : 1), // px/s at the rim, slows as it climbs
      age: 0, life, haze,
      s0: u * (haze ? 0.26 : 0.15) * (0.8 + rnd() * 0.5),
      s1: u * (haze ? 1 : 0.46) * (0.8 + rnd() * 0.5),
      a: (haze ? 0.1 : 0.24) * (0.7 + rnd() * 0.6) * (burst ? 1.1 : 1),
      ph: (rnd() - 0.5) * 0.9, r0: (rnd() - 0.5) * 0.7, spin: (rnd() - 0.5) * 0.12,
      k: (rnd() * 4) | 0,
    })
  }

  function step(dt: number, g: Geom) {
    t += dt
    const { u, hs, rimY, cx } = g
    const A = u * 0.13
    const draft = Math.sin(t * 0.13) * 0.6 + Math.sin(t * 0.071 + 1.3) * 0.4
    // steam comes in breaths, but the cup never goes cold
    acc += 26 * (0.72 + 0.4 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1)) * dt
    while (acc >= 1) {
      acc -= 1
      emit(g, false)
    }
    const kd = Math.exp(-dt * 1.6)
    const relax = 1 - Math.exp(-dt * 1.8)
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]
      p.age += dt
      if (p.age >= p.life) {
        P[i] = P[P.length - 1] // order is free: one colour, alpha commutes
        P.pop()
        continue
      }
      const h = clamp01((rimY - p.y) / hs)
      // the veil gathers toward the column's axis just above the cup; the shared wave then bends the column into an S
      const gather = (cx + draft * A * 1.6 * h - p.x) * 0.32 * smooth(0.02, 0.3, h) * (1 - 0.6 * h)
      const field = A * (0.3 + 1.6 * h) * (Math.sin(h * 9 - t * 0.6 + p.ph) + 0.45 * Math.sin(h * 17 + t * 0.9 + p.ph * 2.3)) + draft * A * 1.1 * h + gather
      p.vx += (field - p.vx) * relax
      p.kx *= kd
      p.ky *= kd
      p.x += (p.vx + p.kx) * dt
      p.y += (p.ky - p.vy * (1 - 0.35 * h)) * dt
      if (rep) {
        const dx = p.x - rep.x, dy = p.y - rep.y, d2 = dx * dx + dy * dy
        if (d2 < rep.r * rep.r) {
          const d = Math.sqrt(d2) || 1, f = 1 - d / rep.r, k = f * f * rep.k * dt
          p.kx += (dx / d) * k
          p.ky += (dy / d) * k
        }
      }
    }
  }

  /** A finger at x,y: the whole plume flinches away, the puffs near it part with a swirl, a few fresh puffs rise. */
  function burst(x: number, y: number, g: Geom) {
    const u = g.u
    const R = u * 1.15
    const side = x < g.cx ? 1 : -1
    for (const p of P) {
      const dx = p.x - x
      const dy = p.y - y
      const d = Math.hypot(dx, dy) || 1
      p.kx += Math.sign(dx || side) * u * 0.07
      if (d > R) continue
      const f = (1 - d / R) * (1 - d / R) * u * 0.75
      p.kx += (dx / d) * f - (dy / d) * f * 0.55 * side
      p.ky += (dy / d) * f * 0.6 + (dx / d) * f * 0.55 * side - f * 0.25
    }
    for (let i = 0; i < 10; i++) emit(g, true)
  }

  /** m1: a repulsor at x,y (radius r px) while a finger is held there; repel(null) lets go. */
  const repel = (x: number | null, y = 0, r = 90) => void (rep = x == null ? null : { x, y, r, k: 2600 })

  return { P, step, burst, repel, sim: (sec: number, g: Geom) => { for (let i = 0, n = Math.round(sec * 30); i < n; i++) step(1 / 30, g) } }
}

function valueNoise(seed: number) {
  const g = new Float32Array(256)
  let s = seed >>> 0
  for (let i = 0; i < 256; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    g[i] = s / 4294967296
  }
  const at = (x: number, y: number) => g[(x & 15) + ((y & 15) << 4)]
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
  }
}

let SPRITES: HTMLCanvasElement[] | null = null // built once, shared by every steam
function sprites() {
  if (SPRITES) return SPRITES
  SPRITES = []
  const S = 96
  for (let k = 0; k < 4; k++) {
    const c = document.createElement('canvas')
    c.width = c.height = S
    const g = c.getContext('2d')!
    const img = g.createImageData(S, S)
    const n = valueNoise(977 * (k + 1))
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const u = (x / S) * 2 - 1, v = (y / S) * 2 - 1
        const fall = Math.pow(Math.max(0, 1 - Math.hypot(u, v)), 1.5)
        // noise is finer across than along: strands, not blobs
        const f = n(u * 2.7 + 8, v * 1.3 + 8) * 0.55 + n(u * 5.5 + 3, v * 2.8 + 5) * 0.3 + n(u * 11 + 1, v * 6 + 2) * 0.15
        const i = (y * S + x) * 4
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
        img.data[i + 3] = 255 * fall * smooth(0.3, 0.78, f + fall * 0.25) // soft edges: no cotton-wool clumps
      }
    g.putImageData(img, 0, 0)
    SPRITES.push(c)
  }
  return SPRITES
}

/** Steam over the photo that covers `canvas`'s box (inset 0 in the photo frame). start() → tap() → destroy(). */
export function steam(canvas: HTMLCanvasElement, rim: Rim, tone?: 'light') {
  const tint = tone === 'light' ? TINT_LIGHT : TINT
  const gain = tone === 'light' ? GAIN_LIGHT : 1
  const ctx = canvas.getContext('2d')!
  const spr = sprites()
  const sim = plume()
  const g: Geom = { cx: 0, rimY: 0, u: 0, hs: 40 }
  let W = 0
  let H = 0
  let grad: CanvasGradient | null = null
  let lp: Loop | null = null
  let running = false

  function resize() {
    W = canvas.clientWidth
    H = canvas.clientHeight
    if (!W || !H) return
    const m = cover(W, H)
    g.cx = m.ox + rim.x * m.w
    g.rimY = m.oy + rim.y * m.h
    g.u = rim.w * m.w
    g.hs = plumeHeight(g.rimY, g.u)
    const cw = Math.max(1, Math.round(W * RES)), ch = Math.max(1, Math.round(H * RES))
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    grad = ctx.createLinearGradient(0, g.rimY * RES, 0, (g.rimY - g.hs) * RES)
    grad.addColorStop(0, `rgb(${tint[0]})`)
    grad.addColorStop(0.4, `rgb(${tint[1]})`)
    grad.addColorStop(1, `rgb(${tint[2]})`)
    if (running && !lp) draw() // the static (reduced-motion) frame follows the layout
  }

  function draw() {
    if (!grad) return
    const r = RES
    const fadeLen = Math.max(30, g.rimY * 0.4) // gone by the top of the frame (ceiling 0), never a hard cut
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const p of sim.P) {
      const k = p.age / p.life
      // steam is invisible right at the surface and condenses a little above it: a slow fade-in, or the rim grows bristles
      const a = gain * p.a * smooth(0, 0.2, k) * Math.pow(1 - k, 1.6) * smooth(0, fadeLen, p.y)
      if (a < 0.003) continue
      const s = p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k))
      const rot = p.r0 + p.spin * p.age + Math.max(-0.5, Math.min(0.5, (p.vx + p.kx) * 0.006)) // lean with the flow, never lie flat
      const c = Math.cos(rot) * r, sn = Math.sin(rot) * r
      const sx = p.haze ? s : s * 0.74, sy = p.haze ? s * 1.25 : s * 1.9 // strands are tall and thin
      ctx.setTransform(c * sx, sn * sx, -sn * sy, c * sy, p.x * r, p.y * r)
      ctx.globalAlpha = a
      ctx.drawImage(spr[p.k], -0.5, -0.5, 1, 1)
    }
    // one fill colours every puff: warm at the rim, cooler above
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }

  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()

  return {
    /** A formed plume at once (pre-simulated), then the loop; reduced motion or `still` (m1 at rest): one static frame. */
    start(still = false) {
      if (running) return
      running = true
      if (still || reduced()) {
        sim.sim(9, g)
        draw()
        return
      }
      sim.sim(3.5, g)
      draw()
      lp = loop(canvas, (dt) => { sim.step(dt, g); draw() }, 30)
    },
    /** A tap at clientX/Y: the steam parts away from the finger. */
    tap(clientX: number, clientY: number) {
      if (!lp) return
      const b = canvas.getBoundingClientRect()
      if (!b.width) return
      sim.burst(((clientX - b.left) / b.width) * W, ((clientY - b.top) / b.height) * H, g)
      lp.boost(2000) // the reaction to a finger runs at the display rate
    },
    /** m1 (additive): a finger held at clientX/Y parts the steam around it (r ≈ 90 px); touch(null) lets go. */
    touch(clientX: number | null, clientY = 0) {
      if (!lp) return
      if (clientX == null) return sim.repel(null)
      const b = canvas.getBoundingClientRect()
      if (!b.width) return
      sim.repel(((clientX - b.left) / b.width) * W, ((clientY - b.top) / b.height) * H, 90)
      lp.boost(1500)
    },
    destroy() {
      running = false
      lp?.stop()
      lp = null
      ro.disconnect()
      sim.P.length = 0
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    },
  }
}

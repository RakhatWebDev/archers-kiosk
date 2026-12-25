// m9 «Принято», the barista's thank-you (port of prototype/motion/moments/m9.js), client px. The order is ALREADY
// recorded when this starts; it only plays, swallows taps, and at 3300 ms hands back to the splash:
//   0      a cream dot grows from the finger across the button (260 ms out); its word turns wine.
//   140    the guest's ending steps back (opacity, −10 px, 260 ms).
//   300    the wine disc, scale .6 → 1 + opacity (300 ms out); 520 the cream check draws (400 ms); 920 a pop 1 → 1.08 → 1
//          on «посадка».
//   420    «{Имя}, заказ принят» / «Заказ принят» in the guest's language (Prata) rises under it.
//   700    40 beans fly in from every edge onto two rings round the disc, 1.4 s each with 0-300 ms delays, a quarter-turn
//          tumble; one canvas whose loop stops when the last one lands.
//   3300   the Show is cloned into a fixed layer (the live beans canvas moves into the clone), commit() resets the kiosk
//          (the splash's chapter 1 begins under it), and the clone closes as a circle into the tap point (520 inOut).
//   reduced: no dot and no beans; fades.
import { ease, SPRING, step, H, clamp, reduced, type Spring } from './motion'
import { loop, type Loop } from './loop'

const DISC = 132
const RINGS = [{ r: 112, n: 16, s: 0.86, d0: 0, d1: 150 }, { r: 170, n: 24, s: 1, d0: 110, d1: 300 }] // 40 beans
export const BEANS_AT = 700
export const BEAN_MS = 1400
export const CLOSE_AT = 3300
export const CLOSE_MS = 520

/** The thank-you's place on a w×h Show: the disc at 44 % of the height, everything scaled down on narrow screens. */
export function thanksGeom(w: number, h: number) {
  const s = clamp(w / 460, 0.6, 1)
  const c = { x: w / 2, y: h * 0.44 }
  return { s, c, disc: DISC * s, rings: RINGS.map((r) => ({ ...r, r: r.r * s, s: r.s * s })), textTop: c.y + (170 + 64) * s, far: Math.max(w, h) / 1180 }
}

/** A spring baked into keyframes (the shell's 1/240 s step, sampled at 60 fps until it rests): runs on the compositor. */
export function springFrames(sp: Spring, { from = 0, to = 1, v = 0 } = {}) {
  const s = { x: from, v }
  const xs = [from]
  for (let i = 1; i < 240 * 4; i++) {
    step(s, to, sp.k, sp.c, H)
    if (i % 4 === 0) xs.push(s.x)
    if (Math.abs(s.x - to) < 2e-4 && Math.abs(s.v) < 4e-3) break
  }
  xs.push(to)
  return { xs, duration: ((xs.length - 1) * 1000) / 60 }
}

/** The velocity that kicks a spring at rest at 1 up to 1 + peak. */
export function kick(peak: number, sp: Spring = SPRING.settle) {
  let lo = 0, hi = 20
  for (let i = 0; i < 30; i++) {
    const v = (lo + hi) / 2
    const top = Math.max(...springFrames(sp, { from: 1, to: 1, v }).xs)
    if (top - 1 < peak) lo = v
    else hi = v
  }
  return lo
}

/** cubic-bezier(.23,1,.32,1), the system's ease-out, as a function of time. */
export function easeOut(t: number) {
  const [x1, y1, x2, y2] = [0.23, 1, 0.32, 1]
  const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3
  const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3
  let lo = 0, hi = 1, u = t
  for (let i = 0; i < 22; i++) { u = (lo + hi) / 2; if (bx(u) < t) lo = u; else hi = u }
  return by(u)
}

let sprites: { dpr: number; c: HTMLCanvasElement } | null = null
/** One roasted bean, drawn once per DPR (brown mixed with the wine, a cream catch-light, the crease). */
function beanSprite(dpr: number) {
  if (sprites?.dpr === dpr) return sprites.c
  const w = 22, h = 30
  const c = document.createElement('canvas')
  c.width = Math.ceil(w * dpr)
  c.height = Math.ceil(h * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  g.translate(w / 2, h / 2)
  const grad = g.createRadialGradient(-3, -5, 1, 0, 0, 14)
  grad.addColorStop(0, '#7a3222')
  grad.addColorStop(0.55, '#4f170f')
  grad.addColorStop(1, '#2e0a07')
  g.fillStyle = grad
  g.beginPath()
  g.ellipse(0, 0, 9.2, 13.4, 0, 0, Math.PI * 2)
  g.fill()
  g.lineCap = 'round'
  g.strokeStyle = 'rgb(251 246 236 / .22)'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(0.9, -11)
  g.bezierCurveTo(-3.1, -4, 4.9, 4, 0.9, 11)
  g.stroke()
  g.strokeStyle = '#1f0605'
  g.lineWidth = 1.9
  g.beginPath()
  g.moveTo(0, -11.2)
  g.bezierCurveTo(-4, -4, 4, 4, 0, 11.2)
  g.stroke()
  sprites = { dpr, c }
  return c
}

export type Bean = { sx: number; sy: number; mx: number; my: number; ex: number; ey: number; end: number; start: number; delay: number; s: number }

/** Where each bean starts, swings and lands (on the two rings round the disc). */
export function beanPlan(w: number, h: number, rnd: () => number = Math.random): Bean[] {
  const g = thanksGeom(w, h)
  const r = (a: number, b: number) => a + rnd() * (b - a)
  const list: Bean[] = []
  for (const ring of g.rings) {
    const off = r(0, Math.PI * 2)
    for (let i = 0; i < ring.n; i++) {
      const th = off + (i / ring.n) * Math.PI * 2
      const ex = g.c.x + Math.cos(th) * (ring.r + r(-2.5, 2.5))
      const ey = g.c.y + Math.sin(th) * (ring.r + r(-2.5, 2.5))
      const from = th + r(-0.55, 0.55)
      const far = r(880, 1000) * g.far
      const sx = g.c.x + Math.cos(from) * far, sy = g.c.y + Math.sin(from) * far
      const bend = r(-140, 140) * g.far // a little sideways swing, so they swirl in rather than converge on rails
      const mx = (sx + ex) / 2 - Math.sin(from) * bend, my = (sy + ey) / 2 + Math.cos(from) * bend
      const end = th + r(-0.22, 0.22) // the long axis along the ring (the sprite is tall), a hand-laid wobble
      list.push({ sx, sy, mx, my, ex, ey, end, start: end + r(1.2, 2.6) * (rnd() < 0.5 ? -1 : 1), delay: r(ring.d0, ring.d1), s: ring.s * r(0.92, 1.06) })
    }
  }
  return list
}

function beans(canvas: HTMLCanvasElement, w: number, h: number): Loop | null {
  if (!canvas.isConnected) return null
  const dpr = Math.min(2, devicePixelRatio || 1)
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const g = canvas.getContext('2d')!
  const sprite = beanSprite(dpr)
  const list = beanPlan(w, h)
  const last = Math.max(...list.map((b) => b.delay)) + BEAN_MS
  let t = 0
  function draw() {
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    for (const b of list) {
      const u = Math.min(1, Math.max(0, (t - b.delay) / BEAN_MS))
      if (u <= 0) continue
      const e = easeOut(u), m = 1 - e
      const x = m * m * b.sx + 2 * m * e * b.mx + e * e * b.ex
      const y = m * m * b.sy + 2 * m * e * b.my + e * e * b.ey
      const a = b.start + (b.end - b.start) * e
      const k = dpr * b.s
      g.setTransform(k * Math.cos(a), k * Math.sin(a), -k * Math.sin(a), k * Math.cos(a), x * dpr, y * dpr)
      g.drawImage(sprite, -11, -15, 22, 30)
    }
  }
  const lp = loop(canvas, (dt) => {
    t += dt * 1000
    draw()
    if (t >= last) lp.stop() // landed: the last frame stays, the loop is gone
  })
  return lp
}

export type Thanks = {
  screen: HTMLElement // the Show's outer layer (positioned): the thank-you layer goes in here
  button: HTMLElement // «Бариста: удерживайте»
  x: number // the touch, client px (keyboard / VoiceOver: the button's centre)
  y: number
  text: string // «{Имя}, заказ принят» / «Заказ принят», in the guest's language
  lang: string
  commit: () => void // resets the kiosk to the splash, synchronously
}

/** Plays the thank-you; returns dispose (removes every layer, stops the loop, cancels the timers). */
export function thanks({ screen, button, x, y, text, lang, commit }: Thanks) {
  const calm = reduced()
  const timers: number[] = []
  const anims: Animation[] = []
  const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms))
  const A = (el: Element, k: Keyframe[], o: KeyframeAnimationOptions) => { const a = el.animate(k, o); anims.push(a); return a }
  let lp: Loop | null = null
  let closing: HTMLElement | null = null
  let handed = false
  const sr = screen.getBoundingClientRect()
  const geo = thanksGeom(sr.width, sr.height)

  // 1 · the touch: a cream dot from the finger fills the button, its word turns wine
  if (!calm) {
    const b = button.getBoundingClientRect()
    const lx = x - b.left, ly = y - b.top
    const r = Math.hypot(Math.max(lx, b.width - lx), Math.max(ly, b.height - ly))
    const dot = document.createElement('span')
    dot.className = 'm9-dot'
    Object.assign(dot.style, { left: `${lx - r}px`, top: `${ly - r}px`, width: `${2 * r}px`, height: `${2 * r}px` })
    button.append(dot)
    A(dot, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 260, easing: ease.out, fill: 'forwards' })
    A(button, [{ color: getComputedStyle(button).color }, { color: '#650103' }], { duration: 200, easing: ease.out, fill: 'forwards' })
  }

  // 2 · the order steps back
  for (const p of screen.querySelectorAll('.show-top, .show-main')) {
    A(p, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: calm ? 'none' : 'translateY(-10px)' }], { duration: 260, delay: 140, easing: ease.out, fill: 'forwards' })
  }

  // 3 · the thank-you layer: the disc with its check, the words, the beans
  const layer = document.createElement('div')
  layer.className = 'm9'
  const d = geo.disc
  layer.innerHTML = '<canvas class="m9-beans" aria-hidden="true"></canvas>' +
    `<div class="m9-disc" style="left:${geo.c.x - d / 2}px;top:${geo.c.y - d / 2}px;width:${d}px;height:${d}px">` +
    '<svg viewBox="0 0 132 132" aria-hidden="true"><path class="m9-check" d="M41 68.5L58.5 86L92 50.5"/></svg></div>' +
    `<p class="m9-thanks t-display" role="status" style="top:${geo.textTop}px"></p>`
  const said = layer.querySelector<HTMLElement>('.m9-thanks')!
  said.lang = lang
  said.textContent = text
  screen.append(layer)
  const canvas = layer.querySelector('canvas')!
  const disc = layer.querySelector('.m9-disc')!
  const check = layer.querySelector<SVGPathElement>('.m9-check')!
  const words = said
  const L = check.getTotalLength?.() || 80
  check.style.strokeDasharray = `${L.toFixed(2)} ${(L + 40).toFixed(2)}` // a gap longer than the path: no round-cap dot before it draws

  if (calm) {
    A(disc, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 300, easing: ease.out, fill: 'backwards' })
    A(words, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 420, easing: ease.out, fill: 'backwards' })
  } else {
    A(disc, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, delay: 300, easing: ease.out, fill: 'backwards' })
    A(check, [{ strokeDashoffset: L + 20 }, { strokeDashoffset: 0 }], { duration: 400, delay: 520, easing: ease.out, fill: 'backwards' })
    const pop = springFrames(SPRING.settle, { from: 1, to: 1, v: kick(0.08) })
    A(disc, pop.xs.map((s) => ({ transform: `scale(${s.toFixed(4)})` })), { duration: pop.duration, delay: 920, easing: 'linear' })
    A(words, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 420, easing: ease.out, fill: 'backwards' })
    later(BEANS_AT, () => (lp = beans(canvas, sr.width, sr.height)))
  }

  // 4 · back to the splash: a copy of the Show closes into the point it was touched at, over the splash
  later(CLOSE_AT, () => {
    // the Show went away without a reset (nothing should reach it, but if it did): still hand back to the splash, so an
    // accepted order never stays in the cart
    if (!layer.isConnected) {
      handed = true
      finish()
      return commit()
    }
    const r = screen.getBoundingClientRect()
    const clone = screen.cloneNode(true) as HTMLElement
    // the order has stepped back (a clone carries no animations): it stays hidden in the copy
    clone.querySelectorAll<HTMLElement>('.show-top, .show-main').forEach((n) => (n.style.visibility = 'hidden'))
    clone.querySelector('canvas.m9-beans')?.replaceWith(canvas) // the live canvas keeps its last frame (a clone is blank)
    closing = document.createElement('div')
    closing.className = 'm9-close'
    Object.assign(closing.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    closing.append(clone)
    document.body.append(closing)
    handed = true // from here the copy finishes by itself, whatever unmounts
    commit() // the Show unmounts, the splash's chapter 1 begins under the copy
    const cx = x - r.left, cy = y - r.top
    const at = `at ${cx.toFixed(1)}px ${cy.toFixed(1)}px`
    const R = Math.hypot(Math.max(cx, r.width - cx), Math.max(cy, r.height - cy)) + 4
    const a = calm
      ? closing.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' })
      : closing.animate([{ clipPath: `circle(${R.toFixed(1)}px ${at})` }, { clipPath: `circle(0px ${at})` }], { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' })
    a.finished.then(finish, finish)
  })

  function finish() {
    lp?.stop()
    lp = null
    closing?.remove()
    closing = null
    canvas.width = canvas.height = 0
  }
  /** Stops the thank-you before it hands over (the kiosk unmounts or resets); after the hand-over the copy closes by itself. */
  function dispose() {
    timers.splice(0).forEach(clearTimeout)
    if (handed) return
    for (const a of anims.splice(0)) a.cancel()
    layer.remove()
    finish()
  }
  return dispose
}

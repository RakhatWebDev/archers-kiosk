// m4 «Размер, который видно» (from prototype/motion/moments/m4.js), client px. One number p drives it all: the size as a
// continuous position (0 = the first size). p → the cup's scale about its foot (SCALE0 1.025, +GROW per size), the level
// in the glass silhouette (+ a surface wave while it moves), and the cream pill behind the size tiles. A tap springs p on
// «посадка»; a horizontal drag on the photo sets p 1:1 (STEP px per size, rubber band), the release throws it with
// «бросок» onto the size the momentum reaches. React renders the gauge, the pill and its label copies; this only moves them.
// Reduced: no scale, the level and pill jump; the numbers swap with a fade (odometer).
import { anchorOf, cover, type Anchor } from './anchors'
import { band, snap } from '../gesture'
import { drag } from './drag'
import { clamp, lerp, play, reduced, runSpring, SPRING, type Spring, type SpringRun } from './motion'

export const STEP = 240 // px of drag per size
export const SCALE0 = 1.025
export const GROW = 0.085
const PERIOD = 20 // the surface wave, in glass units
export const FLOOR = 51, TOPY = 5 // the glass's inner floor and top in its 40×56 viewBox

/** y of each size's mark in the glass. */
export const levels = (mls: number[]) => {
  const max = Math.max(...mls)
  return mls.map((ml) => FLOOR - 0.9 * (ml / max) * (FLOOR - TOPY))
}
/** One crest: a sine band from x -40 to 80, filled down to y 3. */
export function wave() {
  let d = 'M-40 3 L-40 0'
  for (let x = -40; x <= 80; x += PERIOD / 2) d += ` Q${x + PERIOD / 4} ${(x / (PERIOD / 2)) % 2 ? 1.6 : -1.6} ${x + PERIOD / 2} 0`
  return d + ' L80 3 Z'
}

export type Kind = 'base' | 'surface' | 'center'
/**
 * A point of the drink in a W×H cup box, from its anchor: 'base' (the cup's foot: the scale origin), 'surface' (the top
 * of the drink: m5's drop), 'center' (m6's token). In the box's own unscaled px; w = the cup's width there.
 */
export function cupLocal(W: number, H: number, a: Anchor | undefined, kind: Kind = 'center') {
  const c = cover(W, H)
  let fx = 0.5, fy = 0.45, fw = 0.4 // no anchor: the middle of the photo
  if (a && 'rim' in a) {
    const { x, y, w } = a.rim
    const dy = { base: 0.62, surface: 0.03, center: 0.3 }[kind] // in rim widths below the rim
    fx = x
    fw = w
    fy = y + (dy * w * c.w) / c.h
  } else if (a && 'glass' in a) {
    const { x, y, w, h } = a.glass
    fx = x + w / 2
    fw = w
    fy = y + h * { base: 1, surface: 0.1, center: 0.5 }[kind]
  }
  return { x: c.ox + fx * c.w, y: c.oy + fy * c.h, w: fw * c.w }
}
/** The same point in client px, through the cup's current scale. */
export function cupPoint(cup: HTMLElement, pid: string, kind: Kind = 'center') {
  const W = cup.offsetWidth, H = cup.offsetHeight
  const l = cupLocal(W, H, anchorOf(pid), kind)
  const r = cup.getBoundingClientRect()
  const k = W ? r.width / W : 1
  return { local: l, x: r.left + (l.x / (W || 1)) * r.width, y: r.top + (l.y / (H || 1)) * r.height, w: l.w * k }
}

type Els = { photo: HTMLElement; cup: HTMLElement; sizes: HTMLElement | null; pill: HTMLElement | null; track: HTMLElement | null; gauge: SVGElement | null; lv: SVGElement | null; crest: SVGElement | null }

export function sizeRig(el: Els, o: { pid: string; mls: number[]; size: number; onSize: (i: number) => void }) {
  const n = o.mls.length
  const lv = levels(o.mls.map((m) => m || 1))
  let p = o.size, v = 0, target = o.size, sp: SpringRun | null = null, dragging = false, pitch = 0, from = 0, cur = o.size
  const t0 = performance.now()
  const base = cupLocal(el.cup.offsetWidth, el.cup.offsetHeight, anchorOf(o.pid), 'base')
  el.cup.style.transformOrigin = `${base.x.toFixed(1)}px ${base.y.toFixed(1)}px`
  const tiles = () => [...(el.sizes?.querySelectorAll<HTMLElement>('.tile') ?? [])]

  function measure() {
    const ts = tiles()
    if (!el.pill || ts.length < 2 || !ts[0].offsetWidth) return
    const t = ts[0]
    pitch = ts[1].offsetLeft - t.offsetLeft
    Object.assign(el.pill.style, { left: `${t.offsetLeft}px`, top: `${t.offsetTop}px`, width: `${t.offsetWidth}px`, height: `${t.offsetHeight}px` })
    const copies = [...(el.track?.children ?? [])] as HTMLElement[]
    ts.forEach((tile, i) => copies[i] && Object.assign(copies[i].style, { left: `${tile.offsetLeft - t.offsetLeft}px`, width: `${tile.offsetWidth}px`, height: `${tile.offsetHeight}px` }))
  }
  function render(x: number) {
    p = x
    const calm = reduced()
    const span = Math.max(1, n - 1)
    const s = calm ? 1 : SCALE0 + GROW * (clamp(x, -0.3, span + 0.3) / span) * (n > 1 ? 1 : 0)
    el.cup.style.transform = `scale(${s.toFixed(4)})`
    if (!el.pill || !el.track || n < 2) return
    if (!pitch) measure()
    const pc = clamp(x, 0, n - 1)
    const tx = (pc * pitch + (x - pc) * 90).toFixed(2) // past the ends the pill only leans: it stays in its row
    el.pill.style.transform = `translateX(${tx}px)`
    el.track.style.transform = `translateX(${-tx}px)`
    if (!el.lv || !el.crest) return
    const i = clamp(Math.floor(x), 0, n - 2)
    const y = lerp(lv[i], lv[i + 1], x - i)
    const amp = calm ? 0.35 : 0.35 + Math.min(2.4, Math.abs(v) * 0.55)
    const phase = (((performance.now() - t0) / 1600) * PERIOD) % PERIOD
    el.lv.setAttribute('transform', `translate(0 ${y.toFixed(2)})`)
    el.crest.setAttribute('transform', `translate(${(-phase).toFixed(2)} 0) scale(1 ${amp.toFixed(3)})`)
  }
  function springTo(to: number, vel: number, spr: Spring) {
    sp?.stop()
    target = to
    if (reduced()) {
      v = 0
      if (el.gauge && to !== p) play(el.gauge, { opacity: [0.25, 1] }, { duration: 150 })
      render(to)
      return
    }
    const s: SpringRun = runSpring({
      from: p, to, v: vel, spring: spr,
      onUpdate: (x) => { v = s ? s.velocity : vel; render(x) },
      onRest: () => { v = 0; render(to) },
    })
    sp = s
  }
  const pick = (i: number) => {
    if (i === cur) return
    cur = i
    o.onSize(i)
  }

  const ro = new ResizeObserver(() => { pitch = 0; measure(); render(p) })
  if (el.sizes) ro.observe(el.sizes)
  render(p)

  const off = n > 1 ? drag(el.photo, {
    axis: 'x',
    start() {
      sp?.stop()
      sp = null
      dragging = true
      from = p * STEP
    },
    move(g) {
      if (reduced()) return // no preview: the release decides
      const pos = band(from - g.dx, 0, (n - 1) * STEP, 520)
      v = -g.vx / STEP
      render(pos / STEP)
      pick(clamp(Math.round(p), 0, n - 1)) // the size switches under the finger
    },
    end(g) {
      dragging = false
      let i: number
      if (reduced()) i = Math.abs(g.dx) < 40 ? cur : clamp(cur + (g.dx < 0 ? 1 : -1), 0, n - 1)
      else if (g.cancelled) i = clamp(Math.round(p), 0, n - 1)
      else i = Math.round(snap(o.mls.map((_, k) => k * STEP), from - g.dx, -g.vx) / STEP)
      pick(i)
      springTo(i, g.cancelled ? 0 : clamp(-g.vx / STEP, -12, 12), SPRING.throw)
    },
  }) : () => {}

  return {
    /** React's size changed (a tile, the upsell, a drag's own pick): spring there, keeping the speed it has. */
    to(i: number) {
      cur = i
      if (dragging || i === target) return
      springTo(i, v, SPRING.settle)
    },
    dispose() {
      off()
      sp?.stop()
      ro.disconnect()
    },
  }
}

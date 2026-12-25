// The travelling border on the two hold buttons (after Aceternity's «moving border», our own code): a thin ring 6 px
// round the button, three SVG paths with pathLength=1 from the top centre, clockwise (ringPath): a faint track, a comet,
// the progress. Everything that moves is stroke-dashoffset in index.css (.hb):
//   at rest   a 12 % comet laps the ring in 3.5 s (a CSS animation, no rAF); none while locked, held, live (the bow
//             is out: a slingshot drag, the keyboard's draw) or off screen
//   held      the progress grows 0 → HELD_MAX over the hold, full only once the action has fired
//   let go    it retracts in 200 ms and the comet comes back
// Who drives the progress: the bow by its own draw (createAim onDraw → showDraw, per frame of the bow's loop), the
// barista button by the same data-hold attribute and --hold transition as its fill (CSS only). Neither keeps a clock of
// its own, so neither can drift from HOLD_DRAW_MS / HOLD_ACCEPT_MS.
//   const stop = holdBorder(svg)   // the svg beside its button: fits the paths, pauses the comet off screen
//   showDraw(svg, u)               // 0 rest · (0, 1) held · 1 the action fired

/** the most a hold shows before its action: a press let go at the last frame never looks complete */
export const HELD_MAX = 0.99
const GAP = 6 // px between the button and the ring (index.css .hb inset)

/** A rounded rect of w×h (corner radius r) inset by i, as one path from the top centre, clockwise on screen. */
export function ringPath(w: number, h: number, r: number, i: number) {
  const W = w - 2 * i, H = h - 2 * i
  if (W <= 0 || H <= 0) return ''
  const R = Math.max(0, Math.min(r - i, W / 2, H / 2))
  const x0 = i, y0 = i, x1 = i + W, y1 = i + H
  const n = (v: number) => +v.toFixed(2)
  const arc = (x: number, y: number) => `A${n(R)} ${n(R)} 0 0 1 ${n(x)} ${n(y)}`
  return `M${n(x0 + W / 2)} ${n(y0)}H${n(x1 - R)}${arc(x1, y0 + R)}V${n(y1 - R)}${arc(x1 - R, y1)}` +
    `H${n(x0 + R)}${arc(x0, y1 - R)}V${n(y0 + R)}${arc(x0 + R, y0)}Z`
}

/** The bow's draw on the ring: u in [0, 1], 1 only when the shot has left. */
export function showDraw(svg: SVGSVGElement, u: number) {
  const p = u >= 1 ? 1 : Math.min(HELD_MAX, Math.max(0, u))
  svg.style.setProperty('--hb-o', (1 - p).toFixed(4))
  svg.toggleAttribute('data-held', p > 0 && p < 1)
  svg.toggleAttribute('data-done', p >= 1)
}

/** Fits the ring's paths to the svg's box (on resize only: no layout reads per frame) and pauses the comet off screen. */
export function holdBorder(svg: SVGSVGElement) {
  const ro = new ResizeObserver((es) => {
    const { width, height } = es[es.length - 1].contentRect
    const btn = svg.parentElement?.querySelector('button')
    const cs = getComputedStyle(svg), r = btn ? parseFloat(getComputedStyle(btn).borderTopLeftRadius) || 0 : 0
    const d = ringPath(width, height, r + GAP, (parseFloat(cs.strokeWidth) || 0) / 2)
    for (const p of svg.querySelectorAll('path')) p.setAttribute('d', d)
  })
  const io = new IntersectionObserver((es) => void svg.toggleAttribute('data-off', !es[es.length - 1].isIntersecting))
  ro.observe(svg)
  io.observe(svg)
  return () => {
    ro.disconnect()
    io.disconnect()
  }
}

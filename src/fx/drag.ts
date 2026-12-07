// Drags that track the finger 1:1 (from prototype/motion/core/gesture.js, in client px): 10 px hysteresis, then the element
// moves exactly with the finger from where tracking started, with velocity from the last 100 ms. Moves and lifts are read
// on window. A drag along the other axis is let go (a scroll, or another gesture's). Set touch-action in CSS.
//   const off = drag(el, { axis: 'x', start(g) {}, move(g) {}, end(g) {}, down(g) {}, tap(g) {} }); off()

export const SLOP = 10

export type G = { x: number; y: number; dx: number; dy: number; vx: number; vy: number; e: PointerEvent | null; cancelled?: boolean }
type Opts = {
  axis?: 'x' | 'y' | 'both'
  threshold?: number
  ignore?: string // presses that start inside these are not ours (default: controls keep their taps)
  down?: (g: G) => void
  start?: (g: G) => boolean | void // false: not ours after all (the gesture is let go)
  move?: (g: G) => void
  end?: (g: G) => void
  tap?: (g: G) => void
}

export function drag(el: HTMLElement, { axis = 'both', threshold = SLOP, ignore = 'button, [data-nodrag]', down, start, move, end, tap }: Opts = {}) {
  let g: {
    id: number; sx: number; sy: number; x0: number; y0: number; x: number; y: number; vx: number; vy: number; on: boolean
    samples: { x: number; y: number; t: number }[]
  } | null = null

  function sample(e: PointerEvent) {
    const s = g!
    const t = e.timeStamp || performance.now()
    s.samples.push({ x: e.clientX, y: e.clientY, t })
    while (s.samples.length > 2 && t - s.samples[0].t > 100) s.samples.shift() // the last 100 ms decide the speed
    const a = s.samples[0], z = s.samples[s.samples.length - 1], dt = Math.max(1, z.t - a.t)
    s.vx = ((z.x - a.x) / dt) * 1000
    s.vy = ((z.y - a.y) / dt) * 1000
    s.x = e.clientX
    s.y = e.clientY
  }
  const view = (e: PointerEvent | null, extra?: Partial<G>): G => {
    const s = g!
    return { x: s.x, y: s.y, dx: s.x - s.x0, dy: s.y - s.y0, vx: s.vx, vy: s.vy, e, ...extra }
  }

  function onDown(e: PointerEvent) {
    if (g || e.button > 0 || !e.isPrimary) return
    if (ignore && (e.target as Element | null)?.closest?.(ignore)) return
    const x = e.clientX, y = e.clientY
    g = { id: e.pointerId, sx: x, sy: y, x0: x, y0: y, x, y, vx: 0, vy: 0, on: false, samples: [{ x, y, t: e.timeStamp || performance.now() }] }
    down?.(view(e))
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
    addEventListener('pointercancel', onUp)
  }
  function onMove(e: PointerEvent) {
    if (!g || e.pointerId !== g.id) return
    sample(e)
    if (!g.on) {
      const ax = Math.abs(g.x - g.sx), ay = Math.abs(g.y - g.sy)
      if (Math.max(ax, ay) < threshold) return
      if ((axis === 'x' && ay > ax) || (axis === 'y' && ax > ay)) return finish(e, true, false)
      g.on = true
      g.x0 = g.x // tracking starts here: the element does not jump the 10 px
      g.y0 = g.y
      if (start?.(view(e)) === false) {
        g.on = false
        return finish(e, true, false)
      }
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        // a scripted pointer has nothing to capture
      }
    }
    move?.(view(e))
  }
  function onUp(e: PointerEvent) {
    if (!g || e.pointerId !== g.id) return
    sample(e)
    finish(e, e.type === 'pointercancel', true)
  }
  function finish(e: PointerEvent | null, cancelled: boolean, lifted: boolean) {
    const was = g!
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', onUp)
    removeEventListener('pointercancel', onUp)
    if (was.on) end?.(view(e, { cancelled }))
    else if (lifted && !cancelled) tap?.(view(e))
    g = null
  }

  el.addEventListener('pointerdown', onDown)
  return () => {
    el.removeEventListener('pointerdown', onDown)
    if (g) finish(null, true, false)
  }
}

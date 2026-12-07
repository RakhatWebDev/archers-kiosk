// m7 «Корзина» (from prototype/motion/moments/m7.js), client px. React renders each line as a front plate (.cl-front)
// over a wine «Убрать» layer (.cl-del); this module moves them.
//   swipe: 10 px hysteresis, 1:1, rubber band to the right and past the delete threshold (the trash pops there); the
//     release projects momentum: past the threshold the row goes (a 200 ms fade, then onRemove — S4b swaps in the coffee
//     dust), else it springs back on «бросок». peek(): the hint's 56 px peek. out(): the trash's own exit.
//   flip(): after a row left, the rows below rise into place on «посадка».
// Reduced motion: a delete fades, no peek, the rows move at once.
import { project, rubberband } from '../gesture'
import { drag } from './drag'
import { play, reduced, runSpring, SPRING, tween, type SpringRun } from './motion'

/** The delete threshold for a row W px wide. */
export const threshold = (W: number) => Math.min(200, W * 0.34)
/** Where a raw drag of `raw` px shows the plate: resists to the right at once, and again past the threshold. */
export function shape(raw: number, W: number) {
  const T = threshold(W)
  return raw > 0 ? rubberband(raw, W) : raw < -T ? -T + rubberband(raw + T, W) : raw
}
/** A release at x (plate offset) with velocity v deletes when its projection passes the threshold. */
export const deletes = (x: number, v: number, W: number) => x + project(v) < -threshold(W)

export type Line = { peek(): void; out(): void; dispose(): void }

export function swipeLine(li: HTMLElement, o: { onStart: () => void; onRemove: () => void }): Line {
  const front = li.querySelector<HTMLElement>('.cl-front')!
  const icon = li.querySelector<HTMLElement>('.cl-del svg')
  let x = 0, base = 0, armed = false, gone = false
  let s: SpringRun | null = null
  const W = () => li.offsetWidth
  function set(v: number) {
    x = v
    front.style.transform = v ? `translateX(${v.toFixed(2)}px)` : ''
    li.classList.toggle('is-open', v < 0 || gone) // the wine layer exists only while it can be seen
    const past = -v >= threshold(W())
    if (past !== armed && !gone && icon) {
      armed = past
      tween(icon, { transform: past ? 'scale(1.22)' : 'scale(1)' }, { duration: past ? 240 : 180 })
    }
  }
  function out() {
    if (gone) return
    gone = true
    s?.stop()
    s = null
    li.style.pointerEvents = 'none'
    play(li, { opacity: [1, 0] }, { duration: 200, fill: 'forwards' }).finished.then(o.onRemove, o.onRemove)
  }
  const off = drag(li, {
    axis: 'x',
    start() {
      if (gone) return false
      o.onStart()
      s?.stop()
      s = null
      base = x
      li.classList.add('is-swiping')
    },
    move(g) { if (!gone) set(shape(base + g.dx, W())) },
    end(g) {
      if (gone) return
      li.classList.remove('is-swiping')
      if (!g.cancelled && deletes(x, g.vx, W())) return out()
      s = runSpring({ from: x, to: 0, v: g.cancelled ? 0 : g.vx, spring: SPRING.throw, onUpdate: set, onRest: () => void (s = null) })
    },
  })
  return {
    peek() {
      if (gone || x || s || reduced()) return
      const go = runSpring({ from: 0, to: -56, spring: SPRING.touch, onUpdate: set, rest: 0.05 })
      s = go
      setTimeout(() => {
        if (s !== go) return
        go.stop()
        s = runSpring({ from: x, to: 0, spring: SPRING.throw, onUpdate: set, rest: 0.05, onRest: () => void (s = null) })
      }, 420)
    },
    out,
    dispose() {
      off()
      s?.stop()
    },
  }
}

/** The rows' tops before a change, by key. */
export const tops = (list: HTMLElement | null) =>
  new Map([...(list?.querySelectorAll<HTMLElement>(':scope > [data-key]') ?? [])].map((li) => [li.dataset.key!, li.getBoundingClientRect().top]))

/** After the change: every row that moved rises (or sinks) from where it was on «посадка». */
export function flip(list: HTMLElement | null, before: Map<string, number>) {
  if (!list || reduced()) return
  for (const li of list.querySelectorAll<HTMLElement>(':scope > [data-key]')) {
    const was = before.get(li.dataset.key!)
    if (was === undefined) continue
    const dy = was - li.getBoundingClientRect().top
    if (Math.abs(dy) < 1) continue
    runSpring({ from: dy, to: 0, spring: SPRING.settle, rest: 0.05, onUpdate: (y) => void (li.style.transform = y ? `translateY(${y.toFixed(2)}px)` : '') })
  }
}

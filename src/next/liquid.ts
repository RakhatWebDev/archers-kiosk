// The canvas behind everything: it paints the look's ground (grounds.ts), takes it from one drink's colours to the next
// and keeps it where the cup is.
import { rgb, type Four } from './palette'
import { program } from './gl'
import { GROUNDS } from './grounds'
import type { LookId } from './looks'
import { serverNow } from '../data'

const POUR_MS = 1050
const DPR = 1.5
/** Where the cup, the floor under it and the name are, in widths of the canvas from its bottom left corner. */
export type Place = { x: number; y: number; r: number; floor: number; name: number }
export type Liquid = { pour: (four: Four, how?: { fizz?: boolean; mix?: boolean; dir?: number }) => void; place: (at: Place) => void; ripple: (cx: number, cy: number) => void; run: (on: boolean) => void; dispose: () => void }

/** mix: the same drink takes milk or syrup, so its colours swirl into place instead of being poured anew.
 *  still: Reduce Motion. The colours then change at once and nothing moves: a frame is drawn only on a change. */
export function liquid(cv: HTMLCanvasElement, look: LookId, four: Four, still: boolean): Liquid {
  // it snows at the shopfront from November to March, as in the street
  const snow = look === 'vecher' && [10, 11, 0, 1, 2].includes(new Date(serverNow()).getMonth())
  const ground = GROUNDS[look], g = ground ? program(cv, ground, false) : null, alive = look === 'sloi' || snow // the drink in the glass and the snow never stand still
  cv.style.backgroundColor = four[0]
  if (!g) return { pour: (k) => void (cv.style.backgroundColor = k[0]), place: () => {}, ripple: () => {}, run: () => {}, dispose: () => {} }
  const unit = (k: Four) => k.flatMap(rgb).map((v) => v / 255)
  let a = unit(four), b = a
  let at: Place = { x: 0.5, y: 0.7, r: 0.3, floor: 0.4, name: 9 }, want = at, placed = false
  let p = 1, t0 = 0, seed = 1, mix = 0, dir = 1, fizz = 0, fizzTo = 0, on = true, raf = 0, last = 0, clock = 0
  let rip = { x: 0, y: 0, at: -9 }
  const draw = () => {
    const { gl, u } = g
    gl.uniform2f(u('uR'), cv.width, cv.height)
    gl.uniform1f(u('uT'), clock)
    gl.uniform1f(u('uP'), p)
    gl.uniform1f(u('uSeed'), seed)
    gl.uniform3f(u('uCup'), at.x, at.y, at.r)
    gl.uniform2f(u('uLay'), at.floor, at.name)
    gl.uniform1f(u('uMix'), mix)
    gl.uniform1f(u('uFizz'), fizz)
    gl.uniform1f(u('uDir'), dir)
    gl.uniform1f(u('uSnow'), snow ? 1 : 0)
    gl.uniform1f(u('uW'), cv.clientWidth)
    gl.uniform3fv(u('uA'), a)
    gl.uniform3fv(u('uB'), b)
    gl.uniform3f(u('uRip'), rip.x, rip.y, clock - rip.at)
    g.draw()
  }
  const size = () => {
    const k = Math.min(devicePixelRatio || 1, DPR)
    cv.width = Math.max(1, Math.round(cv.clientWidth * k))
    cv.height = Math.max(1, Math.round(cv.clientHeight * k))
    g.gl.viewport(0, 0, cv.width, cv.height)
    draw()
  }
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    if (alive && p >= 1 && now - last < 30) return // the slow drift is content with 30 frames a second
    clock += Math.min(0.05, (now - last) / 1000)
    last = now
    // the rest lie still: a frame is drawn only while the colours change, a ripple runs or the cup moves
    if (!alive && p >= 1 && clock - rip.at > 1.3 && (Object.keys(at) as (keyof Place)[]).every((k) => Math.abs(want[k] - at[k]) < 1e-4)) return
    if (p < 1) {
      const k = Math.min(1, (now - t0) / POUR_MS)
      p = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      if (k >= 1) { p = 1; a = b }
    }
    fizz += (fizzTo - fizz) * 0.06
    const near = (k: keyof Place) => at[k] + (want[k] - at[k]) * 0.2
    at = { x: near('x'), y: near('y'), r: near('r'), floor: near('floor'), name: near('name') }
    draw()
  }
  const run = (v: boolean) => {
    on = v
    if (!v) { rip.at = -9; draw() } // no ring frozen half way
    cancelAnimationFrame(raf)
    if (on && !still && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick) }
  }
  const vis = () => run(on)
  document.addEventListener('visibilitychange', vis)
  const ro = new ResizeObserver(size)
  ro.observe(cv)
  size()
  run(true)
  return {
    pour(k, how) {
      const next = unit(k)
      fizzTo = how?.fizz ? 1 : 0
      if (next.join() === b.join()) return
      if (p > 0.5) a = b // a tap in the middle of a pour: what already covers most of the stage is the ground now
      b = next
      if (still || !on) { a = b; p = 1; return draw() }
      p = 0
      mix = how?.mix ? 1 : 0
      dir = how?.dir ?? 1
      t0 = performance.now()
      seed = (seed * 7.13 + 1.7) % 50
    },
    place(to) {
      want = to
      if (!placed || still || !on) { at = to; placed = true; draw() }
    },
    ripple(cx, cy) {
      const r = cv.getBoundingClientRect()
      rip = { x: (cx - r.left) / r.width, y: (r.bottom - cy) / r.width, at: clock }
    },
    run,
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', vis)
      g.dispose()
    },
  }
}

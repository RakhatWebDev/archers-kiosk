// Motion core (from prototype/motion/core/motion.js, without the stage): the easing tokens, the three named springs,
// a spring runner, an interruptible tween. Client px everywhere; reduced() is read when a motion starts.
import { reduced } from './loop'

export { reduced }

/** Easing tokens. `linear` only for loops. No ease-in on UI. */
export const ease = {
  out: 'cubic-bezier(.23,1,.32,1)', // appears, answers a touch
  inOut: 'cubic-bezier(.77,0,.175,1)', // travels across the screen
  drawer: 'cubic-bezier(.32,.72,0,1)', // sheets
  linear: 'linear',
}

export type Spring = { k: number; c: number }

/** Apple's damping/response → stiffness k and damping c for a unit mass. */
export const springOf = (damping: number, response: number): Spring => ({
  k: ((2 * Math.PI) / response) ** 2,
  c: (4 * Math.PI * damping) / response,
})

/** The named springs. */
export const SPRING = {
  touch: springOf(1, 0.25), // «касание» k≈632 c≈50: snap-backs
  settle: springOf(0.8, 0.4), // «посадка» k≈247 c≈25: settles, size changes
  throw: springOf(0.75, 0.35), // «бросок» k≈322 c≈27: after a drag, seeded with the release velocity
}

/** One semi-implicit Euler step of a damped spring (as arrow.ts). s = { x, v }. */
export function step(s: { x: number; v: number }, target: number, k: number, c: number, h: number) {
  s.v += (-k * (s.x - target) - c * s.v) * h
  s.x += s.v * h
}

export const H = 1 / 240 // fixed step

export type SpringRun = { to(target: number, v?: number): SpringRun; stop(): void; readonly value: number; readonly velocity: number }

/**
 * Runs a spring in rAF from `from` (velocity v, units/s) to `to`, calling onUpdate(x) each frame; .to() retargets keeping
 * its value and speed. Reduced motion jumps. At rest it holds no rAF.
 */
export function runSpring(o: { from?: number; to?: number; v?: number; spring?: Spring; onUpdate?: (x: number) => void; onRest?: (x: number) => void; rest?: number }): SpringRun {
  const { spring: sp = SPRING.settle, onUpdate, onRest, rest = 0.0005 } = o
  const s = { x: o.from ?? 0, v: o.v ?? 0 }
  let target = o.to ?? 1
  let raf = 0
  let last = 0
  let acc = 0
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }
  function frame(now: number) {
    acc += Math.min(0.05, Math.max(0, now - last) / 1000)
    last = now
    while (acc >= H) {
      step(s, target, sp.k, sp.c, H)
      acc -= H
    }
    const done = Math.abs(s.x - target) < rest && Math.abs(s.v) < rest * 20
    if (done) {
      s.x = target
      s.v = 0
    }
    raf = 0
    onUpdate?.(s.x)
    if (done) onRest?.(s.x)
    else if (!raf) raf = requestAnimationFrame(frame)
  }
  const api: SpringRun = {
    get value() { return s.x },
    get velocity() { return s.v },
    to(t, nv) {
      target = t
      if (nv !== undefined) s.v = nv
      if (reduced()) {
        s.x = target
        s.v = 0
        stop()
        onUpdate?.(s.x)
        onRest?.(s.x)
        return api
      }
      if (!raf) {
        if (s.x === target && s.v === 0) return api // already there: no frame at all
        last = performance.now()
        acc = 0
        raf = requestAnimationFrame(frame)
      }
      return api
    },
    stop,
  }
  return api.to(target)
}

/** True for el's own WAAPI animations (not CSS transitions or animations). */
const own = (a: Animation) =>
  !(typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) && !(typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation)

/** Stops el's running WAAPI animations where they are: the presented value goes to the inline style. */
export function freeze(el: HTMLElement) {
  for (const a of el.getAnimations()) {
    if (!own(a)) continue
    try {
      a.commitStyles()
    } catch {
      // not rendered: nothing to keep
    }
    a.cancel()
  }
}

type Props = Partial<Record<'transform' | 'opacity' | 'clipPath' | 'translate' | 'scale', string>>

/**
 * Animates el from where it is now (mid-flight included) to `to`; a second call retargets from the presented value.
 * The end values are written to the inline style at once. Reduced: jumps, except an opacity-only tween.
 */
export function tween(el: HTMLElement, to: Props, { duration = 300, easing = ease.out, delay = 0 } = {}) {
  freeze(el)
  const cs = getComputedStyle(el)
  const from: Record<string, string> = {}
  for (const p of Object.keys(to) as (keyof Props)[]) from[p] = el.style[p] || cs[p]
  Object.assign(el.style, to)
  const keys = Object.keys(to)
  if (reduced() && !(keys.length === 1 && keys[0] === 'opacity')) return null
  return el.animate([from, to as Record<string, string>], { duration, easing, delay, fill: 'backwards' })
}

/** A plain one-off that does not hold its end state; for flourishes over a resting layout. */
export const play = (el: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes, opts: KeyframeAnimationOptions) =>
  el.animate(keyframes, { easing: ease.out, ...opts })

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

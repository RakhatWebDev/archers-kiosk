// m5 «Добавки в чашку» (from prototype/motion/moments/m5.js), client px.
//   fill: every option has a cream layer (React renders span.m5-fill) clipped to a circle: a pick opens it from the touch
//     point (260 ms), the options this tap unpicks close theirs flowing toward the new pick. Reduced: a 200 ms crossfade.
//     A pick made without a tap (Enter, VoiceOver) is drawn by settleFills, from the option's centre.
//   pour: a picked syrup or milk sends a 16 px drop in its colour on an arc into the cup's surface, then a ripple (520 ms).
//   carry: an option dragged onto the cup (a ghost at 1:1 with a lagging tilt) pours in; elsewhere it springs home
//     on «касание». The hosts (fx layer, the cup's surface layer) are React-empty divs.
import { clamp, ease, freeze, play, reduced, runSpring, SPRING, tween } from './motion'
import { drag } from './drag'

const FALL = 'cubic-bezier(.55,.055,.675,.19)' // the drop falling into the cup: gravity, not UI
const radius = (w: number, h: number, x: number, y: number) => Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 2
const mk = (tag: string, cls: string, parent?: Element) => {
  const e = document.createElement(tag)
  e.className = cls
  parent?.append(e)
  return e
}
type Pt = { x: number; y: number }

function fillOf(opt: HTMLElement) {
  const f = opt.querySelector<HTMLElement>(':scope > .m5-fill')
  if (!f) return null
  if (!f.dataset.on) {
    const on = opt.getAttribute('aria-pressed') === 'true'
    const w = opt.offsetWidth, h = opt.offsetHeight
    f.dataset.on = opt.dataset.on = on ? '1' : '0'
    f.style.clipPath = `circle(${on ? radius(w, h, w / 2, h / 2) : 0}px at ${w / 2}px ${h / 2}px)`
  }
  return f
}
function setFill(opt: HTMLElement, on: boolean, pt: Pt) {
  const f = fillOf(opt)
  if (!f || (f.dataset.on === '1') === on) return
  // the option's data-on sets its label colour (index.css): the text turns with the fill at the touch, not at the
  // commit (aria-pressed, on lift or 180 ms later), so a label never sits on its own colour meanwhile
  f.dataset.on = opt.dataset.on = on ? '1' : '0'
  const w = opt.offsetWidth, h = opt.offsetHeight
  if (reduced()) {
    freeze(f)
    f.style.clipPath = `circle(${radius(w, h, w / 2, h / 2)}px at ${w / 2}px ${h / 2}px)`
    f.style.opacity = on ? '0' : '1'
    tween(f, { opacity: on ? '1' : '0' }, { duration: 200 })
    return
  }
  if (getComputedStyle(f).opacity !== '1') {
    // left faded by a reduced pass: start from an empty circle
    freeze(f)
    f.style.opacity = '1'
    f.style.clipPath = `circle(0px at ${pt.x}px ${pt.y}px)`
  }
  tween(f, { clipPath: `circle(${on ? radius(w, h, pt.x, pt.y) : 0}px at ${pt.x.toFixed(1)}px ${pt.y.toFixed(1)}px)` }, { duration: 260, easing: ease.out })
}

/** A client point → the option's own px (the panel may still be finishing its entrance scale). */
export function local(opt: HTMLElement, x: number, y: number): Pt {
  const r = opt.getBoundingClientRect()
  if (!r.width) return { x: opt.offsetWidth / 2, y: opt.offsetHeight / 2 }
  return { x: clamp(((x - r.left) * opt.offsetWidth) / r.width, 0, opt.offsetWidth), y: clamp(((y - r.top) * opt.offsetHeight) / r.height, 0, opt.offsetHeight) }
}
export const centre = (opt: HTMLElement): Pt => ({ x: opt.offsetWidth / 2, y: opt.offsetHeight / 2 })

/** Every option in `panel` to isOn(id); `src` fills from pt, the others drain toward it. */
export function syncFills(panel: HTMLElement, src: HTMLElement, pt: Pt, isOn: (id: string) => boolean) {
  const sx = src.offsetLeft + pt.x, sy = src.offsetTop + pt.y
  for (const o of panel.querySelectorAll<HTMLElement>('.opt[data-mod]')) {
    const p = o === src ? pt : { x: clamp(sx - o.offsetLeft, 0, o.offsetWidth), y: clamp(sy - o.offsetTop, 0, o.offsetHeight) }
    setFill(o, isOn(o.dataset.mod!), p)
  }
}

/** A fill drawn ('1' on, '0' off) out of step with its option's aria-pressed. Never drawn (undefined): the CSS shows it. */
export const lags = (on: string | undefined, pressed: string | null) => on !== undefined && (on === '1') !== (pressed === 'true')

/** Every fill in `panel` that lags its option's aria-pressed (a pick made without a tap) follows it, from the centre:
 *  the inline clip from an earlier tap would otherwise beat the CSS and hide the label on its new colour. */
export function settleFills(panel: HTMLElement) {
  for (const o of panel.querySelectorAll<HTMLElement>('.opt[data-mod]')) {
    const f = o.querySelector<HTMLElement>(':scope > .m5-fill')
    const pressed = o.getAttribute('aria-pressed')
    if (f && lags(f.dataset.on, pressed)) setFill(o, pressed === 'true', centre(o))
  }
}

export type Surface = () => { x: number; y: number; local: Pt; wLocal: number } // the drink's surface now (client px, cup-local px, the cup's width there)

/** Two rings and a bloom of the colour on the drink's surface, 400 ms, in the cup's surface layer. */
export function ripple(host: HTMLElement, color: string, s: ReturnType<Surface>) {
  const box = mk('div', 'm5-ripple', host)
  box.style.left = `${s.local.x}px`
  box.style.top = `${s.local.y}px`
  const w = s.wLocal * 0.55
  const part = (cls: string, k: number) => {
    const e = mk('i', cls, box)
    Object.assign(e.style, { width: `${w * k}px`, height: `${w * 0.3 * k}px`, left: `${(-w * k) / 2}px`, top: `${(-w * 0.3 * k) / 2}px` })
    return e
  }
  const bloom = part('m5-bloom', 0.7)
  bloom.style.background = `radial-gradient(closest-side, color-mix(in oklab, ${color} 40%, #650103) 45%, transparent)`
  const rings = [part('m5-ring', 1), part('m5-ring', 1)]
  play(bloom, { transform: ['scale(.2)', 'scale(1)'] }, { duration: 400 })
  play(bloom, { opacity: [0.7, 0.5, 0], offset: [0, 0.5, 1] }, { duration: 400, easing: 'linear' })
  rings.forEach((r, k) => {
    play(r, { transform: ['scale(.15)', 'scale(1)'] }, { duration: 400, delay: k * 90, fill: 'backwards' })
    play(r, { opacity: [1, 0.85, 0], offset: [0, 0.55, 1] }, { duration: 400, delay: k * 90, easing: 'linear', fill: 'backwards' })
  })
  setTimeout(() => box.remove(), 560)
}

/** A drop of `color` from client (x, y) into the cup on an arc; lands as a ripple. */
export function pour(fx: HTMLElement, surfaceHost: HTMLElement, surface: Surface, color: string, x: number, y: number) {
  const s = surface()
  const ox = mk('div', 'm5-drop-x', fx)
  ox.style.left = `${x}px`
  ox.style.top = `${y}px`
  const d = mk('div', 'm5-drop', ox)
  d.style.background = color
  const dx = s.x - x, dy = s.y - y
  const peak = Math.min(0, dy) - 70 // the arc tops out 70 px above the higher end
  const up = Math.sqrt(-peak), down = Math.sqrt(Math.max(0, dy - peak))
  const o = up / (up + down || 1)
  const a1 = ox.animate({ transform: ['translateX(0)', `translateX(${dx.toFixed(1)}px)`] }, { duration: 520, easing: ease.inOut, fill: 'forwards' })
  const a2 = d.animate([
    { transform: 'translateY(0) scale(.3)', easing: ease.out },
    { transform: `translateY(${peak.toFixed(1)}px) scale(1)`, offset: o, easing: FALL },
    { transform: `translateY(${dy.toFixed(1)}px) scale(.8, 1.3)` },
  ], { duration: 520, fill: 'forwards' })
  a2.finished.then(() => { ox.remove(); if (surfaceHost.isConnected) ripple(surfaceHost, color, surface()) }, () => ox.remove())
  return { cancel() { a1.cancel(); a2.cancel(); ox.remove() } }
}

/** Carrying an option onto the cup. `drop()` runs when it lands in the cup; `start()` when the carry begins. */
export function carry(opt: HTMLElement, o: { fx: HTMLElement; surfaceHost: HTMLElement; surface: Surface; zone: () => DOMRect; color: string; start: () => void; drop: () => void }) {
  let ghost: HTMLElement | null = null, target: HTMLElement | null = null
  let base: DOMRect, dx = 0, dy = 0, rot = 0, aim = 0, sc = 1, over = false, raf = 0
  const apply = () => { if (ghost) ghost.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})` }
  // the tilt lags the finger and comes back upright when it stops
  const tick = () => {
    aim *= 0.86
    rot += (aim - rot) * 0.22
    sc += ((over ? 0.86 : 1.06) - sc) * 0.25
    apply()
    raf = requestAnimationFrame(tick)
  }
  const inZone = (x: number, y: number) => {
    const z = o.zone()
    return x > z.left && x < z.right && y > z.top + 70 && y < z.bottom - 6
  }
  const showTarget = (on: boolean) => target && tween(target, { opacity: on ? '1' : '0' }, { duration: 150 })
  return drag(opt, {
    ignore: '',
    start() {
      if (reduced()) return false
      o.start()
      base = opt.getBoundingClientRect()
      ghost = mk('div', 'm5-ghost', o.fx)
      ghost.dataset.theme = 'c'
      Object.assign(ghost.style, { left: `${base.left}px`, top: `${base.top}px`, width: `${base.width}px`, height: `${base.height}px` })
      const c = opt.cloneNode(true) as HTMLElement
      c.removeAttribute('data-mod')
      ghost.append(c)
      dx = dy = rot = aim = 0
      sc = 1
      over = false
      apply()
      tween(opt, { opacity: '0.35' }, { duration: 120 })
      const s = o.surface()
      target = mk('div', 'm5-target', o.surfaceHost)
      const w = s.wLocal * 0.5, h = w * 0.3
      Object.assign(target.style, { left: `${s.local.x - w / 2}px`, top: `${s.local.y - h / 2}px`, width: `${w}px`, height: `${h}px`, opacity: '0' })
      raf = requestAnimationFrame(tick)
    },
    move(g) {
      if (!ghost) return
      dx = g.dx
      dy = g.dy
      aim = clamp(g.vx * 0.02, -12, 12)
      const now = inZone(g.x, g.y)
      if (now !== over) {
        over = now
        showTarget(over)
      }
    },
    end(g) {
      if (!ghost) return
      cancelAnimationFrame(raf)
      const gh = ghost, tg = target
      ghost = target = null
      tween(opt, { opacity: '1' }, { duration: 180 })
      if (over && !g.cancelled && o.surfaceHost.isConnected) {
        // pours in: the ghost shrinks into the surface, then the drink takes it
        const s = o.surface()
        const tx = s.x - (base.left + base.width / 2), ty = s.y - (base.top + base.height / 2)
        gh.animate([{ transform: gh.style.transform, opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) rotate(0deg) scale(.1)`, opacity: 0.2 }], { duration: 300, easing: ease.inOut, fill: 'forwards' })
          .finished.then(() => {
            gh.remove()
            tg?.remove()
            if (!o.surfaceHost.isConnected) return
            ripple(o.surfaceHost, o.color, o.surface())
            o.drop()
          }, () => gh.remove())
        return
      }
      // anywhere else: home on «касание»
      showTarget(false)
      setTimeout(() => tg?.remove(), 200)
      const x0 = dx, y0 = dy, r0 = rot, s0 = sc
      runSpring({
        from: 1, to: 0, spring: SPRING.touch,
        onUpdate: (k) => void (gh.style.transform = `translate(${x0 * k}px, ${y0 * k}px) rotate(${r0 * k}deg) scale(${1 + (s0 - 1) * k})`),
        onRest: () => gh.remove(),
      })
    },
  })
}

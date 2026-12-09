// m3 «Карточка → напиток» (from prototype/motion/moments/m3.js), client px. Replaces the View Transition morph.
// pointerdown lifts the card photo (−6 px, ×1.05, critically damped, response .12); a slide-off drops it on «касание».
// Open: one flyer layer carries the photo from the card into the sheet (460 ms drawer); the drink's colour field (TINT
// mixed with wine) pours out of the card as a circle (600 ms inOut + 60 ms); visible neighbours step back; the sheet's
// parts rise. «Меню» plays it backwards into the card (420 ms), then a «посадка» settle from 1.03. Reduced: crossfades.
// React renders two empty hosts: `flyHost` inside the sheet's photo area, `fieldHost` (fixed, under the sheet).
import { ease, freeze, play, reduced, runSpring, springOf, SPRING, type Spring, type SpringRun } from './motion'

const LIFT_Y = -6, LIFT_S = 0.05
const PRESS = springOf(1, 0.12)
const OPEN_MS = 460, FIELD_MS = 600, FIELD_DELAY = 60, CLOSE_MS = 420
const ASPECT = 0.8 // every drink photo is 4:5

type R = { x: number; y: number; w: number; h: number }
const rect = (el: Element): R => {
  const b = el.getBoundingClientRect()
  return { x: b.left, y: b.top, w: b.width, h: b.height }
}

// ---- the lift ----
const lifts = new WeakMap<HTMLElement, SpringRun>()
export function lift(photo: HTMLElement, to: 0 | 1, spring: Spring = to ? PRESS : SPRING.touch) {
  if (reduced()) return
  const prev = lifts.get(photo)
  if (!prev && !to) return
  prev?.stop()
  const s = runSpring({
    from: prev?.value ?? 0, v: prev?.velocity ?? 0, to, spring,
    onUpdate: (p) => void (photo.style.transform = p ? `translateY(${LIFT_Y * p}px) scale(${1 + LIFT_S * p})` : ''),
    onRest: (p) => void (p === 0 && lifts.get(photo) === s && lifts.delete(photo)),
  })
  lifts.set(photo, s)
}
export function rest(photo: HTMLElement) {
  lifts.get(photo)?.stop()
  lifts.delete(photo)
  photo.style.transform = ''
}

// ---- geometry (pure) ----
/** The whole photo (not its crop) as object-fit: cover lays it into box b. */
export function coverBox(b: R, aspect = ASPECT): R {
  const w = Math.max(b.w, b.h * aspect), h = w / aspect
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h }
}
const inset = (t: number, r: number, b: number, l: number, rad: number) => `inset(${t}px ${r}px ${b}px ${l}px round ${rad}px)`
/** Transform + clip that make the flyer (laid out at I) look like the card photo C (radius 24). */
export function atCard(I: R, C: R) {
  const s = C.w / I.w
  return { transform: `translate(${C.x - I.x}px, ${C.y - I.y}px) scale(${s})`, clipPath: inset(0, 0, 0, 0, 24 / s) }
}
/** …and like the sheet's photo: the image cut to the photo frame P. */
export const atSheet = (I: R, P: R) => ({ transform: 'none', clipPath: inset(P.y - I.y, I.x + I.w - P.x - P.w, I.y + I.h - P.y - P.h, P.x - I.x, 0) })
const far = (x: number, y: number) => Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 4

type Parts = { sheet: HTMLElement; photo: HTMLElement; cup: HTMLElement; flyHost: HTMLElement; fieldHost: HTMLElement }

function flyer(p: Parts, I: R) {
  const H = rect(p.flyHost)
  const src = p.cup.querySelector('img')
  p.flyHost.innerHTML = '<div class="m3-fly"><img alt="" draggable="false"></div>'
  const el = p.flyHost.firstElementChild as HTMLElement
  Object.assign(el.style, { left: `${I.x - H.x}px`, top: `${I.y - H.y}px`, width: `${I.w}px`, height: `${I.h}px` })
  const img = el.firstElementChild as HTMLImageElement
  if (src) {
    img.src = src.currentSrc || src.src
    img.style.cssText = src.getAttribute('style') ?? ''
  }
  return el
}
function field(host: HTMLElement, tint: string, cx: number, cy: number) {
  host.innerHTML = '<div class="m3-field"><div class="m3-tint"></div></div>'
  const el = host.firstElementChild as HTMLElement
  el.style.setProperty('--tint', tint)
  el.style.setProperty('--fx', `${cx}px`)
  el.style.setProperty('--fy', `${cy}px`)
  return el
}
const STEP_BACK = { transform: 'scale(.94)', opacity: 0.4 }
function neighbours(card: Element) {
  const grid = card.parentElement
  // a grid card's or a ribbon card's own row
  return grid ? [...grid.querySelectorAll<HTMLElement>(':scope > :is(.card, .rib-card)')].filter((c) => c !== card) : []
}
const onScreen = (els: HTMLElement[]) => els.filter((n) => { const r = n.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 })
const dropM3 = (els: HTMLElement[]) => els.forEach((n) => n.getAnimations().forEach((a) => a.id === 'm3' && a.cancel()))
function rising(sheet: HTMLElement): [Element, number, number, number][] {
  const q = (s: string) => sheet.querySelector(s)
  const ctl = [...(q('.sheet-ctl')?.children ?? [])]
  const list: [Element | null, number, number, number][] = [
    [q('.drink-shade'), 120, 0, 340], [q('.btn-back'), 200, -8, 320], [q('.sheet-head'), 200, 16, 380],
    ...ctl.map((el, i): [Element, number, number, number] => [el, 120 + Math.min(i, 3) * 20, 24, 320]),
  ]
  return list.filter((x): x is [Element, number, number, number] => !!x[0])
}

type Morph = { p: Parts; card: HTMLElement; target: HTMLElement; fly: HTMLElement | null; field: HTMLElement | null; anims: Animation[]; done: boolean; closing: boolean }
let cur: Morph | null = null

/** Ends whatever is in flight at once: the photo back, the field gone, the neighbours up. Safe to call any time. */
export function settle() {
  const c = cur
  cur = null
  if (!c || c.done) return
  c.done = true
  c.anims.forEach((a) => a.cancel())
  c.p.flyHost.textContent = ''
  c.p.fieldHost.textContent = ''
  c.target.style.opacity = ''
  rest(c.target)
  dropM3(neighbours(c.card))
  c.p.sheet.style.background = ''
  c.p.photo.style.opacity = ''
}

/** The card's photo (C: where the guest saw it, lifted) became the sheet just mounted. */
export function openMorph(p: Parts, card: HTMLElement, target: HTMLElement, C: R, tint: string) {
  settle()
  if (reduced()) {
    rest(target)
    play(p.sheet, [{ opacity: 0 }, { opacity: 1 }], { duration: 240 })
    return
  }
  const P = rect(p.photo)
  const I = coverBox(rect(p.cup))
  const cx = C.x + C.w / 2, cy = C.y + C.h / 2
  const c: Morph = (cur = { p, card, target, fly: null, field: null, anims: [], done: false, closing: false })
  const fly = (c.fly = flyer(p, I))
  p.photo.style.opacity = '0'
  target.style.opacity = '0'
  const a = fly.animate([atCard(I, C), atSheet(I, P)], { duration: OPEN_MS, easing: ease.drawer, fill: 'both' })
  p.sheet.style.background = 'transparent'
  const fld = (c.field = field(p.fieldHost, tint, cx, cy))
  const f = fld.animate([{ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${far(cx, cy)}px at ${cx}px ${cy}px)` }], { duration: FIELD_MS, delay: FIELD_DELAY, easing: ease.inOut, fill: 'both' })
  for (const n of onScreen(neighbours(card))) {
    const s = n.animate([{ transform: 'none', opacity: 1 }, STEP_BACK], { duration: 240, easing: ease.out, fill: 'forwards' })
    s.id = 'm3'
    c.anims.push(s)
  }
  for (const [el, delay, dy, duration] of rising(p.sheet)) {
    c.anims.push(el.animate([{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }], { duration, delay, easing: ease.out, fill: 'backwards' }))
  }
  c.anims.push(a, f)
  a.finished.then(() => {
    if (c.done || c.closing) return
    p.photo.style.opacity = ''
    fly.remove()
    c.fly = null
    target.style.opacity = ''
    rest(target)
  }, () => {})
  f.finished.then(() => {
    if (c.done || c.closing) return
    // the drink's colour sinks into the night of the sheet, then the sheet takes its own ground back
    const t = fld.firstElementChild!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: ease.inOut, fill: 'forwards' })
    c.anims.push(t)
    t.finished.then(() => {
      if (c.done || c.closing) return
      p.sheet.style.background = ''
      p.fieldHost.textContent = ''
      c.field = null
      dropM3(neighbours(card))
      c.done = true
      if (cur === c) cur = null
    }, () => {})
  }, () => {})
}

/** «Меню»: the photo shrinks back into its card and the circle closes into it. Resolves when the sheet may unmount;
 *  then call landed(target). Reduced, or no card to land in: the sheet fades. */
export function closeMorph(p: Parts, card: HTMLElement | null, target: HTMLElement | null, tint: string): Promise<void> {
  const open = cur && cur.p.sheet === p.sheet ? cur : null
  if (reduced() || !target || !card?.isConnected || !target.isConnected) {
    settle()
    return play(p.sheet, [{ opacity: 1 }, { opacity: 0 }], { duration: reduced() ? 200 : 240, fill: 'forwards' }).finished.then(() => {}, () => {})
  }
  if (open) open.closing = true
  else settle()
  rest(target)
  const C = rect(target)
  const P = rect(p.photo)
  const I = coverBox(rect(p.cup))
  const cx = C.x + C.w / 2, cy = C.y + C.h / 2
  const c: Morph = open ?? { p, card, target, fly: null, field: null, anims: [], done: false, closing: true }
  cur = c
  if (c.fly) freeze(c.fly)
  else {
    c.fly = flyer(p, I)
    Object.assign(c.fly.style, atSheet(I, P))
  }
  p.photo.style.opacity = '0'
  target.style.opacity = '0'
  p.sheet.style.background = 'transparent'
  if (c.field) {
    freeze(c.field)
    freeze(c.field.firstElementChild as HTMLElement)
  } else {
    c.field = field(p.fieldHost, tint, cx, cy)
    c.field.style.clipPath = `circle(${far(cx, cy)}px at ${cx}px ${cy}px)`;
    (c.field.firstElementChild as HTMLElement).style.opacity = '0'
  }
  c.field.firstElementChild!.animate({ opacity: 1 }, { duration: 200, easing: ease.out, fill: 'forwards' })
  for (const [el] of rising(p.sheet)) {
    freeze(el as HTMLElement)
    el.animate({ opacity: 0, transform: 'translateY(12px)' }, { duration: 160, easing: ease.out, fill: 'forwards' })
  }
  dropM3(neighbours(card))
  for (const n of onScreen(neighbours(card))) {
    const s = n.animate([STEP_BACK, { transform: 'none', opacity: 1 }], { duration: 360, delay: 80, easing: ease.out, fill: 'backwards' })
    s.id = 'm3'
  }
  const a = c.fly.animate(atCard(I, C), { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' })
  c.field.animate({ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' })
  return a.finished.then(() => {}, () => {}).then(() => {
    if (c.done) return
    c.done = true
    p.flyHost.textContent = ''
    p.fieldHost.textContent = ''
    target.style.opacity = ''
    if (cur === c) cur = null
  })
}

/** After the sheet is gone: the photo settles back into its card («посадка» from 1.03). */
export function landed(target: HTMLElement) {
  if (reduced()) return
  const s = runSpring({ from: 1.03, to: 1, spring: SPRING.settle, onUpdate: (x) => void (target.style.transform = x === 1 ? '' : `scale(${x})`) })
  // a press during the settle stops it and lifts from rest
  lifts.set(target, { stop: s.stop, to: s.to, value: 0, velocity: 0 })
}

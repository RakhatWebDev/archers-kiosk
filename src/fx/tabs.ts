// m2 «Меню: вход и вкладки» (from prototype/motion/moments/m2.js), client px. React renders the tabs, the pill with its
// ghost labels and the two tint layers; these functions only animate them.
//   enterMenu(menu, x, y, under)   the language tap: the menu opens as a circle from the finger over the held splash
//   movePill(pill, tab)            one wine pill, cut to a tab by clip-path inset(); retargets mid-flight
//   tint(warm, cool, cat)          the ground warms or cools with the category (opacity crossfade)
//   leave(cards) / deal(cards)     old cards sink and fade, new ones rise
import type { CatId } from '../data'
import { ease, freeze, play, reduced, tween } from './motion'

export const TONE: Record<CatId, [number, number]> = { coffee: [1, 0], hot: [1, 0], tea: [0.55, 0], lemonade: [0, 0.6], cold: [0, 1], smoothie: [0, 0.6], shake: [0.55, 0] } // [warm, cool]
export const DEAL = 9 // only the first cards animate; the rest are simply there

type Box = { t: number; r: number; b: number; l: number }
/** A tab's box as insets from its row (what clip-path: inset() wants). */
export function box(row: { clientWidth: number; clientHeight: number }, tab: { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number }): Box {
  const l = tab.offsetLeft, t = tab.offsetTop
  return { t, r: row.clientWidth - l - tab.offsetWidth, b: row.clientHeight - t - tab.offsetHeight, l }
}
export const clip = (q: Box) => `inset(${q.t}px ${q.r}px ${q.b}px ${q.l}px round 46px 46px 20px 20px)` // the logo's arch
export function parse(s: string): Box | null {
  const n = (s.match(/-?[\d.]+(?=px)/g) ?? []).map(Number)
  return n.length >= 4 ? { t: n[0], r: n[1], b: n[2], l: n[3] } : null
}
/** The stretch frame at 0.4: the pill reaches the new tab before it lets go of the old one. */
export function mid(from: Box, to: Box): Box {
  return to.l > from.l ? { t: to.t + 3, b: to.b + 3, l: from.l, r: to.r } : { t: to.t + 3, b: to.b + 3, l: to.l, r: from.r }
}

/** Puts the pill on `tab` at once (mount, resize). */
export function placePill(pill: HTMLElement, tab: HTMLElement) {
  for (const a of pill.getAnimations()) a.cancel()
  pill.style.clipPath = clip(box(pill, tab))
}

export function movePill(pill: HTMLElement, tab: HTMLElement) {
  const to = box(pill, tab)
  if (reduced()) {
    for (const a of pill.getAnimations()) a.cancel()
    pill.style.clipPath = clip(to)
    play(pill, [{ opacity: 0 }, { opacity: 1 }], { duration: 150 })
    return
  }
  freeze(pill) // a tap mid-flight: go on from where the pill is now
  const from = parse(pill.style.clipPath) ?? to
  pill.style.clipPath = clip(to)
  if (Math.abs(from.t - to.t) > 2) {
    pill.animate([{ clipPath: clip(from) }, { clipPath: clip(to) }], { duration: 300, easing: ease.out })
    return
  }
  pill.animate([
    { clipPath: clip(from), easing: ease.out },
    { clipPath: clip(mid(from, to)), offset: 0.4, easing: ease.out },
    { clipPath: clip(to) },
  ], { duration: 300 })
}

export function tint(warm: HTMLElement | null, cool: HTMLElement | null, cat: CatId) {
  const [w, c] = TONE[cat] ?? [0, 0]
  if (warm) tween(warm, { opacity: String(w) }, { duration: 400, easing: ease.inOut })
  if (cool) tween(cool, { opacity: String(c) }, { duration: 400, easing: ease.inOut })
}

/** The cards a guest can see now in the scrolling `wrap`, at most n. */
export function visible(wrap: Element | null, n = DEAL + 3) {
  if (!wrap) return []
  const w = wrap.getBoundingClientRect()
  return [...wrap.querySelectorAll<HTMLElement>('.card')].filter((c) => {
    const r = c.getBoundingClientRect()
    return r.bottom > w.top && r.top < w.bottom
  }).slice(0, n)
}

export function deal(cards: HTMLElement[], { dy, duration, stagger, delay = 0 }: { dy: number; duration: number; stagger: number; delay?: number }) {
  const rm = reduced()
  cards.slice(0, DEAL).forEach((c, i) => c.animate(
    rm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }],
    { duration: rm ? 120 : duration, delay: rm ? 0 : delay + i * stagger, easing: ease.out, fill: 'backwards' },
  ))
}

/** The old cards sink 8 px and fade (reduced: fade only); returns how long to wait before the swap. */
export function leave(cards: HTMLElement[]) {
  const rm = reduced()
  cards.forEach((c) => {
    freeze(c)
    c.animate(rm ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' }, { duration: rm ? 120 : 140, easing: ease.out, fill: 'forwards' })
  })
  return cards.length ? (rm ? 120 : 140) : 0
}

/** The language tap: the menu opens as a circle from the finger (620 ms inOut) while the splash under it leans back.
 *  Reduced: a 240 ms crossfade. Resolves when the splash may go. */
export function enterMenu(menu: HTMLElement, x: number, y: number, under: HTMLElement | null): Promise<void> {
  if (reduced()) return play(menu, [{ opacity: 0 }, { opacity: 1 }], { duration: 240 }).finished.then(() => {}, () => {})
  const r = menu.getBoundingClientRect()
  const cx = x - r.left, cy = y - r.top
  const R = Math.hypot(Math.max(cx, r.width - cx), Math.max(cy, r.height - cy)) + 4
  const a = menu.animate([{ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${R}px at ${cx}px ${cy}px)` }], { duration: 620, easing: ease.inOut })
  under?.animate([{ scale: '1', opacity: 1 }, { scale: '1.04', opacity: 0.3 }], { duration: 620, easing: ease.out, fill: 'forwards' })
  return a.finished.then(() => {}, () => {})
}

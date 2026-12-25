// m8 «Выстрел», the guest's ending (port of prototype/motion/moments/m8.js shotLanded/showEnter), client px.
// The bow's close-up is done and the Show has just been rendered over the held details screen:
//   0      the target becomes the emblem: a still copy of the bow's world (each node's drawn transform and opacity, read
//          once — call still() BEFORE the Show renders) goes into the Show's emblem slot and flies from the close-up to
//          its place above the title (170 px), 520 inOut. The paper opens from the bullseye: a paper circle scaled by
//          transform (520 inOut, no clip-path repaint) over the details, which stay mounted under it until it is out.
//   280    the words rise, 70 ms apart (opacity, translateY 18 → 0, 440 out).
//   420    the order card prints (printer.ts).
//   reduced: the emblem and the ending cross-fade (320); the card fades in (150).
//   onPrinted: the card is out (its top line, the number, comes out last), or at once without a printer.
// Nothing moves after that. dispose() (the Show left mid-way) finishes it at once.
import { C, D } from './aim'
import { ease, reduced } from './motion'
import { printReceipt, type PrintJob } from './printer'

export const EMBLEM = 170 // the emblem's size on the Show (px)
const FLY = 520
const PRINT_AT = 420

/** The bow's world as it is drawn now, as a still copy: every node's computed transform and opacity written inline. */
export function still(world: HTMLElement) {
  const from = [world, ...world.querySelectorAll<HTMLElement>('*')]
  const drawn = from.map((n) => { const c = getComputedStyle(n); return [c.transform, c.opacity] })
  const copy = world.cloneNode(true) as HTMLElement
  ;[copy, ...copy.querySelectorAll<HTMLElement | SVGElement>('*')].forEach((n, i) => {
    n.style.transform = drawn[i][0] === 'none' ? '' : drawn[i][0]
    n.style.opacity = drawn[i][1]
  })
  copy.querySelector('canvas')?.remove() // the bow is gone by now; a cloned canvas is blank anyway
  copy.classList.remove('is-live')
  copy.classList.add('m8-emblem')
  copy.style.visibility = ''
  // the design box at its own size, the target's centre on the slot's centre (transform-origin is on the target)
  Object.assign(copy.style, { inset: 'auto', left: `${EMBLEM / 2 - C.x}px`, top: `${EMBLEM / 2 - C.y}px`, width: '820px', height: '1180px' })
  return { copy, matrix: drawn[0][0] }
}

export type RevealParts = {
  screen: HTMLElement // the Show's outer layer (isolate; its background is the paper)
  scroller: HTMLElement // the Show's scrolling column
  slot: HTMLElement // the emblem's place above the title, EMBLEM px square
  prn: HTMLElement | null // the printer
}

/**
 * Plays the reveal. em: still(world) taken before the Show rendered; center/k: the target in client px and the box scale
 * at that moment. onOut: the paper is out (the held details can go).
 */
export function reveal(p: RevealParts, em: ReturnType<typeof still>, o: { center: { x: number; y: number }; k: number; calm?: boolean; onOut: () => void; onPrinted?: () => void }) {
  const calm = o.calm || reduced()
  const anims: Animation[] = []
  let job: PrintJob | null = null
  let out = false
  let paper: HTMLElement | null = null
  const end = () => {
    if (out) return
    out = true
    paper?.remove()
    p.screen.style.background = p.scroller.style.overflow = ''
    o.onOut()
  }
  const END = `scale(${EMBLEM / D})`
  p.slot.replaceChildren(em.copy)
  if (calm) {
    em.copy.style.transform = END
    anims.push(em.copy.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: ease.out, fill: 'backwards' }))
    const a = p.screen.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: ease.out })
    anims.push(a)
    a.finished.then(end, end)
    if (p.prn) job = printReceipt(p.prn, { delay: 0 })
  } else {
    // from where the close-up is on screen to the slot: translate to the target's client point, the box's scale, the camera
    const s = p.slot.getBoundingClientRect()
    const dx = o.center.x - (s.left + s.width / 2), dy = o.center.y - (s.top + s.height / 2)
    const FROM = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${o.k.toFixed(5)})${em.matrix === 'none' ? '' : ` ${em.matrix}`}`
    em.copy.style.transform = END
    anims.push(em.copy.animate([{ transform: FROM }, { transform: END }], { duration: FLY, easing: ease.inOut }))
    // the paper: a circle from the bullseye past the farthest corner, scaled (transform only); the Show is see-through
    // until it is out and does not scroll (the circle would make it scrollable)
    const r = p.screen.getBoundingClientRect()
    const cx = o.center.x - r.left, cy = o.center.y - r.top
    const R = Math.hypot(Math.max(cx, r.width - cx), Math.max(cy, r.height - cy)) + 4
    paper = document.createElement('div')
    paper.className = 'm8-paper'
    Object.assign(paper.style, { left: `${cx - R}px`, top: `${cy - R}px`, width: `${2 * R}px`, height: `${2 * R}px` })
    p.screen.prepend(paper)
    p.screen.style.background = 'transparent'
    p.scroller.style.overflow = 'hidden'
    const a = paper.animate([{ transform: 'scale(.001)' }, { transform: 'scale(1)' }], { duration: FLY, easing: ease.inOut })
    anims.push(a)
    a.finished.then(end, end)
    p.scroller.querySelectorAll<HTMLElement>('.show-top, .show-thanks, .show-sub, .show-pay').forEach((n, i) => anims.push(n.animate(
      [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }],
      { duration: 440, delay: 280 + i * 70, easing: ease.out, fill: 'backwards' },
    )))
    if (p.prn) job = printReceipt(p.prn, { delay: PRINT_AT })
  }
  let gone = false
  if (job) job.finished.then(() => { if (!gone) o.onPrinted?.() })
  else o.onPrinted?.()
  return function dispose() {
    gone = true
    for (const a of anims) a.cancel()
    job?.finish()
    end()
  }
}

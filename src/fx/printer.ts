// The order card «prints» like a thermal receipt printer under «<имя>, заказ принят» (port of prototype/motion/fx/printer.js).
// React renders the whole printer: div.prn > (div.prn-slot, div.prn-feed > .receipt.prn-paper); this module only animates
// it (the prototype wrapped the card itself, which React must own).
//   0-160    the slot opens: scaleX .4 → 1, opacity 0 → 1 (ease.out).
//   160-1160 the paper comes out of the slot in n steps, n = clamp(round(H / 110), 4, 12): each step a short motor push
//            (translateY) then a hold of 30-120 ms, ±15 % jitter, step lengths ±20 %, ±0.8 px sideways shake that ends at 0.
//   reduced  no slot motion, the card fades in 150 ms.
// One read at call time, then two WAAPI animations the compositor runs; layout never moves (the feed has the card's
// final height from the start). job.finish() jumps to the printed card.
import { ease, reduced } from './motion'

const SLOT_MS = 160
export const FEED_MS = 1000

export type PrintJob = { finished: Promise<void>; finish(): void }

export function printReceipt(prn: HTMLElement, { delay = 0 } = {}): PrintJob {
  const slot = prn.querySelector<HTMLElement>('.prn-slot')
  const paper = prn.querySelector<HTMLElement>('.prn-paper')
  if (!slot || !paper) return { finished: Promise.resolve(), finish() {} }
  const H = paper.offsetHeight
  const anims: Animation[] = []
  if (reduced()) {
    anims.push(paper.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay, easing: ease.out, fill: 'backwards' }))
  } else {
    anims.push(slot.animate([{ transform: 'scaleX(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: SLOT_MS, delay, easing: ease.out, fill: 'backwards' }))
    anims.push(paper.animate(feedFrames(H), { duration: FEED_MS, delay: delay + SLOT_MS, fill: 'backwards' }))
  }
  return {
    finished: Promise.all(anims.map((a) => a.finished)).then(() => {}, () => {}),
    finish() {
      for (const a of anims) {
        try {
          a.finish()
        } catch {
          // already gone
        }
      }
    },
  }
}

/** The number of feed steps for a card H px tall: about one per 110 px, 4 to 12. */
export const feedSteps = (H: number) => Math.max(4, Math.min(12, Math.round(H / 110)))

/** Keyframes for the paper: hidden above the slot (−H) → 0 in n push-and-hold steps over one unit of time. */
export function feedFrames(H: number, rnd: () => number = Math.random): Keyframe[] {
  const n = feedSteps(H)
  const r = (a: number) => (rnd() * 2 - 1) * a // ± a
  const len = Array.from({ length: n }, () => 1 + r(0.2))
  const sum = len.reduce((a, b) => a + b, 0)
  const per = FEED_MS / n
  const hold = Array.from({ length: n - 1 }, () => Math.max(30, Math.min(120, per * 0.5)) * (1 + r(0.15)))
  const push = (FEED_MS - hold.reduce((a, b) => a + b, 0)) / n
  const pushEase = 'cubic-bezier(.3,.7,.4,1)' // a quick motor push that stops short
  const f: Keyframe[] = []
  let y = -H - 2, t = 0
  const at = (x: number, yy: number, ms: number, easing: string) => f.push({ transform: `translate(${x.toFixed(2)}px, ${yy.toFixed(2)}px)`, offset: Math.min(1, ms / FEED_MS), easing })
  at(0, y, 0, pushEase)
  for (let i = 0; i < n; i++) {
    y += ((H + 2) * len[i]) / sum
    t += push
    const last = i === n - 1
    const x = last ? 0 : r(0.8)
    at(x, last ? 0 : y, last ? FEED_MS : t, 'linear')
    if (!last) {
      t += hold[i]
      at(x, y, t, pushEase)
    }
  }
  return f
}

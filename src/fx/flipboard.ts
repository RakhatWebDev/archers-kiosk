// The guest's number on the Show flips in like a station board (the split-flap idea of Aceternity's text-flipping-board,
// our own code). Each digit is a card of two halves: from a blank card it flaps through 2–4 digits counting up to its own
// (the left digit 2, the next 3, then 4), FLAP ms a flap: the upper half falls (rotateX to -90°, hinge at its foot),
// then the next card's lower half lands (from 90° to 0, hinge at its head). Digits start STAGGER ms apart and so settle
// left to right; the cards' ground then fades and the real text, there all along under them, is all that is left.
// Total ≤ 700 ms (flipTotal). Reduced: no cards, the number fades in 150 ms.
// The DOM is built once (every card of every flap stacked), then WAAPI runs transform/opacity only: no layout read, no
// timer, no React state per flap. React renders the digits and one empty .flip-card per digit; this module fills the
// cards and empties them again (React never gives them children).
//   const f = flipboard(el); f.play() // when the number is seen; f.dispose() on leaving
// CSS: .flip* in index.css.
import { ease, reduced } from './motion'

export const FLAP = 60 // ms per flap: half falls, half lands
export const STAGGER = 40 // ms between digits' starts
export const FADE = 100 // ms: the cards' ground goes once every digit has settled
export const MAX_MS = 700

/** The digits digit i of `text` shows on its way, ending on its own: 2 + i (at most 4) counting up to it. */
export function flapSequence(text: string): string[][] {
  return [...text].map((ch, i) => {
    const d = Number(ch)
    if (!/^\d$/.test(ch)) return [ch]
    const m = Math.min(4, 2 + i)
    return Array.from({ length: m + 1 }, (_, k) => String((d - m + k + 10) % 10))
  })
}

/** When each digit starts flapping (ms), from a blank card; the stagger shrinks for a long number so all fits MAX_MS. */
export function flapStarts(seq: string[][]): number[] {
  const longest = Math.max(0, ...seq.map((s) => s.length)) * FLAP
  const gap = seq.length > 1 ? Math.min(STAGGER, (MAX_MS - FADE - longest) / (seq.length - 1)) : 0
  return seq.map((_, i) => i * Math.max(0, gap))
}

/** The whole flip, ms: the last digit settles (a flap per shown character, the first one from blank), then the fade. */
export function flipTotal(seq: string[][]): number {
  const starts = flapStarts(seq)
  return Math.max(0, ...seq.map((s, i) => starts[i] + s.length * FLAP)) + FADE
}

export type Flipboard = { play(): void; dispose(): void }

const half = (cls: string, ch: string, z: number) => {
  const h = document.createElement('span')
  h.className = `flip-h ${cls}`
  h.style.zIndex = String(z)
  const g = document.createElement('span')
  g.className = 'flip-g'
  g.textContent = ch === ' ' ? '\u00a0' : ch // the blank card keeps its line
  h.append(g)
  return h
}

/**
 * Builds the blank cards over el's digits (el holds one .flip-d per character, each with its text and an empty
 * .flip-card) and waits for play(). Nothing to do without WAAPI.
 */
export function flipboard(el: HTMLElement | null | undefined): Flipboard {
  const none = { play() {}, dispose() {} }
  if (!el || typeof el.animate !== 'function') return none
  const anims: Animation[] = []
  let dead = false
  if (reduced()) {
    const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: ease.out, fill: 'backwards' })
    a.pause() // held at 0 until the number is seen
    return {
      play() { if (!dead) a.play() },
      dispose() { dead = true; a.cancel() },
    }
  }
  const cells = [...el.querySelectorAll<HTMLElement>('.flip-d')]
  const cards = cells.map((c) => c.querySelector<HTMLElement>('.flip-card'))
  const seq = flapSequence(cells.map((c) => c.dataset.ch ?? '').join(''))
  const starts = flapStarts(seq)
  const total = flipTotal(seq)
  // build: per card, the shown faces [blank, …seq]; upper halves stacked first-on-top, lower halves last-on-top
  const build: (() => void)[] = []
  cards.forEach((card, i) => {
    if (!card) return
    const faces = [' ', ...seq[i]]
    const n = faces.length
    card.classList.add('is-on')
    faces.forEach((ch, j) => {
      const up = half('flip-up', ch, 2 * n - j)
      const lo = half('flip-lo', ch, j + 1)
      if (j > 0) lo.style.transform = 'rotateX(90deg)' // edge-on until its flap: every next face lies hidden
      card.append(lo, up)
      const t = starts[i] + j * FLAP
      build.push(() => {
        if (j < n - 1) {
          anims.push(up.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: FLAP / 2, delay: t, easing: 'cubic-bezier(.5,0,1,1)', fill: 'forwards' }))
          const shade = document.createElement('span')
          shade.className = 'flip-s'
          up.append(shade)
          anims.push(shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FLAP / 2, delay: t, fill: 'forwards' }))
        }
        if (j > 0) {
          const at = t - FLAP / 2 // lands in the second half of the flap that uncovered it
          anims.push(lo.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: FLAP / 2, delay: at, easing: ease.out, fill: 'backwards' }))
        }
      })
    })
  })
  const clear = () => {
    for (const a of anims) a.cancel()
    anims.length = 0
    for (const card of cards) if (card) { card.replaceChildren(); card.classList.remove('is-on') }
  }
  let played = false
  return {
    play() {
      if (dead || played) return
      played = true
      for (const b of build) b() // their fill: backwards holds the next faces edge-on from here
      for (const lo of el.querySelectorAll<HTMLElement>('.flip-lo')) lo.style.transform = ''
      const fade = cards.filter(Boolean).map((c) => c!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE, delay: total - FADE, easing: ease.out, fill: 'forwards' }))
      anims.push(...fade)
      Promise.all(fade.map((a) => a.finished)).then(() => { if (!dead) clear() }, () => {})
    },
    dispose() {
      dead = true
      clear()
    },
  }
}

// textmorph (from prototype/motion/core/textmorph.js): a label's text morphs letter by letter on «посадка».
//   morph(el, text)        → a Promise that resolves when el is plain text again; a second call retargets mid-morph
//   morphAll([[el, t, glide?], …]) many labels at once (a language switch): the reads are batched (3 layouts in all);
//                          glide false: no shared letter glides (see pair)
//   finish(el)             jump to the end now (a screen change, an unmount)
// el holds plain text only (React renders it empty; src/Morph.tsx's useMorph sets the text).
// Letters are keyed by character + occurrence («а0», «а1», …): a key in both texts glides from its old box to its new
// one, a key only in the new text rises and fades in, a key only in the old one fades and shrinks where it stood.
// While it runs el holds one sr-only span with the full new text and an aria-hidden box of letter spans; one runSpring
// drives every letter and el's own width/height. At rest el.textContent = text and its inline style is restored.
// Reduced motion: an instant swap.
import { SPRING, runSpring, reduced, clamp, lerp, type Spring, type SpringRun } from './motion'

type Pt = { x: number; y: number; o: number; s: number }
type Measured = { ch: string; key: string; x: number; y: number; h: number }
type Letter = { ch: string; key: string; h: number; a: Pt; b: Pt; t0: number; t1: number; el?: HTMLSpanElement }
type State = {
  style: string | null
  static: boolean
  done: Promise<void>
  resolve: () => void
  text: string
  letters: Letter[]
  w0: number; h0: number; w1: number; h1: number
  p: number
  anim: SpringRun | null
}

const live = new WeakMap<HTMLElement, State>()
const HIDE = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap'

/** The text's letters keyed by character + occurrence; whitespace has no letter. Pure. */
export function keyed(text: string): { ch: string; key: string; i: number }[] {
  const seen: Record<string, number> = {}
  const out: { ch: string; key: string; i: number }[] = []
  let i = 0
  for (const ch of text) {
    if (!/\s/.test(ch)) {
      seen[ch] = (seen[ch] ?? -1) + 1
      out.push({ ch, key: ch + seen[ch], i })
    }
    i += ch.length
  }
  return out
}

/**
 * Pairs the drawn old letters with the new ones (pure): a key in both glides (the most visible old copy wins), a new
 * key rises in from .35 of its height below, an old key that is still visible fades out 20 % of its height up.
 * glide false: nothing glides, every new letter rises in its own place and every old one fades where it stands (a
 * different phrase: a shared letter crossing the label leaves a hole in the word it lands in, «Пока зать»).
 */
export function pair(from: (Measured & { o: number; s: number })[], to: Measured[], glide = true): Letter[] {
  const pool = new Map<string, Measured & { o: number; s: number }>()
  const gone: (Measured & { o: number; s: number })[] = []
  for (const l of from) {
    if (!glide) gone.push(l)
    else if (!((pool.get(l.key)?.o ?? -1) >= l.o)) pool.set(l.key, l)
  }
  const letters: Letter[] = []
  for (const t of to) {
    const f = pool.get(t.key)
    pool.delete(t.key)
    const b = { x: t.x, y: t.y, o: 1, s: 1 }
    letters.push(f
      ? { ch: t.ch, key: t.key, h: t.h, a: { x: f.x, y: f.y, o: f.o, s: f.s }, b, t0: 0, t1: 0.5 }
      : { ch: t.ch, key: t.key, h: t.h, a: { x: t.x, y: t.y + t.h * 0.35, o: 0, s: 0.6 }, b, t0: 0.15, t1: 0.6 })
  }
  for (const f of [...pool.values(), ...gone]) {
    if (f.o > 0.01) letters.push({ ch: f.ch, key: f.key, h: f.h, a: { x: f.x, y: f.y, o: f.o, s: f.s }, b: { x: f.x, y: f.y - f.h * 0.2, o: 0, s: 0.6 }, t0: 0, t1: 0.45 })
  }
  return letters
}

/** A letter's drawn state at spring progress p: position follows p (overshoot included), opacity/scale its own window. */
export function at(l: Letter, p: number): Pt {
  const q = clamp((p - l.t0) / l.t1, 0, 1)
  return { x: lerp(l.a.x, l.b.x, p), y: lerp(l.a.y, l.b.y, p), o: lerp(l.a.o, l.b.o, q), s: lerp(l.a.s, l.b.s, q) }
}

/** el's letters as boxes in el's own px (padding-box origin, unscaled). */
function measure(el: HTMLElement, text: string) {
  if (el.childNodes.length > 1 || (el.firstChild && el.firstChild.nodeType !== 3) || el.textContent !== text) el.textContent = text
  const node = el.firstChild
  const r = el.getBoundingClientRect()
  const w = el.offsetWidth, h = el.offsetHeight, k = r.width / w || 1
  const ox = r.left + el.clientLeft * k, oy = r.top + el.clientTop * k
  const letters: Measured[] = []
  if (node) {
    const range = document.createRange()
    for (const l of keyed(text)) {
      range.setStart(node, l.i)
      range.setEnd(node, l.i + l.ch.length)
      const b = range.getBoundingClientRect()
      letters.push({ ch: l.ch, key: l.key, x: (b.left - ox) / k, y: (b.top - oy) / k, h: b.height / k })
    }
  }
  return { letters, w, h }
}

function draw(el: HTMLElement, st: State, p: number) {
  st.p = p
  el.style.width = lerp(st.w0, st.w1, p) + 'px'
  el.style.height = lerp(st.h0, st.h1, p) + 'px'
  for (const l of st.letters) {
    const v = at(l, p)
    l.el!.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`
    l.el!.style.opacity = String(v.o)
  }
}

function settle(el: HTMLElement, text?: string) {
  const st = live.get(el)
  st?.anim?.stop()
  live.delete(el)
  el.textContent = text ?? st?.text ?? ''
  if (!st) return
  el.setAttribute('style', st.style ?? '')
  if (st.style == null) el.removeAttribute('style')
  st.resolve()
}

/** Jump a running morph to its end (plain text, styles restored). No-op when el is not morphing. */
export const finish = (el: HTMLElement) => void (live.has(el) && settle(el))
/** True while el holds letter spans. */
export const morphing = (el: HTMLElement) => live.has(el)

/** Morph el's text to `text`. Resolves when el is plain text again. */
export const morph = (el: HTMLElement, text: string, opts?: { spring?: Spring }) => morphAll([[el, text]], opts)[0]

type Job = { el: HTMLElement; text: string; i: number; glide: boolean; st?: State; mid?: boolean; pos?: string; inline?: boolean; from?: (Measured & { o: number; s: number })[]; w0?: number; h0?: number; to?: ReturnType<typeof measure> }

/** Morph several labels together; reads and writes are batched across all of them. One Promise per pair. */
export function morphAll(pairs: [HTMLElement, string, boolean?][], { spring = SPRING.settle }: { spring?: Spring } = {}): Promise<void>[] {
  const out: Promise<void>[] = []
  const jobs: Job[] = []
  const instant: [HTMLElement, string][] = []
  // 1 · reads: who moves
  pairs.forEach(([el, text, glide = true], i) => {
    const st = live.get(el)
    if ((st ? st.text : el.textContent) === text) out[i] = st ? st.done : Promise.resolve()
    else if (reduced() || !el.isConnected || !el.offsetWidth) {
      instant.push([el, text])
      out[i] = Promise.resolve()
    } else if (st) jobs.push({ el, text, i, glide, st, mid: true })
    else {
      const cs = getComputedStyle(el)
      jobs.push({ el, text, i, glide, pos: cs.position, inline: cs.display === 'inline' })
    }
  })
  // 2 · writes: instant swaps; a running morph stops where it is drawn; a fresh label becomes a morph
  for (const [el, text] of instant) settle(el, text)
  for (const j of jobs) {
    if (j.mid) {
      j.st!.anim?.stop()
      continue
    }
    let resolve = () => {}
    const done = new Promise<void>((r) => (resolve = r))
    j.st = { style: j.el.getAttribute('style'), static: j.pos === 'static', done, resolve, text: '', letters: [], w0: 0, h0: 0, w1: 0, h1: 0, p: 0, anim: null }
    if (j.inline) j.el.style.display = 'inline-block' // an inline box takes no width
    live.set(j.el, j.st)
  }
  // 3 · reads: where every letter is drawn now
  for (const j of jobs) {
    const st = j.st!
    if (j.mid) {
      j.from = st.letters.map((l) => ({ ch: l.ch, key: l.key, h: l.h, ...at(l, st.p) }))
      j.w0 = lerp(st.w0, st.w1, st.p)
      j.h0 = lerp(st.h0, st.h1, st.p)
    } else {
      const m = measure(j.el, j.el.textContent ?? '')
      j.from = m.letters.map((l) => ({ ...l, o: 1, s: 1 }))
      j.w0 = m.w
      j.h0 = m.h
    }
  }
  // 4 · writes: the new texts
  for (const j of jobs) {
    if (j.mid) j.el.style.width = j.el.style.height = ''
    j.el.textContent = j.text
  }
  // 5 · reads: where they go
  for (const j of jobs) j.to = measure(j.el, j.text)
  // 6 · writes only from here on
  for (const j of jobs) out[j.i] = start(j, spring)
  return out
}

function start(j: Job, spring: Spring) {
  const { el, text } = j
  const st = j.st!
  const letters = pair(j.from!, j.to!.letters, j.glide)
  const sr = document.createElement('span')
  sr.style.cssText = HIDE
  sr.textContent = text
  const box = document.createElement('span')
  box.setAttribute('aria-hidden', 'true')
  for (const l of letters) {
    l.el = document.createElement('span')
    l.el.textContent = l.ch
    l.el.style.cssText = `position:absolute;left:0;top:0;white-space:pre;line-height:${l.h}px`
    box.append(l.el)
  }
  el.textContent = ''
  el.append(sr, box)
  if (st.static) el.style.position = 'relative'
  el.style.boxSizing = 'border-box'
  Object.assign(st, { text, letters, w0: j.w0!, h0: j.h0!, w1: j.to!.w, h1: j.to!.h })
  draw(el, st, 0)
  st.anim = runSpring({ from: 0, to: 1, spring, rest: 0.001, onUpdate: (p) => draw(el, st, p), onRest: () => settle(el) })
  return st.done
}

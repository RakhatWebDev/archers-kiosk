// m1 «Витрина» (from prototype/motion/moments/m1.js): the splash's attract loop. Fills a React-empty layer.
// Every 7.2 s a chapter: the ground (stacked radial layers) crossfades to the drink's tone, the drink in an arch rises
// and settles, its Russian name rises word by word out of a mask, steam or drops live on it. A ticker of live names runs
// underneath, a trilingual «Коснитесь» ring breathes on the arch's corner; a tap on the arch → onTap(x, y). A finger tilts the arch
// (max 8°) on «посадка» with a gloss, parts the steam and pushes the drops. The drink never changes under a finger.
// Reduced motion: opacity crossfades, a still list, no tilt, the steam frozen (steam/cold start() draw one frame).
// rest(true) (the closed splash at night): that same still frame, held: no chapters, no ticker, no steam loop.
// The ground lives: its radial layers drift very slowly (a CSS transform loop, 2 × 48 s), each with a fine film grain
// painted into it. The drift stops with reduced motion and at rest (the class .is-still removes it).
import { productById, PRODUCTS, UI, type Product } from '../data'
import { anchorOf } from './anchors'
import { steam } from './steam'
import { cold } from './cold'
import { grainUri } from './grain'
import { clamp, ease, play, reduced, runSpring, SPRING, type SpringRun } from './motion'

export const CHAPTER_MS = 7200
const TILT = 8 // degrees at the arch's edge
// ground: the drink's tone, always mixed with wine; 'cool' for the cold drinks
export const CHAPTERS: { pid: string; ground: 'coffee' | 'cool' | 'wine' }[] = [
  { pid: 'latte', ground: 'coffee' },
  { pid: 'iced-latte', ground: 'cool' },
  { pid: 'raf', ground: 'wine' },
  { pid: 'matchalatte', ground: 'coffee' },
]

type Fx = { start(still?: boolean): void; destroy(): void; touch?(x: number | null, y?: number): void; push?(x: number, y: number, vx: number): void }
type Card = HTMLDivElement & { fx?: Fx | null }

/** The chapters the live menu can show now: in the menu and not stop-listed. */
export const liveChapters = () => CHAPTERS.filter((c) => productById[c.pid] && !productById[c.pid].off)

const tickerNames = () => PRODUCTS.filter((p) => !p.off).slice(0, 12).map((p) => p.name.ru)
/** What the splash shows from the menu: the splash rebuilds vitrina when this changes (a stop-list, a re-read). */
export const vitrinaSig = () => liveChapters().map((c) => c.pid + (productById[c.pid].photo ?? '')).join() + '|' + tickerNames().join()

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
// «Коснитесь» in the three languages, taking turns (a CSS opacity cycle; reduced motion shows all three, still)
const ringWords = (['ru', 'kk', 'en'] as const).map((l) => `<span class="m1-ring-w">${esc(UI.tap[l])}</span>`).join('')

/** photo(p, big): the drink's photo URL; big = the arch's large file, else the small one it falls back to. */
export function vitrina(root: HTMLElement, o: { photo: (p: Product, big: boolean) => string; onTap: (x: number, y: number) => void }) {
  const chapters = liveChapters()
  const names = tickerNames()
  const ticker = esc(names.join(' · ') + ' · ')
  root.innerHTML = `<div class="m1-grounds"></div><div class="m1-stage"></div>
    <div class="m1-ring" aria-hidden="true"><span class="m1-ring-pulse"></span><span class="m1-ring-disc">${ringWords}</span></div>
    <div class="m1-copy" aria-hidden="true"></div>
    <div class="m1-ticker" aria-hidden="true"><div class="m1-track"><span>${ticker}</span><span>${ticker}</span></div></div>
    <p class="m1-list" aria-hidden="true">${esc(names.slice(0, 4).join(' · '))}…</p>`
  const grounds = root.querySelector<HTMLElement>('.m1-grounds')!
  const stage = root.querySelector<HTMLElement>('.m1-stage')!
  const ring = root.querySelector<HTMLElement>('.m1-ring')!
  const copyBox = root.querySelector<HTMLElement>('.m1-copy')!
  root.style.setProperty('--m1-grain', grainUri())
  let i = 0
  let timer = 0
  let touching = false
  let hoverUntil = 0
  let dead = false
  let still = false   // rest(): the motion stops on a static frame
  let cur: { card: Card; copy: HTMLElement } | null = null
  if (!chapters.length) ring.hidden = true
  // decode the chapter photos early, so a chapter never enters half-loaded
  for (const c of chapters) new Image().src = o.photo(productById[c.pid], true)

  function schedule(ms = CHAPTER_MS) {
    clearTimeout(timer)
    if (dead || still || chapters.length < 2) return
    timer = window.setTimeout(() => {
      // never change the drink under a finger (a resting mouse holds it 2.5 s)
      if (document.hidden || touching || performance.now() < hoverUntil) return schedule(1500)
      show((i + 1) % chapters.length)
      schedule()
    }, ms)
  }

  function show(n: number, first = false) {
    const rm = reduced()
    const ch = chapters[n]
    const p: Product = productById[ch.pid]
    i = n
    // ground: a new radial layer crossfades in over the old one (colours never animate)
    const g = document.createElement('div')
    g.className = `m1-ground m1-g-${ch.ground}`
    grounds.append(g)
    const olds = [...grounds.children].slice(0, -1)
    if (first) olds.forEach((x) => x.remove())
    else play(g, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: ease.inOut }).finished.then(() => olds.forEach((x) => x.remove()), () => {})

    // the old drink leaves softly, under the new one
    const old = cur
    if (old) {
      old.card.classList.add('is-leaving')
      const a = play(old.card, rm ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0, scale: '1.02' }], { duration: rm ? 900 : 520, easing: rm ? ease.inOut : ease.out, fill: 'forwards' })
      a.finished.then(() => { old.card.fx?.destroy(); old.card.remove() }, () => {})
      const words = [...old.copy.querySelectorAll<HTMLElement>('.m1-w > span, .m1-desc')]
      if (rm) play(old.copy, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: ease.inOut, fill: 'forwards' })
      else words.forEach((w, k) => play(w, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-40%)' }], { duration: 260, delay: k * 30, fill: 'forwards' }))
      setTimeout(() => old.copy.remove(), rm ? 460 : 280 + words.length * 30)
    }

    // the new drink: an arch with the photo, its steam or drops, and a gloss for the tilt
    const card = document.createElement('div') as Card
    card.className = 'm1-card'
    const a = anchorOf(p.id)
    card.innerHTML = `<img src="${esc(o.photo(p, true))}" alt="" draggable="false" style="background-image:url(&quot;${esc(o.photo(p, false))}&quot;)">
      ${a ? `<canvas class="m1-fx${'rim' in a ? ' is-steam' : ''}" aria-hidden="true"></canvas>` : ''}<div class="m1-gloss"></div>`
    const img = card.querySelector('img')!
    img.onerror = () => { img.onerror = null; img.src = o.photo(p, false) }
    stage.append(card)
    card.dataset.pid = p.id
    mountFx(card)
    if (rm) play(card, [{ opacity: 0 }, { opacity: 1 }], { duration: first ? 600 : 900, easing: ease.inOut, fill: 'backwards' })
    else play(card, [{ opacity: 0, translate: '0 24px', scale: '.96' }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: 700, delay: first ? 60 : 120, fill: 'backwards' })

    // the name rises word by word out of a mask, then the line under it
    const copy = document.createElement('div')
    copy.className = 'm1-copy-in'
    copy.innerHTML = `<p class="m1-name">${p.name.ru.split(' ').map((w) => `<span class="m1-w"><span>${esc(w)}</span></span>`).join(' ')}</p>
      <p class="m1-desc">${esc(p.desc.ru)}</p>`
    copyBox.append(copy)
    const ws = [...copy.querySelectorAll<HTMLElement>('.m1-w > span')]
    const t0 = first ? 160 : 300
    if (rm) play(copy, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: ease.inOut, fill: 'backwards' })
    else {
      ws.forEach((w, k) => play(w, [{ transform: 'translateY(105%)' }, { transform: 'none' }], { duration: 520, delay: t0 + k * 60, fill: 'backwards' }))
      play(copy.querySelector('.m1-desc')!, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: t0 + 140 + ws.length * 60, fill: 'backwards' })
    }
    cur = { card, copy }
  }

  /** The card's steam or drops, live or (at rest) one still frame; a running one is replaced. */
  function mountFx(card: Card) {
    card.fx?.destroy()
    const a = anchorOf(card.dataset.pid ?? '')
    const cv = card.querySelector('canvas')
    card.fx = a && cv ? ('rim' in a ? steam(cv, a.rim, a.tone) : cold(cv, a.glass)) : null
    card.fx?.start(still)
  }

  // ---- the finger: tilt + gloss on «посадка», steam parts, drops are pushed ----
  const tilt = { x: 0, y: 0, g: 0 }
  const apply = () => {
    const c = cur?.card
    if (!c) return
    c.style.transform = tilt.g || tilt.x || tilt.y ? `perspective(1100px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` : ''
    const gl = c.querySelector<HTMLElement>('.m1-gloss')
    if (gl) {
      gl.style.opacity = String(clamp(tilt.g, 0, 1))
      gl.style.transform = `translateX(${-tilt.y * 1.3}%)`
    }
  }
  const springs: Record<'x' | 'y' | 'g', SpringRun> = {
    x: runSpring({ from: 0, to: 0, onUpdate: (v) => { tilt.x = v; apply() } }),
    y: runSpring({ from: 0, to: 0, onUpdate: (v) => { tilt.y = v; apply() } }),
    g: runSpring({ from: 0, to: 0, spring: SPRING.settle, onUpdate: (v) => { tilt.g = v; apply() } }),
  }
  let id: number | null = null
  let last: { x: number; t: number } | null = null
  let tap: { x: number; y: number; t: number } | null = null
  const over = (e: PointerEvent) => {
    const c = cur?.card
    return !!c && !c.classList.contains('is-leaving') && c.contains(e.target as Node)
  }
  function aim(e: PointerEvent, k = 1) {
    const c = cur?.card
    if (!c) return
    const r = c.getBoundingClientRect()
    const nx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1)
    const ny = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1)
    springs.y.to(nx * TILT * k)
    springs.x.to(-ny * TILT * k)
    springs.g.to(k)
    c.fx?.touch?.(e.clientX, e.clientY)
    if (last && c.fx?.push) {
      const dt = Math.max(8, e.timeStamp - last.t) / 1000
      c.fx.push(e.clientX, e.clientY, (e.clientX - last.x) / dt)
    }
    last = { x: e.clientX, t: e.timeStamp }
  }
  function relax() {
    id = null
    last = null
    touching = false
    springs.x.to(0)
    springs.y.to(0)
    springs.g.to(0)
    for (const c of stage.querySelectorAll<Card>('.m1-card')) c.fx?.touch?.(null)
    ring.classList.remove('is-hidden')
  }
  function down(e: PointerEvent) {
    if (!over(e) || e.button > 0) return
    tap = { x: e.clientX, y: e.clientY, t: performance.now() }
    if (reduced()) return
    id = e.pointerId
    touching = true
    ring.classList.add('is-hidden')
    last = null
    aim(e)
  }
  function move(e: PointerEvent) {
    if (id === e.pointerId && e.buttons !== 0) return aim(e)
    // a laptop: the mouse hovering over the arch tilts it at 3/4 strength
    if (e.pointerType !== 'mouse' || reduced()) return
    if (over(e)) {
      id = e.pointerId
      hoverUntil = performance.now() + 2500
      aim(e, e.buttons ? 1 : 0.75)
    } else if (id === e.pointerId) relax()
  }
  function up(e: PointerEvent) {
    const t = tap
    tap = null
    // «Коснитесь» means it: a tap on the arch (under 10 px, not a long hold) orders
    if (e.type === 'pointerup' && t && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10 && performance.now() - t.t < 700) {
      relax()
      return o.onTap(e.clientX, e.clientY)
    }
    if (id !== e.pointerId) return
    if (e.pointerType === 'mouse' && e.type === 'pointerup' && over(e)) {
      touching = false
      return aim(e, 0.75)
    }
    relax()
  }
  stage.addEventListener('pointerdown', down)
  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
  root.addEventListener('pointerleave', relax)

  if (chapters.length) show(0, true)
  schedule()

  return {
    /** The next chapter now. */
    next() {
      if (!chapters.length) return
      show((i + 1) % chapters.length)
      schedule()
    },
    /**
     * rest(true): the motion stops on a static frame, as with reduced motion: running moves jump to their end, the
     * ticker gives way to the still list, the steam or drops draw one frame, no next chapter. rest(false) resumes.
     */
    rest(on: boolean) {
      if (dead || on === still) return
      still = on
      root.classList.toggle('is-still', on)
      if (on) {
        clearTimeout(timer)
        // the CSS loops are gone with the class; what is left is a chapter change in flight
        for (const a of root.getAnimations({ subtree: true })) {
          try { a.finish() } catch { a.pause() }
        }
      } else schedule()
      for (const c of stage.querySelectorAll<Card>('.m1-card:not(.is-leaving)')) mountFx(c)
    },
    dispose() {
      dead = true
      clearTimeout(timer)
      Object.values(springs).forEach((s) => s.stop())
      stage.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      root.removeEventListener('pointerleave', relax)
      for (const c of stage.querySelectorAll<Card>('.m1-card')) c.fx?.destroy()
      for (const a of root.getAnimations({ subtree: true })) a.cancel()
      root.textContent = ''
    },
  }
}

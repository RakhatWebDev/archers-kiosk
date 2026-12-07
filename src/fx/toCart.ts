// m6 «В корзину» (from prototype/motion/moments/m6.js), client px. All flying layers go into a React-empty fx layer.
//   holder(): «Добавить» says «Добавлено», its copy is clipped to a U-shaped cup holder (200 ms); the photo's copy is cut to
//     a round token (78 px) that drops into it; the sheet fades. Resolves at SAID + 300 ms with the token ready to toss.
//   token(): a quick drink's card photo cut to a round token where it is.
//   toss(): the token on an arc into the bar's count (x inOut; y out up, then FALL; scale → .2; 620 ms).
//   caught(): the bar squats (scaleY .96, back on «посадка»), 8 wine rays and 3 rings flash (380 ms), the label bumps 1.03.
//   rise(): the first bar rises from the edge (420 ms drawer).
import { clamp, ease, play, runSpring, SPRING, type SpringRun } from './motion'
import { morph } from './textmorph'

const FALL = 'cubic-bezier(.55,.055,.675,.19)'
const NS = 'http://www.w3.org/2000/svg'
const HOLDER_W = 136
const TOKEN = 78
const SAID = 260 // «Добавлено» is read, then the button turns into the holder

const mk = (cls: string, parent?: Element) => {
  const e = document.createElement('div')
  e.className = cls
  parent?.append(e)
  return e
}
const place = (el: HTMLElement | SVGElement, x: number, y: number, w: number, h: number) =>
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type Token = { wx: HTMLElement; wy: HTMLElement; x: number; y: number }

/** The sheet's «Добавить» becomes a cup holder and the photo's token drops into it. */
export async function holder(fx: HTMLElement, o: { photo: HTMLElement; cup: HTMLElement; button: HTMLElement; sheet: HTMLElement; center: { x: number; y: number; w: number }; added: string }): Promise<Token> {
  const pr = o.photo.getBoundingClientRect()
  const P = { x: pr.left, y: pr.top, w: pr.width, h: pr.height }
  const br = o.button.getBoundingClientRect()
  const cx = o.center.x - P.x, cy = o.center.y - P.y // the cup in the copy's own px
  const R = clamp(o.center.w * 0.6, 60, 260)
  const Rbig = Math.hypot(Math.max(cx, P.w - cx), Math.max(cy, P.h - cy))
  const hx = br.left + br.width / 2, my = br.top + 6 // the holder's centre line and its mouth
  const hw = Math.min(HOLDER_W, br.width - 16)

  const mouth = mk('m6-mouth', fx)
  place(mouth, hx - hw / 2 + 4, my - 9, hw - 8, 18)
  const wx = mk('m6-fly', fx)
  const wy = mk('m6-fly', wx)
  const shot = mk('m6-shot', wy)
  place(shot, P.x, P.y, P.w, P.h)
  const cup = o.cup.cloneNode(true) as HTMLElement
  cup.querySelectorAll('canvas').forEach((n) => n.remove())
  cup.style.transform = getComputedStyle(o.cup).transform
  shot.append(cup)
  const front = mk('m6-front', fx)
  front.dataset.theme = 'c' // the sheet's cream button outside the sheet
  place(front, br.left, br.top, br.width, br.height)
  const copy = o.button.cloneNode(true) as HTMLElement
  copy.removeAttribute('id')
  front.append(copy)
  o.button.style.visibility = 'hidden'

  const L = (br.width - hw) / 2
  const [word, price] = [...copy.children] as HTMLElement[]
  if (word) void morph(word, o.added) // «Добавить» → «Добавлено» letter by letter (fx/textmorph)
  if (price) play(price, { opacity: [1, 0] }, { duration: 120, fill: 'forwards' })
  if (word) play(word, { opacity: [1, 0] }, { duration: 120, delay: SAID, fill: 'forwards' })
  play(copy, { clipPath: ['inset(0px 0px 0px 0px round 16px)', `inset(6px ${L}px 0px ${L}px round 14px 14px 32px 32px)`] }, { duration: 200, delay: SAID, fill: 'both' })
  play(mouth, { opacity: [0, 1], transform: ['scaleX(.6)', 'none'] }, { duration: 200, delay: SAID + 80, fill: 'backwards' })

  shot.style.transformOrigin = `${cx}px ${cy}px`
  const k = TOKEN / (2 * R)
  play(shot, { clipPath: [`circle(${Rbig}px at ${cx}px ${cy}px)`, `circle(${R}px at ${cx}px ${cy}px)`] }, { duration: 280, fill: 'forwards' })
  play(shot, { transform: ['none', `translate(${hx - (P.x + cx)}px, ${my + 12 - (P.y + cy)}px) scale(${k})`] }, { duration: 300, delay: SAID, easing: ease.inOut, fill: 'both' })
  play(o.sheet, { opacity: [1, 0], transform: ['none', 'translateY(24px)'] }, { duration: 160, fill: 'forwards' })

  await wait(SAID + 300)
  // the holder takes the weight, then dissolves where it stood
  front.style.transformOrigin = '50% 100%'
  play(front, { transform: ['none', 'scale(1.04, .9)', 'none'] }, { duration: 200 })
  play(front, { opacity: [1, 0] }, { duration: 220, delay: 90, fill: 'forwards' })
  play(mouth, { opacity: [1, 0] }, { duration: 220, delay: 90, fill: 'forwards' })
  setTimeout(() => { front.remove(); mouth.remove() }, 340)
  return { wx, wy, x: hx, y: my + 12 }
}

/** A quick drink's card photo, cut to a round token where it is. */
export function token(fx: HTMLElement, photo: HTMLElement): Token {
  const b = photo.getBoundingClientRect()
  const wx = mk('m6-fly', fx)
  const wy = mk('m6-fly', wx)
  const shot = mk('m6-shot', wy)
  place(shot, b.left, b.top, b.width, b.height)
  const img = photo.querySelector('img')
  if (img) shot.innerHTML = `<img src="${img.currentSrc || img.src}" alt="" style="width:100%;height:100%;object-fit:cover">`
  const r = Math.min(b.width, b.height) / 2
  play(shot, { clipPath: ['inset(0px round 24px)', `inset(${(b.height - 2 * r * 0.8) / 2}px ${(b.width - 2 * r * 0.8) / 2}px round ${r}px)`] }, { duration: 240, fill: 'forwards' })
  return { wx, wy, x: b.left + b.width / 2, y: b.top + b.height / 2 }
}

/** The arc's apex offset: the time to the top as a thrown thing (√height). */
export function arc(dy: number, lift = 220) {
  const peak = Math.min(0, dy) - lift
  const up = Math.sqrt(-peak), down = Math.sqrt(Math.max(0, dy - peak))
  return { peak, o: up / (up + down) }
}

/** The token on an arc to `land`; resolves when it arrives (the token is gone). */
export async function toss(t: Token, land: { x: number; y: number }) {
  const dx = land.x - t.x, dy = land.y - t.y
  const { peak, o } = arc(dy)
  t.wy.style.transformOrigin = `${t.x}px ${t.y}px`
  play(t.wx, { transform: ['translateX(0)', `translateX(${dx}px)`] }, { duration: 620, easing: ease.inOut, fill: 'forwards' })
  play(t.wy, { opacity: [1, 1, 0], offset: [0, 0.86, 1] }, { duration: 620, easing: 'linear', fill: 'forwards' })
  await play(t.wy, [
    { transform: 'translateY(0) scale(1)', easing: ease.out },
    { transform: `translateY(${peak}px) scale(.62)`, offset: o, easing: FALL },
    { transform: `translateY(${dy}px) scale(.2)` },
  ], { duration: 620, easing: 'linear', fill: 'forwards' }).finished.catch(() => {})
  t.wx.remove()
}

/** The first bar rises from the edge. */
export const rise = (bar: HTMLElement) => play(bar, { transform: ['translateY(140px)', 'none'] }, { duration: 420, easing: ease.drawer, fill: 'backwards' })

let squash: SpringRun | null = null
/** The bar takes the drink: it squats and springs back (the `scale` property: its press transition is on transform),
 *  the label bumps, rays and rings flash at `at`. */
export function caught(fx: HTMLElement, bar: HTMLElement, label: HTMLElement | null, at: { x: number; y: number }) {
  if (label) {
    label.style.transformOrigin = '0 50%'
    play(label, { transform: ['scale(1)', 'scale(1.03)', 'scale(1)'] }, { duration: 300 })
  }
  squash?.stop()
  bar.style.transformOrigin = '50% 100%'
  squash = runSpring({
    from: 1, to: 1, v: -1.35, spring: SPRING.settle,
    onUpdate: (s) => void (bar.style.scale = `${(1 + (1 - s) * 0.25).toFixed(4)} ${s.toFixed(4)}`),
    onRest: () => void (bar.style.scale = ''),
  })
  burst(fx, at)
}

function burst(fx: HTMLElement, at: { x: number; y: number }) {
  const s = document.createElementNS(NS, 'svg')
  s.setAttribute('viewBox', '-60 -60 120 120')
  s.setAttribute('class', 'm6-burst')
  place(s, at.x - 60, at.y - 60, 120, 120)
  const node = (tag: string, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag)
    for (const k in attrs) e.setAttribute(k, String(attrs[k]))
    s.append(e)
    return e
  }
  for (let i = 0; i < 8; i++) {
    const a = ((-168 + (i * 156) / 7) * Math.PI) / 180
    const r1 = 16, r2 = i % 2 ? 34 : 42, len = r2 - r1
    const l = node('line', { x1: (Math.cos(a) * r1).toFixed(2), y1: (Math.sin(a) * r1).toFixed(2), x2: (Math.cos(a) * r2).toFixed(2), y2: (Math.sin(a) * r2).toFixed(2), 'stroke-dasharray': `${len} ${len}` })
    play(l, [
      { strokeDashoffset: len, opacity: 1, easing: ease.out },
      { strokeDashoffset: 0, opacity: 1, offset: 0.45, easing: ease.out },
      { strokeDashoffset: -len * 0.9, opacity: 0 },
    ], { duration: 380, easing: 'linear', fill: 'forwards' })
  }
  ;[12, 21, 30].forEach((r, i) => {
    const c = node('circle', { r, cx: 0, cy: 0 })
    play(c, { transform: ['scale(.6)', 'scale(1)'] }, { duration: 380, delay: i * 40, fill: 'both' })
    play(c, { opacity: [0.9, 0.7, 0], offset: [0, 0.5, 1] }, { duration: 380, delay: i * 40, easing: 'linear', fill: 'both' })
  })
  fx.append(s)
  setTimeout(() => s.remove(), 520)
}

// «В заказ» in a holiday theme: the drink goes down into a gift box (at Nauryz a painted chest), the lid drops on it, and the box flies
// into the tray. The order already has the drink when it starts (flights.ts), so a guest in a hurry waits for nothing.
import { reduced } from '../fx/loop'
import { toss } from './flights'
import { ny } from './nypics'
import { nz } from './nzpics'
import type { ThemeId } from '../themes'

/** The box's parts, back to front, on one canvas for both themes. */
const PARTS: Record<ThemeId, () => [back: string, front: string, lid: string]> = {
  newyear: () => [ny('gift-back'), ny('gift-front'), ny('gift-lid')], nauryz: () => [nz('chest-back'), nz('chest-front'), nz('chest-lid')],
}

const BOX = 1.62 // the box's picture is this many times as wide as the drink it is for is high
const W = 2, H = 2.2, FOOT = 0.88 // the picture of the box: units wide and high, and how far down its foot is
const LAND = 58 // px: how wide the gift is when it lands

/** quick: from a tile of the menu, where the next drink may be tapped at once. land: it has come to this place of the screen. */
export function wrapUp(theme: ThemeId, layer: HTMLElement | null, img: HTMLElement | null, a: DOMRect | undefined, bar: HTMLElement | null | undefined, quick: boolean, land?: (x: number, y: number) => void) {
  if (!layer || !bar || !img || !a?.height || reduced()) return
  const w = Math.min(a.height * BOX * 0.72, layer.clientWidth * 0.62), h = (w * H) / W, o = layer.getBoundingClientRect(), b = bar.getBoundingClientRect()
  const cx = a.left + a.width / 2 - o.left, foot = a.bottom - o.top
  const fly = document.createElement('div'), box = document.createElement('div')
  fly.className = 'nx-flying nx-wrap'
  fly.style.cssText = `left:${cx - w / 2}px;top:${foot - h * FOOT}px;width:${w}px;height:${h}px`
  const [back, front, lid] = PARTS[theme]().map((src) => { const e = new Image(); e.src = src; e.alt = ''; return e }), cup = img.cloneNode(true) as HTMLElement
  cup.setAttribute('class', 'cup') // a drink without a photo is a drawing, and className of an SVG cannot be set
  // the picture's own width: on the stage its box is far wider than the drink
  const real = img instanceof HTMLImageElement && img.naturalHeight ? Math.min(a.width, (a.height * img.naturalWidth) / img.naturalHeight) : Math.min(a.width, a.height)
  const small = Math.min(1, (h * 0.40) / a.height, (w * 0.44) / real) // the size it has in the box
  cup.style.cssText = `width:${real}px;height:${a.height}px;left:${(w - real) / 2}px;top:${h * FOOT - a.height}px`
  box.append(back, cup, front, lid)
  fly.append(box)
  layer.append(fly)
  const T = quick ? 900 : 1400, at = (s: number) => s / 1400, go = (e: Element, frames: Keyframe[]) => e.animate(frames, { duration: T, fill: 'both' })
  const soft = 'cubic-bezier(.3,.0,.3,1)', fall = 'cubic-bezier(.55,0,.9,.5)', out = 'cubic-bezier(.2,.8,.3,1)'
  // the box opens under the drink, the drink rises a little and goes down into it
  for (const e of [back, front]) go(e, [{ transform: 'translateY(14%) scale(.5)', opacity: 0, easing: out }, { transform: 'none', opacity: 1, offset: at(260) }, { transform: 'none', opacity: 1 }])
  go(cup, [
    { transform: 'none', easing: soft },
    { transform: `translateY(${-h * 0.52}px) scale(${small})`, offset: at(300), easing: fall },
    { transform: `translateY(${-h * 0.05}px) scale(${small})`, opacity: 1, offset: at(500) },
    { transform: `translateY(${-h * 0.05}px) scale(${small})`, opacity: 1, offset: at(640) },
    { transform: `translateY(${-h * 0.05}px) scale(${small})`, opacity: 0, offset: at(660) }, { transform: `translateY(${-h * 0.05}px) scale(${small})`, opacity: 0 },
  ])
  go(lid, [{ transform: 'translateY(-60%) rotate(-14deg)', opacity: 0, offset: 0 }, { transform: 'translateY(-60%) rotate(-14deg)', opacity: 0, offset: at(380), easing: 'ease-out' }, { transform: 'translateY(-44%) rotate(-9deg)', opacity: 1, offset: at(480), easing: fall }, { transform: 'none', opacity: 1, offset: at(640) }, { transform: 'none', opacity: 1 }])
  // the lid's blow, a breath, and off in an arc into the tray
  const dx = b.left - o.left + 62 - cx, dy = b.top + b.height / 2 - o.top - (foot - h * 0.38), k = LAND / w
  go(box, [
    { transform: 'none', offset: 0 }, { transform: 'none', offset: at(630), easing: 'ease-out' },
    { transform: 'scale(1.06,.9)', offset: at(700), easing: 'ease-in-out' }, { transform: 'scale(.96,1.05)', offset: at(790), easing: 'ease-in-out' },
    { transform: 'translateY(0) scale(1)', offset: at(860), easing: 'cubic-bezier(.3,0,.7,.6)' },
    { transform: `translateY(${Math.min(-46, dy * -0.09)}px) scale(${0.35 + k * 0.65}) rotate(-7deg)`, offset: at(1080), easing: 'cubic-bezier(.4,.1,.8,.7)' },
    { transform: `translateY(${dy}px) scale(${k}) rotate(8deg)` },
  ])
  fly.animate([{ transform: 'none', offset: 0 }, { transform: 'none', offset: at(860), easing: 'cubic-bezier(.4,0,.5,1)' }, { transform: `translateX(${dx}px)` }], { duration: T, fill: 'both' }).finished.then(() => {
    fly.remove()
    land?.(b.left - o.left + 62, b.top - o.top + b.height / 2)
    bar.animate({ transform: ['none', 'translateY(5px)', 'translateY(-3px)', 'none'] }, { duration: 300, easing: 'ease-out' })
  }, () => fly.remove())
}

/** The drink into the tray, as this season has it. */
export const send = (theme: ThemeId | null, quick: boolean): typeof toss => (theme ? (layer, img, a, bar) => wrapUp(theme, layer, img, a, bar, quick) : toss)

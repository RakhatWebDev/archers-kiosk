// The picked cup flies into the order. The state already has the result when the flight starts: it only shows where the
// cup went.
import { reduced } from '../fx/loop'

/** The cup (img, as it stood at `a`) into the tray. */
export function toss(layer: HTMLElement | null, img: HTMLElement | null, a: DOMRect | undefined, bar: HTMLElement | null | undefined) {
  if (!layer || !bar || !img || !a || reduced()) return
  const b = bar.getBoundingClientRect(), o = layer.getBoundingClientRect()
  const wrap = document.createElement('div'), g = img.cloneNode(true) as HTMLElement
  g.style.cssText = `width:${a.width}px;height:${a.height}px`
  wrap.className = 'nx-flying'
  wrap.style.cssText = `left:${a.left - o.left}px;top:${a.top - o.top}px`
  wrap.append(g)
  layer.append(wrap)
  const dx = b.left + 60 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2)
  const duration = 700
  wrap.animate({ transform: ['none', `translateX(${dx}px)`] }, { duration, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
  g.animate({ transform: ['none', `translateY(${Math.min(-60, dy * 0.12 - 60)}px) scale(.8) rotate(-3deg)`, `translateY(${dy}px) scale(${Math.min(0.5, 60 / a.height)}) rotate(0deg)`], easing: ['ease-out', 'ease-in', 'linear'] }, { duration, fill: 'forwards' })
    .finished.then(() => { wrap.remove(); bar.animate({ transform: ['none', 'scale(.985)', 'none'] }, { duration: 260, easing: 'ease-out' }) }, () => wrap.remove())
}

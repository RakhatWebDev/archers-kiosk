// What flies on the kiosk: the picked cup into the tray, and a drop of milk or syrup from its tile into the cup. The
// state already has the result when a flight starts: a flight only shows where it went.
import { reduced } from '../fx/loop'

const mid = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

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
  g.animate({ transform: ['none', `translateY(${Math.min(-60, dy * 0.12 - 60)}px) scale(.8) rotate(-8deg)`, `translateY(${dy}px) scale(${Math.min(0.5, 60 / a.height)}) rotate(6deg)`], easing: ['ease-out', 'ease-in', 'linear'] }, { duration, fill: 'forwards' })
    .finished.then(() => { wrap.remove(); bar.animate({ transform: ['none', 'scale(1.025,.94)', 'scale(.995,1.02)', 'none'] }, { duration: 320, easing: 'ease-out' }) }, () => wrap.remove())
}

/** Where a drop goes in: the middle of the cup, a little under the top edge of the drink itself (the picture is fitted
 *  to its box from the bottom). */
function mouth(img: HTMLImageElement) {
  const r = img.getBoundingClientRect()
  const h = img.naturalWidth ? Math.min(r.height, (r.width * img.naturalHeight) / img.naturalWidth) : r.height
  return { x: r.left + r.width / 2, y: r.bottom - h * 0.86 }
}

/** A drop of the picked option leaps from its tile and falls into the cup; the cup gives under it. */
export function drip(layer: HTMLElement | null, from: HTMLElement, cup: HTMLElement | null | undefined, color: string, onLand: (x: number, y: number) => void) {
  const img = cup?.querySelector<HTMLImageElement>('.nx-cut')
  if (!layer || !cup || !img || reduced()) return
  const o = layer.getBoundingClientRect(), a = mid(from.getBoundingClientRect()), b = mouth(img)
  const make = (x: number, y: number, size: number) => {
    const w = document.createElement('div'), d = document.createElement('i')
    w.className = 'nx-flying nx-drop'
    w.style.cssText = `left:${x - o.left - size / 2}px;top:${y - o.top - size / 2}px;width:${size}px;height:${size}px`
    d.style.background = color
    w.append(d)
    layer.append(w)
    return { w, d }
  }
  const { w, d } = make(a.x, a.y, 46)
  const dx = b.x - a.x, dy = b.y - a.y, duration = 760
  w.animate({ transform: ['none', `translateX(${dx}px)`], easing: 'cubic-bezier(.3,0,.5,1)' }, { duration: duration * 0.62, fill: 'forwards' })
  d.animate([
    { transform: 'scale(.6)', easing: 'cubic-bezier(.2,.7,.4,1)' },
    { transform: `translateY(${dy - 130}px) scale(1)`, offset: 0.62, easing: 'cubic-bezier(.6,0,1,.7)' },
    { transform: `translateY(${dy}px) scale(.62,1.35)` },
  ], { duration, fill: 'forwards' }).finished.then(() => {
    w.remove()
    onLand(b.x, b.y)
    cup.animate({ transform: ['none', 'scale(1.045,.94)', 'scale(.975,1.035)', 'scale(1.01,.99)', 'none'] }, { duration: 520, easing: 'ease-out' })
    for (let i = 0; i < 9; i++) {
      const s = make(b.x, b.y, 9 + (i % 3) * 5), out = (i - 4) * 21, up = 46 + ((i * 37) % 60)
      s.w.animate({ transform: ['none', `translateX(${out}px)`] }, { duration: 560, fill: 'forwards' })
      s.d.animate([
        { transform: 'none', opacity: 1, easing: 'cubic-bezier(.1,.7,.5,1)' },
        { transform: `translateY(${-up}px)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.5,0,.9,.6)' },
        { transform: `translateY(${50 - up / 3}px) scale(.3)`, opacity: 0 },
      ], { duration: 560, fill: 'forwards' }).finished.then(() => s.w.remove(), () => s.w.remove())
    }
  }, () => w.remove())
}

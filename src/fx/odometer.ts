// Rolling number (from prototype/motion/core/odometer.js): each digit is a strip 0-9,0-9 moved with translateY by a CSS
// transition, so a change mid-roll retargets from where it is. A rising number rolls up, a falling one down, through the
// 9|0 seam when it has to. The ones roll first, each next digit 30 ms later (420 ms, --ease-out). Reduced: a 150 ms fade swap.
//   const price = odometer(el, { value: 1290, suffix: ' ₸' }); price.set(1440); price.set(1440, { instant: true })
// CSS: .odo* in index.css. The thousands gap is tenge()'s.
import { reduced } from './loop'
import { tenge } from '../data'

const GAP = tenge(1000).charAt(1) // the same narrow space tenge() puts between thousands

/**
 * Where a strip resting on cell p (0-19) goes to show digit d. `snap` is the cell to jump to first without a transition
 * (a second seam inside one roll), or null.
 */
export function plan(p: number, d: number, up: boolean): { snap: number | null; to: number } {
  const now = p % 10
  if (d === now) return { snap: null, to: p }
  if (up) {
    let to = p - now + d + (d < now ? 10 : 0)
    let snap: number | null = null
    if (to > 19) {
      snap = p - 10
      to -= 10
    }
    return { snap, to }
  }
  let to = p - now + d - (d > now ? 10 : 0)
  let snap: number | null = null
  if (to < 0) {
    snap = p + 10
    to += 10
  }
  return { snap, to }
}

const mk = (cls: string, text?: string) => {
  const e = document.createElement('span')
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

type Col = { col: HTMLSpanElement; strip: HTMLSpanElement; p: number }
export type Odometer = { set(v: number, o?: { instant?: boolean }): void; readonly value: number | null; dispose(): void }

export function odometer(el: HTMLElement, { value = 0, suffix = '', min = 1 } = {}): Odometer {
  const cols: Col[] = [] // index 0 = ones
  const seps: HTMLSpanElement[] = []
  let cur: number | null = null
  el.classList.add('odo')
  el.textContent = ''
  const digits = mk('odo-digits')
  el.append(digits)
  if (suffix) el.append(mk('odo-suffix', suffix))

  function place(c: Col, p: number, instant: boolean) {
    c.p = p
    if (instant) c.strip.classList.add('odo-now')
    c.strip.style.transform = `translateY(${-p * 5}%)`
    if (instant) {
      void c.strip.offsetWidth
      c.strip.classList.remove('odo-now')
    }
  }
  function addCol() {
    const i = cols.length
    if (i && i % 3 === 0) {
      const sep = mk('odo-sep is-off', GAP)
      digits.prepend(sep)
      seps.push(sep)
    }
    const c: Col = { col: mk('odo-col is-off'), strip: mk('odo-strip'), p: 0 }
    for (let d = 0; d < 20; d++) c.strip.append(mk('', String(d % 10)))
    c.strip.style.transitionDelay = `${i * 30}ms`
    // after a roll through the seam the strip rests in its second decade: step back to the same digit in the first
    c.strip.addEventListener('transitionend', () => { if (c.p > 9) place(c, c.p - 10, true) })
    c.col.append(c.strip)
    digits.prepend(c.col)
    cols.push(c)
  }

  function set(v: number, o: { instant?: boolean } = {}) {
    v = Math.max(0, Math.round(v))
    if (v === cur) return
    const calm = reduced()
    const up = cur === null || v > cur
    const instant = !!o.instant || calm
    cur = v
    let s = String(v)
    while (s.length < min) s = '0' + s
    while (cols.length < s.length) addCol()
    for (let i = 0; i < cols.length; i++) {
      const on = i < s.length
      const d = on ? Number(s[s.length - 1 - i]) : 0
      cols[i].col.classList.toggle('is-off', !on)
      if (instant) place(cols[i], d, true)
      else {
        const r = plan(cols[i].p, d, up)
        if (r.snap !== null) place(cols[i], r.snap, true)
        if (r.to !== cols[i].p) place(cols[i], r.to, false)
      }
    }
    seps.forEach((sep, k) => sep.classList.toggle('is-off', s.length <= 3 * (k + 1)))
    if (calm && !o.instant) el.animate({ opacity: [0.2, 1] }, { duration: 150, easing: 'ease-out' })
  }

  set(value, { instant: true })
  return {
    set,
    get value() { return cur },
    dispose() {
      el.textContent = ''
      el.classList.remove('odo')
    },
  }
}

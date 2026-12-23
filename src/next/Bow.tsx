// The bow and its arrow as pictures, and the hand that draws it (bow.ts has the geometry).
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { reduced } from '../fx/loop'
import { ARROW, bow } from './bow'

const REST = bow(0)

/** An arrow pointing up, its nock at 0,0. */
export function ArrowArt() {
  const y = -ARROW
  return (
    <g className="nx-arrowart">
      <path d={`M0 -6V${y + 30}`} stroke="var(--shaft, #F0C27A)" strokeWidth="8" />
      <path d={`M0 ${y - 14}L15 ${y + 34}L0 ${y + 24}L-15 ${y + 34}Z`} fill="var(--head, #FFF6E9)" stroke="#2A0D10" strokeWidth="3" strokeLinejoin="round" />
      <path d="M-3 -18L-24 2V-62L-3 -96ZM3 -18L24 2V-62L3 -96Z" fill="#A3161D" stroke="#2A0D10" strokeWidth="3" strokeLinejoin="round" />
      <path d="M-24 -20L-3 -44M24 -20L3 -44" stroke="#FFF6E9" strokeWidth="6" />
      <path d="M0 0V-18" stroke="#2A0D10" strokeWidth="10" strokeLinecap="round" />
    </g>
  )
}

export type Hand = {
  /** Draws the bow to `d` (0…1) in `ms`. */
  to: (d: number, ms: number) => void
  /** Lets go. Returns where the arrow stood; it is gone from the string. */
  loose: () => DOMRect | undefined
}

export function Bow({ hand, className = '', start = 0 }: { hand: Ref<Hand>; className?: string; start?: number }) {
  const svg = useRef<SVGSVGElement>(null)
  const raf = useRef(0)
  const d = useRef(start)
  const put = (draw: number, pluck = 0) => {
    const el = svg.current
    if (!el) return
    const s = bow(draw, pluck)
    d.current = draw
    for (const [k, v] of [['limbs', s.limbs], ['edge', s.limbs], ['inlay', s.inlay], ['bands', s.bands], ['string', s.string]]) el.querySelector(`[data-b="${k}"]`)?.setAttribute('d', v)
    el.querySelector('[data-b="arrow"]')?.setAttribute('transform', `translate(0 ${s.nock[1]})`)
  }
  const run = (ms: number, at: (k: number) => void) => {
    cancelAnimationFrame(raf.current)
    if (reduced()) return at(1)
    const born = performance.now()
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - born) / ms))
      at(k)
      if (k < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  useImperativeHandle(hand, () => ({
    to(goal, ms) {
      svg.current?.classList.remove('shot')
      const from = d.current
      run(ms, (k) => put(from + (goal - from) * (1 - (1 - k) ** 2.4)))
    },
    loose() {
      const from = d.current, r = svg.current?.querySelector('[data-b="arrow"]')?.getBoundingClientRect()
      svg.current?.classList.add('shot')
      // the limbs snap back in 50 ms, then the string hums
      run(620, (k) => { const t = k * 620; put(from * Math.max(0, 1 - t / 50), t < 50 ? 0 : 26 * Math.sin(t / 13) * Math.exp(-t / 130)) })
      return r
    },
  }))
  useEffect(() => { put(start); return () => cancelAnimationFrame(raf.current) }, [start])
  return (
    <svg ref={svg} viewBox="-420 -70 840 520" className={`nx-bow ${className}`} aria-hidden="true">
      <path data-b="string" d={REST.string} fill="none" stroke="#FFF6E9" strokeWidth="5" strokeLinecap="round" />
      <g data-b="arrow"><ArrowArt /></g>
      <path data-b="limbs" d={REST.limbs} fill="#5B1A12" stroke="#2A0D10" strokeWidth="7" strokeLinejoin="round" />
      <path data-b="inlay" d={REST.inlay} fill="none" stroke="#F5B52E" strokeWidth="7" strokeLinecap="round" strokeDasharray="0 17" />
      <path data-b="bands" d={REST.bands} stroke="#F5B52E" strokeWidth="6" />
      <g fill="none" stroke="#F5B52E" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"><path d="M0 11V-9M0 -2C0 -13 -20 -12 -20 -1C-20 7 -10 6 -11 0M0 -2C0 -13 20 -12 20 -1C20 7 10 6 11 0" /></g>
    </svg>
  )
}

/** An arrow leaves the string: from where it stood (r) to a point, getting smaller with the distance. */
export function flyArrow(layer: HTMLElement | null, r: DOMRect | undefined, to: { x: number; y: number }, o: { scale: number; ms: number; through?: boolean }): Promise<unknown> {
  if (!layer || !r || reduced()) return Promise.resolve()
  const box = layer.getBoundingClientRect(), a = document.createElement('div')
  a.className = 'nx-flying nx-loose'
  a.style.cssText = `left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px;transform-origin:50% 0`
  a.innerHTML = `<svg viewBox="-24 ${-ARROW - 14} 48 ${ARROW + 16}" width="100%" height="100%">${document.querySelector('.nx-arrowart')?.outerHTML ?? ''}</svg>`
  layer.append(a)
  const dx = to.x - (r.left + r.width / 2), dy = to.y - r.top
  const turn = (Math.atan2(dx, -dy) * 180) / Math.PI
  const land = `translate(${dx}px,${dy}px) rotate(${turn}deg) scale(${o.scale})`
  return a.animate({ transform: [`translate(0,0) rotate(${turn}deg) scale(1)`, land], opacity: [1, 1] }, { duration: o.ms, easing: 'cubic-bezier(.2,.5,.6,1)', fill: 'forwards' }).finished
    .then(() => { if (o.through) a.remove(); else return a.animate({ transform: [land, `translate(${dx}px,${dy}px) rotate(${turn}deg) scale(0)`] }, { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.then(() => a.remove()) }, () => a.remove())
}

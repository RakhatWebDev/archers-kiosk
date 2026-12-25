// A list put in order by hand: by the handle, with a finger or a mouse (near the edge of the screen the page goes along), or
// with the arrow keys on it. While a row is in hand the others make room for it; the new order is told once, when it is let go.
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { reduced } from '../fx/loop'

const EDGE = 110 // px from the top or the bottom of the screen
const STEP = 16 // px a frame, at the very edge

type Row = { el: HTMLElement; top: number; h: number }
type Held = { id: number; key: string; from: number; to: number; y: number; at: number; scroll: number; rows: Row[]; frame: number }

export function Sortable<T>({ items, keyOf, nameOf, onMove, children }: {
  items: readonly T[]; keyOf: (x: T) => string; nameOf: (x: T) => string; onMove: (from: number, to: number) => void
  children: (x: T, i: number) => ReactNode
}) {
  const box = useRef<HTMLUListElement>(null)
  const held = useRef<Held | null>(null)

  function lay(d: Held) {
    const me = d.rows[d.from], dy = d.at - d.y + scrollY - d.scroll, mid = me.top + dy + me.h / 2
    d.to = d.rows.reduce((to, r, i) => (i < d.from && mid < r.top + r.h / 2 ? Math.min(to, i) : i > d.from && mid > r.top + r.h / 2 ? i : to), d.from)
    d.rows.forEach((r, i) => {
      const y = i === d.from ? dy : i > d.from && i <= d.to ? -me.h : i < d.from && i >= d.to ? me.h : 0
      r.el.style.translate = y ? `0 ${y}px` : ''
    })
  }
  function follow(d: Held) {
    const up = EDGE - d.at, down = d.at - (innerHeight - EDGE), by = up > 0 ? -up : Math.max(0, down)
    if (by) {
      scrollBy({ top: (Math.max(-EDGE, Math.min(EDGE, by)) / EDGE) * STEP, behavior: 'instant' })
      lay(d)
    }
    d.frame = requestAnimationFrame(() => follow(d))
  }
  const take = (from: number) => (e: PointerEvent<HTMLElement>) => {
    if (e.button > 0 || held.current || items.length < 2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const rows = [...box.current!.children].map((el) => { const r = el.getBoundingClientRect(); return { el: el as HTMLElement, top: r.top, h: r.height } })
    const d: Held = { id: e.pointerId, key: keyOf(items[from]), from, to: from, y: e.clientY, at: e.clientY, scroll: scrollY, rows, frame: 0 }
    held.current = d
    box.current!.dataset.sorting = ''
    rows[from].el.dataset.held = ''
    follow(d)
  }
  const drag = (e: PointerEvent<HTMLElement>) => {
    const d = held.current
    if (!d || d.id !== e.pointerId) return
    d.at = e.clientY
    lay(d)
  }
  const drop = (e: PointerEvent<HTMLElement>) => {
    const d = held.current
    if (!d || d.id !== e.pointerId) return
    held.current = null
    cancelAnimationFrame(d.frame)
    const { el } = d.rows[d.from], was = el.getBoundingClientRect().top
    delete box.current!.dataset.sorting // with it goes the rows' transition: they stand in the new order at once
    delete el.dataset.held
    for (const r of d.rows) r.el.style.translate = ''
    const same = items[d.from] && keyOf(items[d.from]) === d.key // a move before this one may have been refused meanwhile
    if (d.to !== d.from && e.type === 'pointerup' && same) flushSync(() => onMove(d.from, d.to))
    const dy = was - el.getBoundingClientRect().top
    if (dy && !reduced()) el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 180, easing: 'cubic-bezier(.23, 1, .32, 1)' })
  }
  const key = (i: number) => (e: KeyboardEvent<HTMLElement>) => {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : i
    if (to === i) return
    e.preventDefault()
    if (to < 0 || to >= items.length) return
    const el = e.currentTarget
    flushSync(() => onMove(i, to))
    el.focus() // its row was moved in the page, which can take the focus away
  }

  return (
    <ul ref={box} className="a-sort">
      {items.map((x, i) => (
        <li key={keyOf(x)}>
          <button type="button" className="a-grip" title="Потяните, чтобы переставить" disabled={items.length < 2}
            aria-label={`Переставить: ${nameOf(x)}, ${i + 1} из ${items.length}. Стрелки вверх и вниз`}
            onPointerDown={take(i)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} onKeyDown={key(i)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" /></svg>
          </button>
          {children(x, i)}
        </li>
      ))}
    </ul>
  )
}

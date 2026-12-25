// The report's one kind of chart: the sum in columns, by hours or by days. A column says its numbers to the finger, the mouse and
// the arrow keys; a screen reader gets the same numbers as a table.
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { tenge } from '../data'
import { num } from '../adminMath'
import type { Bar } from './period'
import { nOrders } from './ui'

/** The top of the scale: 1, 2 or 5 of the next round figure, so its half is round too. */
export function scaleTop(max: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(max, 1000)))
  return [1, 2, 4, 5, 10].map((n) => n * ten).find((n) => n >= max)!
}
const short = (n: number) => (n >= 10_000 ? `${num(n / 1000).replace('.', ',')} тыс.` : num(n))

export function Bars({ bars, title }: { bars: Bar[]; title: string }) {
  const [at, setAt] = useState<number | null>(null)
  const top = scaleTop(Math.max(...bars.map((b) => b.sum))), each = bars.length > 16 ? 3 : bars.length > 10 ? 2 : 1, b = at === null ? undefined : bars[at]
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(bars.length - 1, Math.floor(((e.clientX - r.left) / r.width) * bars.length))))
  }
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!by) return
    e.preventDefault()
    setAt((i) => (i === null ? (by > 0 ? 0 : bars.length - 1) : (i + by + bars.length) % bars.length))
  }
  return (
    <figure className="a-bars">
      <figcaption>{title}</figcaption>
      <div className="a-bars-plot">
        <i className="a-bars-line" style={{ bottom: '100%' }}><span>{short(top)}</span></i>
        <i className="a-bars-line" style={{ bottom: '50%' }}><span>{short(top / 2)}</span></i>
        <div className="a-bars-cols" tabIndex={0} role="img" aria-label={`${title}. ${b ? `${b.full}: ${tenge(b.sum)}, ${nOrders(b.count)}` : 'Стрелки влево и вправо называют столбцы'}`}
          onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
          {bars.map((x, i) => <span key={x.key} className={i === at ? 'is-at' : undefined}><i style={{ height: `${(x.sum / top) * 100}%` }} /></span>)}
        </div>
        {b && (
          <div className="a-bars-tip" style={{ '--at': (at! + 0.5) / bars.length }  as object} aria-hidden="true">
            <b>{tenge(b.sum)}</b><span>{b.full} · {nOrders(b.count)}</span>
          </div>
        )}
      </div>
      <div className="a-bars-x" aria-hidden="true">{bars.map((x, i) => <span key={x.key}>{(bars.length - 1 - i) % each === 0 && x.label}</span>)}</div>
      <table className="sr-only"><tbody>{bars.map((x) => <tr key={x.key}><th scope="row">{x.full}</th><td>{tenge(x.sum)}</td><td>{nOrders(x.count)}</td></tr>)}</tbody></table>
    </figure>
  )
}

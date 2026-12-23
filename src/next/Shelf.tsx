// The shelf under the stage: every drink of the menu in one list, by category. A tap puts a drink on the stage, «+»
// puts it straight into the order.
import { memo, useEffect, useRef, type CSSProperties } from 'react'
import { CATS, PRODUCTS, UI, pctAt, serverNow, sizePrice, tenge, type CatId, type Lang, type Product } from '../data'
import { Cut } from './Cut'
import { colorOf, inkOn } from './palette'
import { TX } from './texts'

type Props = {
  lang: Lang; pid: string; cat: CatId; high: boolean; counts: Record<string, number>; priceSig: string; menu: unknown // priceSig, menu: never read, a change re-renders the list
  onPick: (p: Product) => void; onQuick: (p: Product, img: HTMLElement | null) => void; onCat: (c: CatId) => void; onHigh: (v: boolean) => void
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export const Shelf = memo(function Shelf({ lang, pid, cat, high, counts, onPick, onQuick, onCat, onHigh }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const jump = useRef(0) // a tab's own scroll must not move the tab mark on its way
  const quiet = useRef(0) // the shelf's own scroll after a drink must not raise the sheet
  const touch = useRef<{ y: number; top: number } | null>(null)

  useEffect(() => {
    const t = tabs.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    const row = tabs.current
    if (t && row) row.scrollTo({ left: t.offsetLeft - (row.clientWidth - t.clientWidth) / 2, behavior: 'smooth' })
  }, [cat])

  // a swipe on the stage can bring a drink from another part of the shelf: the shelf follows it and stays low
  const was = useRef(pid)
  useEffect(() => {
    if (was.current === pid) return
    was.current = pid
    const el = scroller.current!, tile = el.querySelector<HTMLElement>('.nx-tile.on')
    if (!tile) return
    const a = el.getBoundingClientRect(), b = tile.getBoundingClientRect()
    if (b.top >= a.top && b.top < a.top + 160) return
    quiet.current = jump.current = performance.now() + 700
    el.scrollTo({ top: el.scrollTop + b.top - a.top - 78, behavior: calm() ? 'auto' : 'smooth' })
  }, [pid])

  const spy = () => {
    const el = scroller.current!
    if (performance.now() < quiet.current) return
    if (el.scrollTop > 24 && !high) onHigh(true)
    if (performance.now() < jump.current) return
    const secs = [...el.querySelectorAll<HTMLElement>('section')]
    const at = secs.filter((s) => s.offsetTop - 60 <= el.scrollTop).at(-1) ?? secs[0]
    if (at && at.dataset.cat !== cat) onCat(at.dataset.cat as CatId)
  }
  const go = (c: CatId) => {
    onCat(c)
    const el = scroller.current!, s = el.querySelector<HTMLElement>(`section[data-cat="${c}"]`)
    if (!s) return
    jump.current = performance.now() + 700
    el.scrollTo({ top: s.offsetTop - 6, behavior: calm() ? 'auto' : 'smooth' })
  }

  const now = serverNow()
  return (
    <>
      <button type="button" className="nx-grip" onClick={() => onHigh(!high)} aria-label={UI.menu[lang]} aria-expanded={high}><i /></button>
      <div ref={tabs} className="nx-tabs">
        {CATS.filter((c) => PRODUCTS.some((p) => p.cat === c.id)).map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === cat} onClick={() => go(c.id)}>{c.name[lang]}</button>
        ))}
      </div>
      <div ref={scroller} className="nx-scroll" onScroll={spy}
        onTouchStart={(e) => (touch.current = { y: e.touches[0].clientY, top: scroller.current!.scrollTop })}
        onTouchMove={(e) => {
          const t = touch.current
          if (!t) return
          const dy = e.touches[0].clientY - t.y
          if (high && t.top <= 0 && dy > 50) { touch.current = null; onHigh(false) }
          if (!high && dy < -20) { touch.current = null; onHigh(true) }
        }}>
        {CATS.map((c) => {
          const items = PRODUCTS.filter((p) => p.cat === c.id)
          return items.length > 0 && (
            <section key={c.id} data-cat={c.id}>
              <h2>{c.name[lang]}</h2>
              <div className="nx-grid">
                {items.map((p) => {
                  const pct = pctAt(p, now), bg = colorOf(p)
                  return (
                    <div key={p.id} className={`nx-tile ${p.id === pid ? 'on' : ''} ${p.off ? 'off' : ''}`} style={{ background: bg, color: inkOn(bg) } as CSSProperties}>
                      <button type="button" className="nx-pick" disabled={p.off} onClick={() => onPick(p)}>
                        <span className="nx-pic"><Cut p={p} small /></span>
                        <span className="nx-tname">{p.name[lang]}</span>
                        <span className="nx-tprice">
                          {p.off ? UI.soldOut[lang] : <>{tenge(sizePrice(p, 0))}{pct > 0 && <s>{tenge(p.sizes[0].price)}</s>}</>}
                        </span>
                      </button>
                      {p.badge && !p.off && <span className="nx-badge">{pct > 0 ? `−${pct}%` : UI[p.badge][lang]}</span>}
                      {!p.badge && pct > 0 && <span className="nx-badge">−{pct}%</span>}
                      {!p.off && (
                        <button type="button" className="nx-plus" aria-label={`${TX.add[lang]}: ${p.name[lang]}`}
                          onClick={(e) => onQuick(p, e.currentTarget.parentElement!.querySelector<HTMLElement>('.nx-cut'))}>
                          {counts[p.id] ? <b key={counts[p.id]}>{counts[p.id]}</b> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
})

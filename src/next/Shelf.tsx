// The menu: every drink in one list by category, on the whole screen. A tap opens the drink, «+» puts its first size
// straight into the order.
import { memo, useEffect, useRef, type CSSProperties } from 'react'
import { CATS, PRODUCTS, UI, fill, pctNow, shopPct, sizePrice, tenge, type CatId, type Lang, type Product } from '../data'
import { Cut } from './Cut'
import { dye } from './palette'
import { Behind } from './Behind'
import { useLook } from './looks'
import { standing } from './stand'
import { TX } from './texts'

type Props = {
  lang: Lang; cat: CatId; counts: Record<string, number>; priceSig: string; menu: unknown // priceSig, menu: never read, a change re-renders the list
  onPick: (p: Product) => void; onQuick: (p: Product, img: HTMLElement | null) => void; onCat: (c: CatId) => void; onDown: () => void // the handle over the tabs: the menu goes down
}

export const Shelf = memo(function Shelf({ lang, cat, counts, onPick, onQuick, onCat, onDown }: Props) {
  const look = useLook().id
  const scroller = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const jump = useRef(0) // a tab's own scroll must not move the tab mark on its way

  useEffect(() => {
    const t = tabs.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    const row = tabs.current
    if (t && row) row.scrollTo({ left: t.offsetLeft - (row.clientWidth - t.clientWidth) / 2, behavior: 'smooth' })
  }, [cat])

  const spy = () => {
    const el = scroller.current!
    if (performance.now() < jump.current) return
    const secs = [...el.querySelectorAll<HTMLElement>('section')]
    const end = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
    const at = (end ? secs.at(-1) : secs.filter((s) => s.offsetTop - 60 <= el.scrollTop).at(-1)) ?? secs[0]
    if (at && at.dataset.cat !== cat) onCat(at.dataset.cat as CatId)
  }
  const go = (c: CatId) => {
    onCat(c)
    const el = scroller.current!, s = el.querySelector<HTMLElement>(`section[data-cat="${c}"]`)
    if (!s) return
    jump.current = performance.now() + 700
    el.scrollTo({ top: s.offsetTop - 6, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const all = shopPct()
  let nth = 0
  return (
    <>
      <button type="button" className="nx-grab" aria-label={TX.toSplash[lang]} onClick={onDown} />
      <div ref={tabs} className="nx-tabs">
        {CATS.filter((c) => PRODUCTS.some((p) => p.cat === c.id)).map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === cat} onClick={() => go(c.id)}>{c.name[lang]}</button>
        ))}
      </div>
      <div ref={scroller} className="nx-scroll" onScroll={spy}>
        {all > 0 && <p className="nx-sale">{fill(TX.allOff[lang], { p: all })}</p>}
        {CATS.map((c) => {
          const items = PRODUCTS.filter((p) => p.cat === c.id)
          return items.length > 0 && (
            <section key={c.id} data-cat={c.id}>
              <h2>{c.name[lang]}</h2>
              <div className="nx-grid">
                {items.map((p) => {
                  const pct = pctNow(p)
                  return (
                    <div key={p.id} data-id={p.id} className={`nx-tile ${p.off ? 'off' : ''}`} style={{ ...dye(look, p), ...standing(p), '--i': Math.min(nth++, 14) } as CSSProperties}>
                      <button type="button" className="nx-pick" disabled={p.off} onClick={() => onPick(p)}>
                        <span className="nx-pic"><Behind cat={p.cat} /><Cut p={p} small /></span>
                        <span className="nx-tname">{p.name[lang]}</span>
                        <span className="nx-tprice">
                          {p.off ? UI.soldOut[lang] : (
                            <>{tenge(sizePrice(p, 0))}{pct > 0 && <s>{tenge(p.sizes[0].price)}</s>}</>
                          )}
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
                <i className="nx-rest" />{/* plain cloth to the end of the last row */}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
})

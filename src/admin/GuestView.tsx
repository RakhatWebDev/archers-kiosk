// «Как видит гость»: the menu of the new kiosk at this moment, with the discounts that run now.
import { useRef } from 'react'
import type { Menu, Product } from '../data'
import { DAYS, almaty, isActive } from '../discount'
import { Tile } from '../next/Podium'
import { nDrinks, useModalKeys } from './ui'

export default function GuestView({ menu, now, onClose }: { menu: Menu; now: number; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useModalKeys(box, onClose)
  const a = almaty(now), pct = (p: Product) => (!p.off && p.disc && isActive(p.disc, now) ? p.disc.pct : 0)
  return (
    <div ref={box} className="a-modal" role="dialog" aria-modal="true" aria-labelledby="a-guest-title">
      <div className="a-m-head">
        <div>
          <h2 id="a-guest-title">Как видит гость</h2>
          <p className="a-sub">Меню сейчас: {DAYS[a.dow].toLowerCase()} {a.hm} по Алматы. Со скидкой: {nDrinks(menu.products.filter((p) => pct(p) > 0).length)}.</p>
        </div>
        <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
      </div>
      <div className="a-m-body">
        {menu.cats.map((c) => {
          const items = menu.products.filter((p) => p.cat === c.id)
          return items.length > 0 && (
            <section key={c.id}>
              <h3>{c.name.ru}</h3>
              <ul className="nx look-steklo nx-podium a-grid">{items.map((p) => <li key={p.id}><Tile p={p} pct={pct(p)} /></li>)}</ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

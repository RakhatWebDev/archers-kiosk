// «Как видит гость»: the kiosk's menu cards at this moment, with the chosen discount look (disc-a «Тихая цена»): the
// old price small and struck, the new one in wine, «до 22:00» under a timed one. The −% badge is shown only here.
import { useRef } from 'react'
import { tenge, type Menu, type Product } from '../data'
import { DAYS, almaty, discounted } from '../discount'
import { num } from '../adminMath'
import { guestPrice } from './guestPrice'
import { nDrinks, photoUrl, useModalKeys } from './ui'

/** A guest card at a given discount % (0 = none); a stop-listed drink shows no discount. */
export function GuestCard({ p, pct, until }: { p: Product; pct: number; until?: string }) {
  const off = !!p.off
  const d = off ? 0 : pct
  return (
    <li className={`flex flex-col min-w-0 ${off ? 'sold-out' : ''}`}>
      <div className="card-photo overflow-hidden">
        <img src={photoUrl(p)} alt="" loading="lazy" className="h-full w-full object-cover rounded-(--r-lg)"
          onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        {off ? <span className="sold-out-label">Сегодня нет</span>
          : d > 0 && <span className="badge absolute top-2.5 left-2.5">−{d}%</span>}
      </div>
      <h3 className="t-card mt-2.5">{p.name.ru}</h3>
      <div className="mt-auto pt-2.5 flex items-center gap-2">
        {p.sizes.map((s, i) => (
          <span key={i} className="chip flex-1 min-w-0 px-1">
            <span className="text-sm text-muted">
              {s.ml ? `${s.ml} мл` : null}
              {d > 0 && <>{s.ml ? <span className="a-was-dot"> · </span> : ''}<s className="a-was">{num(s.price)}</s></>}
            </span>
            <span className={`font-semibold tabular-nums ${d > 0 ? 'text-primary' : ''}`}>{tenge(d > 0 ? discounted(s.price, d) : s.price)}</span>
          </span>
        ))}
      </div>
      {until && !off && d > 0 && <p className="a-until">{until}</p>}
    </li>
  )
}

export default function GuestView({ menu, now, onClose }: { menu: Menu; now: number; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useModalKeys(box, onClose)
  const a = almaty(now)
  const nOn = menu.products.filter((p) => guestPrice(p, now).pct > 0).length
  return (
    <div ref={box} className="a-modal" role="dialog" aria-modal="true" aria-labelledby="a-guest-title">
      <div className="a-m-head">
        <div>
          <h2 id="a-guest-title">Как видит гость</h2>
          <p className="a-m-sub">Меню на киоске сейчас: {DAYS[a.dow].toLowerCase()} {a.hm} по Алматы. Со скидкой сейчас: {nDrinks(nOn)}.</p>
        </div>
        <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
      </div>
      <div className="a-m-body">
        {menu.cats.map((c) => {
          const items = menu.products.filter((p) => p.cat === c.id)
          if (!items.length) return null
          return (
            <section key={c.id}>
              <h3 className="t-section">{c.name.ru}</h3>
              <ul className="a-grid">
                {items.map((p) => <GuestCard key={p.id} p={p} {...guestPrice(p, now)} />)}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

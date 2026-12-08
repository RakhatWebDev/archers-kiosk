// «Последние заказы»: the hidden staff screen (Russian), opened by holding the logo 1.5 s. It lists today's orders on
// this iPad with their status, shows each one as the barista card, and «Принять» sends a missed one down the real
// accept path. Also the barista card itself (<Receipt>), shared with the Show. Port of prototype/motion/core/orders.js.
import { useState, type ReactNode } from 'react'
import { almaty } from './discount'
import { tenge } from './data'
import { ORDERS_MAX, STATUS_RU, fullTotal, list, type Entry, type OrderLine, type Status } from './orders'

/** The barista card: Russian, big enough to read with the tablet turned at arm's length. children: under the total. */
export function Receipt({ e, children, className = '' }: { e: Pick<Entry, 'name' | 'here' | 'note' | 'total' | 'saving'> & { lines: OrderLine[] }; children?: ReactNode; className?: string }) {
  return (
    <div lang="ru" className={`receipt text-xl md:text-2xl ${className}`}>
      {e.name && <p className="font-display text-[clamp(26px,4.8vw,38px)] leading-tight mb-2">{e.name}</p>}
      <span className={e.here ? 'pill' : 'pill pill-togo'}>{e.here ? 'Здесь' : 'С собой'}</span>
      <ul className="mt-4 space-y-3">
        {e.lines.map((l, i) => (
          <li key={i}>
            <p className="font-semibold">{l.qty}× {l.name}{l.ml ? <>{' '}<span className="font-normal whitespace-nowrap">{l.ml} мл</span></> : null}</p>
            {l.mods.map((m, j) => <p key={j} className="pl-7">+ {m}</p>)}
            {l.disc && <p className="rc-disc">{l.disc}</p>}
          </li>
        ))}
      </ul>
      {e.note && <p className="note mt-4">{e.note}</p>}
      <div className="mt-5 pt-4 border-t border-receipt-line">
        {e.saving > 0 && (
          <div className="rc-sum">
            <p><span>Без скидки</span><span className="tabular-nums">{tenge(fullTotal(e))}</span></p>
            <p><span>Скидка</span><span className="tabular-nums">−{tenge(e.saving)}</span></p>
          </div>
        )}
        <p className="flex justify-between gap-3 font-bold">
          <span>Итого</span>
          <span className="tabular-nums">{tenge(e.total)}</span>
        </p>
      </div>
      {children}
    </div>
  )
}

const NOTE: Record<Status, string> = {
  shown: 'Сейчас на экране у гостя.',
  accepted: 'Бариста принял этот заказ.',
  missed: 'Бариста не принял этот заказ. Проверьте, готовится ли он.',
  changed: 'Гость вернулся и изменил этот заказ. Изменённый заказ — отдельной строкой.',
}
const what = (o: Entry) => o.lines.slice(0, 2).map((l) => l.name).join(', ') + (o.lines.length > 2 ? ` +${o.lines.length - 2}` : '')
const Chip = ({ s }: { s: Status }) => <span className={`ord-chip is-${s}`}>{STATUS_RU[s]}</span>

/**
 * The staff screen. onAccept(entry) sends the order and returns null, or an error text when it could not be sent
 * (the entry then stays as it was).
 */
export function Orders({ onClose, onAccept }: { onClose: () => void; onAccept: (e: Entry) => string | null }) {
  const [, redraw] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const all = list()
  const missed = all.filter((o) => o.status === 'missed').length
  const o = openId ? all.find((x) => x.id === openId) : undefined
  const show = (id: string | null) => { setOpenId(id); setError(null) }
  return (
    <div role="dialog" aria-modal="true" aria-label="Последние заказы" lang="ru" className="ord safe fade-in">
      <header className="ord-head">
        <div>
          <h1 className="t-title text-primary">Последние заказы</h1>
          <p className="ord-sub">
            Сегодня на этом киоске · {all.length}{all.length === ORDERS_MAX ? ' последних' : ''}{missed ? ` · не принято: ${missed}` : ''}
          </p>
        </div>
        <button className="btn-outline" onClick={onClose}>Закрыть</button>
      </header>
      <ul className="ord-list">
        {all.length ? all.map((x) => (
          <li key={x.id}>
            <button className="ord-row" onClick={() => show(x.id)}>
              <span className="ord-time">{almaty(x.at).hm}</span>
              <span className="ord-who"><b>{x.name || 'Без имени'}</b><span>{what(x)}</span></span>
              <span className="ord-sum">{tenge(x.total)}</span>
              <Chip s={x.status} />
            </button>
          </li>
        )) : <li className="ord-empty">Сегодня заказов ещё не было.</li>}
      </ul>
      {o && (
        <section className="ord-detail panel-in">
          <div className="ord-top">
            <button className="btn-outline btn-back" onClick={() => show(null)}>
              <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </svg>
              Все заказы
            </button>
            <span className="ord-when">{almaty(o.at).hm} <Chip s={o.status} /></span>
            <button className="btn-outline" onClick={onClose}>Закрыть</button>
          </div>
          <div className="ord-card">
            <Receipt e={o}>
              <p className="barista-only">{NOTE[o.status]}</p>
              {error && <p role="alert" className="text-primary font-semibold text-center mt-2">{error}</p>}
              {o.status !== 'accepted' && (
                <button className="btn-primary w-full min-h-18 text-2xl mt-2" onClick={() => { setError(onAccept(o)); redraw((n) => n + 1) }}>
                  Принять
                </button>
              )}
            </Receipt>
          </div>
        </section>
      )}
    </div>
  )
}

// «Последние заказы»: the first tab of the staff screen (Staff.tsx, behind the PIN). It lists today's orders on this
// iPad with their status and number, shows each one as the barista card, «Принять» sends a missed one down the real
// accept path, and «Отменить заказ» / «Вернуть заказ» take an accepted one out of the day's sums and back. Also the
// barista card itself (<Receipt>), shared with the Show. Port of prototype/motion/core/orders.js.
import { useState, type ReactNode } from 'react'
import { almaty } from './discount'
import { tenge } from './data'
import { CANCEL_REASONS, ORDERS_MAX, STATUS_RU, fullTotal, list, type CancelReason, type Entry, type OrderLine, type Status } from './orders'

/**
 * The barista card: Russian, big enough to read with the tablet turned at arm's length. children: under the total.
 * flip: the number is laid out for fx/flipboard.ts (the Show): one cell per digit with an empty card for its flaps.
 */
export function Receipt({ e, children, className = '', flip = false }: { e: Pick<Entry, 'name' | 'here' | 'note' | 'total' | 'saving' | 'no'> & { lines: OrderLine[] }; children?: ReactNode; className?: string; flip?: boolean }) {
  return (
    <div lang="ru" className={`receipt text-xl md:text-2xl ${className}`}>
      {(e.name || e.no) && (
        // the number calls a guest who gave no name; it stays on the right whatever the name's length
        <p className="flex items-baseline justify-between gap-3 font-display text-[clamp(26px,4.8vw,38px)] leading-tight mb-2">
          <span className="min-w-0 break-words">{e.name}</span>
          {e.no && (flip ? <FlipNo no={e.no} /> : <span className="rc-no">№{'\u00a0'}{e.no}</span>)}
        </p>
      )}
      <span className={e.here ? 'pill' : 'pill pill-togo'}>{e.here ? 'Здесь' : 'С собой'}</span>
      <ul className="mt-4 space-y-3">
        {e.lines.map((l, i) => (
          <li key={i}>
            {/* the line's price on the right, so the barista can check the total line by line */}
            <p className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 font-semibold">{l.qty}× {l.name}{l.ml ? <>{' '}<span className="font-normal whitespace-nowrap">{l.ml} мл</span></> : null}</span>
              {l.sum !== undefined && <span className="rc-price">{tenge(l.sum)}</span>}
            </p>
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

/** The number as flipboard() wants it: the real digits are the text from the start, so it reads «№ N» to a screen
 *  reader and to tests throughout; the cards over them are aria-hidden decoration. Each cell is as wide as its digit (tabular figures), so nothing moves when the cards go. */
function FlipNo({ no }: { no: number }) {
  return (
    <span className="rc-no">
      №{'\u00a0'}
      <span className="flip">
        {[...String(no)].map((ch, i) => (
          <span key={i} className="flip-d" data-ch={ch}>
            {ch}
            <span className="flip-card" aria-hidden="true" />
          </span>
        ))}
      </span>
    </span>
  )
}

const NOTE: Record<Status, string> = {
  shown: 'Сейчас на экране у гостя.',
  accepted: 'Бариста принял этот заказ.',
  missed: 'Бариста не принял этот заказ. Проверьте, готовится ли он.',
  changed: 'Гость вернулся и изменил этот заказ. Изменённый заказ — отдельной строкой.',
  cancelled: 'Заказ отменён — в отчёт и итоги дня не входит.',
}
const what = (o: Entry) => o.lines.slice(0, 2).map((l) => l.name).join(', ') + (o.lines.length > 2 ? ` +${o.lines.length - 2}` : '')
// one rule for the row and the detail's label: the number, then the name; «Без имени» only when there is neither
const whoOf = (o: Entry) => ({ no: o.no ? `№\u00a0${o.no}` : '', name: o.name || (o.no ? '' : 'Без имени') })
const who = (o: Entry) => { const w = whoOf(o); return [w.no, w.name].filter(Boolean).join(' · ') }
const Who = ({ o }: { o: Entry }) => {
  const w = whoOf(o)
  return <>{w.no ? <span className="ord-no">{w.no}</span> : null}{w.no && w.name ? ' · ' : ''}{w.name}</>
}
const Chip = ({ s }: { s: Status }) => <span className={`ord-chip is-${s}`}>{STATUS_RU[s]}</span>

/**
 * The tab's body inside the staff screen (its .ord column). onAccept(entry) sends the order and returns null, or an
 * error text when it could not be sent (the entry then stays as it was). onCancel(entry, cancel, reason) asks the
 * server to cancel (true) or put back (false) an accepted order: null when done, else the error text. An open order
 * covers the whole screen.
 */
export function Orders({ onClose, onAccept, onCancel }: {
  onClose: () => void; onAccept: (e: Entry) => string | null; onCancel: (e: Entry, cancel: boolean, reason?: CancelReason) => Promise<string | null>
}) {
  const [, redraw] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)   // «Отменить заказ» opened its reasons
  const [busy, setBusy] = useState(false)       // a cancel or a restore is on its way: one at a time
  const all = list()
  const missed = all.filter((o) => o.status === 'missed').length
  const o = openId ? all.find((x) => x.id === openId) : undefined
  const show = (id: string | null) => { setOpenId(id); setError(null); setAsking(false) }
  async function cancel(x: Entry, yes: boolean, reason?: CancelReason) {
    setBusy(true)
    const e = await onCancel(x, yes, reason)
    setBusy(false)
    setError(e)
    if (!e) setAsking(false)
    redraw((n) => n + 1)
  }
  const big = 'w-full min-h-18 text-2xl'
  return (
    <>
      <p className="ord-sub stf-pad">
        Сегодня на этом киоске · {all.length}{all.length === ORDERS_MAX ? ' последних' : ''}{missed ? ` · не принято: ${missed}` : ''}
      </p>
      <ul className="ord-list">
        {all.length ? all.map((x) => (
          <li key={x.id}>
            <button className={`ord-row${x.status === 'cancelled' ? ' is-cancelled' : ''}`} onClick={() => show(x.id)}>
              <span className="ord-time">{almaty(x.at).hm}</span>
              <span className="ord-who">
                <b><Who o={x} /></b>
                <span>{what(x)}</span>
              </span>
              <span className="ord-sum">{tenge(x.total)}</span>
              <Chip s={x.status} />
            </button>
          </li>
        )) : <li className="ord-empty">Сегодня заказов ещё не было.</li>}
      </ul>
      {o && (
        <section className="ord-detail panel-in" aria-label={`Заказ ${who(o)}`}>
          <div className="ord-top">
            <button className="btn-outline btn-back" onClick={() => show(null)}>
              <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </svg>
              Все заказы
            </button>
            <span className="ord-when">{almaty(o.at).hm} <Chip s={o.status} /></span>
            <button className="btn-outline" onClick={onClose}>Выйти</button>
          </div>
          <div className="ord-card">
            <Receipt e={o}>
              <p className="barista-only">{NOTE[o.status]}</p>
              {error && <p role="alert" className="text-primary font-semibold text-center mt-2">{error}</p>}
              {o.status !== 'accepted' && o.status !== 'cancelled' && (
                <button className="btn-primary w-full min-h-18 text-2xl mt-2" onClick={() => { setError(onAccept(o)); redraw((n) => n + 1) }}>
                  Принять
                </button>
              )}
              {o.status === 'accepted' && (asking ? (
                <div role="group" aria-label="Причина отмены" className="grid gap-3 mt-2">
                  {(Object.keys(CANCEL_REASONS) as CancelReason[]).map((k) => (
                    <button key={k} className={`btn-outline ${big}`} disabled={busy} onClick={() => void cancel(o, true, k)}>{CANCEL_REASONS[k].label}</button>
                  ))}
                  <button className={`btn-primary ${big}`} disabled={busy} onClick={() => { setAsking(false); setError(null) }}>Не отменять</button>
                </div>
              ) : (
                <button className={`btn-outline ${big} mt-2`} disabled={busy} onClick={() => { setAsking(true); setError(null) }}>Отменить заказ</button>
              ))}
              {o.status === 'cancelled' && (
                <button className={`btn-primary ${big} mt-2`} disabled={busy} onClick={() => void cancel(o, false)}>Вернуть заказ</button>
              )}
            </Receipt>
          </div>
        </section>
      )}
    </>
  )
}

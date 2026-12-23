// «Покажите заказ бариста»: the printed ticket, as on the working kiosk. The order goes to the outbox on the barista's
// hold only; a guest's tap on the button does nothing.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { UI, fill, tenge, type Lang } from '../data'
import type { Entry } from '../orders'
import { HOLD_ACCEPT_MS } from '../orderFlow'
import { Back } from './Page'

export function Ticket({ lang, entry, failed, onAccept, onEdit, onNew }: {
  lang: Lang; entry: Entry; failed: boolean; onAccept: () => void; onEdit: () => void; onNew: () => void
}) {
  const [holding, setHolding] = useState(false)
  const tm = useRef(0)
  const end = () => { clearTimeout(tm.current); setHolding(false) }
  useEffect(() => () => clearTimeout(tm.current), [])
  const press = (e: PE) => {
    if (e.button > 0) return
    if (!e.isPrimary) return end() // a second finger is a guest's hand, not the barista's hold
    setHolding(true)
    clearTimeout(tm.current)
    tm.current = window.setTimeout(() => { setHolding(false); onAccept() }, HOLD_ACCEPT_MS)
  }
  return (
    <section className="nx-show">
      <header>
        <Back label={UI.editOrder[lang]} onClick={onEdit} />
        <button type="button" className="nx-chip" onClick={onNew}>{UI.newOrder[lang]}</button>
      </header>
      <h1>{entry.name ? fill(UI.thanksName[lang], { n: entry.name }) : UI.thanks[lang]}</h1>
      <p className="nx-tell" role="status">{UI.showBarista[lang]}</p>
      <div className="nx-printer">
        <div className="nx-slot" aria-hidden="true" />
        <div className="nx-feed">
          <div className="nx-ticket" lang="ru">
            <div className="nx-thead"><b>№ {entry.no}</b><span>{entry.name}</span><i>{entry.here ? UI.here.ru : UI.togo.ru}</i></div>
            <ul>{entry.lines.map((l, i) => <li key={i}><b>{l.qty} ×</b> {l.name}{l.ml ? ` ${l.ml} мл` : ''}{l.mods.length > 0 && <small>{l.mods.join(', ')}</small>}</li>)}</ul>
            {entry.note && <p className="nx-note">{entry.note}</p>}
            <p className="nx-pay"><span lang={lang}>{UI.payAtBar[lang]}</span><b>{tenge(entry.total)}</b></p>
            <button type="button" className={`nx-btn nx-hold ${holding ? 'is' : ''}`} style={{ '--hold': `${HOLD_ACCEPT_MS}ms` } as CSSProperties}
              onPointerDown={press} onPointerUp={end} onPointerCancel={end} onPointerLeave={end} onClick={(e) => e.detail === 0 && onAccept()}>
              <span>Бариста: удерживайте</span>
            </button>
            {failed ? <p role="alert" lang={lang} className="nx-fail">{UI.saveFailed[lang]}</p> : <p className="nx-fine" lang={lang}>{UI.baristaOnly[lang]}</p>}
          </div>
        </div>
      </div>
    </section>
  )
}

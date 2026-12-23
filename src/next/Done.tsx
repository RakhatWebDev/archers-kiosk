// After «Здесь» / «С собой»: the cup from above, where the guest's sign for the day comes out of the foam, then the
// ticket the barista accepts. The order goes to the outbox on the barista's hold only, as on the current kiosk.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { UI, fill, tenge, type Lang } from '../data'
import type { Entry } from '../orders'
import { HOLD_ACCEPT_MS } from '../orderFlow'
import { reduced } from '../fx/loop'
import { SignArt } from './Cut'
import { foam, type Foam } from './foam'
import { Series } from './Recall'
import { GOALS, GOLD, signById, type Visit } from './signs'
import { TX } from './texts'

export function Done({ lang, visit, entry, accepted, failed, onAccept, onNew, onTomorrow }: {
  lang: Lang; visit: Visit; entry: Entry; accepted: boolean; failed: boolean
  onAccept: () => void; onNew: () => void; onTomorrow?: () => void
}) {
  const sign = signById(visit.sign)
  const cv = useRef<HTMLCanvasElement>(null)
  const fx = useRef<Foam | null>(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    const f = foam(cv.current!, sign.art, { still: reduced(), onDrawn: () => setDrawn(true) })
    fx.current = f
    return () => f.dispose()
  }, [sign])

  // the barista's hold: a guest's tap on the button does nothing
  const [holding, setHolding] = useState(false)
  const tm = useRef(0)
  const end = () => { clearTimeout(tm.current); setHolding(false) }
  useEffect(() => () => clearTimeout(tm.current), [])
  const press = (e: PE) => {
    if (e.button > 0 || accepted) return
    setHolding(true)
    clearTimeout(tm.current)
    tm.current = window.setTimeout(() => { setHolding(false); onAccept() }, HOLD_ACCEPT_MS)
  }
  const rub = (e: PE) => { if (!drawn) fx.current?.rub(e.clientX, e.clientY) }

  return (
    <div className={`nx-done ${drawn ? 'drawn' : ''} ${accepted ? 'accepted' : ''}`}>
      <div className="nx-ask" aria-hidden={drawn}>
        <h1>{TX.rubHint[lang]}</h1>
        <p>{TX.rub[lang]}</p>
      </div>
      <div className="nx-saucer" onPointerDown={rub} onPointerMove={rub} onClick={(e) => e.detail === 0 && fx.current?.finish()}>
        <div className="nx-ring">
          <canvas ref={cv} />
          <SignArt sign={sign} className="nx-flat" />
        </div>
      </div>
      {drawn && (
        <div className="nx-result">
          <div className="nx-who" role="status">
            <p>{TX.today[lang]}</p>
            <h1>{[...sign.name[lang]].map((c, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{c === ' ' ? '\u00a0' : c}</span>)}</h1>
            <p>{(sign === GOLD ? TX.goldNote : TX.calls)[lang]}</p>
          </div>
          <div className="nx-day">
            <small>{TX.goal[lang]}<span>{fill(TX.visit[lang], { n: visit.trail.length + 1 })}</span></small>
            <b>{GOALS[visit.goal][lang]}</b>
            <Series trail={visit.trail} lang={lang} />
          </div>
          <div className="nx-ticket" lang="ru">
            <div className="nx-thead"><b>№ {visit.no}</b><span>{entry.name}</span><i>{entry.here ? UI.here.ru : UI.togo.ru}</i></div>
            <ul>{entry.lines.map((l, i) => <li key={i}><b>{l.qty} ×</b> {l.name}{l.ml ? ` ${l.ml} мл` : ''}{l.mods.length > 0 && <small>{l.mods.join(', ')}</small>}</li>)}</ul>
            <p className="nx-pay"><span lang={lang}>{UI.payAtBar[lang]}</span><b>{tenge(entry.total)}</b></p>
            {accepted
              ? <p className="nx-stamp" role="status" lang={lang}>{TX.accepted[lang]}</p>
              : (
                <button type="button" className={`nx-btn nx-hold ${holding ? 'is' : ''}`} style={{ '--hold': `${HOLD_ACCEPT_MS}ms` } as CSSProperties}
                  onPointerDown={press} onPointerUp={end} onPointerCancel={end} onPointerLeave={end} onClick={(e) => e.detail === 0 && onAccept()}>
                  <span>Бариста: удерживайте</span>
                </button>
              )}
            {failed && <p role="alert" lang={lang} className="nx-fail">{UI.saveFailed[lang]}</p>}
          </div>
          <p className="nx-tomorrow"><span className="nx-mini"><SignArt sign={sign} /></span>{TX.tomorrow[lang]}</p>
          <div className="nx-doneact">
            <button type="button" className="nx-chip" onClick={onNew}>{(accepted ? UI.done : UI.newOrder)[lang]}</button>
            {onTomorrow && accepted && <button type="button" className="nx-chip" onClick={onTomorrow}>Демо: наступило завтра →</button>}
          </div>
        </div>
      )}
    </div>
  )
}

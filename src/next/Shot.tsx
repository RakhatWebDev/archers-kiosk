// The end of an order, all on one screen: the rider of the rock drawings shoots, the guest's sign comes up in the cup, the
// barista gets the ticket, and «Заказ принят» follows the barista's hold. The order goes to the outbox on that hold only;
// a guest's tap on the button does nothing.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { UI, fill, tenge, type Lang } from '../data'
import type { Entry } from '../orders'
import { HOLD_ACCEPT_MS } from '../orderFlow'
import { reduced } from '../fx/loop'
import { Confetti, Present, Sparks, Trail } from './Behind'
import { useLook } from './looks'
import { SignArt } from './Cut'
import { foam } from './foam'
import { Back } from './Page'
import { Rider } from './Rider'
import { GOLD, SERIES, type Past, type Sign } from './signs'
import { GIFT, TX } from './texts'

const AIM_MS = 1350 // the rider comes in and draws
const FLIGHT_MS = 240
const mid = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }

export function Shot({ lang, entry, sign, step, trail, gift, accepted, failed, onAccept, onEdit, onNew, onClose, onTomorrow, onFifth }: {
  lang: Lang; entry: Entry; sign: Sign; step: number; trail: readonly Past[]; gift: boolean; accepted: boolean; failed: boolean
  onAccept: () => void; onEdit: () => void; onNew: () => void; onClose: () => void
  onTomorrow?: () => void // the demo's own buttons
  onFifth?: () => void
}) {
  const look = useLook().id
  const root = useRef<HTMLElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const cup = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLElement>(null)
  const [act, setAct] = useState<'aim' | 'loosed' | 'hit'>('aim')
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    const still = reduced()
    const f = foam(cv.current!, sign.art, { still, onDrawn: () => setDrawn(true) })
    let off = false
    const hit = () => {
      if (off) return
      f.hit()
      setAct('hit')
    }
    const tm = setTimeout(() => {
      if (still) return hit()
      const a = mid(root.current!.querySelector('.nx-nock')!), b = mid(cup.current!), box = root.current!.getBoundingClientRect()
      const turn = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
      const at = (p: { x: number; y: number }, k: number) => `translate(${p.x - box.left}px,${p.y - box.top}px) rotate(${turn}deg) scale(${k})`
      setAct('loosed')
      arrow.current!.animate([{ transform: at(a, 1), opacity: 1 }, { transform: at(b, 0.7), opacity: 1 }], { duration: FLIGHT_MS, easing: 'ease-out' }).finished.then(hit, () => {})
    }, still ? 0 : AIM_MS)
    return () => { off = true; clearTimeout(tm); f.dispose() }
  }, [sign])

  // the barista's hold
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

  const rows = entry.lines.reduce((n, l) => n + (l.mods.length ? 2 : 1), (entry.note ? 1 : 0) + (gift ? 2 : 0))
  return (
    <section ref={root} className={`nx-show at-${act} ${drawn ? 'drawn' : ''} ${accepted ? 'ok' : ''}`} style={{ '--many': Math.min(4, Math.max(0, rows - 2)) } as CSSProperties}>
      <header>
        {!accepted && <><Back label={UI.editOrder[lang]} onClick={onEdit} /><button type="button" className="nx-chip" onClick={onNew}>{UI.newOrder[lang]}</button></>}
        {accepted && onTomorrow && <button type="button" className="nx-chip nx-demo" onClick={onTomorrow}>Демо: наступило завтра</button>}
        {accepted && onFifth && !gift && <button type="button" className="nx-chip nx-demo" onClick={onFifth}>Пятый визит</button>}
      </header>
      <div className="nx-side">
        <div ref={cup} className="nx-top">
          <canvas ref={cv} />
          <SignArt sign={sign} className="nx-flat" />
        </div>
        <p className="nx-sign-is" aria-hidden={act !== 'hit'}><span>{TX.today[lang]}</span><b>{sign.name[lang]}</b></p>
      </div>
      <div className="nx-main-side">
        <h1 key={String(accepted)} role="status">{accepted ? (entry.name ? fill(UI.orderInName[lang], { n: entry.name }) : UI.orderIn[lang]) : UI.showBarista[lang]}</h1>
        {accepted ? (
          <div className="nx-ticket nx-day">
            {look === 'stakan' && <><Sparks /><b className="nx-label" aria-hidden="true">{TX.thanks[lang]}</b></>}
            <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 25l8 8 16-17" /></svg>
            <b className="nx-no">№ {entry.no}</b>
            <p>{UI.payAtBar[lang]}: {tenge(entry.total)}</p>
            {gift && GIFT && <div className="nx-gift"><Confetti /><Present /><p><span>{TX.surprise[lang]}</span><b>{GIFT.name[lang]}</b><small>{GIFT.how[lang]}</small></p></div>}
            <div className="nx-series" role="img" aria-label={fill(TX.visit[lang], { n: step })}><Trail of={trail} all={SERIES} gift={!!GIFT} /><span>{fill(TX.visit[lang], { n: step })}{GIFT && step < SERIES && <small>{TX.soon[lang]}</small>}</span></div>
            {!gift && <p>{(sign === GOLD ? TX.goldNote : TX.tomorrow)[lang]}</p>}
            <button type="button" className="nx-btn" onClick={onClose}>{UI.done[lang]}</button>
          </div>
        ) : (
          <div className="nx-ticket" lang="ru" inert={act !== 'hit'}>
            <div className="nx-thead"><b className="nx-no">№ {entry.no}</b><span>{[entry.name, entry.here ? UI.here.ru : UI.togo.ru].filter(Boolean).join(', ')}</span></div>
            <ul>{entry.lines.map((l, i) => <li key={i}><b>{l.qty} ×</b> {l.name}{l.ml ? ` ${l.ml} мл` : ''}{l.mods.length > 0 && <small>{l.mods.join(', ')}</small>}</li>)}</ul>
            {entry.note && <p className="nx-note">{entry.note}</p>}
            {gift && GIFT && <p className="nx-give"><Present /><span><b>{GIFT.barista}</b><small>Сомневаетесь? Спросите, что гость брал раньше. Ответ будет после приёма</small></span></p>}
            <p className="nx-pay"><span lang={lang}>{UI.payAtBar[lang]}</span><b>{tenge(entry.total)}</b></p>
            <button type="button" className={`nx-btn nx-main nx-hold ${holding ? 'is' : ''}`} style={{ '--hold': `${HOLD_ACCEPT_MS}ms` } as CSSProperties}
              onPointerDown={press} onPointerUp={end} onPointerCancel={end} onPointerLeave={end} onClick={(e) => e.detail === 0 && onAccept()}>
              <span>Бариста: удерживайте</span>
            </button>
            {failed && <p role="alert" lang={lang} className="nx-fail">{UI.saveFailed[lang]}</p>}
          </div>
        )}
      </div>
      <Rider />
      <i ref={arrow} className="nx-arrow" aria-hidden="true" />
    </section>
  )
}

// The end of an order, all on one screen: the shot, the guest's sign coming up in the cup, the ticket for the barista,
// and «Заказ принят» once the barista has held the button. The order goes to the outbox on that hold only; a guest's
// tap on the button does nothing. Three scenes of the shot (SHOTS) are here to choose one from.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { UI, fill, tenge, type Lang } from '../data'
import type { Entry } from '../orders'
import { HOLD_ACCEPT_MS } from '../orderFlow'
import { reduced } from '../fx/loop'
import { Bow, flyArrow, type Hand } from './Bow'
import { SignArt } from './Cut'
import { foam } from './foam'
import { Back } from './Page'
import { GOLD, SERIES, type Sign } from './signs'
import { TX } from './texts'

/** cup: the bow in the guest's own hands. coin: «алтын қабақ», a gold coin on a horsehair. rider: a rock drawing. */
export const SHOTS = ['cup', 'coin', 'rider'] as const
export type ShotId = (typeof SHOTS)[number]

const HORNS = 'M0 9V-7M0 0C0 -10 -15 -9 -15 0C-15 7 -7 6 -8 1M0 0C0 -10 15 -9 15 0C15 7 7 6 8 1'
/** The saucer's rim: ram's horns (қошқар мүйіз) all the way round. */
const Rim = () => (
  <svg viewBox="-200 -200 400 400" className="nx-rim" aria-hidden="true">
    {Array.from({ length: 24 }, (_, i) => <path key={i} d={HORNS} transform={`rotate(${i * 15}) translate(0 -176)`} />)}
  </svg>
)

/** A rider with a bow the way they were pecked into the rocks of Zhetysu, in a pointed Saka hat. */
const Rider = () => (
  <svg viewBox="-10 0 400 300" className="nx-rider" aria-hidden="true">
    <defs><filter id="nx-peck" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="4" /><feDisplacementMap in="SourceGraphic" scale="9" /></filter></defs>
    <g filter="url(#nx-peck)" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <path d="M80 190Q165 168 262 184" strokeWidth="36" />
      <path d="M256 178Q288 160 302 128" strokeWidth="36" /><path d="M304 122L348 150" strokeWidth="24" /><path d="M298 114L292 90M308 112L310 92" strokeWidth="9" /><path d="M284 112L270 132M272 130L254 148" strokeWidth="9" />
      <path d="M74 186Q34 172 12 204" strokeWidth="11" />
      <g className="nx-legs"><path d="M256 194L302 226L340 210" strokeWidth="13" /><path d="M244 196L272 244L306 262" strokeWidth="13" /></g>
      <g className="nx-legs back"><path d="M88 196L48 232L12 240" strokeWidth="13" /><path d="M104 196L84 250L44 272" strokeWidth="13" /></g>
      <path d="M168 176L176 104" strokeWidth="27" /><path d="M166 172L196 214L176 236" strokeWidth="14" />
      <circle cx="180" cy="76" r="12" fill="currentColor" strokeWidth="6" /><path d="M168 66L192 64L190 20Z" fill="currentColor" strokeWidth="5" />
      <path d="M178 112L226 84" strokeWidth="12" /><path className="nx-elbow" d="M176 112L148 132L190 134" strokeWidth="11" />
      <g transform="translate(230 82) rotate(-58)" strokeWidth="8">
        <path d="M-16 -66C-2 -56 20 -34 20 0C20 34 -2 56 -16 66" />
        <path className="nx-taut" d="M-16 -66L-58 0L-16 66M-58 0H46M34 -9L48 0L34 9" strokeWidth="5" /><path className="nx-slack" d="M-16 -66V66" strokeWidth="5" />
      </g>
    </g>
  </svg>
)

const STUCK: [number, number, number][] = [[-20, 14, -24], [24, -18, 30], [-30, -28, -46], [30, 30, 58], [0, 0, 8]]
/** The series: one arrow in the target for every visit, today's flying in. */
export function Series({ step, lang }: { step: number; lang: Lang }) {
  return (
    <svg viewBox="-100 -112 200 212" className="nx-series" role="img" aria-label={fill(TX.arrow[lang], { n: step })}>
      <circle r="92" fill="#FFF6E9" /><circle r="70" fill="#A3161D" /><circle r="47" fill="#FFF6E9" /><circle r="24" fill="#F5B52E" />
      {STUCK.slice(0, step).map(([x, y, turn], i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${turn})`}>
          <g className={i === step - 1 ? 'now' : ''}><path d="M0 0V-62" stroke="#2A0D10" strokeWidth="6" strokeLinecap="round" /><path d="M0 -44L-11 -54V-76L0 -66L11 -76V-54Z" fill={i === step - 1 ? '#E9582B' : '#5B1A12'} stroke="#2A0D10" strokeWidth="3" strokeLinejoin="round" /></g>
        </g>
      ))}
    </svg>
  )
}

export function Shot({ lang, entry, sign, step, shot, accepted, failed, onAccept, onEdit, onNew, onClose, onTomorrow, onShot }: {
  lang: Lang; entry: Entry; sign: Sign; step: number; shot: ShotId; accepted: boolean; failed: boolean
  onAccept: () => void; onEdit: () => void; onNew: () => void; onClose: () => void
  onTomorrow?: () => void; onShot?: () => void // the demo's own buttons
}) {
  const root = useRef<HTMLElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const cup = useRef<HTMLDivElement>(null)
  const fly = useRef<HTMLDivElement>(null)
  const coin = useRef<HTMLDivElement>(null)
  const hand = useRef<Hand>(null)
  const [act, setAct] = useState<'aim' | 'loosed' | 'hit'>('aim')
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    const still = reduced()
    const f = foam(cv.current!, sign.art, { still, onDrawn: () => setDrawn(true) })
    let off = false
    const tms: number[] = []
    const at = (ms: number, fn: () => void) => void tms.push(window.setTimeout(fn, ms))
    const hit = () => {
      if (off) return
      f.hit()
      setAct('hit')
      cup.current?.animate({ transform: ['none', 'scale(.955) rotate(-1.5deg)', 'scale(1.025) rotate(1deg)', 'scale(.995)', 'none'] }, { duration: 460, easing: 'ease-out' })
    }
    const mid = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
    if (still) at(0, hit)
    else if (shot === 'rider') {
      at(1500, () => {
        const b = root.current!.querySelector('.nx-taut')!, m = mid(b)
        setAct('loosed')
        void flyArrow(fly.current, new DOMRect(m.x - 5, m.y - 45, 10, 90), mid(cup.current!), { scale: 0.7, ms: 260 }).then(hit)
      })
    } else {
      at(300, () => hand.current?.to(1, 560))
      at(980, () => {
        const from = hand.current?.loose()
        setAct('loosed')
        if (shot === 'cup') return void flyArrow(fly.current, from, mid(cup.current!), { scale: 0.2, ms: 230 }).then(hit)
        const c = coin.current!, a = mid(c), b = mid(cup.current!)
        void flyArrow(fly.current, from, a, { scale: 0.34, ms: 200, through: true }).then(() => {
          if (off) return
          c.animate([
            { transform: 'none', easing: 'cubic-bezier(.2,.7,.5,1)' },
            { transform: 'translateY(-70px) scale(1.12) rotateX(540deg)', offset: 0.45, easing: 'cubic-bezier(.5,0,.9,.6)' },
            { transform: `translateY(${b.y - a.y}px) scale(.3) rotateX(1080deg)` },
          ], { duration: 720, fill: 'forwards' }).finished.then(() => { c.style.visibility = 'hidden'; hit() }, () => {})
        })
      })
    }
    return () => { off = true; tms.forEach(clearTimeout); f.dispose() }
  }, [sign, shot])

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
  // the stamped ticket stays for a moment, then gives its place to the target
  const [filed, setFiled] = useState(false)
  useEffect(() => {
    if (!accepted) return
    const id = setTimeout(() => setFiled(true), reduced() ? 0 : 1100)
    return () => clearTimeout(id)
  }, [accepted])

  const rows = entry.lines.reduce((n, l) => n + (l.mods.length ? 2 : 1), entry.note ? 1 : 0)
  return (
    <section ref={root} className={`nx-show is-${shot} at-${act} ${drawn ? 'drawn' : ''} ${accepted ? 'ok' : ''}`} style={{ '--many': Math.min(4, Math.max(0, rows - 2)) } as CSSProperties}>
      <header>
        {!accepted && <Back label={UI.editOrder[lang]} onClick={onEdit} />}
        {onShot && !accepted && <button type="button" className="nx-demo" onClick={onShot}>Демо: выстрел {SHOTS.indexOf(shot) + 1} из {SHOTS.length}</button>}
        {onTomorrow && filed && <button type="button" className="nx-demo" onClick={onTomorrow}>Демо: наступило завтра</button>}
        {!accepted && <button type="button" className="nx-chip" onClick={onNew}>{UI.newOrder[lang]}</button>}
      </header>
      <div className="nx-side">
        <div ref={cup} className="nx-saucer">
          {shot === 'rider' && <svg viewBox="-120 -120 240 240" className="nx-rays" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <path key={i} d={`M0 -104V-${i % 2 ? 112 : 118}`} transform={`rotate(${(i * 360) / 28})`} />)}</svg>}
          <Rim />
          <div className="nx-ring">
            <canvas ref={cv} />
            <SignArt sign={sign} className="nx-flat" />
          </div>
        </div>
        {shot === 'coin' && (
          <div className="nx-hang" aria-hidden="true">
            <i />
            <div ref={coin} className="nx-coin"><svg viewBox="-50 -50 100 100"><circle r="47" fill="#F5B52E" stroke="#7A4A08" strokeWidth="5" /><circle r="36" fill="none" stroke="#7A4A08" strokeWidth="3" strokeDasharray="1 7" strokeLinecap="round" /><path d={HORNS} transform="scale(1.5)" fill="none" stroke="#7A4A08" strokeWidth="4" strokeLinecap="round" /></svg></div>
          </div>
        )}
        <p className="nx-sign-is" aria-hidden={act !== 'hit'}>
          <span>{TX.today[lang]}</span>
          <b>{[...sign.name[lang]].map((c, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{c === ' ' ? '\u00a0' : c}</span>)}</b>
        </p>
      </div>
      <div className="nx-main-side">
        <h1 key={String(accepted)} role="status">
          {accepted && <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" /><path d="M14 25l7 7 14-15" /></svg>}
          {accepted ? (entry.name ? fill(UI.orderInName[lang], { n: entry.name }) : UI.orderIn[lang]) : UI.showBarista[lang]}
        </h1>
        {filed ? (
          <div className="nx-day">
            <Series step={step} lang={lang} />
            <div>
              <h2>№ {entry.no}<small>{UI.payAtBar[lang]}</small></h2>
              <b>{fill(TX.arrow[lang], { n: Math.min(step, SERIES) })}</b>
              <p>{(sign === GOLD ? TX.goldNote : TX.arrows)[lang]}</p>
              <p>{TX.tomorrow[lang]}</p>
            </div>
            <button type="button" className="nx-btn" onClick={onClose}>{UI.done[lang]}</button>
          </div>
        ) : (
          <div className="nx-printer" inert={act !== 'hit' || accepted}>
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
                {accepted && <span className="nx-stamp" aria-hidden="true">Принят</span>}
              </div>
            </div>
          </div>
        )}
      </div>
      {shot === 'rider' ? <Rider /> : <Bow hand={hand} />}
      <div ref={fly} className="nx-fly" aria-hidden="true" />
    </section>
  )
}

// The barista has accepted: the order is in, and the cup draws the guest's sign for the day by itself. The sign is what
// finds this order again on the next visit (Recall.tsx).
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { UI, fill, type Lang } from '../data'
import type { Entry } from '../orders'
import { reduced } from '../fx/loop'
import { SignArt } from './Cut'
import { foam } from './foam'
import { Series } from './Recall'
import { GOALS, GOLD, signById, type Visit } from './signs'
import { TX } from './texts'

export function Done({ lang, visit, entry, onClose, onTomorrow }: { lang: Lang; visit: Visit; entry: Entry; onClose: () => void; onTomorrow?: () => void }) {
  const sign = signById(visit.sign)
  const cv = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => foam(cv.current!, sign.art, { still: reduced(), onDrawn: () => setDrawn(true) }), [sign])
  return (
    <section className={`nx-done ${drawn ? 'drawn' : ''}`}>
      <div className="nx-in" role="status">
        <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" /><path d="M14 25l7 7 14-15" /></svg>
        <h1>{entry.name ? fill(UI.orderInName[lang], { n: entry.name }) : UI.orderIn[lang]}</h1>
        <p>№ {entry.no} · {UI.payAtBar[lang]}</p>
      </div>
      <div className="nx-saucer">
        <div className="nx-ring">
          <canvas ref={cv} />
          <SignArt sign={sign} className="nx-flat" />
        </div>
      </div>
      <div className="nx-result" aria-hidden={!drawn} inert={!drawn}>
        <div className="nx-who">
          <p>{TX.today[lang]}</p>
          <h2>{[...sign.name[lang]].map((c, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{c === ' ' ? '\u00a0' : c}</span>)}</h2>
          <p>{(sign === GOLD ? TX.goldNote : TX.tomorrow)[lang]}</p>
        </div>
        <div className="nx-day">
          <small>{TX.goal[lang]}<span>{fill(TX.visit[lang], { n: visit.trail.length + 1 })}</span></small>
          <b>{GOALS[visit.goal][lang]}</b>
          <Series trail={visit.trail} lang={lang} />
        </div>
        <div className="nx-doneact">
          <button type="button" className="nx-btn" onClick={onClose}>{UI.done[lang]}</button>
          {onTomorrow && <button type="button" className="nx-btn ghost" onClick={onTomorrow}>Демо: наступило завтра →</button>}
        </div>
      </div>
    </section>
  )
}

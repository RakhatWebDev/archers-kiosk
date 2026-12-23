// «Уже были у нас?»: the guest taps last time's sign, picks the order out of a few, says how the goal went, and
// orders the same again in one more tap. No phone, no name, no password.
import { useState, type CSSProperties } from 'react'
import { bizDay } from '../discount'
import { UI, fill, productById, serverNow, tenge, type Lang } from '../data'
import { Cut, SignArt } from './Cut'
import { Page } from './Page'
import { colorOf } from './palette'
import { GOALS, GOLD, SERIES, SIGNS, bySign, signById, type Sign, type Visit } from './signs'
import { lineText } from './lineText'
import { TX } from './texts'

const DAY = 86_400_000
const when = (v: Visit, now: number, lang: Lang) => {
  const n = Math.round((Date.parse(bizDay(now)) - Date.parse(v.day)) / DAY)
  return n <= 0 ? TX.todayW[lang] : n === 1 ? TX.yesterday[lang] : fill(TX.daysAgo[lang], { n })
}

/** The target and its arrow: hit lands in the gold, miss flies past. */
export function Target({ hit }: { hit: boolean | null }) {
  return (
    <svg viewBox="0 0 200 200" className={`nx-target ${hit === null ? '' : hit ? 'hit' : 'miss'}`} aria-hidden="true">
      <circle cx="100" cy="108" r="80" fill="#fff" /><circle cx="100" cy="108" r="62" fill="#A3161D" />
      <circle cx="100" cy="108" r="42" fill="#fff" /><circle cx="100" cy="108" r="22" fill="#F5B52E" />
      <g className="nx-arrow"><path d="M100 108L176 32M160 48V24M160 48H184M171 37V13M171 37H195" fill="none" stroke="#2A0D10" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></g>
    </svg>
  )
}

/** The series: a small target for each of the five visits, the past ones hit or missed. */
export function Series({ trail, lang }: { trail: boolean[]; lang: Lang }) {
  return (
    <div className="nx-series" role="img" aria-label={fill(TX.visit[lang], { n: trail.length + 1 })}>
      {Array.from({ length: SERIES }, (_, i) => (
        <i key={i} className={i < trail.length ? (trail[i] ? 'hit' : 'miss') : i === trail.length ? 'now' : ''}>{i === SERIES - 1 && i > trail.length ? '★' : ''}</i>
      ))}
    </div>
  )
}

export function Recall({ lang, priceOf, onClose, onAnswer, onAgain, onOther }: {
  lang: Lang; priceOf: (v: Visit) => number // 0: nothing of it can be ordered today
  onClose: () => void; onAnswer: (v: Visit, hit: boolean) => void; onAgain: (v: Visit) => void; onOther: () => void
}) {
  const [sign, setSign] = useState<Sign | null>(null)
  const [v, setV] = useState<Visit | null>(null)
  const [hit, setHit] = useState<boolean | null>(null)
  const now = serverNow()
  const found = sign ? bySign(sign.id, now).filter((x) => x.cups.some((c) => productById[c.pid])).slice(0, 6) : []
  const cups = (x: Visit) => x.cups.filter((c) => productById[c.pid])

  if (v) {
    const price = priceOf(v)
    const first = productById[cups(v)[0].pid]
    return (
      <Page key="goal" title={TX.hitQ[lang]} backLabel={UI.back[lang]} onBack={() => { setV(null); setHit(null) }}>
        <div className="nx-goalq">
          <p className="nx-goal">{GOALS[v.goal]?.[lang]}</p>
          <Target hit={hit} />
          {hit === null ? (
            <div className="nx-two">
              <button type="button" className="nx-btn" onClick={() => { setHit(true); onAnswer(v, true) }}>{TX.hit[lang]}</button>
              <button type="button" className="nx-btn ghost" onClick={() => { setHit(false); onAnswer(v, false) }}>{TX.miss[lang]}</button>
            </div>
          ) : (
            <div className="nx-again" role="status">
              <h2>{(hit ? TX.hitSaid : TX.missSaid)[lang]}</h2>
              {price > 0 ? (
                <button type="button" className="nx-btn nx-repeat" onClick={() => onAgain(v)}>
                  <span className="nx-dot" style={{ background: colorOf(first) }}><Cut p={first} small /></span>
                  <span>{TX.again[lang]}<small>{cups(v).map((c) => productById[c.pid].name[lang]).join(', ')} · {tenge(price)}</small></span>
                </button>
              ) : <p className="nx-fine">{TX.gone[lang]}</p>}
              <button type="button" className="nx-btn ghost" onClick={onOther}>{TX.other[lang]}</button>
            </div>
          )}
        </div>
      </Page>
    )
  }
  return (
    <Page key="signs" title={(sign ? TX.whichYours : TX.whoWere)[lang]} lead={!sign && TX.whoHint[lang]} backLabel={UI.back[lang]} onBack={() => (sign ? setSign(null) : onClose())}>
      <div className={`nx-signs ${sign ? 'picked' : ''}`}>
        {[...SIGNS, GOLD].map((s, i) => (
          <button key={s.id} type="button" aria-pressed={sign?.id === s.id} onClick={() => setSign(sign?.id === s.id ? null : s)} style={{ '--i': i } as CSSProperties}>
            <span className="nx-mini"><SignArt sign={s} /></span>{s.name[lang]}
          </button>
        ))}
      </div>
      {sign && found.length === 0 && <p className="nx-lead" role="status">{TX.notFound[lang]}</p>}
      <ul className="nx-found">
        {found.map((x) => (
          <li key={x.id}>
            <button type="button" onClick={() => setV(x)}>
              <span className="nx-pile">{cups(x).slice(0, 3).map((c, i) => <span key={i} className="nx-dot" style={{ background: colorOf(productById[c.pid]) }}><Cut p={productById[c.pid]} small /></span>)}</span>
              <span className="nx-what"><b>{cups(x).map((c) => productById[c.pid].name[lang] + (c.qty > 1 ? ` ×${c.qty}` : '')).join(', ')}</b><small>{[when(x, now, lang), cups(x).length === 1 && lineText(cups(x)[0], lang)].filter(Boolean).join(' · ')}</small></span>
              <span className="nx-mini"><SignArt sign={signById(x.sign)} /></span>
            </button>
          </li>
        ))}
      </ul>
    </Page>
  )
}

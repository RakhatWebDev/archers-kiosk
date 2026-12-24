// «Уже были у нас?»: the guest taps last time's sign, then the order out of a few, and it opens ready to be placed again.
// No phone, no name, no password.
import { useState, type CSSProperties } from 'react'
import { bizDay } from '../discount'
import { PRODUCTS, UI, fill, productById, serverNow, tenge, type Lang } from '../data'
import { Cut, SignArt } from './Cut'
import { Page } from './Page'
import { dye, dyeAt } from './palette'
import { Behind } from './Behind'
import { useLook } from './looks'
import { GOLD, SIGNS, bySign, type Sign, type Visit } from './signs'
import { lineText } from './lineText'
import { TX } from './texts'

const FEW = 6, MANY = 30
const DAY = 86_400_000
const when = (v: Visit, now: number, lang: Lang) => {
  const n = Math.round((Date.parse(bizDay(now)) - Date.parse(v.day)) / DAY)
  return n <= 0 ? TX.todayW[lang] : n === 1 ? TX.yesterday[lang] : fill(TX.daysAgo[lang], { n })
}

export function Recall({ lang, priceOf, onClose, onAgain }: {
  lang: Lang; priceOf: (v: Visit) => number // 0: nothing of it can be ordered today
  onClose: () => void; onAgain: (v: Visit) => void
}) {
  const look = useLook().id
  const [sign, setSign] = useState<Sign | null>(null)
  const now = serverNow()
  const all = sign ? bySign(sign.id, now).filter((x) => x.cups.some((c) => productById[c.pid])) : []
  // a month has many orders with one sign: the newest are shown at once, an older one is found by its drink
  const [had, setHad] = useState<string | null>(null)
  const list = had ? all.filter((x) => x.cups.some((c) => c.pid === had)).slice(0, MANY) : all.slice(0, FEW)
  const drinks = all.length > FEW ? PRODUCTS.filter((p) => all.some((x) => x.cups.some((c) => c.pid === p.id))) : []
  const cups = (x: Visit) => x.cups.filter((c) => productById[c.pid])
  const what = drinks.length > 1 && (
    <div className="nx-had" role="group" aria-label={TX.whatHad[lang]}>
      <h2>{TX.whatHad[lang]}</h2>
      <div>{drinks.map((p) => <button key={p.id} type="button" aria-pressed={had === p.id} onClick={() => setHad(had === p.id ? null : p.id)}>{p.name[lang]}</button>)}</div>
    </div>
  )

  return (
    <Page key="signs" title={(sign ? TX.whichYours : TX.whoWere)[lang]} lead={!sign && TX.whoHint[lang]} backLabel={UI.back[lang]} onBack={() => { if (!sign) return onClose(); setSign(null); setHad(null) }}>
      <div className={`nx-signs ${sign ? 'picked' : ''}`}>
        {[...SIGNS, GOLD].map((s, i) => (
          <button key={s.id} type="button" aria-pressed={sign?.id === s.id} onClick={() => { setSign(sign?.id === s.id ? null : s); setHad(null) }} style={{ ...dyeAt(look, i), '--i': i } as CSSProperties}>
            <span className="nx-mini"><SignArt sign={s} /></span>{s.name[lang]}
          </button>
        ))}
      </div>
      {sign && all.length === 0 && <p className="nx-lead" role="status">{TX.notFound[lang]}</p>}
      {had && what}
      <ul className="nx-found">
        {list.map((x) => {
          const price = priceOf(x)
          return (
          <li key={x.id}>
            <button type="button" disabled={!price} onClick={() => onAgain(x)}>
              <span className="nx-pile">{cups(x).slice(0, 3).map((c, i) => <span key={i} className="nx-dot" style={dye(look, productById[c.pid])}><Behind cat={productById[c.pid].cat} /><Cut p={productById[c.pid]} small /></span>)}</span>
              <span className="nx-what"><b>{cups(x).map((c) => productById[c.pid].name[lang] + (c.qty > 1 ? ` ×${c.qty}` : '')).join(', ')}</b><small>{price ? [when(x, now, lang), cups(x).length === 1 && lineText(cups(x)[0], lang)].filter(Boolean).join(' · ') : TX.gone[lang]}</small></span>
              {price > 0 && <span className="nx-pricetag">{tenge(price)}</span>}
            </button>
          </li>
          )
        })}
      </ul>
      {!had && what}
    </Page>
  )
}

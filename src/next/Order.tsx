// The order on one screen: what is in it, for here or to go, a name if the guest wants one, and «Заказать». A line opens
// its drink again to change it. One tap places the order (the working kiosk asks for a hold).
import { useRef, useState, type CSSProperties } from 'react'
import { PRODUCTS, UI, fill, lineOff, listPrice, productById, tenge, unitPrice, type CartLine, type Lang, type Product } from '../data'
import { suggest } from '../suggest'
import { reduced } from '../fx/loop'
import { Cut } from './Cut'
import { lineText } from './lineText'
import { NameSheet, type Who } from './Name'
import { Page } from './Page'
import { Behind } from './Behind'
import { useLook } from './looks'
import { dye } from './palette'
import { KIND, TX } from './texts'

export function Order({ lang, lines, total, saving, anyOff, who, back, onStep, onEdit, onAdd, onWho, onBack, onPlace }: {
  lang: Lang; lines: CartLine[]; total: number; saving: number; anyOff: boolean; who: Who; back: boolean
  onStep: (key: string, d: 1 | -1) => void; onEdit: (l: CartLine) => void; onAdd: (p: Product) => void; onWho: (w: Partial<Who>) => void; onBack: () => void; onPlace: () => void
}) {
  const look = useLook().id
  const [typing, setTyping] = useState(false)
  const [asked, setAsked] = useState(false) // «Заказать» was tapped before «Здесь / С собой»
  const ways = useRef<HTMLDivElement>(null)
  const place = () => {
    if (who.here !== null) return onPlace()
    setAsked(true)
    if (!reduced()) ways.current?.animate({ transform: ['none', 'translateX(-10px)', 'translateX(8px)', 'translateX(-4px)', 'none'] }, { duration: 340, easing: 'ease-out' })
  }
  /** What it is, for a name that does not say it. */
  const kind = (p: Product) => { const k = KIND[p.cat]?.[lang]; return k && !p.name[lang].toLowerCase().includes(k.toLowerCase()) ? k : undefined }
  const more = suggest(PRODUCTS, lines.map((l) => l.pid))
  return (
    <Page title={UI.yourOrder[lang]} backLabel={UI.menu[lang]} onBack={onBack} back={back} band={lines.map((l) => productById[l.pid])} foot={
      <>
        {anyOff && <p className="nx-fail" role="status">{UI.offNote[lang]}</p>}
        <div className="nx-fin">
          <div ref={ways} className="nx-two" role="group" aria-label={UI.whereQ[lang]}>
            <button type="button" className="nx-way" aria-pressed={who.here === true} onClick={() => onWho({ here: true })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M7 3v3M10 3v3M13 3v3" /></svg>{UI.here[lang]}
            </button>
            <button type="button" className="nx-way" aria-pressed={who.here === false} onClick={() => onWho({ here: false })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1M9 12a3 3 0 0 0 6 0" /></svg>{UI.togo[lang]}
            </button>
          </div>
          <button type="button" className="nx-namebtn" onClick={() => setTyping(true)}>
            <span><b>{who.name || TX.name[lang]}</b><small>{who.note || (who.name ? UI.addNote : UI.optional)[lang]}</small></span>
            <em>{(who.name || who.note ? TX.change : TX.write)[lang]}</em>
          </button>
          <button type="button" className={`nx-btn nx-main ${who.here === null || anyOff ? 'wait' : ''}`} disabled={anyOff} aria-disabled={who.here === null || undefined} onClick={place}>
            <span>{TX.order[lang]}{asked && who.here === null ? <small role="status">{UI.pickWhere[lang]}</small> : saving > 0 && <small>{fill(UI.youSave[lang], { n: tenge(saving) })}</small>}</span>
            <b key={total}>{tenge(total)}</b>
          </button>
        </div>
      </>
    } over={typing && <NameSheet lang={lang} who={who} onWho={onWho} onClose={() => setTyping(false)} />}>
      <ul className="nx-lines">
        {lines.map((l) => {
          const p = productById[l.pid], off = lineOff(l), unit = unitPrice(l), list = listPrice(l)
          return (
            <li key={l.key} className={off ? 'off' : ''}>
              <button type="button" className="nx-line-open" disabled={off} aria-label={fill(UI.editChip[lang], { d: `${p.name[lang]}, ${lineText(l, lang)}` })} onClick={() => onEdit(l)}>
                <span className="nx-dot" style={dye(look, p)}><Behind cat={p.cat} /><Cut p={p} small /></span>
                <span className="nx-what">
                  <b>{p.name[lang]}</b>
                  <small>{off ? UI.soldOut[lang] : [kind(p), lineText(l, lang)].filter(Boolean).join(' · ')}</small>
                  {!off && <span className="nx-sum">{tenge(unit * l.qty)}{list > unit && <s>{tenge(list * l.qty)}</s>}</span>}
                </span>
                {!off && <span className="nx-change">{TX.change[lang]}</span>}
              </button>
              <span className="nx-step">
                <button type="button" aria-label={`${TX.less[lang]}: ${p.name[lang]}`} onClick={() => onStep(l.key, -1)}>−</button>
                <b key={l.qty}>{l.qty}</b>
                <button type="button" aria-label={`${TX.more[lang]}: ${p.name[lang]}`} disabled={off} onClick={() => onStep(l.key, 1)}>+</button>
              </span>
            </li>
          )
        })}
      </ul>
      {more.length > 0 && (
        <>
          <h2 className="nx-low">{UI.moreAsk[lang]}</h2>
          <div className="nx-more">
            {more.map((p, i) => (
              <button key={p.id} type="button" onClick={() => onAdd(p)} style={{ ...dye(look, p), '--i': i } as CSSProperties}>
                <span className="nx-pic"><Behind cat={p.cat} /><Cut p={p} small /></span>
                <span className="nx-tname">{p.name[lang]}</span><small>{kind(p) && `${kind(p)} · `}+{tenge(unitPrice({ pid: p.id, size: 0, mods: [] }))}</small>
              </button>
            ))}
          </div>
        </>
      )}
    </Page>
  )
}

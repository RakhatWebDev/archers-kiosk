// The order: what is in it, and the one question left. «Здесь» or «С собой» places it: there is no separate confirm.
import { PRODUCTS, UI, fill, lineOff, listPrice, productById, tenge, unitPrice, type CartLine, type Lang, type Product } from '../data'
import { suggest } from '../suggest'
import { Cut } from './Cut'
import { lineText } from './lineText'
import { Panel } from './Panel'
import { colorOf } from './palette'
import { TX } from './texts'

export function Order({ lang, lines, total, saving, anyOff, onStep, onAdd, onClose, onPlace }: {
  lang: Lang; lines: CartLine[]; total: number; saving: number; anyOff: boolean
  onStep: (key: string, d: 1 | -1) => void; onAdd: (p: Product) => void; onClose: () => void; onPlace: (here: boolean) => void
}) {
  const more = suggest(PRODUCTS, lines.map((l) => l.pid))
  return (
    <Panel title={UI.yourOrder[lang]} close={UI.menu[lang]} onClose={onClose} foot={
      <>
        <div className="nx-total">
          <span>{UI.total[lang]}{saving > 0 && <small>{fill(UI.youSave[lang], { n: tenge(saving) })}</small>}</span>
          <b key={total}>{tenge(total)}</b>
        </div>
        <p className="nx-where"><b>{TX.whereQ[lang]}</b> {anyOff ? <span role="status">{UI.offNote[lang]}</span> : TX.whereHint[lang]}</p>
        <div className="nx-two">
          <button type="button" className="nx-btn" disabled={anyOff} onClick={() => onPlace(true)}>{UI.here[lang]}</button>
          <button type="button" className="nx-btn" disabled={anyOff} onClick={() => onPlace(false)}>{UI.togo[lang]}</button>
        </div>
        <p className="nx-fine">{UI.payAtBar[lang]}</p>
      </>
    }>
      <ul className="nx-lines">
        {lines.map((l) => {
          const p = productById[l.pid], off = lineOff(l), unit = unitPrice(l), list = listPrice(l)
          return (
            <li key={l.key} className={off ? 'off' : ''}>
              <span className="nx-dot" style={{ background: colorOf(p) }}><Cut p={p} small /></span>
              <span className="nx-what">
                <b>{p.name[lang]}</b>
                <small>{off ? UI.soldOut[lang] : lineText(l, lang)}</small>
                {!off && <span className="nx-sum">{tenge(unit * l.qty)}{list > unit && <s>{tenge(list * l.qty)}</s>}</span>}
              </span>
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
          <h3>{UI.moreAsk[lang]}</h3>
          <div className="nx-more">
            {more.map((p) => (
              <button key={p.id} type="button" onClick={() => onAdd(p)} style={{ '--c': colorOf(p) } as React.CSSProperties}>
                <span className="nx-dot" style={{ background: colorOf(p) }}><Cut p={p} small /></span>
                <span>{p.name[lang]}<small>+ {tenge(unitPrice({ pid: p.id, size: 0, mods: [] }))}</small></span>
              </button>
            ))}
          </div>
        </>
      )}
    </Panel>
  )
}

// The order: what is in it. A line opens its drink again to change it. «Оформить» goes on to Details.tsx.
import type { CSSProperties } from 'react'
import { PRODUCTS, UI, fill, lineOff, listPrice, productById, tenge, unitPrice, type CartLine, type Lang, type Product } from '../data'
import { suggest } from '../suggest'
import { Cut } from './Cut'
import { lineText } from './lineText'
import { Page } from './Page'
import { colorOf, inkOn } from './palette'
import { TX } from './texts'

export function Order({ lang, lines, total, saving, anyOff, back, onStep, onEdit, onAdd, onBack, onNext }: {
  lang: Lang; lines: CartLine[]; total: number; saving: number; anyOff: boolean; back: boolean
  onStep: (key: string, d: 1 | -1) => void; onEdit: (l: CartLine) => void; onAdd: (p: Product) => void; onBack: () => void; onNext: () => void
}) {
  const more = suggest(PRODUCTS, lines.map((l) => l.pid))
  return (
    <Page title={UI.yourOrder[lang]} backLabel={UI.menu[lang]} onBack={onBack} back={back} foot={
      <>
        <div className="nx-total">
          <span>{UI.total[lang]}{saving > 0 && <small>{fill(UI.youSave[lang], { n: tenge(saving) })}</small>}</span>
          <b key={total}>{tenge(total)}</b>
        </div>
        {anyOff && <p className="nx-fail" role="status">{UI.offNote[lang]}</p>}
        <button type="button" className="nx-btn nx-main" disabled={anyOff} onClick={onNext}>{UI.checkout[lang]}</button>
      </>
    }>
      <ul className="nx-lines">
        {lines.map((l) => {
          const p = productById[l.pid], off = lineOff(l), unit = unitPrice(l), list = listPrice(l)
          return (
            <li key={l.key} className={off ? 'off' : ''}>
              <button type="button" className="nx-line-open" disabled={off} aria-label={fill(UI.editChip[lang], { d: `${p.name[lang]}, ${lineText(l, lang)}` })} onClick={() => onEdit(l)}>
                <span className="nx-dot" style={{ background: colorOf(p) }}><Cut p={p} small /></span>
                <span className="nx-what">
                  <b>{p.name[lang]}</b>
                  <small>{off ? UI.soldOut[lang] : lineText(l, lang)}</small>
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
          <h2>{UI.moreAsk[lang]}</h2>
          <div className="nx-more">
            {more.map((p, i) => (
              <button key={p.id} type="button" onClick={() => onAdd(p)} style={{ background: colorOf(p), color: inkOn(colorOf(p)), '--i': i } as CSSProperties}>
                <span className="nx-pic"><Cut p={p} small /></span>
                <span className="nx-tname">{p.name[lang]}</span><small>+ {tenge(unitPrice({ pid: p.id, size: 0, mods: [] }))}</small>
              </button>
            ))}
          </div>
        </>
      )}
    </Page>
  )
}

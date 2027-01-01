// The order on one screen: what is in it, for here or to go, a name if the guest wants one, and «Заказать». A line opens
// its drink again to change it. One tap places the order (the working kiosk asks for a hold).
// The guest does not have to guess what comes next: the words over the buttons say it, and a light lies around what is to be
// touched. When that is done the light goes over to the next thing, and the eye goes with it.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { PRODUCTS, UI, fill, lineOff, lineSize, listPrice, modById, productById, tenge, unitPrice, type CartLine, type Lang, type Product } from '../data'
import { suggest } from '../suggest'
import { reduced } from '../fx/loop'
import { Cut } from './Cut'
import { lineText } from './lineText'
import { NameSheet, type Who } from './Name'
import { Page } from './Page'
import { Behind } from './Behind'
import { useLook } from './looks'
import { dye } from './palette'
import { ny } from './nypics'
import { nz } from './nzpics'
import { useTheme } from './season'
import { standing } from './stand'
import { KIND, TX } from './texts'

type Step = 'where' | 'name' | 'order'
const STEPS: Step[] = ['where', 'name', 'order']
const NAME_MS = 9000 // nobody has to give a name: the light waits on it this long and goes on to «Заказать»

/** What of a line is out today, by name: its size or its add-ons. The drink itself can still be ordered without them. */
function outOf(l: CartLine, lang: Lang) {
  const p = productById[l.pid], ml = lineSize(l)?.ml
  return [
    ...(p.sizes.some((s) => s === lineSize(l)) || !ml ? [] : [`${ml} ${UI.ml[lang]}`]),
    ...l.mods.map((id) => modById[id]).filter((m) => m && (m.off || !p.mods?.includes(m.group))).map((m) => m.name[lang].toLowerCase()),
  ].join(', ')
}

function Light({ step, around }: { step: Step; around: RefObject<HTMLElement | null> }) {
  const ring = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = ring.current!, to = around.current!
    const put = () => {
      const w = to.offsetWidth, h = to.offsetHeight
      Object.assign(el.style, { left: `${to.offsetLeft}px`, top: `${to.offsetTop}px`, width: `${w}px`, height: `${h}px` })
      el.style.setProperty('--wide', String(1 + 22 / w)) // the wave runs off as far to the sides as it does up and down
      el.style.setProperty('--high', String(1 + 22 / h))
    }
    put()
    const ro = new ResizeObserver(put)
    ro.observe(to)
    ro.observe(to.offsetParent!)
    return () => ro.disconnect()
  }, [step, around])
  return <i ref={ring} className="nx-light" aria-hidden="true"><i key={step} /></i>
}

export function Order({ lang, lines, total, saving, anyOff, who, back, onStep, onEdit, onAdd, onWho, onBack, onPlace }: {
  lang: Lang; lines: CartLine[]; total: number; saving: number; anyOff: boolean; who: Who; back: boolean
  onStep: (key: string, d: 1 | -1) => void; onEdit: (l: CartLine) => void; onAdd: (p: Product) => void; onWho: (w: Partial<Who>) => void; onBack: () => void; onPlace: () => void
}) {
  const look = useLook().id, theme = useTheme(), newYear = theme === 'newyear'
  const pics = newYear ? { here: ny('mug'), togo: ny('bag') } : theme === 'nauryz' ? { here: nz('kese'), togo: nz('bag') } : null
  const [typing, setTyping] = useState(false)
  const [asked, setAsked] = useState(false) // «Заказать» was tapped before «Здесь / С собой»
  const [named, setNamed] = useState(false) // the guest has been asked for a name
  const ways = useRef<HTMLDivElement>(null), name = useRef<HTMLButtonElement>(null), main = useRef<HTMLButtonElement>(null)
  const step: Step = who.here === null ? 'where' : who.name || named ? 'order' : 'name'
  useEffect(() => {
    if (step !== 'name' || typing) return
    const t = setTimeout(() => setNamed(true), NAME_MS)
    return () => clearTimeout(t)
  }, [step, typing])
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
      <div className={`nx-fin at-${anyOff ? 'off' : step}`}>
        <p className={`nx-now ${anyOff || (asked && step === 'where') ? 'loud' : ''}`} role="status">
          <span key={anyOff ? 'off' : step}>{anyOff ? UI.offNote[lang] : step === 'where' ? UI.pickWhere[lang] : step === 'name' ? TX.thenName[lang] : TX.thenOrder[lang]}</span>
          {!anyOff && <span className="nx-dots" aria-hidden="true">{STEPS.map((s) => <i key={s} className={STEPS.indexOf(s) < STEPS.indexOf(step) ? 'done' : s === step ? 'on' : ''} />)}</span>}
        </p>
        <div ref={ways} className="nx-two" role="group" aria-label={UI.whereQ[lang]}>
          <button type="button" className="nx-way" aria-pressed={who.here === true} onClick={() => onWho({ here: true })}>
            {pics ? <img src={pics.here} alt="" decoding="async" draggable={false} /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M7 3v3M10 3v3M13 3v3" /></svg>}{UI.here[lang]}
          </button>
          <button type="button" className="nx-way" aria-pressed={who.here === false} onClick={() => onWho({ here: false })}>
            {pics ? <img src={pics.togo} alt="" decoding="async" draggable={false} /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1M9 12a3 3 0 0 0 6 0" /></svg>}{UI.togo[lang]}
          </button>
        </div>
        <button ref={name} type="button" className="nx-namebtn" onClick={() => setTyping(true)}>
          <span><b className={newYear && who.name ? 'hand' : undefined}>{who.name || TX.name[lang]}</b><small>{who.note || (who.name ? UI.addNote : UI.optional)[lang]}</small></span>
          <em>{(who.name || who.note ? TX.change : TX.write)[lang]}</em>
        </button>
        <button ref={main} type="button" className={`nx-btn nx-main ${who.here === null || anyOff ? 'wait' : ''}`} disabled={anyOff} aria-disabled={who.here === null || undefined} onClick={place}>
          <span>{TX.order[lang]}{saving > 0 && <small>{fill(UI.youSave[lang], { n: tenge(saving) })}</small>}</span>
          <b key={total}>{tenge(total)}</b>
        </button>
        {!anyOff && <Light step={step} around={step === 'where' ? ways : step === 'name' ? name : main} />}
      </div>
    } over={typing && <NameSheet lang={lang} who={who} onWho={onWho} onClose={() => { setTyping(false); setNamed(true) }} />}>
      <ul className="nx-lines">
        {lines.map((l) => {
          const p = productById[l.pid], off = lineOff(l), unit = unitPrice(l), list = listPrice(l)
          const less = off && !p.off ? outOf(l, lang) : '' // the drink is on sale, a part of it is not: it opens, to be ordered without that part
          return (
            <li key={l.key} className={less ? 'part' : off ? 'off' : ''}>
              <button type="button" className="nx-line-open" disabled={p.off} aria-label={fill(UI.editChip[lang], { d: `${p.name[lang]}, ${lineText(l, lang)}` })} onClick={() => onEdit(l)}>
                <span className="nx-dot" style={{ ...dye(look, p), ...standing(p) }}><Behind cat={p.cat} /><Cut p={p} small /></span>
                <span className="nx-what">
                  <b>{p.name[lang]}</b>
                  <small>{less ? `${UI.soldOut[lang]}: ${less}` : off ? UI.soldOut[lang] : [kind(p), lineText(l, lang)].filter(Boolean).join(' · ')}</small>
                  {!off && <span className="nx-sum">{tenge(unit * l.qty)}{list > unit && <s>{tenge(list * l.qty)}</s>}</span>}
                </span>
                {!p.off && <span className="nx-change">{TX.change[lang]}</span>}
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
              <button key={p.id} type="button" onClick={() => onAdd(p)} style={{ ...dye(look, p), ...standing(p), '--i': i } as CSSProperties}>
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

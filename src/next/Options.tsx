// A drink's own screen, under its stage: size, milk, syrup and extras, all open at once. Nothing hides behind a button.
import { GROUPS, MODS, UI, fill, modById, pctNow, sizePrice, tenge, toggleMod, type Lang, type Product } from '../data'
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { reduced } from '../fx/loop'
import { useLook } from './looks'
import { groupsOf, makeRoom, rowsOf } from './makeRoom'
import { modColor } from './palette'
import { TX } from './texts'

export function Options({ p, lang, size, mods, price, full, left, edit, onSize, onMods, onAdd }: {
  p: Product; lang: Lang; size: number; mods: string[]; price: number
  full: number // the price without the discount
  left: number // how many more of these the order takes
  edit: boolean // changing a drink that is already in the order
  onSize: (i: number) => void
  onMods: (next: string[], picked: string | null, from: HTMLElement) => void // picked: the option just put in
  onAdd: () => void
}) {
  const groups = groupsOf(p)
  const swatch = (e: HTMLElement) => e.querySelector<HTMLElement>('i') ?? e
  // The pane is dark glass: empty even for a moment, it is a shadow over the screen. So with another drink the options change
  // at once and never fade in. A pane that needs more room grows and uncovers them, one that needs less is short at once.
  // The glass has its new height at once too and rises behind the edge of its box: nothing is laid out or painted on the way.
  // What the drink is stands under its name there (Stage.tsx), so a drink with nothing to choose has no pane at all.
  const glass = useLook().id === 'steklo', none = glass && p.sizes.length < 2 && !groups.length
  const pane = useRef<HTMLDivElement>(null), was = useRef<number | null>(null), grow = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = pane.current!, moving = grow.current?.playState === 'running'
    const old = !moving ? was.current : glass ? was.current! - new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 : el.offsetHeight
    grow.current?.cancel()
    const now = was.current = el.offsetHeight
    el.scrollTop = 0
    el.querySelectorAll('.nx-mods').forEach((e) => (e.scrollLeft = 0))
    if (!glass) makeRoom(el) // the stage starts for its new place at once (Next.tsx)
    if (old === null || now - old < 2 || reduced()) return
    grow.current = el.animate(glass ? { transform: [`translateY(${now - old}px)`, 'none'] } : { height: [`${old}px`, `${now}px`] }, { duration: 420, easing: 'cubic-bezier(.22, .8, .24, 1)' })
    if (!glass) return
    const box = el.parentElement!
    box.classList.add('grows')
    grow.current.finished.then(() => box.classList.remove('grows'), () => {}) // cut short by the next drink: its own growth takes over
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- a drink's own pane, not a look's
  }, [p.id])
  useLayoutEffect(() => { if (grow.current?.playState !== 'running') was.current = pane.current!.offsetHeight })
  return (
    <>
      <div className={`nx-optbox ${none ? 'none' : ''}`}><div ref={pane} className="nx-optbody">
        <p className="nx-desc" role="status"><span className="sr-only">{p.name[lang]}. </span>{p.desc[lang]}</p>
        {p.sizes.length > 1 ? (
          <div className="nx-sizes" style={{ '--n': p.sizes.length, '--at': size } as CSSProperties}>
            <i />
            {p.sizes.map((s, i) => <button key={i} type="button" aria-pressed={i === size} onClick={() => onSize(i)}>{s.ml ? `${s.ml} ${UI.ml[lang]}` : i + 1}{glass && <small>{tenge(sizePrice(p, i))}{pctNow(p) > 0 && <s>{tenge(s.price)}</s>}</small>}</button>)}
          </div>
        ) : p.sizes[0].ml ? <p className="nx-one">{p.sizes[0].ml} {UI.ml[lang]}</p> : null}
        {groups.map((g) => (
          <div key={g} role="group" aria-label={GROUPS[g].name[lang]}>
            <h2>{GROUPS[g].name[lang]}{GROUPS[g].max > 1 && <small>{GROUPS[g].max === 2 ? UI.upToTwo[lang] : fill(UI.upToN[lang], { n: GROUPS[g].max })}</small>}</h2>
            <div className="nx-mods" style={{ '--in-row': rowsOf(g).inRow } as CSSProperties}>
              {g === 'milk' && (
                <button type="button" aria-pressed={!mods.some((m) => modById[m].group === 'milk')}
                  onClick={(e) => { if (mods.some((m) => modById[m].group === 'milk')) onMods(mods.filter((m) => modById[m].group !== 'milk'), 'regular', swatch(e.currentTarget)) }}>
                  <i style={{ background: modColor('regular') }} /><span>{UI.regular[lang]}</span><small>{TX.included[lang]}</small>
                </button>
              )}
              {MODS.filter((m) => m.group === g).map((m) => (
                <button key={m.id} type="button" aria-pressed={mods.includes(m.id)} disabled={m.off}
                  onClick={(e) => onMods(toggleMod(mods, m.id), mods.includes(m.id) ? null : m.id, swatch(e.currentTarget))}>
                  <i style={{ background: modColor(m.id) }} /><span>{m.name[lang]}</span><small>{m.off ? UI.notToday[lang] : `+${tenge(m.price)}`}</small>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div></div>
      <button type="button" className="nx-btn nx-add" disabled={left <= 0} onClick={onAdd}>
        {left <= 0 ? UI[p.off ? 'soldOut' : 'noMore'][lang] : <><span>{(edit ? UI.save : TX.add)[lang]}</span><b key={price}>{full > price && <s>{tenge(full)}</s>}{tenge(price)}</b></>}
      </button>
    </>
  )
}

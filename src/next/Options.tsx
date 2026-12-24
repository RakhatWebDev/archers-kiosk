// A drink's own screen, under its stage: size, milk, syrup and extras, all open at once. Nothing hides behind a button.
import { GROUPS, MODS, UI, fill, modById, tenge, toggleMod, type Lang, type Product } from '../data'
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { reduced } from '../fx/loop'
import { modColor } from './palette'
import { TX } from './texts'

export function Options({ p, lang, size, mods, price, left, edit, onSize, onMods, onAdd }: {
  p: Product; lang: Lang; size: number; mods: string[]; price: number
  left: number // how many more of these the order takes
  edit: boolean // changing a drink that is already in the order
  onSize: (i: number) => void
  onMods: (next: string[], picked: string | null, from: HTMLElement) => void // picked: the option just put in
  onAdd: () => void
}) {
  const groups = (p.mods ?? []).filter((g) => MODS.some((m) => m.group === g && !m.off))
  const swatch = (e: HTMLElement) => e.querySelector<HTMLElement>('i') ?? e
  // The pane is dark glass: empty even for a moment, it is a shadow over the screen. So with another drink the options change
  // at once and never fade in. A pane that needs more room grows and uncovers them, one that needs less is short at once.
  const pane = useRef<HTMLDivElement>(null), was = useRef(0), grow = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = pane.current!, moving = grow.current?.playState === 'running', old = moving ? el.offsetHeight : was.current
    grow.current?.cancel()
    const now = was.current = el.offsetHeight
    el.scrollTop = 0
    el.querySelectorAll('.nx-mods').forEach((e) => (e.scrollLeft = 0))
    el.closest<HTMLElement>('.nx')!.style.setProperty('--opt', `${el.parentElement!.offsetHeight}px`) // the stage starts for its new place at once (Next.tsx)
    if (!old || now - old < 2 || reduced()) return
    grow.current = el.animate([{ height: `${old}px` }, { height: `${now}px` }], { duration: 420, easing: 'cubic-bezier(.22, .8, .24, 1)' })
  }, [p.id])
  useLayoutEffect(() => { if (grow.current?.playState !== 'running') was.current = pane.current!.offsetHeight })
  return (
    <>
      <div ref={pane} className="nx-optbody">
        <p className="nx-desc" role="status"><span className="sr-only">{p.name[lang]}. </span>{p.desc[lang]}</p>
        {p.sizes.length > 1 ? (
          <div className="nx-sizes" style={{ '--n': p.sizes.length, '--at': size } as CSSProperties}>
            <i />
            {p.sizes.map((s, i) => <button key={i} type="button" aria-pressed={i === size} onClick={() => onSize(i)}>{s.ml ? `${s.ml} ${UI.ml[lang]}` : i + 1}</button>)}
          </div>
        ) : p.sizes[0].ml ? <p className="nx-one">{p.sizes[0].ml} {UI.ml[lang]}</p> : null}
        {groups.map((g) => (
          <div key={g} role="group" aria-label={GROUPS[g].name[lang]}>
            <h2>{GROUPS[g].name[lang]}{GROUPS[g].max > 1 && <small>{GROUPS[g].max === 2 ? UI.upToTwo[lang] : fill(UI.upToN[lang], { n: GROUPS[g].max })}</small>}</h2>
            <div className="nx-mods">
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
      </div>
      <button type="button" className="nx-btn nx-add" disabled={left <= 0} onClick={onAdd}>
        {left <= 0 ? UI[p.off ? 'soldOut' : 'noMore'][lang] : <><span>{(edit ? UI.save : TX.add)[lang]}</span><b key={price}>{tenge(price)}</b></>}
      </button>
    </>
  )
}

// «Здесь или с собой», the name and the note: the same questions as on the working kiosk, on its own keyboard. One tap
// on «Заказать» places the order (the working kiosk asks for a hold).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NAME_MAX, NOTE_MAX, UI, inventName, tenge, type Lang } from '../data'
import { Keyboard } from '../Keyboard'
import { typeChar } from '../typeChar'
import { reduced } from '../fx/loop'
import { Page } from './Page'
import { TX } from './texts'

export type Who = { here: boolean | null; name: string; note: string }
type FieldId = 'name' | 'note'
const MAX = { name: NAME_MAX, note: NOTE_MAX }

function Field({ id, value, on, lang, onPick, onClear }: { id: FieldId; value: string; on: boolean; lang: Lang; onPick: () => void; onClear: () => void }) {
  const text = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => { if (text.current) text.current.scrollLeft = text.current.scrollWidth }, [value]) // the end being typed stays in view
  const name = id === 'name'
  return (
    <div role="textbox" aria-readonly="true" tabIndex={0} aria-label={(name ? UI.nameQ : UI.addNote)[lang]} data-field={id}
      className={`nk-field ${name ? '' : 'nk-note'} ${on ? 'is-on' : ''}`} onPointerDown={(e) => e.button === 0 && onPick()}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !on) { e.preventDefault(); onPick() } }}>
      <span ref={text} className="nk-text">{value}</span>
      {on && <span key={value.length} className="nk-caret" aria-hidden="true" />}
      {!value && <span className="nk-ph">{(name ? UI.namePh : UI.notePh)[lang]}</span>}
      {value && (
        <button type="button" className="nk-clear" aria-label={(name ? UI.clearName : UI.clearNote)[lang]} onPointerDown={(e) => e.stopPropagation()} onClick={onClear}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
        </button>
      )}
    </div>
  )
}

export function Details({ lang, total, who, back, onWho, onBack, onPlace }: {
  lang: Lang; total: number; who: Who; back: boolean; onWho: (w: Partial<Who>) => void; onBack: () => void; onPlace: () => void
}) {
  const [field, setField] = useState<FieldId>('name')
  const [noteOpen, setNoteOpen] = useState(who.note !== '')
  const ask = useRef<HTMLDivElement>(null)
  // what the keys type into, ahead of the render: two keys in one frame build on each other
  const vals = useRef({ name: who.name, note: who.note })
  useLayoutEffect(() => void (vals.current = { name: who.name, note: who.note }), [who.name, who.note])
  const put = (f: FieldId, v: string) => { vals.current[f] = v; onWho({ [f]: v }) }
  const type = (ch: string): string | null => {
    const cur = vals.current[field]
    if (field === 'name' && ch === ',') return null // the comma key is the note's
    const next = typeChar(cur, ch, MAX[field], field === 'name' ? 'words' : 'sentence')
    if (next === cur) return null
    put(field, next)
    return next.slice(-1)
  }
  const erase = () => {
    const cur = vals.current[field]
    if (cur) put(field, cur.slice(0, -1))
    return cur !== ''
  }
  const invent = () => {
    setField('name')
    put('name', inventName(lang).slice(0, NAME_MAX))
  }
  const place = () => {
    if (who.here !== null) return onPlace()
    ask.current?.scrollIntoView({ block: 'nearest' })
    if (!reduced()) ask.current?.animate({ transform: ['none', 'translateX(-10px)', 'translateX(8px)', 'translateX(-4px)', 'none'] }, { duration: 340, easing: 'ease-out' })
  }

  // a laptop can type on its own keyboard too; no deps: always bound to the current field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (document.activeElement as HTMLElement | null)?.closest('button')) return
      if (e.key === 'Backspace') { e.preventDefault(); erase() }
      else if (e.key.length === 1 && /[\p{L}\d ,-]/u.test(e.key)) { e.preventDefault(); type(e.key) }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const value = who[field]
  return (
    <Page title={UI.whereQ[lang]} backLabel={UI.back[lang]} onBack={onBack} back={back} foot={
      <>
        <p className="nx-need" style={who.here === null ? undefined : { visibility: 'hidden' }}>{UI.pickWhere[lang]}</p>
        <button type="button" className={`nx-btn nx-main ${who.here === null ? 'wait' : ''}`} aria-disabled={who.here === null || undefined} onClick={place}>
          <span>{TX.order[lang]}</span><b>{tenge(total)}</b>
        </button>
      </>
    }>
      <div className="nx-form">
        <div>
          <div ref={ask} className="nx-two">
            <button type="button" className="nx-way" aria-pressed={who.here === true} onClick={() => onWho({ here: true })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M7 3v3M10 3v3M13 3v3" /></svg>{UI.here[lang]}
            </button>
            <button type="button" className="nx-way" aria-pressed={who.here === false} onClick={() => onWho({ here: false })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1M9 12a3 3 0 0 0 6 0" /></svg>{UI.togo[lang]}
            </button>
          </div>
          <h2>{UI.nameQ[lang]}<small>{UI.optional[lang]}</small></h2>
          <div className="nx-namerow">
            <Field id="name" value={who.name} on={field === 'name'} lang={lang} onPick={() => setField('name')} onClear={() => { setField('name'); put('name', '') }} />
            <button type="button" className="nx-chip" onClick={invent}>{UI.invent[lang]}</button>
          </div>
          {noteOpen
            ? <div className="nx-namerow"><Field id="note" value={who.note} on={field === 'note'} lang={lang} onPick={() => setField('note')} onClear={() => { setField('note'); put('note', '') }} /></div>
            : <button type="button" className="nx-plain" onClick={() => { setNoteOpen(true); setField('note') }}>+ {UI.addNote[lang]}</button>}
        </div>
        <div className="nx-keys">
          <Keyboard lang={lang} upper={field === 'name' ? value === '' || /[ -]$/.test(value) : value === ''} full={value.length >= MAX[field]} comma={field === 'note'} onChar={type} onErase={erase} />
        </div>
      </div>
    </Page>
  )
}

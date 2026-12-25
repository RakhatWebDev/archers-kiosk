// The name and the note, on the kiosk's own keyboard. It opens over the order only for a guest who wants it: neither is
// asked for, and the order goes in without them.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NAME_MAX, NOTE_MAX, UI, inventName, type Lang } from '../data'
import { Keyboard } from '../Keyboard'
import { typeChar } from '../typeChar'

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

export function NameSheet({ lang, who, onWho, onClose }: { lang: Lang; who: Who; onWho: (w: Partial<Who>) => void; onClose: () => void }) {
  const [field, setField] = useState<FieldId>('name')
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
  // a laptop can type on its own keyboard too; no deps: always bound to the current field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.key === 'Enter' || e.key === ' ') && (document.activeElement as HTMLElement | null)?.closest('button')) return // that button's own
      if (e.key === 'Escape' || e.key === 'Enter') onClose()
      else if (e.key === 'Backspace') { e.preventDefault(); erase() }
      else if (e.key.length === 1 && /[\p{L}\d ,-]/u.test(e.key)) { e.preventDefault(); type(e.key) }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  const value = who[field]
  const row = (id: FieldId) => (
    <Field id={id} value={who[id]} on={field === id} lang={lang} onPick={() => setField(id)} onClear={() => { setField(id); put(id, '') }} />
  )
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  return (
    <div className="nx-over" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className="nx-type" role="dialog" aria-modal="true" aria-label={UI.nameQ[lang]}>
        <div className="nx-namerow">{row('name')}<button type="button" className="nx-chip" onClick={invent}>{UI.invent[lang]}</button></div>
        <div className="nx-namerow">{row('note')}</div>
        <Keyboard lang={lang} upper={field === 'name' ? value === '' || /[ -]$/.test(value) : value === ''} full={value.length >= MAX[field]} comma={field === 'note'} onChar={type} onErase={erase} />
        <button type="button" className="nx-btn nx-main" onClick={onClose}>{UI.done[lang]}</button>
      </div>
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as PE, type MouseEvent as ME } from 'react'
import type { Lang } from './data'
import { ease, reduced } from './fx/motion'

// The kiosk's own keyboard (from prototype/motion/core/keyboard.js): the system keyboard covers half the iPad and lacks
// easy Kazakh letters. The Cyrillic layout puts the nine Kazakh letters on the top row, where the standard Kazakh layout
// has them, instead of the digits (a name needs no digits). РУС and ҚАЗ share it; the layout key flips Cyrillic ↔ ENG.
// All layouts are four rows tall, so the keyboard never jumps when switched mid-word.
//
//   commit on pointerdown   a letter goes in on touch-down, in touch-down order: two thumbs rolling over each other
//                           can neither swap nor drop letters, and one touch is one letter (the click that follows is
//                           ignored; only a keyboard's click, detail 0, types). .is-down is set in the same handler.
//   callout                 a cream bubble above the finger shows the letter that went in; one per finger from a pool,
//                           shown ≥ 90 ms so a 40 ms tap still flashes it (reduced motion: it just appears).
//   no gaps between targets each key's hit area is its whole pitch (the cap is inset by a transparent border).
//   ⌫                       erases on down; held 450 ms it repeats every 90 ms until the finger lifts or slides 16 px off.
//   geometry                key offsets are read once per layout, lazily on the first touch; no rAF at all.
const CYR = ['ӘІҢҒҮҰҚӨҺ', 'ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ']
const ENG = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']
const SHORT: Record<Lang, string> = { ru: 'РУС', kk: 'ҚАЗ', en: 'ENG' }
const SPACE: Record<Lang, string> = { ru: 'пробел', kk: 'бос орын', en: 'space' }
const REPEAT = { delay: 450, every: 90 }
const POP_MIN = 90 // ms a callout stays up
const SLIDE = 16 // px past ⌫ that stops its repeat
const POOL = 4 // callouts: one per finger

/**
 * Append a typed key. Names capitalise the start and each part after a space or «-» («Анна-Мария»), notes only the
 * first letter («Без сахара»). No leading space, «-» or «,», no doubled separator, never past `max`.
 */
export function typeChar(value: string, ch: string, max: number, caps: 'words' | 'sentence'): string {
  if (value.length >= max) return value
  const sep = /[ -]$/.test(value)
  if (/^[ ,-]$/.test(ch) && (value === '' || sep || (ch === ',' && value.endsWith(',')))) return value
  const upper = value === '' || (caps === 'words' && sep)
  return value + (upper ? ch.toUpperCase() : ch.toLowerCase())
}

type Props = {
  lang: Lang // the guest's language: names the Cyrillic layout (РУС / ҚАЗ) and the space bar
  upper: boolean // the keycaps show the case the next letter takes
  full: boolean // at the limit: the letter keys dim
  comma?: boolean // the note's comma key
  onChar: (ch: string) => string | null // the letter that went in (cased), or null when nothing did
  onErase: () => boolean // false when there was nothing to erase
}

type Down = { key: HTMLElement; pop: Pop | null; at: number; rect: DOMRect | null }
type Pop = { el: HTMLElement; busy: boolean; timer: number }

export function Keyboard({ lang, upper, full, comma, onChar, onErase }: Props) {
  const cyr = lang === 'en' ? 'ru' : lang
  const [lay, setLay] = useState<'cyr' | 'en'>(lang === 'en' ? 'en' : 'cyr')
  const rows = lay === 'en' ? ENG : CYR
  const shown: Lang = lay === 'en' ? 'en' : cyr
  const nk = useRef<HTMLDivElement>(null)
  const cb = useRef({ onChar, onErase })
  useLayoutEffect(() => void (cb.current = { onChar, onErase }))
  const st = useRef({ geo: null as Map<Element, { x: number; top: number }> | null, downs: new Map<number, Down>(), pool: [] as Pop[], rep: 0 })

  const stopRepeat = () => {
    const s = st.current
    clearTimeout(s.rep)
    clearInterval(s.rep)
    s.rep = 0
  }
  function release(id: number) {
    const s = st.current
    const d = s.downs.get(id)
    if (!d) return
    s.downs.delete(id)
    d.key.classList.remove('is-down')
    if (d.pop) {
      const p = d.pop
      p.timer = window.setTimeout(() => {
        p.el.hidden = true
        p.busy = false
      }, Math.max(0, POP_MIN - (performance.now() - d.at)))
    }
    if (d.key.dataset.kb === 'bksp') stopRepeat()
  }

  // a layout flip: the keys under a finger are new, the offsets are stale
  useLayoutEffect(() => {
    const s = st.current
    s.geo = null
    for (const [id, d] of s.downs) if (!d.key.isConnected) release(id)
  }, [lay])

  // the lift can happen anywhere; a resize re-measures; leaving stops the repeat and the callouts' timers
  useEffect(() => {
    const s = st.current
    const up = (e: PointerEvent) => release(e.pointerId)
    const resize = () => void (s.geo = null)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    addEventListener('resize', resize)
    return () => {
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      removeEventListener('resize', resize)
      stopRepeat()
      for (const p of s.pool) clearTimeout(p.timer)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- bound once; everything it calls reads refs
  }, [])

  function pop(key: HTMLElement, ch: string): Pop | null {
    const s = st.current
    if (!s.pool.length) s.pool = [...nk.current!.querySelectorAll<HTMLElement>('.nk-pop')].map((el) => ({ el, busy: false, timer: 0 }))
    const p = s.pool.find((x) => !x.busy)
    const g = s.geo?.get(key)
    if (!p || !g) return null
    clearTimeout(p.timer)
    p.busy = true
    p.el.style.transform = `translate(${g.x}px, ${g.top}px)`
    p.el.firstElementChild!.textContent = ch
    p.el.hidden = false
    if (!reduced()) p.el.firstElementChild!.animate({ transform: ['translateY(10px) scale(.55)', 'none'], opacity: [0, 1] }, { duration: 90, easing: ease.out })
    return p
  }

  function onDown(e: PE<HTMLDivElement>) {
    if (e.button > 0) return
    const key = (e.target as Element).closest<HTMLElement>('[data-kb]')
    const s = st.current
    if (!key || s.downs.has(e.pointerId)) return
    e.preventDefault() // no focus ring, no text selection, no compat mouse events
    if (!s.geo) {
      // one read pass, before anything in this handler writes
      s.geo = new Map()
      for (const k of nk.current!.querySelectorAll<HTMLElement>('.nk-key')) s.geo.set(k, { x: k.offsetLeft + k.offsetWidth / 2, top: k.offsetTop })
    }
    const rect = key.dataset.kb === 'bksp' ? key.getBoundingClientRect() : null
    try {
      key.setPointerCapture(e.pointerId)
    } catch {
      // a scripted pointer has no capture
    }
    key.classList.add('is-down')
    const d: Down = { key, pop: null, at: performance.now(), rect }
    s.downs.set(e.pointerId, d)
    const kind = key.dataset.kb
    if (kind === 'char') {
      const ch = cb.current.onChar(key.dataset.k!)
      if (ch && !/^[ ,-]$/.test(ch)) d.pop = pop(key, ch)
    } else if (kind === 'bksp') {
      stopRepeat()
      cb.current.onErase()
      s.rep = window.setTimeout(() => {
        s.rep = window.setInterval(() => {
          if (!cb.current.onErase()) stopRepeat()
        }, REPEAT.every)
      }, REPEAT.delay)
    } else if (kind === 'layout') setLay((l) => (l === 'en' ? 'cyr' : 'en'))
  }
  function onMove(e: PE<HTMLDivElement>) {
    const s = st.current
    const r = s.downs.get(e.pointerId)?.rect
    if (!r || !s.rep) return
    if (e.clientX < r.left - SLIDE || e.clientX > r.right + SLIDE || e.clientY < r.top - SLIDE || e.clientY > r.bottom + SLIDE) stopRepeat()
  }
  // a hardware keyboard's Enter/Space on a focused key arrives as a click with detail 0; a touch's own click is ignored
  function onClick(e: ME<HTMLDivElement>) {
    const key = (e.target as Element).closest<HTMLElement>('[data-kb]')
    if (!key || e.detail !== 0) return
    if (key.dataset.kb === 'char') cb.current.onChar(key.dataset.k!)
    else if (key.dataset.kb === 'bksp') cb.current.onErase()
    else setLay((l) => (l === 'en' ? 'cyr' : 'en'))
  }

  return (
    <div
      ref={nk}
      className="nk"
      role="group"
      aria-label="Клавиатура"
      data-layout={shown}
      data-case={upper ? 'upper' : 'lower'}
      data-full={full || undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onLostPointerCapture={(e) => release(e.pointerId)}
      onClick={onClick}
    >
      {rows.map((r, i) => (
        <div key={`${lay}${i}`} className={`nk-row${lay === 'cyr' && i === 0 ? ' nk-kz' : ''}`}>
          {[...r].map((k) => (
            <button key={k} type="button" className="nk-key" data-kb="char" data-k={k}>
              {k}
            </button>
          ))}
        </div>
      ))}
      <div className="nk-row">
        <button type="button" className="nk-key nk-lang" data-kb="layout" aria-label={`Раскладка: ${SHORT[shown]}`}>
          <span data-l={cyr}>{SHORT[cyr]}</span>
          <span data-l="en">ENG</span>
        </button>
        {comma && <button type="button" className="nk-key nk-dash" data-kb="char" data-k="," aria-label="Запятая">,</button>}
        <button type="button" className={`nk-key nk-space${comma ? ' nk-space-s' : ''}`} data-kb="char" data-k=" " aria-label={SPACE[shown]}>
          {SPACE[shown]}
        </button>
        <button type="button" className="nk-key nk-dash" data-kb="char" data-k="-" aria-label="Дефис">-</button>
        <button type="button" className="nk-key nk-bksp" data-kb="bksp" aria-label="Стереть">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 5h11v14H9l-6-7z" />
            <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
          </svg>
        </button>
      </div>
      {/* the callouts: React renders the pool once, the handlers only move, fill and show them */}
      {Array.from({ length: POOL }, (_, i) => (
        <div key={i} className="nk-pop" hidden aria-hidden="true">
          <b />
        </div>
      ))}
    </div>
  )
}

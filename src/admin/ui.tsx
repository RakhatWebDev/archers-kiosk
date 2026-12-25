// The admin's small parts: the Supabase type it needs, the photo path, the toast with «Отменить», the confirm dialog with «Отмена» as the default,
// Russian counting words. Plain React; the look is in admin.css (every class there sits under .adm).
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Call } from '../adminMath'
import { photoFiles } from '../photos'

/** What the admin needs of a Supabase client: the real one, or the dev fake. storage: menu photos (bucket menu-photos). */
export type Db = Pick<SupabaseClient, 'from' | 'rpc' | 'storage'>

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}
/** «1 напиток», «3 напитка», «5 напитков»; of them: «после каждых 3 напитков». */
export const nDrinks = (n: number, of = false) => `${n} ${of ? plural(n, 'напитка', 'напитков', 'напитков') : plural(n, 'напиток', 'напитка', 'напитков')}`
export const nOrders = (n: number) => `${n} ${plural(n, 'заказ', 'заказа', 'заказов')}`
export const nCups = (n: number) => `${n} ${plural(n, 'чашка', 'чашки', 'чашек')}`
/** «для 1 напитка», «для 4 напитков». */
export const nGen = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитка' : 'напитков'}`
/** «к 1 напитку», «к 4 напиткам». */
export const nDat = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитку' : 'напиткам'}`
/** A drink's photo, as the kiosk's card shows it: an upload, or the bundled file. */
export const photoUrl = (p: { id: string; photo?: string | null }) => photoFiles({ id: p.id, photo: p.photo ?? undefined })[0]

export const nPrices = (n: number) => `${n} ${plural(n, 'цена', 'цены', 'цен')}`

const ICONS = {
  report: 'M5 20v-8M12 20V4M19 20v-5',
  drinks: 'M6 8h12l-1.3 11a2 2 0 0 1-2 1.8H9.3a2 2 0 0 1-2-1.8zM5 8h14M12 8l1.4-5H16',
  mods: 'M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18',
  splash: 'M4 6.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM10 9l5 3-5 3z',
  settings: 'M4 7.5h8M17 7.5h3M12 7.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M4 16.5h3M12 16.5h8M7 16.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
  journal: 'M12 7.5V12l3 2M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18',
  edit: 'M5 19l1-4L15.6 5.4a1.8 1.8 0 0 1 2.5 0l.5.5a1.8 1.8 0 0 1 0 2.5L9 18z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13M15.5 15.5L20 20',
  more: 'M4.6 12h.8M11.6 12h.8M18.6 12h.8',
}
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => <svg className="a-ico" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>

export type Err = { code?: string; message?: string }
/** The calls one by one, then a re-read. undo: the inverse calls. onError: true when the form shows the error itself. */
export type RunFn = (calls: Call[], text: string, undo?: Call[], onError?: (e: Err) => boolean) => Promise<boolean>

export function Switch({ on, onToggle, label, text, disabled, small }: {
  on: boolean; onToggle: () => void; label: string; text?: ReactNode; disabled?: boolean; small?: boolean
}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} disabled={disabled}
      className={small ? 'a-mini' : 'a-switch'}>
      <span className="a-track"><span className="a-knob" /></span>
      {text !== undefined && <span className="a-lbl" aria-hidden={small ? true : undefined}>{text}</span>}
    </button>
  )
}

export type ToastFn = (text: string, undo?: () => void) => void

/** One toast at a time: 7 s with «Отменить», 3.5 s without. */
export function useToast(): [ToastFn, ReactNode] {
  const [t, setT] = useState<{ text: string; undo?: () => void; n: number } | null>(null)
  const n = useRef(0)
  useEffect(() => {
    if (!t) return
    const id = setTimeout(() => setT(null), t.undo ? 7000 : 3500)
    return () => clearTimeout(id)
  }, [t])
  const show = useCallback<ToastFn>((text, undo) => setT({ text, undo, n: ++n.current }), [])
  const el = (
    <div className="a-toast-wrap" aria-live="polite" aria-atomic="true">
      {t && (
        <div key={t.n} className="a-toast" role="status">
          <span className="a-t-text">{t.text}</span>
          {t.undo && (
            // mousedown keeps the focus where it is: a typed price field must not blur (and save) under this press
            <button type="button" className="a-btn a-btn-ghost a-btn-sm" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { const u = t.undo; setT(null); u?.() }}>Отменить</button>
          )}
        </div>
      )}
    </div>
  )
  return [show, el]
}

export type Ask = { title: string; text: string; yes?: string; no?: string }
export type AskFn = (a: Ask) => Promise<boolean>

/** A modal confirm; «Отмена» has the focus, so Enter or Escape answers no. */
export function useConfirm(): [AskFn, ReactNode] {
  const [a, setA] = useState<(Ask & { done: (ok: boolean) => void }) | null>(null)
  const ref = useRef<HTMLDialogElement>(null)
  const no = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!a || !d) return
    if (!d.open) d.showModal()
    no.current?.focus()
  }, [a])
  const ask = useCallback<AskFn>((q) => new Promise((done) => setA({ ...q, done })), [])
  const answer = (ok: boolean) => {
    if (!a) return
    ref.current?.close()
    setA(null)
    a.done(ok)
  }
  const el = (
    <dialog ref={ref} className="a-ask" aria-labelledby="a-ask-title" onCancel={(e) => { e.preventDefault(); answer(false) }}>
      {a && (
        <>
          <h2 className="a-ask-title" id="a-ask-title">{a.title}</h2>
          <p className="a-ask-text">{a.text}</p>
          <div className="a-ask-actions">
            <button type="button" ref={no} className="a-btn a-btn-ghost" onClick={() => answer(false)}>{a.no ?? 'Отмена'}</button>
            <button type="button" className="a-btn a-btn-primary" onClick={() => answer(true)}>{a.yes ?? 'Да'}</button>
          </div>
        </>
      )}
    </dialog>
  )
  return [ask, el]
}

/** After what had the focus is gone. Where the focus is already elsewhere, it stays there. */
export function focusAgain(el: Element | null | undefined) {
  if (el instanceof HTMLElement && el.isConnected && document.activeElement === document.body) el.focus({ preventScroll: true })
}

/** Esc closes, Tab stays inside, and once it is closed the focus is back on what opened it: for the side panel and the guest view. */
export function useModalKeys(box: RefObject<HTMLElement | null>, onClose: () => void) {
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => focusAgain(opener), [opener])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = box.current
      if (!el || document.querySelector('dialog.a-ask[open]')) return
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
      if (e.key !== 'Tab') return
      const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')].filter((x) => x.offsetParent !== null)
      if (!f.length) return
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [box, onClose])
}

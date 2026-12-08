// The admin's small parts: the Supabase type it needs, the photo path, the toast with «Отменить», the confirm dialog with «Отмена» as the default,
// Russian counting words. Plain React; the look is in admin.css (every class there sits under .adm).
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { photoFiles } from '../photos'

/** What the admin needs of a Supabase client: the real one, or the dev fake. storage: menu photos (bucket menu-photos). */
export type Db = Pick<SupabaseClient, 'from' | 'rpc' | 'storage'>

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}
/** «1 напиток», «3 напитка», «5 напитков». */
export const nDrinks = (n: number) => `${n} ${plural(n, 'напиток', 'напитка', 'напитков')}`
/** «для 1 напитка», «для 4 напитков». */
export const nGen = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитка' : 'напитков'}`
/** «к 1 напитку», «к 4 напиткам». */
export const nDat = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитку' : 'напиткам'}`
/** A drink's photo, as the kiosk's card shows it: an upload, or the bundled file. */
export const photoUrl = (p: { id: string; photo?: string | null }) => photoFiles({ id: p.id, photo: p.photo ?? undefined })[0]

export const nPrices = (n: number) => `${n} ${plural(n, 'цена', 'цены', 'цен')}`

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

/** Esc closes, Tab stays inside: for the side panel and the guest view. */
export function useModalKeys(box: RefObject<HTMLElement | null>, onClose: () => void) {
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

// A full-screen step of the order. Every one has the same way back in the same corner. What is under it is inert
// (Next.tsx), so focus stays inside.
import { useEffect, useRef, type ReactNode } from 'react'
import type { Product } from '../data'
import { Band } from './Behind'
import { Lights } from './NewYear'
import { useTheme } from './season'

export function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="nx-chip nx-back" onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 5l-7 7 7 7" /></svg>{label}
    </button>
  )
}

/** back: this step was reached by going back, so it comes in from the left. band: the drinks the head is made of. over: what lies on
 *  top of the step. */
export function Page({ title, backLabel, onBack, back = false, band, children, foot, over }: {
  title: string; backLabel: string; onBack: () => void; back?: boolean; band?: readonly Product[]; children: ReactNode; foot?: ReactNode; over?: ReactNode
}) {
  const h = useRef<HTMLHeadingElement>(null), newYear = useTheme() === 'newyear'
  useEffect(() => h.current?.focus({ preventScroll: true }), [])
  return (
    <section className={`nx-page ${back ? 'back' : ''}`} aria-label={title}>
      <header inert={!!over}><Band of={band} />{newYear && <Lights late />}<Back label={backLabel} onClick={onBack} /></header>
      <div className="nx-body" inert={!!over}>
        <h1 ref={h} tabIndex={-1}>{title}</h1>
        {children}
      </div>
      {foot && <footer inert={!!over}>{foot}</footer>}
      {over}
    </section>
  )
}

// A sheet over the scene, from the bottom. The scene behind it is inert (Next.tsx), so focus stays inside.
import { useEffect, useRef, type ReactNode } from 'react'

export function Panel({ title, close, onClose, children, foot }: { title: string; close: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null)
  useEffect(() => h.current?.focus({ preventScroll: true }), [])
  return (
    <div className="nx-veil" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="nx-panel">
        <header>
          <h2 ref={h} tabIndex={-1}>{title}</h2>
          <button type="button" className="nx-chip" onClick={onClose}>{close}</button>
        </header>
        <div className="nx-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

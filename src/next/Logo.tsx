// The sign in the head. Held for HOLD_MS it opens the barista's screen (Crew.tsx); a guest is told nothing about it. The
// ring around the finger (.hold-ring, index.css) is the working kiosk's, so the barista knows it. It answers while a film
// covers it too: the place stays the same.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { createPortal } from 'react-dom'

const HOLD_MS = 1500
const TAP_MS = 500 // longer is a hold given up, not a tap
const SLACK = 10 // px a held finger may wander; past it the menu goes down with the finger (pullMove in Next.tsx)

export function Logo({ onHold, onTap }: { onHold: () => void; onTap?: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const press = useRef({ id: -1, x: 0, y: 0, since: 0, timer: 0 })
  const end = () => {
    clearTimeout(press.current.timer)
    press.current.id = -1
    setAt(null)
  }
  useEffect(() => () => clearTimeout(press.current.timer), [])
  const down = (e: PE) => {
    if (e.button > 0) return
    if (press.current.id !== -1) return end() // a second finger
    const x = e.clientX, y = e.clientY
    press.current = { id: e.pointerId, x, y, since: e.timeStamp, timer: window.setTimeout(() => { end(); onHold() }, HOLD_MS) }
    setAt({ x, y })
  }
  const move = (e: PE) => {
    const p = press.current
    if (e.pointerId === p.id && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLACK) end()
  }
  return (
    <span className={`nx-logo ${at ? 'held' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={end}
      onClick={(e) => { if (e.timeStamp - press.current.since < TAP_MS) onTap?.() }}>
      <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} />
      {at && createPortal(
        <div className="hold-ring" aria-hidden="true" style={{ '--ms': `${HOLD_MS}ms`, transform: `translate3d(${at.x}px,${at.y}px,0)` } as CSSProperties}>
          <i className="hold-a"><b /></i><i className="hold-b"><b /></i>
        </div>, document.body)}
    </span>
  )
}

// The barista takes the order by keeping a finger on this button for a second and a half: a guest's tap does nothing, for an
// order taken by chance is one the barista has not seen. The green runs across the button and the time counts down, so the
// barista sees that the kiosk is with them. A finger lifted too early runs it back; put down again, it goes on from there.
import { useEffect, useRef, useState, type KeyboardEvent as KE, type PointerEvent as PE } from 'react'

export const HOLD_MS = 1_500
const STEP_MS = 500 // the countdown goes by halves of a second
const BACK = 5 // it runs back this many times faster than it came
const TAP_MS = 700 // a touch this short is a guest's tap
/** «1,5 с» */
const secs = (ms: number) => `${(ms / 1000).toLocaleString('ru', { minimumFractionDigits: 1 })} с`

export function Hold({ onDone, onTap }: { onDone: () => void; onTap: () => void }) {
  const bar = useRef<HTMLElement>(null)
  const run = useRef<Animation>(null)
  const hand = useRef<{ id: number; at: number } | null>(null) // the finger on it, -1: a key
  const done = useRef(onDone) // the menu may be read again while the finger is down
  useEffect(() => void (done.current = onDone))
  const [left, setLeft] = useState(0) // how long still to hold; 0: nobody holds it
  const still = () => Math.max(1, Math.ceil((HOLD_MS - Number(run.current!.currentTime)) / STEP_MS)) * STEP_MS
  useEffect(() => {
    const a = bar.current!.animate({ transform: ['translateX(-100%)', 'none'] }, { duration: HOLD_MS, fill: 'both' })
    a.pause()
    a.onfinish = () => {
      if (a.playbackRate < 0) return
      hand.current = null
      done.current()
      setLeft(0)
      a.playbackRate = -BACK // not taken (the iPad's memory is full): the button is ready for another hold
      a.play()
    }
    run.current = a
    return () => a.cancel()
  }, [])
  const holding = left > 0
  useEffect(() => {
    if (!holding) return
    const iv = setInterval(() => setLeft(still()), 100)
    return () => clearInterval(iv)
  }, [holding])
  function press(id: number) {
    if (hand.current) return // a second finger beside the first changes nothing
    const a = run.current!
    hand.current = { id, at: performance.now() }
    a.playbackRate = 1
    a.play()
    setLeft(still())
  }
  function lift(id: number) {
    const h = hand.current, a = run.current!
    if (h?.id !== id) return
    hand.current = null
    setLeft(0)
    if (Number(a.currentTime) > 0) a.playbackRate = -BACK
    else a.pause()
    if (performance.now() - h.at < TAP_MS) onTap()
  }
  const key = (e: KE) => e.key === ' ' || e.key === 'Enter'
  return (
    <button type="button" className={`nx-btn nx-main nx-hold ${holding ? 'is' : ''}`}
      onPointerDown={(e: PE<HTMLElement>) => {
        if (e.button > 0) return
        e.currentTarget.setPointerCapture(e.pointerId) // a finger that slides a little still holds
        press(e.pointerId)
      }}
      onPointerUp={(e) => lift(e.pointerId)} onPointerCancel={(e) => lift(e.pointerId)}
      onKeyDown={(e) => { if (key(e)) { e.preventDefault(); press(-1) } }} onKeyUp={(e) => { if (key(e)) lift(-1) }} onBlur={() => lift(-1)}>
      <i ref={bar} aria-hidden="true" />
      <span>{holding ? 'Бариста: держите ещё' : 'Бариста: удерживайте'}</span><b>{secs(left || HOLD_MS)}</b>
    </button>
  )
}

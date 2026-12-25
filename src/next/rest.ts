// By night nobody looks at the splash: ten minutes after the closing, or after the last touch, it stands still and the iPad
// stays cool.
import { useEffect, useState } from 'react'
import { REST_MS } from '../closed'

/** night: the splash of a closed kiosk is on the screen. */
export function useRest(night: boolean) {
  const [still, setStill] = useState(false)
  useEffect(() => {
    if (!night) return
    let tm = 0
    const wait = () => { tm = window.setTimeout(() => setStill(true), REST_MS) }
    const wake = () => { clearTimeout(tm); setStill(false); wait() }
    wait()
    addEventListener('pointerdown', wake, true)
    return () => { clearTimeout(tm); removeEventListener('pointerdown', wake, true); setStill(false) }
  }, [night])
  return still
}

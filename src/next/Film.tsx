// The film about the coffee shop, in turn with the drinks on the splash of «Стекло». It starts out of black and ends on a
// still picture, so it comes and goes by dissolving. When it cannot play (no codec, no network, the iPad saving its
// battery) it says so at once and the drinks go on without it.
import { useEffect, useRef, useState } from 'react'

const STILL_MS = 1200 // its last picture stays this long
const LATEST_MS = 20_000 // a film that hangs gives the splash back

export function Film({ on, onEnd }: { on: boolean; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  useEffect(() => { end.current = onEnd })
  useEffect(() => {
    const v = el.current
    if (!on || !v) return
    let t = window.setTimeout(() => end.current(), LATEST_MS), off = false
    const over = (ms: number) => { if (off) return; clearTimeout(t); t = window.setTimeout(() => end.current(), ms) }
    const last = () => over(STILL_MS), bad = () => over(0), plays = () => setSeen(true)
    v.addEventListener('ended', last)
    v.addEventListener('error', bad)
    v.addEventListener('playing', plays)
    if (v.error) bad()
    else {
      v.currentTime = 0
      v.play().catch(bad)
    }
    return () => {
      off = true // a play() cut short by pause() also ends in its catch
      clearTimeout(t)
      v.removeEventListener('ended', last)
      v.removeEventListener('error', bad)
      v.removeEventListener('playing', plays)
      v.pause()
      setSeen(false)
    }
  }, [on])
  return (
    <div className={`nx-film ${on && seen ? 'on' : ''}`} aria-hidden="true">
      <video ref={el} src={`${import.meta.env.BASE_URL}rolik/archers.mp4`} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

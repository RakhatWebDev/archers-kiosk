// The films about the coffee shop, in turn with the drinks on the splash of «Стекло»: one after every round of drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one cannot play (no codec, no network, the iPad saving its
// battery) it says so at once and the drinks go on without it.
import { useEffect, useRef, useState } from 'react'

const FILMS = ['s-lukom', 'krasnaya-strela', 'sozvezdie', 'risunok-na-penke'] // public/rolik; 3 to 4, muted, 12 s, about 5 MB each
const GONE_MS = 1000 // the dissolve (.nx-film in steklo.css): the next film is loaded only once this one is out of sight
const STILL_MS = 1200 // its last picture stays this long
const LATEST_MS = 20_000 // a film that hangs gives the splash back

export function Film({ on, onEnd }: { on: boolean; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [at, setAt] = useState(0)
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
      setTimeout(() => setAt((i) => (i + 1) % FILMS.length), GONE_MS)
    }
  }, [on])
  return (
    <div className={`nx-film ${on && seen ? 'on' : ''}`} aria-hidden="true">
      <video ref={el} src={`${import.meta.env.BASE_URL}rolik/${FILMS[at]}.mp4`} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

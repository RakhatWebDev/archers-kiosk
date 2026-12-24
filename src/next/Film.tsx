// The films about the coffee shop, in turn with the drinks on the splash of «Стекло»: one after every round of drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one
// cannot play (no codec, no network, the iPad saving its battery) it says so at once and the drinks go on without it.
import { useEffect, useRef, useState } from 'react'

const WINTER = [11, 0, 1].includes(new Date().getMonth()) // December to February: the snow is not shown in summer
const FILMS = ['s-lukom', 'shelkovyy-put', ...(WINTER ? ['pervyy-sneg'] : []), 'kazakhskiy-chay', 'zhamby', 'krasnaya-strela', 'sozvezdie', 'risunok-na-penke', 'tochnost'] // public/rolik; 3 to 4, muted, 12 to 20 s, about 5 MB each
const GONE_MS = 1000 // the dissolve (.nx-film in steklo.css): the next film is loaded only once this one is out of sight
const STILL_MS = 1200 // its last picture stays this long
const ON_THE_MOVE = /shelkovyy-put|pervyy-sneg/ // the caravan walks and the snow falls to the very end: a picture that stays would be one that froze
const LATEST_MS = 30_000 // a film that hangs gives the splash back: in all, before its first picture, in the middle
const START_MS = 6000
const STALL_MS = 3000
const LOAD_MS = 3500 // the first film waits with its 5 MB until the first drink is on the screen

export function Film({ on, onEnd }: { on: boolean; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [at, setAt] = useState(0)
  const [load, setLoad] = useState(false)
  useEffect(() => { end.current = onEnd })
  useEffect(() => {
    const t = setTimeout(() => setLoad(true), LOAD_MS)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    const v = el.current
    if (!on || !v) return
    let t = window.setTimeout(() => end.current(), START_MS), off = false, shown = false
    const over = (ms: number) => { if (off) return; clearTimeout(t); t = window.setTimeout(() => end.current(), ms) }
    const last = () => over(ON_THE_MOVE.test(v.currentSrc) ? 0 : STILL_MS), bad = () => over(0)
    const plays = () => { shown = true; setSeen(true); over(LATEST_MS) }, waits = () => { if (shown && !v.ended) over(STALL_MS) }
    v.addEventListener('ended', last)
    v.addEventListener('error', bad)
    v.addEventListener('playing', plays)
    v.addEventListener('waiting', waits)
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
      v.removeEventListener('waiting', waits)
      v.pause()
      setSeen(false)
      setTimeout(() => setAt((i) => (i + 1) % FILMS.length), GONE_MS)
    }
  }, [on])
  return (
    <div className={`nx-film ${on && seen ? 'on' : ''}`} aria-hidden="true">
      <video ref={el} src={load ? `${import.meta.env.BASE_URL}rolik/${FILMS[at]}.mp4` : undefined} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

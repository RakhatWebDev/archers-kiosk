// The films about the coffee shop, in turn with the drinks on the splash of «Стекло»: one after every round of drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one
// cannot play (no codec, no network, the iPad saving its battery) it says so at once and the drinks go on without it.
import { useEffect, useRef, useState } from 'react'
import bow from './rolik/s-lukom.mp4'
import silkRoad from './rolik/shelkovyy-put.mp4'
import snow from './rolik/pervyy-sneg.mp4'
import tea from './rolik/kazakhskiy-chay.mp4'
import zhamby from './rolik/zhamby.mp4'
import redArrow from './rolik/krasnaya-strela.mp4'
import qalqan from './rolik/qalqan.mp4'
import stars from './rolik/sozvezdie.mp4'
import puta from './rolik/puta.mp4'
import foam from './rolik/risunok-na-penke.mp4'
import aim from './rolik/tochnost.mp4'

const WINTER = [11, 0, 1].includes(new Date().getMonth()) // December to February: the snow is not shown in summer
// 3 to 4, muted, 16 to 20 s, 4 to 8 MB each. The build names a film by its content (vite.config.ts), so a new version of it
// is a new address: under the old one browsers kept showing the version they had. The three targets of the steppe come by
// distance, 30, 50 and 70 m, with another film between them.
const FILMS = [bow, silkRoad, ...(WINTER ? [snow] : []), tea, zhamby, redArrow, qalqan, stars, puta, foam, aim]
const GONE_MS = 1000 // the dissolve (.nx-film in steklo.css): the next film is loaded only once this one is out of sight
const STILL_MS = 1200 // its last picture stays this long
const ON_THE_MOVE = [silkRoad, snow] // the caravan walks and the snow falls to the very end: a picture that stays would be one that froze
const LATEST_MS = 30_000 // a film that hangs gives the splash back: in all, before its first picture, in the middle
const START_MS = 6000
const STALL_MS = 3000
const LOAD_MS = 3500 // the first film waits with its 5 MB until the first drink is on the screen

/** first: the film the queue starts with, by a part of its file's name */
export function Film({ on, first, onEnd }: { on: boolean; first?: string | null; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [at, setAt] = useState(() => Math.max(0, first ? FILMS.findIndex((f) => f.includes(first)) : 0))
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
    const last = () => over(ON_THE_MOVE.some((f) => v.currentSrc.endsWith(f)) ? 0 : STILL_MS), bad = () => over(0)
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
      <video ref={el} src={load ? FILMS[at] : undefined} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

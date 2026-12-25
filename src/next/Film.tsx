// The films about the coffee shop, in turn with the drinks on the splash of «Стекло»: one after every round of drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one is
// not on the iPad yet (reel.ts) or cannot play (no codec, the iPad saving its battery), the drinks go on without it at once.
import { useEffect, useRef, useState } from 'react'
import { reel, tidy } from './reel'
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
const AGAIN_MS = 5000 // a film that did not come: the next one is asked for after this long

/** ready: the page has its own pictures, so a film's 5 MB no longer keep them waiting. first: a showing of the films, which waits for each;
 *  the queue starts with the one that has this in its file's name */
export function Film({ on, ready, first, onEnd }: { on: boolean; ready: boolean; first?: string | null; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [at, setAt] = useState(() => Math.max(0, first ? FILMS.findIndex((f) => f.includes(first)) : 0))
  const [src, setSrc] = useState<string>()
  const showing = first != null
  useEffect(() => { end.current = onEnd })
  useEffect(() => { if (ready) void tidy(FILMS) }, [ready])
  // one film ahead: a page that is only looked at for a minute does not take all of them
  useEffect(() => {
    if (!ready) return
    let off = false, t = 0, url = ''
    void reel(FILMS[at]).then((film) => {
      if (off) return
      if (film) setSrc(url = URL.createObjectURL(film))
      else t = window.setTimeout(() => setAt((i) => (i + 1) % FILMS.length), AGAIN_MS)
    })
    return () => {
      off = true
      clearTimeout(t)
      setSrc(undefined)
      URL.revokeObjectURL(url)
    }
  }, [ready, at])
  useEffect(() => {
    const v = el.current
    if (!on || !v) return
    if (!src) {
      const t = setTimeout(() => end.current(), showing ? LATEST_MS : 0)
      return () => clearTimeout(t)
    }
    let t = window.setTimeout(() => end.current(), START_MS), off = false, shown = false
    const over = (ms: number) => { if (off) return; clearTimeout(t); t = window.setTimeout(() => end.current(), ms) }
    const last = () => over(ON_THE_MOVE.includes(FILMS[at]) ? 0 : STILL_MS), bad = () => over(0)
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
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- src is this film's own, it changes with at
  }, [on, src])
  return (
    <div className={`nx-film ${on && seen ? 'on' : ''}`} aria-hidden="true">
      <video ref={el} src={src} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

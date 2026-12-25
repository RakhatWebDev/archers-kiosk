// The films about the coffee shop (films.ts), in turn with the drinks on the splash of «Стекло»: one after every few drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one
// cannot play (no codec, no network, the iPad saving its battery) it says so at once and the drinks go on without it.
import { useEffect, useRef, useState } from 'react'
import type { FilmInfo } from './films'

const GONE_MS = 1000 // the dissolve (.nx-film in steklo.css): the next film is loaded only once this one is out of sight
const STILL_MS = 1200 // its last picture stays this long, unless something moves in it to the very end: it would look frozen
const LATEST_MS = 30_000 // a film that hangs gives the splash back: in all, before its first picture, in the middle
const START_MS = 6000
const STALL_MS = 3000
const LOAD_MS = 3500 // the first film waits with its 5 MB until the first drink is on the screen

/** films: the queue. first: the one it starts with, by a part of its id. */
export function Film({ on, films, first, onEnd }: { on: boolean; films: readonly FilmInfo[]; first?: string | null; onEnd: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [last, setLast] = useState<string | null>(null) // the film shown last
  const next = last === null ? films.find((f) => first && f.id.includes(first)) ?? films[0] : films[(films.findIndex((f) => f.id === last) + 1) % films.length]
  const [film, setFilm] = useState(next)
  if (!on && film !== next) setFilm(next) // the owner may change the queue at any time: the film on the screen plays to its end
  const [load, setLoad] = useState(false)
  useEffect(() => { end.current = onEnd })
  useEffect(() => {
    const t = setTimeout(() => setLoad(true), LOAD_MS)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    const v = el.current
    if (!on || !v || !film) return
    let t = window.setTimeout(() => end.current(), START_MS), off = false, shown = false
    const over = (ms: number) => { if (off) return; clearTimeout(t); t = window.setTimeout(() => end.current(), ms) }
    const last = () => over(film.moving ? 0 : STILL_MS), bad = () => over(0)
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
      setTimeout(() => setLast(film.id), GONE_MS)
    }
  }, [on, film])
  return (
    <div className={`nx-film ${on && seen ? 'on' : ''}`} aria-hidden="true">
      <video ref={el} src={load ? film?.src : undefined} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
    </div>
  )
}

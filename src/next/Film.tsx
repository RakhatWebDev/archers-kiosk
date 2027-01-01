// The films about the coffee shop (films.ts), in turn with the drinks on the splash of «Стекло»: one after every few drinks,
// each time the next. They start out of black and end on a still picture, so they come and go by dissolving. When one is
// not on the iPad yet (reel.ts) or cannot play (no codec, the iPad saving its battery), the drinks go on without it at once.
// The owner's own films and photos stand in the same line; a photo stays for as many seconds as he said.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { FILM_SECS } from '../splash'
import type { FilmInfo } from './films'
import { reel, tidy } from './reel'

const BACK_MS = 1500
const GONE_MS = 1000 // the dissolve (.nx-film in steklo.css): the next film is loaded only once this one is out of sight
const STILL_MS = 1200 // its last picture stays this long, unless something moves in it to the very end: it would look frozen
const LATEST_MS = FILM_SECS * 1000 // a film that hangs gives the splash back: in all, before its first picture, in the middle
const START_MS = 6000
const STALL_MS = 3000
const AGAIN_MS = 5000 // a film that did not come: the next one is asked for after this long

/** films: the queue. all: every one the iPad keeps, those that are switched off too. ready: the queue is known, and the page has its own
 *  pictures, so a film's 5 MB no longer keep them waiting. first: a showing of the films, which waits for each; the queue starts with the
 *  one that has this in its id. busy: a guest is ordering, and the next film's 5 MB wait till the splash has been back for a while. */
export function Film({ on, busy = false, films, all, ready, first, onEnd }: {
  on: boolean; busy?: boolean; films: readonly FilmInfo[]; all: readonly FilmInfo[]; ready: boolean; first?: string | null; onEnd: () => void
}) {
  const el = useRef<HTMLVideoElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  const end = useRef(onEnd)
  const [seen, setSeen] = useState(false)
  const [src, setSrc] = useState<string>()
  const [last, setLast] = useState<string | null>(null) // the film shown last, or the one that did not come
  const [tries, setTries] = useState(0) // the owner may leave one film only: it is asked for again too
  const next = last === null ? films.find((f) => first && f.id.includes(first)) ?? films[0] : films[(films.findIndex((f) => f.id === last) + 1) % films.length]
  const [film, setFilm] = useState(next)
  const [free, setFree] = useState(!busy)
  if (busy && free) setFree(false)
  useEffect(() => {
    if (busy) return
    const t = setTimeout(() => setFree(true), BACK_MS)
    return () => clearTimeout(t)
  }, [busy])
  if (!on && free && JSON.stringify(film) !== JSON.stringify(next)) setFilm(next) // the owner may change the queue at any time: the film on the screen plays to its end
  const showing = first != null, kept = all.map((f) => f.src).join(' ')
  useEffect(() => { end.current = onEnd })
  useEffect(() => { if (ready) void tidy(kept.split(' ')) }, [ready, kept])
  // one film ahead: a page that is only looked at for a minute does not take all of them
  useEffect(() => {
    if (!ready || !film) return
    let off = false, t = 0, url = ''
    void reel(film.src, film.photo ? 'image' : 'video').then((data) => {
      if (off) return
      if (data) setSrc(url = URL.createObjectURL(data))
      else t = window.setTimeout(() => { setLast(film.id); setTries((n) => n + 1) }, AGAIN_MS)
    })
    return () => {
      off = true
      clearTimeout(t)
      setSrc(undefined)
      URL.revokeObjectURL(url)
    }
  }, [ready, film, tries])
  useEffect(() => {
    const v = el.current
    if (!on || !v || !film) return
    if (!src) {
      const t = setTimeout(() => end.current(), showing ? LATEST_MS : 0)
      return () => clearTimeout(t)
    }
    let t = window.setTimeout(() => end.current(), START_MS), off = false, shown = false
    const over = (ms: number) => { if (off) return; clearTimeout(t); t = window.setTimeout(() => end.current(), ms) }
    const gone = () => { // what every one of them leaves with
      off = true // a play() cut short by pause() also ends in its catch
      clearTimeout(t)
      setSeen(false)
      setTimeout(() => setLast(film.id), GONE_MS)
    }
    if (film.photo) {
      photo.current!.decode().then(() => { if (!off) { setSeen(true); over(Math.min(film.secs * 1000, LATEST_MS)) } }, () => over(0))
      return gone
    }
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
      gone()
      v.removeEventListener('ended', last)
      v.removeEventListener('error', bad)
      v.removeEventListener('playing', plays)
      v.removeEventListener('waiting', waits)
      v.pause()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- src is this film's own, it changes with it
  }, [on, src])
  const whole = film?.own && !film.at
  return (
    <div className={`nx-film ${film?.own ? 'own' : ''} ${whole ? 'whole' : ''} ${on && seen ? 'on' : ''}`} aria-hidden="true"
      style={{ '--at': film?.at, '--secs': `${film?.secs}s`, '--pic': whole ? `url(${JSON.stringify(film.pic)})` : undefined } as CSSProperties}>
      <video ref={el} hidden={film?.photo} src={film?.photo ? undefined : src} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} />
      {film?.photo && <img ref={photo} src={src} alt="" />}
    </div>
  )
}

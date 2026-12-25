// The owner's own film or photo for the splash. The file is looked at right here (ownFile.ts) and stands on the iPad's screen as it
// will in the shop: what the screen cuts off is seen at once, so he chooses which part stays, or lets it stand there whole. Nothing
// leaves the page before «Сохранить» on it.
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { ownFilm, type FilmInfo } from '../next/films'
import { FILM_SECS } from '../splash'
import { drop, readOwn, type OwnDraft } from './ownFile'
import { carriesFiles, droppedFile } from './photo'
import { nSecs, useModalKeys } from './ui'

const SCREEN = 820 / 1180 // the iPad stands upright
const SECS = [3, 20] // how short and how long a photo may stay
const FAILS: Record<string, string> = {
  kind: 'Подойдёт видео MP4 или MOV, либо фото: JPEG, PNG или WebP.',
  big: 'Видео больше 50 МБ. Обрежьте его в телефоне или сохраните в 1080p и выберите снова.',
  codec: 'iPad такое видео не покажет. Сохраните его как MP4 (H.264) и выберите снова.',
  open: 'Этот браузер не открывает видео. Попробуйте с телефона, на котором оно снято, или сохраните его как MP4 (H.264).',
  photo: 'Не удалось прочитать фото. Подойдёт JPEG, PNG или WebP до 25 МБ.',
}
/** «Моё видео», and «Моё видео 2» when there is one. */
function nameFor(kind: OwnDraft['kind'], taken: string[]) {
  const base = kind === 'photo' ? 'Моё фото' : 'Моё видео'
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`
  return name
}

/** One of his as the iPad's screen has it (.nx-film in next/steklo.css). onShape: its width to its height, once it is open. */
export function Shot({ film: { photo, at, pic }, src, loop, onShape, onEnd, children }: {
  film: FilmInfo; src?: string; loop?: boolean; onShape?: (wide: number) => void; onEnd?: () => void; children?: ReactNode
}) {
  return (
    <div className={`a-shot${at ? '' : ' is-whole'}`} style={{ '--at': at, '--pic': `url(${JSON.stringify(pic)})` } as CSSProperties}>
      {photo
        ? <img src={src} alt="" onLoad={(e) => onShape?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
        : <video src={src} poster={at && pic} autoPlay muted playsInline loop={loop} disablePictureInPicture onEnded={onEnd}
            onLoadedMetadata={(e) => onShape?.(e.currentTarget.videoWidth / e.currentTarget.videoHeight)} />}
      {children}
    </div>
  )
}

export default function OwnPanel({ was, taken, onDone, onRemove, onClose }: {
  was?: OwnDraft // undefined: a new one
  taken: string[] // the names that are there already
  onDone: (own: OwnDraft) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [own, setOwn] = useState(was)
  const [reading, setReading] = useState(false)
  const [err, setErr] = useState('')
  const [over, setOver] = useState(false) // a file is being dragged over
  const [wide, setWide] = useState(SCREEN)
  const [spot, setSpot] = useState<[number, number]>(was?.at ?? [50, 50]) // kept while «Целиком» is tried
  const box = useRef<HTMLElement>(null), input = useRef<HTMLInputElement>(null), open = useRef(true)
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  const set = (next: Partial<OwnDraft>) => setOwn((o) => o && { ...o, ...next })
  /** Lets go of a file that was picked here and is not taken. */
  const forget = (o: OwnDraft | undefined) => { if (o && o.src !== was?.src) drop(o) }
  const close = () => { forget(own); onClose() }
  useModalKeys(box, close)

  async function read(file: File | undefined) {
    if (!file || reading) return
    setErr('')
    setReading(true)
    try {
      const got = await readOwn(file), id = own?.id ?? `own-${Date.now().toString(36)}`
      const next: OwnDraft = { id, name: own && !own.name.startsWith('Моё ') ? own.name : nameFor(got.kind, taken), at: [50, 50], ...got }
      if (!open.current) return drop(next)
      forget(own)
      setSpot([50, 50])
      setOwn(next)
    } catch (e) {
      setErr(FAILS[(e as Error).message] ?? FAILS.open)
    } finally {
      setReading(false)
    }
  }
  function done() {
    if (!own) return
    if (was && was.src !== own.src) drop(was)
    onDone({ ...own, name: own.name.trim() || nameFor(own.kind, taken) })
  }
  const dragging = (on: boolean) => (e: DragEvent) => {
    if (!carriesFiles(e.dataTransfer)) return
    e.preventDefault() // without it the browser refuses the drop
    setOver(on)
  }
  const drag = {
    onDragOver: dragging(true),
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
    onDrop: (e: DragEvent) => { dragging(false)(e); void read(droppedFile(e.dataTransfer)) },
  }

  const sides = wide > SCREEN, cut = 1 - Math.min(wide / SCREEN, SCREEN / wide) // which of its edges the screen cuts off, and how much of it
  const move = (to: number) => { const at: [number, number] = sides ? [to, 50] : [50, to]; setSpot(at); set({ at }) }
  return (
    <>
      <div className="a-scrim" onClick={close} />
      <aside ref={box} className="a-panel" role="dialog" aria-modal="true" aria-labelledby="a-own-title">
        <div className="a-p-head">
          <div>
            <p className="a-p-kicker">Заставка</p>
            <h2 id="a-own-title">{was ? was.name : 'Своё видео или фото'}</h2>
          </div>
          <button type="button" className="a-close" onClick={close} aria-label="Закрыть" autoFocus>×</button>
        </div>
        <div className="a-p-body" {...drag}>
          <input ref={input} type="file" accept="video/mp4,video/quicktime,image/*" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
          <div className={`a-photo${over && !reading ? ' is-over' : ''}`}>
            {over && !reading && <p className="a-photo-drop">Отпустите, чтобы открыть файл</p>}
            {own ? (
              <div className="a-own-seen">
                <Shot key={own.src} film={ownFilm(own)} src={own.src} loop onShape={setWide}><i aria-hidden="true">Заказать</i></Shot>
                <p className="a-cap">Так это будет на iPad в кофейне</p>
              </div>
            ) : (
              <button type="button" className="a-photo-none" disabled={reading} aria-describedby="a-own-err" onClick={() => input.current?.click()}>
                <b>Выберите видео или фото</b>
                <span>Лучше всего подходит то, что снято вертикально. Видео до 50 МБ, на заставке идут первые {FILM_SECS} секунд, без звука.</span>
                <i className="a-btn a-btn-outline a-btn-sm">Выбрать файл</i>
              </button>
            )}
            {reading && <div className="a-photo-wait" role="status"><i aria-hidden="true" /><b>Открываем файл…</b></div>}
            <p className="a-err" id="a-own-err" role="alert">{err}</p>
          </div>

          {own && (
            <>
              {cut > 0.03 && (
                <section className="a-p-sec">
                  <div className="a-p-row">
                    <h3 id="a-own-fit">Как показать</h3>
                    <div className="a-seg" role="group" aria-labelledby="a-own-fit">
                      <button type="button" aria-pressed={!!own.at} onClick={() => set({ at: spot })}>На весь экран</button>
                      <button type="button" aria-pressed={!own.at} onClick={() => set({ at: null })}>Целиком</button>
                    </div>
                  </div>
                  {own.at && (
                    <label className="a-range">
                      <span>Какая часть видна</span>
                      <input type="range" min={0} max={100} value={own.at[sides ? 0 : 1]} onChange={(e) => move(+e.target.value)} />
                      <small aria-hidden="true"><span>{sides ? 'левее' : 'выше'}</span><span>{sides ? 'правее' : 'ниже'}</span></small>
                    </label>
                  )}
                  {own.at && wide > 1 && <p className="a-hint">Снято горизонтально, а iPad стоит вертикально, поэтому видна только часть.</p>}
                </section>
              )}
              <section className="a-p-sec">
                <label className="a-field">
                  <span>Название, видно только здесь</span>
                  <input value={own.name} maxLength={40} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
                </label>
              </section>
              <section className="a-p-sec">
                {own.kind === 'photo' ? (
                  <div className="a-p-row">
                    <h3>Сколько показывать</h3>
                    <span className="a-step">
                      <button type="button" disabled={own.secs <= SECS[0]} onClick={() => set({ secs: own.secs - 1 })} aria-label="Меньше секунд">−</button>
                      <b aria-live="polite">{nSecs(own.secs)}</b>
                      <button type="button" disabled={own.secs >= SECS[1]} onClick={() => set({ secs: own.secs + 1 })} aria-label="Больше секунд">+</button>
                    </span>
                  </div>
                ) : <p>Длится {nSecs(own.secs)}{own.secs > FILM_SECS && `, на заставке пойдут первые ${FILM_SECS}`}. Звука на заставке нет.</p>}
                <button type="button" className="a-btn a-btn-outline a-btn-sm a-own-other" disabled={reading} onClick={() => input.current?.click()}>Выбрать другой файл</button>
              </section>
            </>
          )}
        </div>
        <div className="a-p-foot">
          {was && <button type="button" className="a-btn a-btn-ghost a-btn-danger" disabled={reading} onClick={() => { forget(own); onRemove() }}>Удалить</button>}
          <span className="a-grow" />
          <button type="button" className="a-btn a-btn-ghost a-cancel" onClick={close}>Отмена</button>
          <button type="button" className="a-btn a-btn-primary" disabled={!own || reading} onClick={done}>{was ? 'Готово' : 'Добавить'}</button>
        </div>
      </aside>
    </>
  )
}

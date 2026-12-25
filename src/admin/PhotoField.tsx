// The photo of a drink in its editor. A new one is cut out of its background right here (cutout/), and stands on the kiosk's
// own podium before anything is saved: the owner sees what the guest will. How it stands is a guess of the cutter, so the
// size and the view can be put right by hand. What cannot be cut out goes on with its background.
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Product } from '../data'
import { draft, own } from '../next/own'
import { Podium, Tile } from '../next/Podium'
import type { Pose, Stand } from '../next/stand'
import { cutOut, type CutFail, type Cutout, type Flaw, type Step } from './cutout/cutout'
import { carriesFiles, droppedFile, fits, restand, storedPhoto, toWebp, uploadCut, uploadPhoto } from './photo'
import type { Db } from './ui'

/** keep: as stored. stand: the stored cut-out, standing otherwise. whole: a new photo with its background. */
export type Photo =
  | { kind: 'keep' } | { kind: 'none' } | { kind: 'stand'; stand: Stand }
  | { kind: 'whole'; file: Blob; blob: Blob; url: string }
  | { kind: 'cut'; file: Blob; cut: Cutout; url: string; stand: Stand }

/** The address for save_product: undefined keeps what is stored, null takes the photo away. Throws when the upload fails. */
export async function savePhoto(db: Db, photo: Photo, stored: string | null | undefined, id?: string): Promise<string | null | undefined> {
  switch (photo.kind) {
    case 'keep': return undefined
    case 'none': return null
    case 'stand': return restand(db, stored!, photo.stand, id)
    case 'whole': return uploadPhoto(db, photo.blob, id)
    case 'cut': return uploadCut(db, { ...photo.cut, stand: photo.stand }, id)
  }
}

/** What the kiosk's parts are to show for it. */
function shownPhoto(photo: Photo, stored: string | null | undefined): string | undefined {
  switch (photo.kind) {
    case 'keep': return stored ?? undefined
    case 'none': return undefined
    case 'stand': return draft(stored!, { ...own(stored)!, stand: photo.stand })
    case 'whole': return photo.url
    case 'cut': return draft(photo.url, { ...photo.cut, stand: photo.stand })
  }
}

const STEPS: Record<Step, string> = { load: 'Готовлю инструмент, в первый раз до минуты…', look: 'Ищу напиток на фото…', edge: 'Вырезаю его из фона…' }
const FLAWS: Record<Flaw, string> = {
  edge: 'Стакан обрезан краем снимка. Снимите так, чтобы он был виден целиком, с запасом вокруг.',
  small: 'Напиток на снимке мелкий, на большом экране он будет нечётким. Снимите ближе или загрузите оригинал файла.',
  rough: 'Край мог вырезаться неточно: посмотрите, всё ли на месте. Чище всего выходит на однотонном фоне.',
  wide: 'Похоже, в кадре не один стакан. Лучше снять один напиток, без предметов рядом.',
}
const FAILS: Record<CutFail['why'], string> = {
  photo: 'Не удалось прочитать фото. Подойдёт JPEG, PNG или WebP до 25 МБ',
  empty: 'Напиток на фото не нашёлся, поэтому оно пойдёт вместе с фоном. Попробуйте снимок, где один стакан стоит на однотонном фоне.',
  net: 'На этом устройстве вырезать не получилось, поэтому фото пойдёт вместе с фоном. Попробуйте с компьютера.',
}
const VIEWS: [Pose, string][] = [['low', 'Сбоку'], ['mid', 'Чуть сверху'], ['high', 'Сверху']]
const isUpload = (photo: string | null | undefined) => !!photo && /^(https?:\/\/|blob:)/.test(photo)

export default function PhotoField({ p, stored, photo, onPhoto, step, onStep, busy, db, err, onErr, errId }: {
  p: Product // the drink as it is typed now
  stored: string | null | undefined // products.photo
  photo: Photo
  onPhoto: (photo: Photo) => void
  step: Step | null // a photo is being read: nothing is saved meanwhile
  onStep: (step: Step | null) => void
  busy: boolean
  db: Db
  err: string
  onErr: (text: string) => void
  errId: string
}) {
  const [note, setNote] = useState('') // why the photo kept its background
  const [over, setOver] = useState(false) // a file is being dragged over
  const depth = useRef(0) // dragenter minus dragleave: moving over the area's own children must not blink the outline
  const input = useRef<HTMLInputElement>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  // the preview of a new photo is an object URL: let it go when it is replaced or the panel closes
  const url = 'url' in photo ? photo.url : undefined
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const reading = step !== null
  async function whole(file: Blob) {
    const blob = await toWebp(file)
    onPhoto({ kind: 'whole', file, blob, url: URL.createObjectURL(blob) })
  }
  async function read(file: Blob | undefined, keepGround = false) {
    if (!file) return
    onErr('')
    setNote('')
    onStep('load')
    const quit = stop.current = new AbortController()
    try {
      if (!fits(file)) throw Object.assign(new Error('photo'), { why: 'photo' })
      if (keepGround) return await whole(file)
      try {
        const cut = await cutOut(file, onStep, quit.signal)
        onPhoto({ kind: 'cut', file, cut, url: URL.createObjectURL(cut.big), stand: cut.stand })
      } catch (e) {
        const why = (e as CutFail).why ?? 'net'
        if (why === 'photo') throw e
        await whole(file)
        if (!quit.signal.aborted) setNote(FAILS[why])
      }
    } catch {
      onErr(FAILS.photo)
    } finally {
      onStep(null)
    }
  }
  /** «Убрать фон» for a photo that has it: the one just picked, or the stored one. */
  async function takeOut() {
    if (photo.kind === 'whole') return read(photo.file)
    onStep('load')
    try { await read(await storedPhoto(db, stored!)) } catch { onErr('Не удалось взять фото с сайта. Проверьте интернет и попробуйте ещё раз') } finally { onStep(null) }
  }

  // A file dropped here goes the way of «Загрузить фото». Only drags of files from the computer count; text or a dragged
  // element of the page is left alone.
  const drag = {
    onDragEnter: (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return
      e.preventDefault()
      depth.current++
      setOver(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return
      e.preventDefault() // without it the browser refuses the drop
      e.dataTransfer.dropEffect = reading || busy ? 'none' : 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return
      e.preventDefault()
      depth.current = 0
      setOver(false)
      if (!reading && !busy) void read(droppedFile(e.dataTransfer)) // the button is disabled then: so is the drop
    },
  }
  const inviting = over && !reading && !busy

  const mine = photo.kind === 'keep' ? isUpload(stored) : photo.kind !== 'none' // a photo of the owner's, not the build's
  const cutNow = photo.kind === 'cut' || photo.kind === 'stand' || (photo.kind === 'keep' && !!own(stored))
  const stand: Stand | undefined = photo.kind === 'cut' || photo.kind === 'stand' ? photo.stand : photo.kind === 'keep' ? own(stored)?.stand : undefined
  const setStand = (s: Stand) => onPhoto(photo.kind === 'cut' ? { ...photo, stand: s } : { kind: 'stand', stand: s })
  const seen: Product = { ...p, photo: shownPhoto(photo, stored) }
  const nothing = !mine && p.id === 'new'

  return (
    <div className={`a-photo${inviting ? ' is-over' : ''}`} {...drag}>
      {inviting && <p className="a-photo-drop">Отпустите, чтобы загрузить фото</p>}
      {nothing ? (
        <button type="button" className="a-photo-none" disabled={reading || busy} aria-describedby={errId} onClick={() => input.current?.click()}>
          <b>Фото пока нет</b>
          <span>Напиток сам вырежется из фона и встанет на подставку, как в киоске. Без фото гость увидит рисунок чашки.</span>
          <i className="a-btn a-btn-outline a-btn-sm">Загрузить фото</i>
        </button>
      ) : (
        <div className="a-photo-seen">
          <figure className="a-photo-big"><Podium p={seen} /><figcaption>На экране напитка</figcaption></figure>
          <figure className="a-photo-tile"><div className="nx look-steklo nx-podium"><Tile p={seen} /></div><figcaption>В меню</figcaption></figure>
        </div>
      )}
      {step && (
        <div className="a-photo-wait" role="status">
          <i aria-hidden="true" /><b>{STEPS[step]}</b>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => stop.current?.abort()}>Оставить с фоном</button>
        </div>
      )}

      {stand && (
        <div className="a-stand">
          <label className="a-range">
            <span>Размер в киоске</span>
            <input type="range" min={50} max={100} value={Math.round(stand[1] * 100)} disabled={reading || busy}
              onChange={(e) => setStand([stand[0], +e.target.value / 100, stand[2], stand[3]])} />
            <small><span>чашка</span><span>высокий стакан</span></small>
          </label>
          <div className="a-view">
            <span id={`${errId}-view`}>Как снято</span>
            <div className="a-seg" role="group" aria-labelledby={`${errId}-view`}>
              {VIEWS.map(([v, t]) => (
                <button key={v} type="button" aria-pressed={stand[0] === v} disabled={reading || busy} onClick={() => setStand([v, stand[1], stand[2], stand[3]])}>{t}</button>
              ))}
            </div>
            <small> Подставка повернётся под снимок</small>
          </div>
        </div>
      )}
      {photo.kind === 'cut' && photo.cut.flaws.length > 0 && <ul className="a-photo-flaws">{photo.cut.flaws.map((f) => <li key={f}>{FLAWS[f]}</li>)}</ul>}
      {note && <p className="a-photo-flaws" role="status">{note}</p>}

      <div className="a-photo-acts">
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
        {!nothing && (
          <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={reading || busy} onClick={() => input.current?.click()} aria-describedby={errId}>
            {mine ? 'Заменить фото' : 'Загрузить фото'}
          </button>
        )}
        {mine && !cutNow && !note && <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={reading || busy} onClick={() => void takeOut()}>Убрать фон</button>}
        {photo.kind === 'cut' && <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={reading || busy} onClick={() => void read(photo.file, true)}>Оставить с фоном</button>}
        {mine && <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={reading || busy} onClick={() => { setNote(''); onPhoto({ kind: 'none' }) }}>Убрать фото</button>}
      </div>
      <p className="a-err" id={errId} role="alert">{err}</p>
      <details className="a-tips">
        <summary>Как снять напиток, чтобы он хорошо встал</summary>
        <ul>
          <li>Один напиток в кадре, целиком, с запасом вокруг.</li>
          <li>Однотонный фон, не похожий на стакан цветом: лист ватмана, пустая стена, стол без рисунка.</li>
          <li>Мягкий дневной свет от окна, без вспышки и без солнца прямо на стакан.</li>
          <li>Камера чуть выше стакана, логотип к камере. Все напитки снимайте с одной высоты.</li>
          <li>Без рук, салфеток и других чашек рядом.</li>
          <li>Присылайте оригинал файлом: мессенджер сжимает картинки.</li>
        </ul>
      </details>
    </div>
  )
}

// The owner's own film or photo for the splash, on its way from his phone or computer to the Storage bucket splash (50 MB a
// file; admins only). It is looked at before it leaves the device: whether the iPad plays it, how long it goes, a small picture
// of it for the lists. A new name every time, so the file behind an address never changes.
import { serverNow } from '../data'
import type { OwnFilm } from '../splash'
import { toWebp } from './photo'
import type { Db } from './ui'

/** One of the owner's own as the page has it before «Сохранить». file, small: just picked, so src and pic are addresses of this page. */
export type OwnDraft = OwnFilm & { file?: Blob; small?: Blob }

const MAX_BYTES = 50 * 1024 * 1024
const PLAYS = ['avc1', 'hvc1', 'dvh1'] // what Safari on the iPad plays: H.264 and HEVC, as iPhones and the editors write them
const BIG = 2360 // px, the long side of an iPad's screen
const SMALL = 480
const LOOK_MS = 15_000 // a browser that cannot open a film may never say so
export const PHOTO_SECS = 6
const DAY = 86_400_000

const word = (v: DataView, at: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => v.getUint8(at + i)))
type Box = { type: string; from: number; to: number } // from, to: what is in it
/** The box of an MP4 or a MOV that begins at `at`, out of `size` bytes there are; null: none does. */
function boxAt(v: DataView, at: number, size: number, off = 0): Box | null { // off: where the bytes of `v` begin
  if (at + 8 > size || at - off + 8 > v.byteLength) return null
  let long = v.getUint32(at - off), head = 8
  if (long === 1 && at - off + 16 <= v.byteLength) { long = Number(v.getBigUint64(at - off + 8)); head = 16 }
  if (long === 0) long = size - at
  return long < head ? null : { type: word(v, at - off + 4), from: at + head, to: Math.min(size, at + long) }
}
function boxes(v: DataView, { from, to }: Pick<Box, 'from' | 'to'>, type: string): Box[] {
  const out: Box[] = []
  for (let b = boxAt(v, from, to); b; b = boxAt(v, b.to, to)) if (b.type === type) out.push(b)
  return out
}

/** What a film is written with: the four letters of its picture's codec, and the type of the file. null: it is no MP4 and no MOV.
 *  Only its list of tracks is read, wherever it stands, not the 50 MB. */
export async function inside(file: Blob): Promise<{ codec: string; type: 'video/mp4' | 'video/quicktime' } | null> {
  let type: 'video/mp4' | 'video/quicktime' = 'video/mp4'
  for (let at = 0; ;) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer()), b = boxAt(v, at, file.size, at)
    if (!b) return null
    if (b.type === 'ftyp' && v.byteLength >= 12 && word(v, 8) === 'qt  ') type = 'video/quicktime'
    if (b.type !== 'moov') { at = b.to; continue }
    const m = new DataView(await file.slice(b.from, b.to).arrayBuffer()), all = { from: 0, to: m.byteLength }
    for (const mdia of boxes(m, all, 'trak').flatMap((t) => boxes(m, t, 'mdia'))) {
      const hdlr = boxes(m, mdia, 'hdlr')[0], stsd = boxes(m, mdia, 'minf').flatMap((x) => boxes(m, x, 'stbl')).flatMap((x) => boxes(m, x, 'stsd'))[0]
      if (hdlr && stsd && hdlr.to - hdlr.from >= 12 && stsd.to - stsd.from >= 16 && word(m, hdlr.from + 8) === 'vide') return { codec: word(m, stsd.from + 12), type }
    }
    return null
  }
}

/** How long a film goes, and a small picture out of the middle of it. Throws Error('open') when this browser cannot open it. */
async function look(src: string): Promise<{ secs: number; small: Blob }> {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto' })
  const comes = (event: string) => new Promise<void>((yes, no) => {
    const t = setTimeout(() => no(new Error('open')), LOOK_MS)
    v.addEventListener(event, () => { clearTimeout(t); yes() }, { once: true })
    v.addEventListener('error', () => { clearTimeout(t); no(new Error('open')) }, { once: true })
  })
  try {
    const open = comes('loadedmetadata')
    v.src = src
    await open
    if (!v.videoWidth) throw new Error('open')
    const c = document.createElement('canvas'), k = Math.min(1, SMALL / Math.max(v.videoWidth, v.videoHeight)), g = c.getContext('2d')!
    c.width = Math.max(1, Math.round(v.videoWidth * k))
    c.height = Math.max(1, Math.round(v.videoHeight * k))
    g.fillStyle = '#2B1710' // an iPhone that saves its battery may give no picture: the list has a plain one then
    g.fillRect(0, 0, c.width, c.height)
    const long = Number.isFinite(v.duration) ? v.duration : 0
    try {
      await v.play().catch(() => {}) // Safari on a phone has no picture of a film that was never played
      v.pause()
      const there = comes('seeked')
      v.currentTime = long / 2
      await there
      g.drawImage(v, 0, 0, c.width, c.height)
    } catch { /* the plain one */ }
    const shot = await new Promise<Blob | null>((done) => c.toBlob(done))
    if (!shot) throw new Error('open')
    return { secs: Math.min(999, Math.max(1, Math.round(long))), small: await toWebp(shot, SMALL) }
  } finally {
    v.removeAttribute('src')
    v.load()
  }
}

/** What the page needs of a file the owner picked. Throws Error: 'kind' no film and no photo, 'big' over 50 MB, 'codec' the iPad does
 *  not play it, 'open' this browser does not, 'photo' a photo that cannot be read. */
export async function readOwn(file: File): Promise<Pick<OwnDraft, 'kind' | 'src' | 'pic' | 'secs' | 'file' | 'small'>> {
  if (file.type.startsWith('image/')) {
    const big = await toWebp(file, BIG), small = await toWebp(big, SMALL)
    return { kind: 'photo', src: URL.createObjectURL(big), pic: URL.createObjectURL(small), secs: PHOTO_SECS, file: big, small }
  }
  const film = await inside(file)
  if (!film) throw new Error('kind')
  if (file.size > MAX_BYTES) throw new Error('big')
  if (!PLAYS.includes(film.codec)) throw new Error('codec')
  const body = new Blob([file], { type: film.type }), src = URL.createObjectURL(body) // Storage takes the type of the Blob itself
  try {
    const { secs, small } = await look(src)
    return { kind: 'video', src, pic: URL.createObjectURL(small), secs, file: body, small }
  } catch {
    URL.revokeObjectURL(src)
    throw new Error('open')
  }
}

/** A file that was picked and is not needed any more lets its memory go. */
export function drop({ file, src, pic }: OwnDraft) {
  if (file) for (const url of [src, pic]) URL.revokeObjectURL(url)
}

const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'image/webp': 'webp', 'image/jpeg': 'jpg' }

/** Puts it into Storage, unless it is there already, and gives it back as the setting keeps it. Throws Error('upload') when refused. */
export async function storeOwn(db: Db, { file, small, ...own }: OwnDraft, at = Date.now()): Promise<OwnFilm> {
  if (!file || !small) return own
  const bucket = db.storage.from('splash'), name = `${own.id}-${at.toString(36)}`
  const put = async (path: string, body: Blob) => {
    const { error } = await bucket.upload(path, body, { cacheControl: '31536000', upsert: false })
    if (error) throw new Error('upload')
    return bucket.getPublicUrl(path).data.publicUrl
  }
  const [src, pic] = await Promise.all([put(`${name}.${EXT[file.type]}`, file), put(`${name}-s.${EXT[small.type]}`, small)])
  return { ...own, src, pic }
}

/** Deletes the files that nothing names any more: neither the splash nor its last changes, which «Журнал» can put back. Those of
 *  today stay: another page may be saving them right now. */
export async function sweep(db: Db, now = serverNow()): Promise<void> {
  const bucket = db.storage.from('splash')
  const [files, set, log] = await Promise.all([
    bucket.list('', { limit: 1000 }),
    db.from('settings').select('value').eq('key', 'splash'),
    db.from('admin_events').select('before, after').eq('kind', 'splash').order('id', { ascending: false }).limit(30),
  ])
  if (files.error || set.error || log.error) return
  const named = JSON.stringify([set.data, log.data])
  const gone = files.data.filter((f) => !named.includes(f.name) && Date.parse(f.created_at ?? '') < now - DAY).map((f) => f.name)
  if (gone.length) await bucket.remove(gone)
}

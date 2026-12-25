// A drink photo from the owner's phone or computer, on its way to the Storage bucket menu-photos (2 MB, WebP or JPEG;
// admins only): cut out of its background (cutout/), or whole, shrunk in the browser to ~800 px WebP. A new name each
// time, so nothing is ever overwritten.
import { own, ownName, type Own } from '../next/own'
import type { Stand } from '../next/stand'
import type { Db } from './ui'

const MAX_BYTES = 25 * 1024 * 1024 // a phone's 48 megapixel photo is about 15
const QUALITY = 0.82

/** An image, and not a giant one. */
export const fits = (file: Blob) => file.type.startsWith('image/') && file.size <= MAX_BYTES

/**
 * The file as an image of at most `max` px on its long side: WebP, or JPEG where the browser cannot encode WebP
 * (Safari hands back a PNG then). Throws Error('photo') for a non-image, a file over 25 MB, or one the browser cannot
 * decode (HEIC outside Safari).
 */
export async function toWebp(file: Blob, max = 800): Promise<Blob> {
  if (!fits(file)) throw new Error('photo')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('photo')
  }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * k))
  c.height = Math.max(1, Math.round(bmp.height * k))
  const g = c.getContext('2d')
  if (!g) throw new Error('photo')
  const encode = (type: string) => new Promise<Blob | null>((done) => c.toBlob(done, type, QUALITY))
  g.drawImage(bmp, 0, 0, c.width, c.height)
  const webp = await encode('image/webp')
  if (webp?.type === 'image/webp') return (bmp.close(), webp)
  // JPEG has no transparency: a cut-out PNG would turn black, so it sits on the kiosk's cream instead
  g.fillStyle = '#FBF6EC'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const jpeg = await encode('image/jpeg')
  if (!jpeg) throw new Error('photo')
  return jpeg
}

/** `<drink id or new>-<ms>.webp` (.jpg for the JPEG fallback). */
export const photoPath = (productId: string | undefined, type: string, at = Date.now()) =>
  `${productId ?? 'new'}-${at}.${type === 'image/jpeg' ? 'jpg' : 'webp'}`

/** Uploads to menu-photos and returns the public URL for save_product.photo. Throws Error('upload') when refused. */
export async function uploadPhoto(db: Db, blob: Blob, productId?: string): Promise<string> {
  const bucket = db.storage.from('menu-photos')
  const path = photoPath(productId, blob.type)
  // a fresh name per upload, so the file behind a URL never changes and may be cached for good
  const { error } = await bucket.upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false })
  if (error) throw new Error('upload')
  return bucket.getPublicUrl(path).data.publicUrl
}

/** The name of a stored photo in its bucket: the end of its address (after «#» in the dev fake). */
const nameOf = (photo: string) => photo.split(/[/#]/).at(-1)!
/** The small picture beside the big one (next/own.ts). */
const smallName = (name: string) => name.replace(/\.webp$/, '-s.webp')
const cutName = (it: Own, productId?: string) => `${photoPath(productId, '').replace(/\.webp$/, '')}-${ownName(it)}`

/** The drink without its background: two files, and how it stands is in their name. Throws Error('upload') when refused. */
export async function uploadCut(db: Db, cut: Own & { big: Blob; small: Blob }, productId?: string): Promise<string> {
  const bucket = db.storage.from('menu-photos'), name = cutName(cut, productId)
  const put = async (path: string, blob: Blob) => {
    const { error } = await bucket.upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false })
    if (error) throw new Error('upload')
  }
  await Promise.all([put(name, cut.big), put(smallName(name), cut.small)])
  return bucket.getPublicUrl(name).data.publicUrl
}

/** A stored cut-out drink that is to stand otherwise: the same two files under another name. */
export async function restand(db: Db, photo: string, stand: Stand, productId?: string): Promise<string> {
  const bucket = db.storage.from('menu-photos'), from = nameOf(photo), to = cutName({ ...own(photo)!, stand }, productId)
  const done = await Promise.all([bucket.copy(from, to), bucket.copy(smallName(from), smallName(to))])
  if (done.some((r) => r.error)) throw new Error('upload')
  return bucket.getPublicUrl(to).data.publicUrl
}

/** A stored photo as a file again. Not by its public address: the kiosk's cache holds that one for pictures only (sw.js). */
export async function storedPhoto(db: Db, photo: string): Promise<Blob> {
  const { data, error } = await db.storage.from('menu-photos').download(nameOf(photo))
  if (error || !data) throw new Error('photo')
  return data
}

/** What a drag or a drop hands over: DataTransfer's own shape, so the helpers below test without a browser. */
type Transfer = { types: ArrayLike<string>; files?: ArrayLike<File> }

/** A drag that carries files from the computer, not text or a dragged element of the page. */
export const carriesFiles = (t: Transfer | null | undefined) => !!t && Array.from(t.types).includes('Files')

/**
 * The file a drop on the photo area hands to pick(): the first one, whatever it is, so pick()'s own checks (toWebp)
 * say what is wrong with it. Several files at once: only the first is used, as the file input takes one.
 */
export const droppedFile = (t: Transfer | null | undefined): File | undefined =>
  carriesFiles(t) ? t?.files?.[0] : undefined

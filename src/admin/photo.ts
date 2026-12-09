// A drink photo from the owner's phone or computer: shrunk in the browser to ~800 px WebP, then put in the Storage
// bucket menu-photos (2 MB, WebP or JPEG; admins only) under a new name each time, so nothing is ever overwritten.
import type { Db } from './ui'

const MAX_BYTES = 15 * 1024 * 1024
const QUALITY = 0.82

/**
 * The file as an image of at most `max` px on its long side: WebP, or JPEG where the browser cannot encode WebP
 * (Safari hands back a PNG then). Throws Error('photo') for a non-image, a file over 15 MB, or one the browser cannot
 * decode (HEIC outside Safari).
 */
export async function toWebp(file: File, max = 800): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size > MAX_BYTES) throw new Error('photo')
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

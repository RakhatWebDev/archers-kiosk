// Cuts a drink out of the owner's photo, off the main thread: the page stays alive for the seconds it takes.
import { biggest, bounds, flaws, guess, refine, stretch, unmix, type Flaw, type Mask, type Rect } from './mask'
import { SIDE, look, start } from './net'
import type { Stand } from '../../next/stand'

/** big, small: WebP with a transparent background, trimmed to the drink. */
export type Cutout = { big: Blob; small: Blob; w: number; h: number; stand: Stand; flaws: Flaw[] }
/** load: the network is on its way (once), look: it looks for the drink, edge: its edge is made clean. */
export type Step = 'load' | 'look' | 'edge'
export type Answer = { id: number } & ({ step: Step } | { done: Cutout } | { fail: 'photo' | 'empty' | 'net' })

const WORK = 1200, BIG = 1100, SMALL = 340 // the longest side: at work, of the picture, of the small one
const QUALITY = 0.86

const canvas = (w: number, h: number) => {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('photo')
  g.imageSmoothingQuality = 'high'
  return { c, g }
}
/** A part of the photo as pixels of w × h. */
function take(bmp: ImageBitmap, r: Rect, w: number, h: number) {
  const { g } = canvas(w, h)
  g.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, w, h)
  return g.getImageData(0, 0, w, h)
}
const fitted = (w: number, h: number, side: number) => { const k = Math.min(1, side / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] as const }

async function webp(src: OffscreenCanvas, side: number): Promise<{ blob: Blob; w: number; h: number }> {
  // halved step by step: one big jump down would drop most of the pixels
  let from = src
  const [w, h] = fitted(src.width, src.height, side)
  while (from.width / 2 >= w && from.height / 2 >= h) from = redraw(from, Math.round(from.width / 2), Math.round(from.height / 2))
  if (from.width !== w || from.height !== h) from = redraw(from, w, h)
  const blob = await from.convertToBlob({ type: 'image/webp', quality: QUALITY })
  if (blob.type === 'image/webp') return { blob, w, h }
  // Safari does not write WebP, and hands back a PNG three times the size, which the photo storage does not take
  const { default: encode } = await import('@jsquash/webp/encode')
  const data = from.getContext('2d')!.getImageData(0, 0, w, h)
  return { blob: new Blob([await encode(data, { quality: QUALITY * 100 })], { type: 'image/webp' }), w, h }
}
function redraw(from: OffscreenCanvas, w: number, h: number) {
  const { c, g } = canvas(w, h)
  g.drawImage(from, 0, 0, w, h)
  return c
}

/** A picture that comes without its background: an iPhone's cut-out, a PNG from a designer. */
function alreadyCut(bmp: ImageBitmap) {
  const { data } = take(bmp, { x: 0, y: 0, w: bmp.width, h: bmp.height }, 64, 64)
  let clear = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 20) clear++
  return clear > 64 * 64 * 0.03
}

async function cut(file: Blob, say: (step: Step) => void): Promise<Cutout> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file) } catch { throw new Error('photo') }
  const W = bmp.width, H = bmp.height, all: Rect = { x: 0, y: 0, w: W, h: H }
  let px: ImageData, a: Mask, part = all, wrong: Flaw[] | undefined
  if (alreadyCut(bmp)) {
    px = take(bmp, all, ...fitted(W, H, WORK))
    a = { w: px.width, h: px.height, d: Float32Array.from({ length: px.width * px.height }, (_, i) => px.data[i * 4 + 3] / 255) }
    const one = biggest(a, 0.05)
    for (let i = 0; i < one.length; i++) if (!one[i]) px.data[i * 4 + 3] = a.d[i] = 0
  } else {
    let far: Mask
    try {
      say('load')
      await start()
      say('look')
      far = await look(take(bmp, all, SIDE, SIDE).data)
    } catch (e) { console.error(e); throw new Error('net') }
    const found = bounds({ w: SIDE, h: SIDE, d: biggest(far, 0.5) })
    if (!found || found.w * found.h < SIDE * SIDE * 0.01) throw new Error('empty')
    // the second look is close: the drink is all of the picture, so its edge is known three times as well
    const l = Math.max(0, found.x - found.w * 0.12), u = Math.max(0, found.y - found.h * 0.12)
    const near = { x: l, y: u, w: Math.min(SIDE, found.x + found.w * 1.12) - l, h: Math.min(SIDE, found.y + found.h * 1.12) - u }
    part = { x: (near.x / SIDE) * W, y: (near.y / SIDE) * H, w: (near.w / SIDE) * W, h: (near.h / SIDE) * H }
    const close = await look(take(bmp, part, SIDE, SIDE).data)
    // what the close look lost, a dark foot or a glass handle, comes back from the first
    const first = stretch(far, SIDE, SIDE, near), rough: Mask = { w: SIDE, h: SIDE, d: close.d.map((v, i) => Math.max(v, first.d[i])) }
    say('edge')
    const [w, h] = fitted(part.w, part.h, WORK)
    px = take(bmp, part, w, h)
    a = refine(px.data, stretch(rough, w, h))
    unmix(px.data, a)
    const box = bounds(a)
    if (!box) throw new Error('empty')
    const k = part.w / w
    wrong = flaws({ x: part.x + box.x * k, y: part.y + box.y * k, w: box.w * k, h: box.h * k }, { w: W, h: H }, rough)
  }
  bmp.close()
  const box = bounds(a, 0.12)
  if (!box) throw new Error('empty')
  wrong ??= flaws({ ...box, x: 9, y: 9, h: (box.h * H) / a.h }, { w: 1e6, h: 1e6 }, { w: 0, h: 0, d: new Float32Array(0) }) // only its size and its shape can be wrong
  const { c, g } = canvas(box.w, box.h)
  g.putImageData(px, -box.x, -box.y)
  const lone: Mask = { w: box.w, h: box.h, d: new Float32Array(box.w * box.h) }
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) lone.d[y * box.w + x] = a.d[(y + box.y) * a.w + x + box.x]
  const big = await webp(c, BIG), small = await webp(c, SMALL)
  return { big: big.blob, small: small.blob, w: big.w, h: big.h, stand: guess(lone), flaws: wrong }
}

addEventListener('message', async ({ data }: MessageEvent<{ id: number; file: Blob }>) => {
  const say = (m: object) => postMessage({ id: data.id, ...m })
  try {
    say({ done: await cut(data.file, (step) => say({ step })) })
  } catch (e) {
    const why = (e as Error)?.message
    if (why !== 'photo' && why !== 'empty' && why !== 'net') console.error(e)
    say({ fail: why === 'photo' || why === 'empty' ? why : 'net' })
  }
})

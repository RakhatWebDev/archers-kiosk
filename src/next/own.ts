// A drink's photo from the owner, already cut out of its background (src/admin/cutout). How it stands and its size are in
// the file's name: the kiosk needs both before the picture is there, and the menu has no other place for them.
// iced-latte-1798160000000-cut_812x1100_mid_92_56_3.webp: 812 × 1100, taken from a little above, 0.92 of the tallest
// glass, its foot 0.56 of the picture wide and 0.03 off the middle. Beside it lies a smaller one, …_3-s.webp.
import type { Stand } from './stand'

export type Own = { w: number; h: number; stand: Stand }

const NAME = /-cut_(\d{1,4})x(\d{1,4})_(low|mid|high)_(\d{1,3})_(\d{1,3})_(-?\d{1,2})\.webp$/
const known = new Map<string, Own | null>()

/** null: not one of these, a photo with its background or none at all. */
export function own(photo: string | undefined | null): Own | null {
  if (!photo) return null
  const hit = known.get(photo)
  if (hit !== undefined) return hit
  const m = NAME.exec(photo), n = (i: number) => +m![i]
  const it: Own | null = m && n(1) > 0 && n(2) > 0 && n(4) > 0 && n(5) > 0 ? { w: n(1), h: n(2), stand: [m[3] as Stand[0], n(4) / 100, n(5) / 100, n(6) / 100] } : null
  known.set(photo, it)
  return it
}

/** The end of the file's name, after «<drink>-<time>-». */
export const ownName = ({ w, h, stand: [pose, ...n] }: Own) => `cut_${w}x${h}_${pose}_${n.map((v) => Math.round(v * 100)).join('_')}.webp`

/** The file itself. What follows «#» is only for own(): a picture not saved yet, or one standing otherwise than its name says. */
export const srcOf = (photo: string) => photo.replace(/#.*$/, '')
/** The picture at SRC standing as IT says, before it is saved. */
export const draft = (src: string, it: Own) => `${srcOf(src)}#-${ownName(it)}`

/** The smaller file beside it. One on this device (blob:) has none. */
export const smallOf = (photo: string) => (photo.startsWith('blob:') ? srcOf(photo) : srcOf(photo).replace(/\.webp$/, '-s.webp'))

// Where a drink's photo comes from: an upload in Storage, or a file bundled with the build.
import type { Product } from './data'

// shortcut: stock photos (Unsplash/Pexels) stand in for a real shoot; a missing file falls back to the vector drink.
const photoUrl = (name: string) => `${import.meta.env.BASE_URL}photos/${name}.webp`
/**
 * A drink's photo files, best first. An uploaded photo (products.photo, a Storage URL) is one ~800 px file for the card
 * and the sheet alike; a bundled one (products.photo = its name, or none: the drink's id) has a card file and a 1600
 * px «-big» file. A file that fails to load gives way to the next, then to the vector drink.
 */
export function photoFiles(p: Pick<Product, 'id' | 'photo'>, big?: boolean): string[] {
  if (p.photo && /^(https?:\/\/|blob:)/.test(p.photo)) return [p.photo]   // blob: the dev fake's Storage
  const name = p.photo || p.id
  return big ? [photoUrl(`${name}-big`), photoUrl(name)] : [photoUrl(name)]
}

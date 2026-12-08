// One tap from the menu: a size chip on a card puts that drink in that size into the cart, as «Добавить» on the drink's
// screen would with nothing changed there (the same options, the price and discount of this moment).
import { UI, addLine, fill, mergeTarget, productById, room, sizePrice, tenge, type CartLine, type Lang, type Product } from './data'

/** The options a drink starts with, on its screen and from a chip: none (regular milk, no syrup, no extras). */
export const defaultMods = (): string[] => []

/**
 * A chip can add this size now: the drink is in the menu and not in the stop-list (an archived drink stays in
 * productById marked off, so it fails here too) and the size is one of its current sizes.
 */
export function canQuickAdd(pid: string, size: number): boolean {
  const p = Object.hasOwn(productById, pid) ? productById[pid] : undefined
  return !!p && !p.off && Number.isInteger(size) && size >= 0 && size < p.sizes.length
}

/**
 * Why a chip adds nothing now: 'off' (stop-listed, archived, no such size) or 'full' (its line is at MAX_QTY, or the
 * cart at MAX_LINES with no line to merge into); null when a cup fits.
 */
export function cannotAdd(lines: CartLine[], pid: string, size: number, at: number): 'off' | 'full' | null {
  if (!canQuickAdd(pid, size)) return 'off'
  return room(lines, pid, size, defaultMods(), at) === 0 ? 'full' : null
}

/**
 * One cup of the drink in this size with the default options, priced at `at` (the tap: addLine stamps the size price
 * and the discount % of that moment, like the drink screen). `key` is the cart line the cup went to (the one it merged
 * into, or the new one), for the undo. null: nothing is added (off, archived, no such size, MAX_QTY or MAX_LINES).
 */
export function quickAdd(lines: CartLine[], pid: string, size: number, at: number): { lines: CartLine[]; key: string } | null {
  const mods = defaultMods()
  if (cannotAdd(lines, pid, size, at)) return null
  const next = addLine(lines, pid, size, mods, 1, at)
  return { lines: next, key: mergeTarget(lines, pid, size, mods, at)?.key ?? next[next.length - 1].key }
}

/** A chip's name for a screen reader: «Добавить Латте 350 мл, 1 290 ₸», or «Латте 350 мл, Сегодня нет» when off. */
export function chipLabel(p: Product, size: number, lang: Lang, at: number): string {
  const s = p.sizes[size]
  const what = `${p.name[lang]}${s.ml ? ` ${s.ml} ${UI.ml[lang]}` : ''}`
  if (p.off) return `${what}, ${UI.soldOut[lang]}`
  return fill(UI.addChip[lang], { d: `${what}, ${tenge(sizePrice(p, size, at))}` })
}

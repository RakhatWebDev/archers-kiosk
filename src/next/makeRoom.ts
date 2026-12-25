import { MODS, PRODUCTS, type GroupId, type Product } from '../data'

/** The stage takes what the pane leaves of the screen (--opt). Set on the stage alone: on the root it would be worked out again for the
 *  whole menu too. */
export const makeRoom = (pane: HTMLElement) =>
  pane.closest('.nx-scene')!.querySelector<HTMLElement>('.nx-stage')!.style.setProperty('--opt', `${pane.closest<HTMLElement>('.nx-opts')!.offsetHeight}px`)

const IN_ROW = 5 // so many add-ons side by side still hold their names
export const groupsOf = (p: Product) => (p.mods ?? []).filter((g) => MODS.some((m) => m.group === g && !m.off))
/** How a group's buttons stand: in rows as even as they come. The milk has one more, «Обычное». */
export function rowsOf(g: GroupId) {
  const n = MODS.filter((m) => m.group === g).length + (g === 'milk' ? 1 : 0), rows = Math.ceil(n / IN_ROW)
  return { rows, inRow: Math.ceil(n / rows) }
}
const paneOf = (p: Product) => { const g = groupsOf(p); return [p.sizes.length > 1 ? 1 : 0, g.length, g.reduce((n, x) => n + rowsOf(x).rows, 0)] }
/** «Стекло»: the most that the pane of any drink like this one holds, those with add-ons or those without, in rows (steklo.css). The stage
 *  leaves room for that much under all of them, so they all stand on one line. */
export function roomOf(p: Product) {
  const has = groupsOf(p).length > 0, all = PRODUCTS.filter((q) => groupsOf(q).length > 0 === has).map(paneOf)
  const [sized, groups, rows] = [0, 1, 2].map((i) => Math.max(0, ...all.map((v) => v[i])))
  return { '--sized': sized, '--groups': groups, '--rows': rows, '--panes': sized + groups > 0 ? 1 : 0 }
}

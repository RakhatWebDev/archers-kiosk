// The stop-list's switches, for the staff screen of the working kiosk (Staff.tsx) and of the new one (next/Crew.tsx).
import { useState } from 'react'
import { MODS, PRODUCTS } from './data'

export type Save = (what: string, fn: 'staff_set_available' | 'staff_set_override', args: Record<string, unknown>, done: string) => Promise<boolean>

/** What the menu says of a «product:id» or «modifier:id» switch now. */
const menuOff = (key: string) => {
  const i = key.indexOf(':')
  const kind = key.slice(0, i), id = key.slice(i + 1)
  return !!(kind === 'product' ? PRODUCTS.find((p) => p.id === id) : MODS.find((m) => m.id === id))?.off
}

/** The stop-list's switches: what each shows now, and the tap on it. The menu re-read after a save confirms it. */
export function useStop(save: Save) {
  // saved but not yet re-read: what the switch shows meanwhile, while the menu still says what it said at the save
  // (`was`). Any re-read that changes it (ours confirming, or the owner in the admin) hands the switch back to the menu.
  const [mine, setMine] = useState<Record<string, { off: boolean; was: boolean }>>({})
  // dropped during render (React's «adjust state on a prop change»), so the overlay never comes back with an old value
  const stale = Object.keys(mine).filter((k) => mine[k].was !== menuOff(k))
  if (stale.length) setMine((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !stale.includes(k))))
  const flip = async (kind: 'product' | 'modifier', id: string, name: string, off: boolean) => {
    const key = `${kind}:${id}`
    const was = menuOff(key)
    const ok = await save(key, 'staff_set_available', { p_kind: kind, p_id: id, p_available: off }, off ? `«${name}» снова есть` : `«${name}» — сегодня нет`)
    if (ok) setMine((m) => ({ ...m, [key]: { off: !off, was } }))
  }
  const isOff = (key: string, inMenu: boolean) => {
    const m = mine[key]
    return m && m.was === inMenu ? m.off : inMenu
  }
  return { isOff, flip }
}

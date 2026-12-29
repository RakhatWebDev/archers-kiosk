// Which holiday theme the kiosk wears (src/themes.ts: the owner's switch and its days). What a theme draws asks useNy(): the
// New Year look is NewYear.tsx, Snowfall.tsx, wrap.ts and newyear.css, everything of it under .ny.
import { createContext, useContext } from 'react'
import { serverNow } from '../data'
import type { KioskStatus } from '../sync'
import { THEMES, themeAt, type ThemeId } from '../themes'

/** The preview's address may ask for any look whatever the day is: ?theme=newyear, ?theme=none. */
export function themeNow(status: KioskStatus, demo: boolean): ThemeId | null {
  const said = demo ? new URLSearchParams(location.search).get('theme') : null
  return said === null ? themeAt(status.themes, serverNow()) : (THEMES.find((t) => t.id === said)?.id ?? null)
}

export const NyCtx = createContext(false)
export const useNy = () => useContext(NyCtx)

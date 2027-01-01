// Which holiday theme the kiosk wears (src/themes.ts: the owner's switch and its days). What a theme draws asks useTheme().
// The New Year look is NewYear.tsx, Snowfall.tsx and newyear.css, everything of it under .ny; Nauryz is Nauryz.tsx and nauryz.css, under .nz.
// What both have is called nx-: the ground under the drinks, the edge of the menu, the box a drink goes into the order in (wrap.ts).
import { createContext, useContext } from 'react'
import { serverNow } from '../data'
import type { KioskStatus } from '../sync'
import { THEMES, themeAt, type ThemeId } from '../themes'

/** The preview's address may ask for any look whatever the day is: ?theme=newyear, ?theme=nauryz, ?theme=none. */
export function themeNow(status: KioskStatus, demo: boolean): ThemeId | null {
  const said = demo ? new URLSearchParams(location.search).get('theme') : null
  return said === null ? themeAt(status.themes, serverNow()) : (THEMES.find((t) => t.id === said)?.id ?? null)
}

export const ThemeCtx = createContext<ThemeId | null>(null)
export const useTheme = () => useContext(ThemeCtx)

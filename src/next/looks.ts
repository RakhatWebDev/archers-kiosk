// The looks of the preview, side by side: one kiosk, the same screens and taps, four characters. A look is a class on the
// root (next.css is «Құрақ» and the layout; sloi.css, vitrina.css, tamgaly.css), a face for the big words, colours
// (palette.ts), a moving ground (grounds.ts) and what stands behind a drink (Behind.tsx).
import { createContext, useContext } from 'react'

export const LOOKS = [
  { id: 'kurak', name: 'Құрақ', face: 'Montserrat', weight: 800, track: -0.04 },
  { id: 'sloi', name: 'Слои', face: 'Onest', weight: 800, track: -0.045 },
  { id: 'vitrina', name: 'Витрина', face: 'Yeseva One', weight: 400, track: -0.01 },
  { id: 'tamgaly', name: 'Тамғалы', face: 'Tektur', weight: 800, track: -0.02 },
] as const
export type Look = (typeof LOOKS)[number]
export type LookId = Look['id']

/** The look in the address (?look=sloi), so a link opens the same one. */
export const lookNow = (): Look => LOOKS.find((l) => l.id === new URLSearchParams(location.search).get('look')) ?? LOOKS[0]
export function keepLook(id: LookId) {
  const u = new URL(location.href)
  u.searchParams.set('look', id)
  history.replaceState(history.state, '', u)
}
export const LookCtx = createContext<Look>(LOOKS[0])
export const useLook = () => useContext(LookCtx)

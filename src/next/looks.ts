// The looks of the preview. «Стекло» (2026-12-24) opens by itself: a photo studio with the shop's own cups and glass over it, after the
// kiosk Rakhat showed. The others wait behind ?look=, with a strip to switch them behind ?looks. One kiosk, the same screens and taps. A look is a class on the
// root (next.css is «Құрақ» and the layout; the others have a file each, and only the preview has all of them: DevKiosk.tsx), a face for the big words, colours
// (palette.ts), a moving ground (grounds.ts) and what stands behind a drink (Behind.tsx).
import { createContext, useContext } from 'react'

export const LOOKS = [
  { id: 'steklo', name: 'Стекло', face: 'Onest', weight: 800, track: -0.035 },
  // from the coffee shop itself (its Instagram, 2026-12-23): the lit round sign, the red paper cup, the shopfront at night
  { id: 'svet', name: 'Свет', face: 'Philosopher', weight: 700, track: -0.01 },
  { id: 'stakan', name: 'Стакан', face: 'Geologica', weight: 800, track: -0.045 },
  { id: 'vecher', name: 'Вечер', face: 'Raleway', weight: 800, track: -0.01 },
  { id: 'tamgaly', name: 'Тамғалы', face: 'Tektur', weight: 800, track: -0.02 },
  { id: 'kurak', name: 'Құрақ', face: 'Montserrat', weight: 800, track: -0.04 },
  { id: 'sloi', name: 'Слои', face: 'Onest', weight: 800, track: -0.045 },
  { id: 'vitrina', name: 'Витрина', face: 'Yeseva One', weight: 400, track: -0.01 },
] as const
export type Look = (typeof LOOKS)[number]
export type LookId = Look['id']

const MAIN = LOOKS.find((l) => l.id === 'steklo')!
/** The preview's address may name another look (?look=sloi), so a link opens the same one. Guests get «Стекло». */
export const lookNow = (demo: boolean): Look => (demo && LOOKS.find((l) => l.id === new URLSearchParams(location.search).get('look'))) || MAIN
export const compare = () => new URLSearchParams(location.search).has('looks')
export function keepLook(id: LookId) {
  const u = new URL(location.href)
  u.searchParams.set('look', id)
  history.replaceState(history.state, '', u)
}
export const LookCtx = createContext<Look>(MAIN)
export const useLook = () => useContext(LookCtx)

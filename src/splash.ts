// The splash as the owner set it («Заставка» in the admin; settings.splash, written by set_splash): which drinks take turns,
// which films come between them, in what order and how often. Nothing set: the drinks photographed for the splash, and every
// film the build has. Pure; the films are files of the build (next/films.ts).
import type { Product } from './data.ts'

/** films: every film the owner has seen, in his order. off: those of them switched off. every: a film after this many drinks. */
export type Splash = { drinks: string[]; films: string[]; off: string[]; every: number }
/** A drink's turn on the splash. */
export const DRINK_MS = 4600
export const EVERY = 3
export const EVERY_MAX = 10

const ids = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? [...new Set<string>(v)] : null)

/** The setting as read; null: not set, or not one this build can read. */
export function splashOf(v: unknown): Splash | null {
  if (typeof v !== 'object' || v === null) return null
  const s = v as Record<string, unknown>, drinks = ids(s.drinks), films = ids(s.films), off = ids(s.off), every = s.every
  if (!drinks || !films || !off || !Number.isInteger(every) || (every as number) < 1 || (every as number) > EVERY_MAX) return null
  return { drinks, films, off, every: every as number }
}

/** The chosen drinks that are on sale, in order; none of them on sale (or nothing set): what the build shows by itself. */
export function drinksOf(products: readonly Product[], s: Splash | null, byItself: (on: Product[]) => Product[]): Product[] {
  const on = products.filter((p) => !p.off), chosen = (s?.drinks ?? []).flatMap((id) => on.filter((p) => p.id === id))
  return chosen.length ? chosen : byItself(on)
}

/** The films to show, in order. One the owner has not seen (it came with a new build) waits until he switches it on. */
export const filmsOf = <F extends { id: string }>(all: readonly F[], s: Splash | null): F[] =>
  s ? s.films.flatMap((id) => (s.off.includes(id) ? [] : all.filter((f) => f.id === id))) : [...all]

/** Every film of the build for the admin's list: in the owner's order, then those he has not seen. */
export function filmList<F extends { id: string }>(all: readonly F[], s: Splash | null): { film: F; on: boolean; fresh: boolean }[] {
  if (!s) return all.map((film) => ({ film, on: true, fresh: false }))
  return [
    ...s.films.flatMap((id) => all.filter((f) => f.id === id)).map((film) => ({ film, on: !s.off.includes(film.id), fresh: false })),
    ...all.filter((f) => !s.films.includes(f.id)).map((film) => ({ film, on: false, fresh: true })),
  ]
}

export type Turn<F> = { drink: Product } | { film: F }
/** The showing from its start until every drink and every film has had a turn: what the admin draws as a strip. */
export function showing<F>(drinks: readonly Product[], films: readonly F[], every: number): Turn<F>[] {
  if (!drinks.length || !films.length) return drinks.map((drink) => ({ drink }))
  const out: Turn<F>[] = []
  for (let d = 0, f = 0; f < films.length || d < drinks.length; f++) {
    for (let i = 0; i < every; i++) out.push({ drink: drinks[d++ % drinks.length] })
    out.push({ film: films[f % films.length] })
  }
  return out
}

/** The list with the thing at FROM put at TO. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list], [x] = out.splice(from, 1)
  out.splice(to, 0, x)
  return out
}

import { describe, expect, it } from 'vitest'
import { SEED, type Product } from './data'
import { drinksOf, filmList, filmsOf, moved, showing, splashOf, type OwnFilm, type Splash } from './splash'

const S: Splash = { drinks: ['raf', 'latte', 'mocha'], films: ['b', 'a', 'gone'], off: ['a'], every: 2, own: [] }
const MINE: OwnFilm = { id: 'own-a1', kind: 'video', name: 'Новый год', src: 'https://x/own-a1.mp4', pic: 'https://x/own-a1-s.webp', secs: 14, at: [50, 0] }
const F = ['a', 'b', 'c'].map((id) => ({ id })), named = (ps: Product[]) => ps.map((p) => p.id)

describe('the setting', () => {
  it('is read as set_splash writes it', () => expect(splashOf(JSON.parse(JSON.stringify(S)))).toEqual(S))
  it('anything else means the build\'s own order', () => {
    for (const v of [undefined, null, 'x', [], {}, { ...S, drinks: 'raf' }, { ...S, films: [1] }, { ...S, off: null }, { ...S, every: 0 }, { ...S, every: 2.5 }, { ...S, every: '2' }]) expect(splashOf(v)).toBeNull()
  })
  it('the owner\'s own films come with it: none in a row from before them, and one that cannot be read is left out', () => {
    const whole = { ...MINE, id: 'own-b2', at: null }
    expect(splashOf({ ...S, own: [MINE, whole] })?.own).toEqual([MINE, whole])
    expect(splashOf({ drinks: S.drinks, films: S.films, off: S.off, every: S.every })).toEqual(S)
    const bad = [null, 1, { ...MINE, src: undefined }, { ...MINE, pic: 1 }, { ...MINE, kind: 'gif' }, { ...MINE, name: null }, { ...MINE, secs: '14' }, { ...MINE, secs: 0 }, { ...MINE, at: [50] }, { ...MINE, at: ['1', 2] }, { ...MINE, at: undefined }]
    for (const x of bad) expect(splashOf({ ...S, own: [x, MINE] })?.own, JSON.stringify(x)).toEqual([MINE])
    expect(splashOf({ ...S, own: 'x' })?.own).toEqual([])
  })
})

describe('the drinks', () => {
  const byItself = (on: Product[]) => on.filter((p) => p.id === 'cocoa' || p.id === 'espresso')
  it('come in the owner\'s order, without those off sale or gone', () => {
    expect(named(drinksOf(SEED.products, S, byItself))).toEqual(['raf', 'latte', 'mocha'])
    expect(named(drinksOf(SEED.products.map((p) => (p.id === 'latte' ? { ...p, off: true } : p)), S, byItself))).toEqual(['raf', 'mocha'])
    expect(named(drinksOf(SEED.products, { ...S, drinks: ['no-such', 'raf'] }, byItself))).toEqual(['raf'])
  })
  it('nothing set, or none of them on sale: the splash is never empty', () => {
    expect(named(drinksOf(SEED.products, null, byItself))).toEqual(['espresso', 'cocoa'])
    expect(named(drinksOf(SEED.products.map((p) => (S.drinks.includes(p.id) ? { ...p, off: true } : p)), S, byItself))).toEqual(['espresso', 'cocoa'])
  })
})

describe('the films', () => {
  it('all of them until the owner sets an order; then his, without those switched off, gone or new to him', () => {
    expect(filmsOf(F, null)).toEqual(F)
    expect(filmsOf(F, S)).toEqual([{ id: 'b' }])
    expect(filmsOf(F, { ...S, off: ['a', 'b'] })).toEqual([])
  })
  it('the admin lists every one: a switched off film keeps its place, a new one is last and marked', () => {
    expect(filmList(F, S)).toEqual([{ film: { id: 'b' }, on: true, fresh: false }, { film: { id: 'a' }, on: false, fresh: false }, { film: { id: 'c' }, on: false, fresh: true }])
    expect(filmList(F, null).every((f) => f.on && !f.fresh)).toBe(true)
  })
})

describe('the showing', () => {
  const [x, y, z] = SEED.products, text = (n: number, films = ['A', 'B']) => showing([x, y, z], films, n).map((t) => ('film' in t ? t.film : String([x, y, z].indexOf(t.drink) + 1))).join('')
  it('a film after every so many drinks, until each of both has had a turn', () => {
    expect(text(3)).toBe('123A123B')
    expect(text(2)).toBe('12A31B')
    expect(text(1)).toBe('1A2B3A')
    expect(text(3, [])).toBe('123')
  })
})

it('moved: from one place to another, the rest keep their order', () => {
  expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
  expect(moved(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
})

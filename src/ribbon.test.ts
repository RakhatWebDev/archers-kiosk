import { afterEach, expect, it } from 'vitest'
import { PRODUCTS, SEED, productById, setMenu, type Product } from './data'
import { rowsToMenu } from './menuRows'
import { seedRows } from './dev/seedRows'
import { RIBBON_MIN, ribbonDrinks } from './ribbon'

afterEach(() => setMenu(SEED))

const ids = (ps: Product[]) => ps.map((p) => p.id)
const drink = (id: string, badge?: Product['badge'], off?: boolean): Product =>
  ({ id, cat: 'coffee', name: { ru: id, kk: id, en: id }, desc: { ru: '', kk: '', en: '' }, sizes: [{ price: 100 }], badge, off, art: { v: 'cup' } })

it('hits first, then seasonal drinks, each in the menu order; drinks without a badge stay out', () => {
  const menu = [drink('a', 'season'), drink('b'), drink('c', 'hit'), drink('d', 'season'), drink('e', 'hit')]
  expect(ids(ribbonDrinks(menu))).toEqual(['c', 'e', 'a', 'd'])
})

it('the seed menu: Раф, Красная стрела, Айс латте, then Глинтвейн', () => {
  expect(ids(ribbonDrinks(PRODUCTS))).toEqual(['raf', 'red-arrow', 'iced-latte', 'gluhwein'])
})

it('a stop-listed drink never shows', () => {
  expect(ids(ribbonDrinks([drink('a', 'hit', true), drink('b', 'hit'), drink('c', 'season')]))).toEqual(['b', 'c'])
  const { menu } = rowsToMenu(seedRows({ off: ['raf'] }))
  expect(ids(ribbonDrinks(menu.products))).toEqual(['red-arrow', 'iced-latte', 'gluhwein'])
})

it('an archived drink never shows, also when it was archived while the kiosk ran (kept in productById only)', () => {
  const rows = seedRows()
  rows.products = rows.products.map((p) => (p.id === 'iced-latte' ? { ...p, archived: true } : p))
  setMenu(rowsToMenu(rows).menu)
  expect(productById['iced-latte']).toMatchObject({ off: true }) // a ghost for an open cart line
  expect(ids(ribbonDrinks(PRODUCTS))).toEqual(['raf', 'red-arrow', 'gluhwein'])
})

it('a badge set or taken off in the admin shows on the next menu read', () => {
  const rows = seedRows()
  rows.products = rows.products.map((p) => (p.id === 'latte' ? { ...p, badge: 'season' } : p.id === 'raf' ? { ...p, badge: null } : p))
  setMenu(rowsToMenu(rows).menu)
  expect(ids(ribbonDrinks(PRODUCTS))).toEqual(['red-arrow', 'iced-latte', 'latte', 'gluhwein'])
})

it(`fewer than ${RIBBON_MIN} such drinks: no ribbon at all`, () => {
  expect(RIBBON_MIN).toBe(2)
  expect(ribbonDrinks([])).toEqual([])
  expect(ribbonDrinks([drink('a', 'hit'), drink('b')])).toEqual([])
  expect(ribbonDrinks([drink('a', 'hit'), drink('b', 'season', true)])).toEqual([])
  expect(ids(ribbonDrinks([drink('a', 'hit'), drink('b', 'season')]))).toEqual(['a', 'b'])
})

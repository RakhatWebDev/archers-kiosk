import { expect, it } from 'vitest'
import { PRODUCTS } from './data'
import { suggest } from './suggest'

const ids = (cart: string[], products = PRODUCTS) => suggest(products, cart).map((p) => p.id)

it('offers hits, then the seasonal drink, from categories the cart does not have', () => {
  expect(ids(['americano'])).toEqual(['red-arrow', 'iced-latte', 'gluhwein'])
  expect(ids(['red-arrow'])).toEqual(['raf', 'iced-latte', 'gluhwein'])
})

it('never a drink that is in the cart or in the stop-list; nothing for an empty cart', () => {
  const live = PRODUCTS.map((p) => (p.id === 'red-arrow' ? { ...p, off: true } : p))
  expect(ids(['americano', 'iced-latte'], live)).not.toContain('red-arrow')
  expect(ids(['americano', 'iced-latte'], live)).not.toContain('iced-latte')
  expect(ids([])).toEqual([])
  expect(ids(PRODUCTS.map((p) => p.id))).toEqual([])
})

import { expect, it } from 'vitest'
import { leftOf, secs, waits } from './wait'

const shown = (...s: unknown[]) => s.map((shown_s) => ({ detail: { shown_s } }))

it('how long the guests waited for the barista: the usual wait and the longest', () => {
  expect(waits(shown(40))).toEqual({ usual: 40, most: 40 })
  expect(waits(shown(15, 200, 30))).toEqual({ usual: 30, most: 200 })       // one long wait does not move the usual one
  expect(waits(shown(10, 21, 30, 90))).toEqual({ usual: 26, most: 90 })     // between the two in the middle
  expect(waits([])).toBeNull()
})

it('an event with no time in it says nothing about the wait', () => {
  expect(waits([{ detail: null }, { detail: {} }, { detail: 'x' }, ...shown('12', -3, null, NaN)])).toBeNull()
  expect(waits([{ detail: null }, ...shown(12)])).toEqual({ usual: 12, most: 12 })
})

it('the wait in words', () => {
  const say = (s: number) => secs(s).replace(/\u00a0/g, ' ')
  expect([0, 7, 59, 60, 80, 125, 600].map(say)).toEqual(['0 с', '7 с', '59 с', '1 мин', '1 мин 20 с', '2 мин 5 с', '10 мин'])
})

it('the guests who chose drinks and walked away: how many and for how much', () => {
  expect(leftOf([{ detail: { cups: 2, total: 2780 } }, { detail: { cups: 1, total: 1290 } }])).toEqual({ count: 2, sum: 4070 })
  expect(leftOf([{ detail: null }, { detail: { total: 'x' } }, { detail: { total: 500 } }])).toEqual({ count: 3, sum: 500 })
  expect(leftOf([])).toEqual({ count: 0, sum: 0 })
})

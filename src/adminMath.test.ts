import { expect, it } from 'vitest'
import { bigChange, parsePrice } from './adminMath'

it('parsePrice accepts whole tenge 0–100000', () => {
  expect(parsePrice('1390')).toBe(1390)
  expect(parsePrice('1 390 ₸')).toBe(1390)
  expect(parsePrice('0')).toBe(0)
  expect(parsePrice('100000')).toBe(100000)
  for (const s of ['', '12a', '-5', '13.5', '100001']) expect(parsePrice(s), s).toBeNull()
})

it('bigChange flags more than 50%', () => {
  expect(bigChange(1000, 1500)).toBe(false)
  expect(bigChange(1000, 1501)).toBe(true)
  expect(bigChange(1000, 500)).toBe(false)
  expect(bigChange(1000, 499)).toBe(true)
  expect(bigChange(1390, 13900)).toBe(true)
  expect(bigChange(0, 0)).toBe(false)
  expect(bigChange(0, 150)).toBe(true)
})

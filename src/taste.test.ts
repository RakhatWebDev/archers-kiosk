import { expect, it } from 'vitest'
import { PRODUCTS } from './data'
import { discR, lens, nearest, spread, tasteOf } from './taste'

it('every drink of the menu has its own place; an unknown one takes its category’s, an unknown category the centre', () => {
  const seen = new Set(PRODUCTS.map((p) => JSON.stringify(tasteOf(p))))
  expect(seen.size).toBe(PRODUCTS.length)
  expect(tasteOf({ id: 'new', cat: 'cold' }).y).toBeGreaterThan(0)
  expect(tasteOf({ id: 'constructor', cat: 'nope' as never })).toEqual({ x: 0, y: 0 })
})

it('hot drinks are above the iced ones', () => {
  const y = (cat: string) => PRODUCTS.filter((p) => p.cat === cat).map((p) => tasteOf(p).y)
  const lowestHot = Math.max(...y('coffee'), ...y('hot'), ...y('tea'))
  for (const v of [...y('cold'), ...y('lemonade'), ...y('shake'), ...y('smoothie')]) expect(v).toBeGreaterThan(lowestHot)
})

it.each([1, 2, 35, 60])('%i drinks: no two photos overlap, none leaves the target', (n) => {
  const home = Array.from({ length: n }, (_, i) => tasteOf(PRODUCTS[i % PRODUCTS.length]))
  const r = discR(n), pts = spread(home, r)
  for (let i = 0; i < n; i++) {
    expect(Math.hypot(pts[i].x, pts[i].y) + r).toBeLessThanOrEqual(1 + 1e-9)
    for (let j = i + 1; j < n; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y), `${i}/${j}`).toBeGreaterThan(2 * r * 0.99)
  }
  expect(spread(home, r)).toEqual(pts)
})

it('the nearest come nearest first; the lens grows only what is under the finger', () => {
  expect(nearest([{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0.4, y: 0 }], { x: 0.1, y: 0 }, 2)).toEqual([1, 2])
  expect(nearest([], { x: 0, y: 0 }, 3)).toEqual([])
  expect(lens(0).scale).toBe(2)
  expect(lens(0).push).toBeCloseTo(0)
  expect(lens(0.5)).toEqual({ scale: 1, push: 0 })
})

import { expect, it } from 'vitest'
import { gapCurve, N, rgba, shares, TONES, toneOf } from './dust'

it('shares ~360 grains by weighted area, at least one per source', () => {
  // a photo (80×100 × 1.4), a stepper fill (120×48 × .7), two text lines (200×24 × .45), a speck
  const w = [80 * 100 * 1.4, 120 * 48 * 0.7, 200 * 24 * 0.45, 160 * 24 * 0.45, 2 * 2 * 0.45]
  const n = shares(w)
  expect(n.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(N - 3)
  expect(n.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(N + 3)
  expect(n[4]).toBe(1)
  expect(n[0]).toBeGreaterThan(n[1])
  expect(shares([1, 1, 1, 1], 8)).toEqual([2, 2, 2, 2])
  expect(shares([], 8)).toEqual([])
})

it('tones stay coffee, wine or cream', () => {
  expect(toneOf(101, 1, 3)).toBe(8) // the brand wine
  expect(toneOf(200, 40, 40)).toBe(9)
  expect(toneOf(0, 0, 0)).toBe(0)
  expect(toneOf(255, 255, 255)).toBe(6) // never the lightest cream: it would vanish on the page
  expect(TONES).toHaveLength(10)
  expect(rgba('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1])
  expect(rgba('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3, 0.5])
  expect(rgba('oklab(0.5 0 0)')).toEqual([43, 27, 30, 1])
})

it('the rows below rise on «посадка» baked into linear()', () => {
  const g = gapCurve()
  expect(g.pts[0]).toBe(0)
  expect(g.pts.at(-1)).toBe(1)
  expect(Math.max(...g.pts)).toBeGreaterThan(1) // it overshoots a little
  expect(g.duration).toBeGreaterThan(300)
  expect(g.duration).toBeLessThan(1500)
})

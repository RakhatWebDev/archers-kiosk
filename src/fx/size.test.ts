import { expect, it } from 'vitest'
import { cupLocal, FLOOR, levels, TOPY } from './size'

it('cupPoint: a hot cup measures down from its rim in rim widths', () => {
  // a 400×500 box shows the 4:5 photo exactly: fractions map straight to px
  const a = { rim: { x: 0.5, y: 0.4, w: 0.4 } }
  expect(cupLocal(400, 500, a, 'surface')).toEqual({ x: 200, y: 0.4 * 500 + 0.03 * 0.4 * 400, w: 160 })
  expect(cupLocal(400, 500, a, 'base').y).toBeCloseTo(200 + 0.62 * 160)
  expect(cupLocal(400, 500, a, 'center').y).toBeCloseTo(200 + 0.3 * 160)
})

it('cupPoint: a cold glass uses its face, and no anchor is the middle of the photo', () => {
  const g = { glass: { x: 0.3, y: 0.5, w: 0.4, h: 0.3 } }
  expect(cupLocal(400, 500, g, 'base')).toEqual({ x: 200, y: 400, w: 160 })
  expect(cupLocal(400, 500, g, 'surface').y).toBeCloseTo(265)
  expect(cupLocal(400, 500, undefined)).toEqual({ x: 200, y: 225, w: 160 })
})

it('cupPoint: a wider box crops the photo top and bottom (object-fit: cover)', () => {
  const p = cupLocal(800, 500, undefined) // photo laid 800×1000, 250 px cut above
  expect(p.x).toBe(400)
  expect(p.y).toBe(-250 + 0.45 * 1000)
})

it('the gauge marks: the biggest size at 90% of the glass, smaller ones lower', () => {
  const [a, b] = levels([350, 450])
  expect(b).toBeCloseTo(FLOOR - 0.9 * (FLOOR - TOPY))
  expect(a).toBeGreaterThan(b)
  expect(a).toBeLessThan(FLOOR)
})

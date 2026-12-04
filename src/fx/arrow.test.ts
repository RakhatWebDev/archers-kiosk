import { expect, it } from 'vitest'
import { FADE, REVEAL, arc, flight, geometry, nock, tapDraw } from './arrow'

const STAGES = [
  [820, 1180], // iPad portrait
  [390, 844], // phone
] as const

it('a plain tap plays the whole moment in 1.2–1.6 s', () => {
  const draw = tapDraw()
  expect(draw).toBeGreaterThan(60) // the string visibly draws back
  expect(draw).toBeLessThan(200)
  const total = draw + REVEAL + FADE
  expect(total).toBeGreaterThanOrEqual(1200)
  expect(total).toBeLessThanOrEqual(1600)
})

it('the arrow leaves from the nocked tip and lands in the bullseye, on screen all the way', () => {
  for (const [W, H] of STAGES) {
    const g = geometry(W, H)
    for (const d of [0.5, 1]) {
      const c = arc(g, d)
      const n = nock(g, d)
      expect(Math.hypot(c.P0.x - n.x, c.P0.y - n.y)).toBeCloseTo(g.L) // the tip is one arrow length from the tail
      const f = flight(c)
      expect(f[0]).toMatchObject({ t: 0, s: 1 })
      expect(f[0].x).toBeCloseTo(c.P0.x)
      const end = f[f.length - 1]
      expect(end.x).toBeCloseTo(g.C.x)
      expect(end.y).toBeCloseTo(g.C.y)
      for (const k of f) {
        expect(Number.isFinite(k.ang)).toBe(true)
        expect(k.x).toBeGreaterThan(0)
        expect(k.x).toBeLessThan(W)
        expect(k.y).toBeGreaterThan(0)
        expect(k.y).toBeLessThan(H)
      }
    }
  }
})

it('the bow stands whole inside the screen', () => {
  for (const [W, H] of STAGES) {
    const g = geometry(W, H)
    const r = Math.hypot(70, 150) * g.S // the limb tips, fully drawn, are the farthest from the grip
    expect(g.G.x - r).toBeGreaterThan(0)
    expect(g.G.y + r).toBeLessThan(H)
  }
})

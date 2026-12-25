import { expect, it } from 'vitest'
import { feedFrames, feedSteps } from './printer'
import { beanPlan, easeOut, kick, springFrames, thanksGeom } from './beans'
import { SPRING } from './motion'

const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const ty = (f: Keyframe) => Number(/translate\([^,]+,\s*([-\d.]+)px\)/.exec(String(f.transform))![1])

it('printer: 4–12 feed steps, about one per 110 px', () => {
  expect(feedSteps(200)).toBe(4)
  expect(feedSteps(550)).toBe(5)
  expect(feedSteps(5000)).toBe(12)
})

it('printer: the paper comes down from above the slot in steps and ends exactly in place', () => {
  for (const H of [300, 620, 1400]) {
    const f = feedFrames(H, seeded(3))
    expect(f[0].offset).toBe(0)
    expect(ty(f[0])).toBeCloseTo(-H - 2)
    const end = f[f.length - 1]
    expect(end.offset).toBe(1)
    expect(String(end.transform)).toBe('translate(0.00px, 0.00px)')
    for (let i = 1; i < f.length; i++) {
      expect(f[i].offset as number).toBeGreaterThanOrEqual(f[i - 1].offset as number)
      expect(ty(f[i])).toBeGreaterThanOrEqual(ty(f[i - 1]) - 1e-9) // never back up
    }
    expect(f.length).toBe(2 * feedSteps(H)) // a push and a hold per step, the last push lands
  }
})

it('m9: 40 beans land on two rings round the disc, from off screen', () => {
  for (const [w, h] of [[820, 1180], [390, 844]] as const) {
    const g = thanksGeom(w, h)
    const list = beanPlan(w, h, seeded(11))
    expect(list).toHaveLength(40)
    for (const b of list) {
      const r = Math.hypot(b.ex - g.c.x, b.ey - g.c.y)
      expect(g.rings.some((ring) => Math.abs(r - ring.r) <= 2.6)).toBe(true)
      const out = b.sx < 0 || b.sx > w || b.sy < 0 || b.sy > h
      expect(out).toBe(true)
      expect(b.delay).toBeLessThanOrEqual(300)
    }
    // the outer ring with its beans fits the screen
    expect(g.c.x - g.rings[1].r - 15).toBeGreaterThan(0)
  }
})

it('m9: the disc pops to 1.08 on «посадка» and comes back to 1', () => {
  const v = kick(0.08)
  const { xs, duration } = springFrames(SPRING.settle, { from: 1, to: 1, v })
  expect(Math.max(...xs)).toBeCloseTo(1.08, 2)
  expect(xs[xs.length - 1]).toBe(1)
  expect(duration).toBeGreaterThan(300)
  expect(duration).toBeLessThan(2000)
})

it('ease-out as a function of time', () => {
  expect(easeOut(0)).toBeCloseTo(0, 4)
  expect(easeOut(1)).toBeCloseTo(1, 4)
  expect(easeOut(0.3)).toBeGreaterThan(0.6)
})

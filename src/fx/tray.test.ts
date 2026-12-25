import { expect, it } from 'vitest'
import { frame } from './tray'

const A = { l: 40, t: 1100, r: 780, b: 1160 } // «Далее»
const B = { l: 0, t: 56, r: 820, b: 1180 } // the panel

it('starts on the button and its radius, ends on the panel and its radii', () => {
  const a = frame(A, B, 56, 16, 28, 0, 0, 820, 1180)
  expect(a).toMatchObject({ t: 1100, b: 1160, l: 40, r: 780, rt: 16, rb: 16 })
  expect(a.clip).toBe('inset(1100px 40px 20px 40px round 16px 16px 16px 16px)')
  const z = frame(A, B, 56, 16, 28, 0, 1, 820, 1180)
  expect(z).toMatchObject({ t: 56, b: 1180, l: 0, r: 820, rt: 28, rb: 0 })
  expect(z.clip).toBe('inset(56px 0px 0px 0px round 28px 28px 0px 0px)')
})

it('sides and bottom arrive by .4, the top follows the spring (overshoot included), radii never negative', () => {
  const f = frame(A, B, 56, 16, 28, 0, 0.4, 820, 1180)
  expect(f).toMatchObject({ l: 0, r: 820, b: 1180 })
  expect(f.t).toBeCloseTo(1100 + (56 - 1100) * 0.4)
  const h = frame(A, B, 56, 16, 28, 0, 0.5, 820, 1180)
  expect(h.rt).toBeCloseTo(22)
  expect(h.rb).toBeCloseTo(8)
  const over = frame(A, B, 56, 16, 28, 0, 1.05, 820, 1180)
  expect(over.t).toBeLessThan(56) // the top overshoots
  expect(over.rt).toBe(28) // the radii are clamped to [0, 1]
  expect(over.clip).not.toContain('-')
  // the top edge springs on its own (the note field opened: the panel grew upward)
  expect(frame(A, B, 20, 16, 28, 0, 1, 820, 1180).t).toBe(20)
})

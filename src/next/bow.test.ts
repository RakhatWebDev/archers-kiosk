import { expect, test } from 'vitest'
import { ARROW, bow, stringLength } from './bow'

test('the string keeps its length through the whole draw', () => {
  for (const d of [0, 0.25, 0.5, 0.75, 1]) expect(stringLength(bow(d))).toBeCloseTo(stringLength(bow(0)), 3)
})
test('drawing brings the tips together and the nock towards the hand, never past the arrow\'s length', () => {
  const at = [0, 0.3, 0.6, 1].map((d) => bow(d))
  for (let i = 1; i < at.length; i++) {
    expect(at[i].tip[0]).toBeLessThan(at[i - 1].tip[0])
    expect(at[i].nock[1]).toBeGreaterThan(at[i - 1].nock[1])
  }
  expect(at[3].nock[1]).toBeLessThan(ARROW)
  expect(at[3].nock[1]).toBeGreaterThan(ARROW * 0.7)
})

import { expect, test } from 'vitest'
import { FLAP, MAX_MS, flapSequence, flapStarts, flipTotal } from './flipboard'

test('each digit counts up through 2–4 others to its own', () => {
  expect(flapSequence('7')).toEqual([['5', '6', '7']])
  expect(flapSequence('12')).toEqual([['9', '0', '1'], ['9', '0', '1', '2']])
  expect(flapSequence('105')).toEqual([['9', '0', '1'], ['7', '8', '9', '0'], ['1', '2', '3', '4', '5']])
  for (const text of ['7', '12', '105', '2048']) {
    const seq = flapSequence(text)
    expect(seq).toHaveLength(text.length)
    seq.forEach((s, i) => {
      expect(s.at(-1)).toBe(text[i])
      expect(s.length - 1).toBeGreaterThanOrEqual(2)
      expect(s.length - 1).toBeLessThanOrEqual(4)
    })
  }
})

test('digits settle left to right and the whole flip fits 700 ms', () => {
  for (const text of ['7', '12', '105', '2048', '123456789']) {
    const seq = flapSequence(text)
    const starts = flapStarts(seq)
    const ends = seq.map((s, i) => starts[i] + s.length * FLAP)
    for (let i = 1; i < ends.length; i++) expect(ends[i]).toBeGreaterThan(ends[i - 1])
    expect(flipTotal(seq)).toBeLessThanOrEqual(MAX_MS)
  }
  expect(flipTotal(flapSequence('7'))).toBe(3 * FLAP + 100)
})

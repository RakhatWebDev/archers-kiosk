import { describe, expect, it } from 'vitest'
import { biggest, bounds, flaws, guess, refine, stretch, unmix, type Mask } from './mask'

const make = (w: number, h: number, f: (x: number, y: number) => number): Mask => ({ w, h, d: Float32Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w))) })
/** A glass from the outside: straight sides, its rim and its foot the halves of an ellipse HIGH px tall. */
const glass = (w: number, h: number, high: number) => make(w, h, (x, y) => {
  const at = Math.sqrt(Math.max(0, 1 - ((x + 0.5 - w / 2) / (w / 2)) ** 2)) * high
  return y + 0.5 > high - at && y + 0.5 < h - high + at ? 1 : 0
})

describe('the mask', () => {
  it('keeps the largest thing only: a spoon beside the cup is not the drink', () => {
    const m = make(20, 10, (x, y) => (x < 8 && y > 2 ? 0.9 : x > 15 && y > 6 ? 0.9 : 0))
    expect(bounds({ w: 20, h: 10, d: biggest(m, 0.5) })).toEqual({ x: 0, y: 3, w: 8, h: 7 })
    expect(biggest(make(4, 4, () => 0), 0.5).some(Boolean)).toBe(false)
  })
  it('bounds: the box around it, null for an empty one', () => {
    expect(bounds(make(6, 5, (x, y) => (x === 2 && y > 1 ? 1 : 0)))).toEqual({ x: 2, y: 2, w: 1, h: 3 })
    expect(bounds(make(6, 5, () => 0))).toBeNull()
  })
  it('stretch: a part of it at another size, the same places', () => {
    const m = make(10, 10, (x) => (x >= 5 ? 1 : 0)), all = stretch(m, 40, 20), right = stretch(m, 10, 10, { x: 5, y: 0, w: 5, h: 10 })
    expect([all.d[5], all.d[35]]).toEqual([0, 1])
    expect(right.d.every((v) => v > 0.49)).toBe(true)
  })
})

describe('the edge', () => {
  // a red cup on a pale table; the network's mask is soft and a little off
  const W = 160, H = 160, inside = (x: number, y: number) => x >= 50 && x < 110 && y >= 40 && y < 130
  const px = () => Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) => {
    const p = i >> 2, c = i % 4, cup = inside(p % W, Math.floor(p / W))
    return c === 3 ? 255 : (cup ? [190, 40, 40] : [230, 222, 210])[c]
  })
  const soft = make(W, H, (x, y) => {
    const out = Math.max(48 - x, x - 111, 38 - y, y - 131)
    return out <= -6 ? 1 : out >= 6 ? 0 : 0.5 - out / 12
  })
  it('goes where the photo has it', () => {
    const a = refine(px(), soft), at = (x: number, y: number) => a.d[y * W + x]
    expect(Math.min(at(80, 80), at(53, 80), at(106, 80), at(80, 44), at(80, 126))).toBeGreaterThan(0.95)
    expect(Math.max(at(45, 80), at(115, 80), at(80, 34), at(80, 136), at(2, 2))).toBeLessThan(0.05)
  })
  it('a half-transparent pixel loses the colour of the table', () => {
    const p = px(), a = make(W, H, (x, y) => (x === 50 && inside(x, y) ? 0.5 : inside(x, y) ? 1 : 0)), i = (80 * W + 50) * 4
    p.set([210, 130, 125, 255], i) // half cup, half table, as a camera sees an edge
    unmix(p, a)
    expect([...p.slice(i, i + 4)]).toEqual([190, 40, 40, 128])
    expect(p[3]).toBe(0)
  })
})

describe('how it stands', () => {
  it('a tall glass from the side: low, the tallest, on its whole width', () => {
    const [pose, tall, foot, x] = guess(glass(200, 480, 14))
    expect([pose, tall]).toEqual(['low', 1])
    expect(foot).toBeGreaterThan(0.95)
    expect(x).toBeCloseTo(0, 1)
  })
  it('a cup from above: the rounder its rim, the higher the camera', () => {
    expect(guess(glass(300, 330, 75))[0]).toBe('mid')
    expect(guess(glass(300, 330, 118))[0]).toBe('high')
  })
  it('a cup is lower than a glass', () => {
    expect(guess(glass(300, 260, 30))[1]).toBeLessThan(0.8)
  })
})

describe('what is wrong with the photo', () => {
  const photo = { w: 3000, h: 4000 }, sharp = make(20, 20, (x) => (x > 9 ? 1 : 0))
  it('says nothing about a good one', () => expect(flaws({ x: 900, y: 600, w: 1100, h: 2400 }, photo, sharp)).toEqual([]))
  it('cut off by the side or the bottom of the frame, but a straw may touch the top', () => {
    expect(flaws({ x: 0, y: 600, w: 1100, h: 2400 }, photo, sharp)).toEqual(['edge'])
    expect(flaws({ x: 900, y: 1600, w: 1100, h: 2400 }, photo, sharp)).toEqual(['edge'])
    expect(flaws({ x: 900, y: 0, w: 1100, h: 2400 }, photo, sharp)).toEqual([])
  })
  it('too small, unsure, more than one', () => {
    expect(flaws({ x: 900, y: 600, w: 300, h: 500 }, photo, sharp)).toEqual(['small'])
    expect(flaws({ x: 900, y: 600, w: 1100, h: 2400 }, photo, make(20, 20, (x) => (x > 9 ? 0.5 : x > 6 ? 1 : 0)))).toEqual(['rough'])
    expect(flaws({ x: 500, y: 600, w: 2000, h: 1000 }, photo, sharp)).toEqual(['wide'])
  })
  it('one the owner cut out before may touch every side; only its size and its shape are looked at', () => {
    expect(flaws({ x: 0, y: 0, w: 1100, h: 2400 }, null, null)).toEqual([])
    expect(flaws({ x: 0, y: 0, w: 300, h: 500 }, null, null)).toEqual(['small'])
    expect(flaws({ x: 0, y: 0, w: 2000, h: 1000 }, null, null)).toEqual(['wide'])
  })
})

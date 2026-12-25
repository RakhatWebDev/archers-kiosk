import { expect, it } from 'vitest'
import { deletes, shape, threshold } from './cartFx'
import { box, clip, mid, parse } from './tabs'
import { arc } from './toCart'
import { atCard, atSheet, coverBox } from './sheet'

it('m7: the swipe resists to the right and past the threshold, and deletes on projection', () => {
  const W = 600
  expect(threshold(W)).toBe(200)
  expect(threshold(300)).toBeCloseTo(102)
  expect(shape(-100, W)).toBe(-100) // 1:1 inside
  expect(shape(80, W)).toBeLessThan(80)
  expect(shape(80, W)).toBeGreaterThan(0)
  expect(shape(-300, W)).toBeGreaterThan(-300)
  expect(shape(-300, W)).toBeLessThan(-200)
  expect(deletes(-210, 0, W)).toBe(true)
  expect(deletes(-120, 0, W)).toBe(false)
  expect(deletes(-120, -400, W)).toBe(true) // a flick carries it
  expect(deletes(-210, 1200, W)).toBe(false) // flicked back
})

it('m2: the pill box, its clip text round-trips, and the stretch leads with the new edge', () => {
  const b = box({ clientWidth: 500, clientHeight: 60 }, { offsetLeft: 120, offsetTop: 4, offsetWidth: 100, offsetHeight: 52 })
  expect(b).toEqual({ t: 4, r: 280, b: 4, l: 120 })
  expect(parse(clip(b))).toEqual(b)
  const to = { t: 4, r: 80, b: 4, l: 320 }
  expect(mid(b, to)).toEqual({ t: 7, b: 7, l: 120, r: 80 }) // moving right: spans both tabs
  expect(mid(to, b)).toEqual({ t: 7, b: 7, l: 120, r: 80 })
  expect(parse('none')).toBeNull()
})

it('m6: the toss tops out above the higher end', () => {
  const a = arc(300)
  expect(a.peak).toBe(-220)
  expect(a.o).toBeGreaterThan(0)
  expect(a.o).toBeLessThan(0.5) // falls further than it rose
  expect(arc(-100).peak).toBe(-320)
})

it('m3: the flyer lies over the card photo and then over the sheet photo', () => {
  const I = coverBox({ x: 0, y: 0, w: 800, h: 800 }) // 4:5 photo in a square: 800×1000, 100 px cut top and bottom
  expect(I).toEqual({ x: 0, y: -100, w: 800, h: 1000 })
  const c = atCard(I, { x: 40, y: 300, w: 200, h: 250 })
  expect(c.transform).toBe('translate(40px, 400px) scale(0.25)')
  expect(atSheet(I, { x: 0, y: 0, w: 800, h: 800 }).clipPath).toBe('inset(100px 0px 100px 0px round 0px)')
})

it('m1: the splash signature follows the stop-list (a stopped drink leaves the chapters and the ticker)', async () => {
  const { SEED, setMenu } = await import('../data')
  const { vitrinaSig } = await import('./vitrina')
  setMenu(SEED)
  const a = vitrinaSig()
  expect(a).toContain('iced-latte')
  expect(vitrinaSig()).toBe(a) // an unchanged menu never rebuilds it
  setMenu({ ...SEED, products: SEED.products.map((p) => (p.id === 'iced-latte' ? { ...p, off: true } : p)) })
  expect(vitrinaSig()).not.toContain('iced-latte')
  setMenu(SEED)
  expect(vitrinaSig()).toBe(a)
})

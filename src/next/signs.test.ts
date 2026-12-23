import { beforeEach, expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import { fit } from './fit'
import { CREAM, DARK, colorOf, inkOn, luminance, parade } from './palette'
import CUTS from './cuts.json'
import { calledBy } from './called'
import { GOALS, GOLD, KEEP_DAYS, SERIES, SIGNS, VISITS_KEY, bySign, draw, nextTrail, remember, visits, type Visit } from './signs'

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 23, 7)
const v = (o: Partial<Visit> = {}): Visit => ({ id: 'a', day: '2026-12-22', at: NOW - DAY, sign: 'fox', no: 1, goal: 0, trail: [], cups: [{ pid: 'raf', size: 0, mods: [], qty: 1 }], ...o })
let store: Record<string, string>
beforeEach(() => {
  store = {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, x: string) => void (store[k] = x) })
})

test('a visit is found by its sign, newest first, for a week', () => {
  remember(v({ id: 'old', at: NOW - (KEEP_DAYS + 1) * DAY }), NOW)
  remember(v({ id: 'a' }), NOW)
  remember(v({ id: 'b', at: NOW - 1000 }), NOW)
  remember(v({ id: 'c', sign: 'owl' }), NOW)
  expect(bySign('fox', NOW).map((x) => x.id)).toEqual(['b', 'a'])
})

test('a new visit replaces the one the guest was recognised by', () => {
  const first = v()
  remember(first, NOW)
  remember(v({ id: 'b', sign: 'owl', at: NOW }), NOW, first)
  expect(visits(NOW).map((x) => x.id)).toEqual(['b'])
})

test('storage is a trust boundary: broken visits are dropped, blocked storage still works', () => {
  store[VISITS_KEY] = JSON.stringify([v(), { id: 1 }, v({ id: 'x', cups: [] }), null])
  expect(visits(NOW).map((x) => x.id)).toEqual(['a'])
  store[VISITS_KEY] = '{'
  expect(() => visits(NOW)).not.toThrow()
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } })
  remember(v({ id: 'm' }), NOW)
  expect(visits(NOW).some((x) => x.id === 'm')).toBe(true)
})

test('the series grows once a day and starts over after the fifth visit', () => {
  expect(nextTrail(null, true, '2026-12-23')).toEqual([])
  expect(nextTrail(v({ trail: [true] }), false, '2026-12-23')).toEqual([true, false])
  expect(nextTrail(v({ trail: [true] }), false, '2026-12-22')).toEqual([true])
  expect(nextTrail(v({ trail: Array(SERIES - 1).fill(true) }), true, '2026-12-23')).toEqual([])
})

test('a sign is never the last one, prefers signs nobody has today, and the fifth is gold', () => {
  const from = v()
  for (const s of SIGNS) if (s.id !== 'owl' && s.id !== 'fox') remember(v({ id: s.id, sign: s.id, day: '2026-12-23', at: NOW }), NOW)
  for (let i = 0; i < 20; i++) {
    const d = draw(NOW, '2026-12-23', [], from, () => i / 20)
    expect(d.sign).toBe('owl')
    expect(d.goal).not.toBe(from.goal)
    expect(GOALS[d.goal]).toBeDefined()
  }
  expect(draw(NOW, '2026-12-23', [true, true, true, true], from).sign).toBe(GOLD.id)
})

test('the name on the ticket fits place_order and always names the sign', () => {
  for (const s of [...SIGNS, GOLD]) for (const l of ['kk', 'ru', 'en'] as const) {
    expect(calledBy(s.id, l).length).toBeLessThanOrEqual(24)
    expect(calledBy(s.id, l)).toContain(s.name[l])
  }
})

test('every drink of the menu has a cut-out and a readable ground', () => {
  for (const p of SEED.products) {
    expect(CUTS).toHaveProperty(p.id)
    const a = luminance(colorOf(p)), b = luminance(inkOn(colorOf(p)))
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), p.id).toBeGreaterThan(4.5)
  }
  expect([CREAM, DARK]).toContain(inkOn('#808080'))
})

test('the splash shows every drink on sale once, hits and the season first', () => {
  const all = PRODUCTS.map((p) => ({ ...p, off: p.id === 'latte' }))
  const order = parade(all)
  expect(new Set(order.map((p) => p.id)).size).toBe(all.length - 1)
  expect(order.slice(0, all.filter((p) => p.badge).length).every((p) => p.badge)).toBe(true)
})

test('a long name takes two lines when that makes it larger', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  expect(fit('Горячий шоколад', 600, 300).lines).toEqual(['ГОРЯЧИЙ', 'ШОКОЛАД'])
  expect(fit('Раф', 600, 300).lines).toEqual(['РАФ'])
})

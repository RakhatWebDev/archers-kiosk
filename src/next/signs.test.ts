import { beforeEach, expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import { fit } from './fit'
import { luminance, parade } from './palette'
import { LOOKS, fourOf, inkFor } from './styles'
import CUTS from './cuts.json'
import { GOLD, KEEP_DAYS, SERIES, SIGNS, VISITS_KEY, bySign, draw, nextStep, remember, visits, type Visit } from './signs'

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 23, 7)
const v = (o: Partial<Visit> = {}): Visit => ({ id: 'a', day: '2026-12-22', at: NOW - DAY, sign: 'horse', no: 1, here: true, step: 1, cups: [{ pid: 'raf', size: 0, mods: [], qty: 1 }], ...o })
let store: Record<string, string>
beforeEach(() => {
  store = {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, x: string) => void (store[k] = x) })
})

test('a visit is found by its sign, newest first, for a week', () => {
  remember(v({ id: 'old', at: NOW - (KEEP_DAYS + 1) * DAY }), NOW)
  remember(v({ id: 'a' }), NOW)
  remember(v({ id: 'b', at: NOW - 1000 }), NOW)
  remember(v({ id: 'c', sign: 'sun' }), NOW)
  expect(bySign('horse', NOW).map((x) => x.id)).toEqual(['b', 'a'])
})

test('a new visit replaces the one the guest was recognised by', () => {
  const first = v()
  remember(first, NOW)
  remember(v({ id: 'b', sign: 'sun', at: NOW }), NOW, first)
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
  expect(nextStep(null, '2026-12-23')).toBe(1)
  expect(nextStep(v({ step: 2 }), '2026-12-23')).toBe(3)
  expect(nextStep(v({ step: 2 }), '2026-12-22')).toBe(2)
  expect(nextStep(v({ step: SERIES }), '2026-12-23')).toBe(1)
})

test('a sign is never the last one, prefers signs nobody has today, and the fifth is gold', () => {
  const from = v()
  for (const s of SIGNS) if (s.id !== 'sun' && s.id !== 'horse') remember(v({ id: s.id, sign: s.id, day: '2026-12-23', at: NOW }), NOW)
  for (let i = 0; i < 20; i++) expect(draw(NOW, '2026-12-23', 2, from, () => i / 20)).toBe('sun')
  expect(draw(NOW, '2026-12-23', SERIES, from)).toBe(GOLD.id)
})

test('every drink of the menu has a cut-out and a readable ground', () => {
  for (const p of SEED.products) {
    expect(CUTS).toHaveProperty(p.id)
    for (const { id } of LOOKS) {
      const a = luminance(fourOf(id, p)[0]), b = luminance(inkFor(id, p))
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${id}: ${p.id}`).toBeGreaterThan(id === 'dala' ? 3 : 4.5) // the sky holds the giant name only
    }
  }
})

test('the splash shows every drink on sale once, hits and the season first', () => {
  const all = PRODUCTS.map((p) => ({ ...p, off: p.id === 'latte' }))
  const order = parade(all)
  expect(new Set(order.map((p) => p.id)).size).toBe(all.length - 1)
  expect(order.slice(0, all.filter((p) => p.badge).length).every((p) => p.badge)).toBe(true)
})

test('a long name takes two lines when that makes it larger', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  expect(fit('Горячий шоколад', 600, 300, LOOKS[2]).lines).toEqual(['Горячий', 'шоколад'])
  expect(fit('Раф', 600, 300, LOOKS[0]).lines).toEqual(['РАФ'])
})

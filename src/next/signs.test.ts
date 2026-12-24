import { beforeEach, expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import { fit } from './fit'
import { LOOKS } from './looks'
import { fourOf, inkOn, luminance, parade } from './palette'
import CUTS from './cuts.json'
import { OWN, stars } from './sets'
import { STANDS, standOf } from './stand'
import { GOLD, KEEP_DAYS, KEEP_MAX, SERIES, SIGNS, VISITS_KEY, bySign, draw, gifted, nextStep, remember, trail, visits, type Visit } from './signs'

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 23, 7)
const v = (o: Partial<Visit> = {}): Visit => ({ id: 'a', day: '2026-12-22', at: NOW - DAY, sign: 'horse', no: 1, here: true, step: 1, cups: [{ pid: 'raf', size: 0, mods: [], qty: 1 }], ...o })
let store: Record<string, string>
beforeEach(() => {
  store = {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, x: string) => void (store[k] = x) })
})

test('a visit is found by its sign, newest first, for KEEP_DAYS', () => {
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

test('a guest who comes once a week gets to the fifth visit', () => {
  let from: Visit | null = null
  for (let i = 0; i < SERIES; i++) {
    const now = NOW + i * 7 * DAY + i * 3_600_000, day = new Date(now).toISOString().slice(0, 10) // an hour later every week
    from = from && visits(now).find((x) => x.id === from!.id) || null
    const next = v({ id: `w${i}`, day, at: now, step: nextStep(from, day) })
    remember(next, now, from)
    from = next
  }
  expect(from!.step).toBe(SERIES)
})

test('no room for all: guests who came once go first, and what is kept leaves room for the outbox', () => {
  const past = Array.from({ length: 4 }, () => ({ pid: 'lem-raspberry', sign: 'chariot' }))
  const cups = [0, 1].map(() => ({ pid: 'lem-raspberry', size: 0, mods: ['oat', 'vanilla'], qty: 1 }))
  store[VISITS_KEY] = JSON.stringify(Array.from({ length: KEEP_MAX }, (_, i) => v({ id: `${i}`.padStart(36, '0'), at: NOW - (i + 1) * 1000, step: i % 3 ? 1 : 4, cups, past })))
  const oldest = visits(NOW).at(-1)!
  expect(oldest.step).toBe(4)
  remember(v({ id: 'new', at: NOW }), NOW)
  const kept = visits(NOW)
  expect(kept).toHaveLength(KEEP_MAX)
  expect(kept[0].id).toBe('new')
  expect(kept.some((x) => x.id === oldest.id)).toBe(true)
  expect(store[VISITS_KEY].length).toBeLessThan(2_000_000)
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

test('the fifth visit brings a gift once: not to the second order of that day, not to any other visit', () => {
  const day = '2026-12-23'
  expect(gifted(v({ step: 4 }), nextStep(v({ step: 4 }), day), day)).toBe(true)
  expect(gifted(v({ step: 5, day }), nextStep(v({ step: 5, day }), day), day)).toBe(false)
  for (const from of [null, v({ step: 3 }), v({ step: 5 })]) expect(gifted(from, nextStep(from, day), day)).toBe(false)
})

test('every cut-out has its place on the podium, and no cup is higher than its box', () => {
  expect(Object.keys(STANDS).sort()).toEqual(Object.keys(CUTS).sort())
  for (const p of PRODUCTS) {
    const s = standOf(p)
    expect(s.tall - s.sink, p.id).toBeLessThanOrEqual(1)
    expect(Math.abs(s.x), p.id).toBeLessThan(0.25)
  }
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
      const on = (hex: string) => { const [a, b] = [luminance(hex), luminance(inkOn(hex))]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
      expect(on(fourOf(id, p)[0]), `${id}: ${p.id}`).toBeGreaterThan(id === 'vitrina' || id === 'tamgaly' || id === 'steklo' ? 3 : 4.5) // there it holds the giant name only
      if (id === 'sloi') expect(on(fourOf(id, p)[3]), `the bottom of ${p.id}`).toBeGreaterThan(4.5)
    }
  }
})

test('the series keeps every visit in its place, also for a guest from before it was kept', () => {
  const now = { pid: 'latte', sign: 'sun' }
  expect(trail(null, 1, now)).toEqual([now])
  expect(trail(v({ step: 2 }), 3, now)).toEqual([{ pid: 'raf', sign: 'horse' }, { pid: 'raf', sign: 'horse' }, now])
  expect(trail(v({ step: 2, past: [{ pid: 'a', sign: 'b' }, { pid: 'raf', sign: 'horse' }] }), 2, now)).toEqual([{ pid: 'a', sign: 'b' }, now]) // the same day again
  expect(trail(v({ step: SERIES }), 1, now)).toEqual([now])
})

test('the splash shows every drink on sale once, hits and the season first', () => {
  const all = PRODUCTS.map((p) => ({ ...p, off: p.id === 'latte' }))
  const order = parade(all)
  expect(new Set(order.map((p) => p.id)).size).toBe(all.length - 1)
  expect(order.slice(0, all.filter((p) => p.badge).length).every((p) => p.badge)).toBe(true)
})

test('a long name takes two lines when that makes it larger', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  expect(fit('Горячий шоколад', 600, 300, LOOKS[0]).lines).toEqual(['Горячий', 'шоколад'])
  expect(fit('Раф', 600, 300, LOOKS[0]).lines).toEqual(['Раф'])
})

test('the splash of «Стекло» shows only drinks with a set of their own, or every drink when none of those is on sale', () => {
  expect(stars(PRODUCTS).map((p) => p.id).sort()).toEqual([...OWN].sort())
  const files = Object.keys(import.meta.glob('/public/photos/set/*.webp'))
  for (const id of OWN) for (const k of ['', '-near']) expect(files).toContain(`/public/photos/set/${id}${k}.webp`)
  const rest = PRODUCTS.filter((p) => !OWN.includes(p.id))
  expect(stars(rest)).toEqual(rest)
})

import { expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import type { Status } from '../orders'
import { contents, dayOf, waiting } from './day'
import { fit } from './fit'
import { LOOKS } from './looks'
import { fourOf, inkOn, luminance, parade } from './palette'
import CUTS from './cuts.json'
import { OWN, stars } from './sets'
import { STANDS, standOf } from './stand'

test('every cut-out has its place on the podium, and no cup is higher than its box', () => {
  expect(Object.keys(STANDS).sort()).toEqual(Object.keys(CUTS).sort())
  for (const p of PRODUCTS) {
    const s = standOf(p)
    expect(s.tall - s.sink, p.id).toBeLessThanOrEqual(1)
    expect(Math.abs(s.x), p.id).toBeLessThan(0.25)
  }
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

test('the day of the barista: accepted orders are counted, and the ones nobody took stand out', () => {
  const e = (id: string, status: Status, no: number, at: number, cart: [string, number, number, string[]][]) => ({
    id, status, no, at, day: '', name: '', here: true, note: '', saving: 0, total: 100,
    lines: cart.map(([name, ml, qty]) => ({ qty, name, ml, mods: [], disc: null })), cart: cart.map(([pid, , qty, mods]) => ({ key: pid, pid, size: 0, mods, qty, at })),
  })
  const all = [
    e('f', 'changed', 5, 6, [['raf', 350, 1, []]]), // went back to change it and never returned
    e('e', 'missed', 4, 5, [['latte', 350, 1, []]]),
    e('d', 'accepted', 3, 4, [['latte', 450, 1, ['m-oat']], ['latte', 350, 1, []]]),
    e('c', 'changed', 3, 3, [['latte', 350, 1, []]]), // came again as d
    e('b', 'cancelled', 2, 2, [['latte', 350, 9, []]]),
    e('a', 'accepted', 1, 1, [['latte', 350, 2, ['m-oat']], ['raf', 350, 1, []]]),
  ]
  const d = dayOf(all)
  expect([d.orders, d.cups, d.total]).toEqual([2, 5, 200])
  expect(d.drinks.get('latte')).toEqual({ qty: 4, sizes: [[350, 3], [450, 1]] })
  expect(d.mods.get('m-oat')).toBe(3)
  expect(waiting(all, 6).map((o) => o.id)).toEqual(['f', 'e'])
  expect(waiting(all, 40 * 60_000)).toEqual([]) // nobody waits that long
})

test('a line of the barista’s list says all there is to make: the add-ons and the guest’s wish too', () => {
  const line = (qty: number, name: string, ml: number | null, mods: string[]) => ({ qty, name, ml, mods, disc: null })
  const say = (note: string, ...lines: ReturnType<typeof line>[]) => contents({ lines, note }).replace(/\u00a0/g, ' ')
  expect(say('', line(1, 'Капучино', 350, ['Овсяное молоко', 'Ваниль']), line(2, 'Эспрессо', 30, []))).toBe('Капучино 350 мл + Овсяное молоко + Ваниль, 2 × Эспрессо 30 мл')
  expect(say('без сахара', line(1, 'Чай', null, []))).toBe('Чай · «без сахара»')
})

import { expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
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

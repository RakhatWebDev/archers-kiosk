import { expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import { fit } from './fit'
import { LOOKS } from './looks'
import { fourOf, inkOn, luminance, parade } from './palette'
import CUTS from './cuts.json'
import { reel, tidy } from './reel'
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
  const files = Object.keys(import.meta.glob('./photos/set/*.webp'))
  for (const id of OWN) for (const k of ['', '-near']) expect(files).toContain(`./photos/set/${id}${k}.webp`)
  const rest = PRODUCTS.filter((p) => !OWN.includes(p.id))
  expect(stars(rest)).toEqual(rest)
})

test('a film of the splash is downloaded once, only as a film, and an old version of it leaves the iPad', async () => {
  const kept = new Map<string, Response>()
  const shelf = {
    match: async (u: string) => kept.get(u)?.clone(), put: async (u: string, r: Response) => void kept.set(u, r),
    keys: async () => [...kept.keys()].map((u) => ({ url: `https://kiosk${u}` })), delete: async (r: { url: string }) => kept.delete(new URL(r.url).pathname),
  }
  const load = vi.fn(async (u: string) => new Response(u, { headers: { 'content-type': u.endsWith('.mp4') ? 'video/mp4' : 'text/html' } }))
  vi.stubGlobal('caches', { open: async () => shelf })
  vi.stubGlobal('fetch', load)
  for (let i = 0; i < 2; i++) expect(await (await reel('/rolik/a-1.mp4'))?.text()).toBe('/rolik/a-1.mp4')
  expect(load).toHaveBeenCalledTimes(1)
  expect(await reel('/rolik/gone')).toBeNull()             // the site's page instead of a film
  await reel('/rolik/a-2.mp4')
  await tidy(['/rolik/a-2.mp4'])
  expect([...kept.keys()]).toEqual(['/rolik/a-2.mp4'])
  vi.stubGlobal('caches', { open: async () => { throw new Error('storage is blocked') } })
  expect(await reel('/rolik/a-2.mp4')).not.toBeNull()
  load.mockRejectedValueOnce(new TypeError('no network'))
  expect(await reel('/rolik/a-3.mp4')).toBeNull()
  vi.unstubAllGlobals()
})

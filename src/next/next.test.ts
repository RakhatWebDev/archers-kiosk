import { expect, test, vi } from 'vitest'
import { PRODUCTS, SEED } from '../data'
import type { Status } from '../orders'
import type { OwnFilm } from '../splash'
import { contents, dayOf, waiting } from './day'
import { FILMS, filmsWith } from './films'
import { fit } from './fit'
import { LOOKS } from './looks'
import { fourOf, inkOn, luminance, parade } from './palette'
import CUTS from './cuts.json'
import { reel, tidy } from './reel'
import { OWN, stars } from './sets'
import { SHOTS, shotOf } from './shots'
import { STANDS, cutOf, standOf } from './stand'

test('every cut-out has its place on the podium, and no cup is higher than its box', () => {
  expect([...Object.keys(STANDS), ...Object.values(SHOTS)].sort()).toEqual(Object.keys(CUTS).sort())
  for (const p of PRODUCTS) {
    const s = standOf(p)
    expect(s.tall - s.sink, p.id).toBeLessThanOrEqual(1)
    expect(Math.abs(s.x), p.id).toBeLessThan(0.25)
  }
})

test('a photo of the session belongs to one drink, and the drink to the menu', () => {
  expect(new Set(Object.values(SHOTS)).size).toBe(Object.keys(SHOTS).length)
  for (const [id, shot] of Object.entries(SHOTS)) {
    const p = PRODUCTS.find((p) => p.id === id)!
    expect(p, id).toBeDefined()
    expect(cutOf(p), id).toEqual((CUTS as Record<string, unknown>)[shot])
  }
})

test('every drink of the menu has a cut-out and a readable ground', () => {
  for (const p of SEED.products) {
    expect(CUTS).toHaveProperty(shotOf(p.id))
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
  for (const id of OWN) for (const k of ['', '-near', '-cast', '-s']) expect(files).toContain(`./photos/set/${id}${k}.webp`)
  for (const id of ['plain', 'plain-mid', 'plain-high']) for (const k of ['', '-cast', '-s']) expect(files).toContain(`./photos/set/${id}${k}.webp`)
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

test('the owner\'s own films and photos stand among the build\'s, and stay on the iPad while he has them', async () => {
  const src = 'https://ab.supabase.co/storage/v1/object/public/splash/own-a1.mp4'
  const film: OwnFilm = { id: 'own-a1', kind: 'video', name: 'Новый год', src, pic: 'p', secs: 14, at: [50, 20] }
  const mine = filmsWith({ drinks: [], films: ['own-b2', 's-lukom', 'own-a1'], off: [], every: 3, own: [film, { ...film, id: 'own-b2', kind: 'photo', secs: 6, at: null }] })
  expect(filmsWith(null)).toEqual(FILMS)
  expect(mine.slice(0, FILMS.length)).toEqual(FILMS)
  expect(mine.slice(FILMS.length)).toEqual([
    { id: 'own-a1', name: 'Новый год', about: 'Ваше видео', src, pic: 'p', secs: 14, at: '50% 20%', own: true, moving: true },
    { id: 'own-b2', name: 'Новый год', about: 'Ваше фото', src, pic: 'p', secs: 6, own: true, photo: true },
  ])

  const kept = new Map<string, Response>()
  vi.stubGlobal('caches', { open: async () => ({
    match: async (u: string) => kept.get(u)?.clone(), put: async (u: string, r: Response) => void kept.set(u, r),
    keys: async () => [...kept.keys()].map((u) => ({ url: u })), delete: async (r: { url: string }) => kept.delete(r.url),
  }) })
  vi.stubGlobal('fetch', async (u: string) => new Response(u, { headers: { 'content-type': u.endsWith('.mp4') ? 'video/mp4' : u.endsWith('.webp') ? 'image/webp' : 'application/json' } }))
  const photo = src.replace('a1.mp4', 'b2.webp')
  expect(await reel(photo)).toBeNull() // a film is asked for, and this is a picture
  expect(await (await reel(photo, 'image'))?.text()).toBe(photo)
  await reel(src)
  expect(await reel(src.replace('a1.mp4', 'gone'), 'image')).toBeNull() // the answer of Storage about a file that is not there
  await tidy([src])
  expect([...kept.keys()]).toEqual([src])
  vi.unstubAllGlobals()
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

import { afterEach, expect, it } from 'vitest'
import { SEED, ticketName } from '../data'
import { rowsToMenu } from '../menuRows'
import { DEV_KEY, devOffset, readDev, sampleDiscounts, seedRows, writeDev } from './seedRows'

const store = new Map<string, string>()
const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true })
afterEach(() => store.clear())

it('round-trips SEED: rowsToMenu(seedRows()) is SEED with sequential size ids', () => {
  let id = 0
  const { menu, paused, canDiscount } = rowsToMenu(seedRows())
  expect(menu).toEqual({
    ...SEED,
    mods: SEED.mods.map((m) => ({ ...m, off: false })),
    products: SEED.products.map((p) => ({ ...p, off: false, ticket: ticketName(p), sizes: p.sizes.map((s) => ({ ...s, id: ++id })) })),
  })
  expect([paused, canDiscount]).toEqual([false, true])
  // a JSON round trip, as through the localStorage cache, changes nothing
  expect(rowsToMenu(JSON.parse(JSON.stringify(seedRows({ discounts: sampleDiscounts() }))))).toEqual(rowsToMenu(seedRows({ discounts: sampleDiscounts() })))
})

it('the sample discounts: iced drinks and lemonades −20% 20:00–22:00 every day, Раф −15% always', () => {
  const d = sampleDiscounts()
  const cats = new Set(SEED.products.filter((p) => d.some((x) => x.product_id === p.id && x.pct === 20)).map((p) => p.cat))
  expect([...cats].sort()).toEqual(['cold', 'lemonade'])
  expect(d.find((x) => x.product_id === 'raf')).toMatchObject({ pct: 15, mode: 'always' })
})

it('stop-lists, pauses and drops the discounts table on request', () => {
  const { menu, paused, canDiscount } = rowsToMenu(seedRows({ off: ['latte', 'm-oat'], paused: true, discounts: null }))
  expect(menu.products.filter((p) => p.off).map((p) => p.id)).toEqual(['latte'])
  expect(menu.mods.filter((m) => m.off).map((m) => m.id)).toEqual(['m-oat'])
  expect([paused, canDiscount]).toEqual([true, false])
})

it('the dev state: stop-list and clock from localStorage, tolerant of junk', () => {
  expect(readDev()).toEqual({ off: [] })
  store.set(DEV_KEY, '{bad')
  expect(readDev()).toEqual({ off: [] })
  writeDev({ off: ['raf', 1 as unknown as string], now: '2026-12-07T21:30:00+05:00' })
  expect(readDev()).toEqual({ off: ['raf'], now: '2026-12-07T21:30:00+05:00' })
  expect(rowsToMenu(seedRows({ off: readDev().off })).menu.products.find((p) => p.id === 'raf')?.off).toBe(true)
  expect(devOffset(readDev(), Date.UTC(2026, 11, 7, 16, 0))).toBe(30 * 60_000)
  expect(devOffset({ off: [], now: 'never' })).toBe(0)
})

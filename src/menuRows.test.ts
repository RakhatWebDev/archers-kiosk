import { expect, it } from 'vitest'
import { SEED, type L } from './data'
import { discountRows, rowsToMenu, type MenuRows } from './menuRows'
import { sampleDiscounts, seedRows } from './dev/seedRows'
import type { DiscountRow } from './discount'

const l = (s: string): L => ({ ru: s, kk: s, en: s })

it('turns menu rows into the kiosk menu', () => {
  const art = { v: 'cup' as const }
  const { menu, paused } = rowsToMenu({
    categories: [{ id: 'coffee', sort: 0, name: l('Кофе') }],
    products: [
      { id: 'latte', category_id: 'coffee', name: l('Латте'), description: l('d'), badge: 'hit', art, sort: 0, available: true,
        product_sizes: [{ id: 12, ml: 450, price: 1390, sort: 1 }, { id: 11, ml: 350, price: 1290, sort: 0 }],
        product_modifier_groups: [{ group_id: 'syrup' }, { group_id: 'milk' }] },
      { id: 'iced-latte', category_id: 'coffee', name: l('Айс латте'), description: l('d'), badge: 'weird', art, sort: 1, available: false,
        product_sizes: [{ id: 13, ml: null, price: 1390, sort: 0 }], product_modifier_groups: [] },
      { id: 'ghost', category_id: 'coffee', name: l('Призрак'), description: l('d'), badge: null, art, sort: 2, available: true,
        product_sizes: [], product_modifier_groups: [] },
    ],
    groups: [{ id: 'syrup', name: l('Сироп'), max_select: 2, sort: 1 }, { id: 'milk', name: l('Молоко'), max_select: 1, sort: 0 }],
    modifiers: [
      { id: 'm-oat', group_id: 'milk', name: l('Овсяное'), price: 690, available: false, sort: 0 },
      { id: 's-caramel', group_id: 'syrup', name: l('Карамель'), price: 150, available: true, sort: 1 },
    ],
    settings: [{ key: 'kiosk_paused', value: true }],
  })
  const [latte, iced] = menu.products
  expect(latte.sizes).toEqual([{ id: 11, ml: 350, price: 1290 }, { id: 12, ml: 450, price: 1390 }])
  expect(latte.mods).toEqual(['milk', 'syrup'])
  expect(latte.badge).toBe('hit')
  expect(iced.sizes[0].ml).toBeUndefined()
  expect(iced.badge).toBeUndefined()
  expect(iced.off).toBe(true)
  expect(menu.products.map((p) => p.id)).toEqual(['latte', 'iced-latte'])
  expect(menu.mods.find((m) => m.id === 'm-oat')?.off).toBe(true)
  expect(menu.groups.milk).toEqual({ name: l('Молоко'), max: 1 })
  expect(paused).toBe(true)
})

it('round-trips the prototype menu', () => {
  let id = 0
  const r = seedRows()
  // Every list reversed: PostgREST returns rows in no fixed order, so only `sort` may decide it.
  const result = rowsToMenu({
    ...r,
    categories: [...r.categories].reverse(),
    products: [...r.products].reverse().map((p) => ({
      ...p, product_sizes: [...p.product_sizes].reverse(), product_modifier_groups: [...p.product_modifier_groups].reverse(),
    })),
    groups: [...r.groups].reverse(),
    modifiers: [...r.modifiers].reverse(),
  })
  expect(Object.keys(result.menu.groups)).toEqual(Object.keys(SEED.groups))
  expect(result).toEqual({
    menu: {
      ...SEED,
      mods: SEED.mods.map((m) => ({ ...m, off: false })),
      products: SEED.products.map((p) => ({ ...p, off: false, sizes: p.sizes.map((s) => ({ ...s, id: ++id })) })),
    },
    paused: false,
    canDiscount: true,
  })
})

it('round-trips the sample discounts', () => {
  const { menu } = rowsToMenu(seedRows({ discounts: sampleDiscounts() }))
  const p = (id: string) => menu.products.find((x) => x.id === id)!
  expect(p('raf').disc).toEqual({ on: true, pct: 15, mode: 'always', days: [], from: 1200, to: 1320 })
  expect(p('red-arrow').disc).toEqual({ on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 })
  expect(p('iced-latte').disc?.pct).toBe(20)
  expect(p('latte').disc).toBeUndefined()
  expect(menu.products.filter((x) => x.disc)).toHaveLength(sampleDiscounts().length)
})

it('refuses an empty menu', () => {
  const rows = seedRows()
  for (const r of [
    { ...rows, products: [] },
    { ...rows, categories: [] },
    { ...rows, settings: [] },
    { categories: [], products: [], groups: [], modifiers: [], settings: [] },
  ]) expect(() => rowsToMenu(r)).toThrow('menu: empty')
  expect(() => rowsToMenu({ ...rows, products: 'x' } as unknown as MenuRows)).toThrow('menu: bad rows')
})

const row = (o: Partial<DiscountRow> = {}): DiscountRow =>
  ({ product_id: 'latte', enabled: true, pct: 20, mode: 'schedule', days: [4], from_min: 1200, to_min: 1320, ...o })

it('reads discounts: null is an old DB, a missing key an old cache, a bad rule is dropped', () => {
  const old = rowsToMenu(seedRows({ discounts: null }))
  expect(old.canDiscount).toBe(false)
  expect(old.menu.products.some((p) => p.disc)).toBe(false)
  const cache: MenuRows = seedRows()
  delete cache.discounts
  const before = rowsToMenu(cache)
  expect(before.canDiscount).toBe(false)
  expect(before.menu.products.some((p) => p.disc)).toBe(false)
  const bad = rowsToMenu(seedRows({ discounts: [
    row(), row({ product_id: 'raf', pct: 0 }), row({ product_id: 'mocha', days: [] }), row({ product_id: 'cocoa', from_min: 1320, to_min: 360 }),
    row({ product_id: 'ghost' }), null as unknown as DiscountRow,
  ] }))
  expect(bad.canDiscount).toBe(true)
  expect(bad.menu.products.filter((p) => p.disc).map((p) => p.id)).toEqual(['latte'])
})

it('maps the product_discounts select: a missing table is null, any other error throws', () => {
  expect(discountRows({ data: [row()], error: null })).toEqual([row()])
  expect(discountRows({ data: null, error: null })).toEqual([])
  expect(discountRows({ data: null, error: { code: 'PGRST205', message: 'no table' } })).toBeNull()
  expect(discountRows({ data: null, error: { code: '42P01', message: 'relation does not exist' } })).toBeNull()
  expect(() => discountRows({ data: null, error: { code: '42501', message: 'permission denied' } })).toThrow('permission denied')
  expect(() => discountRows({ data: null, error: { message: 'TypeError: Failed to fetch' } })).toThrow()
  // the code survives the throw: the admin tells «нет прав» from «нет связи»
  expect(() => discountRows({ data: null, error: { code: '42501', message: 'permission denied' } })).toThrow(expect.objectContaining({ code: '42501' }))
})

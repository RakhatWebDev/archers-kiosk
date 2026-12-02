import { expect, it } from 'vitest'
import { SEED, type L } from './data'
import { rowsToMenu, type MenuRows } from './menuRows'

const l = (s: string): L => ({ ru: s, kk: s, en: s })

/** Rows the way gen-menu-seed.ts writes SEED into the database; size ids from a counter. */
function seedRows(): MenuRows {
  let id = 0
  return {
    categories: SEED.cats.map((c, i) => ({ id: c.id, sort: i, name: c.name })),
    products: SEED.products.map((p, i) => ({
      id: p.id, category_id: p.cat, name: p.name, description: p.desc, badge: p.badge ?? null, art: p.art, sort: i, available: true,
      product_sizes: p.sizes.map((s, j) => ({ id: ++id, ml: s.ml ?? null, price: s.price, sort: j })),
      product_modifier_groups: (p.mods ?? []).map((g) => ({ group_id: g })),
    })),
    groups: Object.entries(SEED.groups).map(([g, v], i) => ({ id: g, name: v.name, max_select: v.max, sort: i })),
    modifiers: SEED.mods.map((m, i) => ({ id: m.id, group_id: m.group, name: m.name, price: m.price, available: true, sort: i })),
    settings: [{ key: 'kiosk_paused', value: false }],
  }
}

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
  })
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

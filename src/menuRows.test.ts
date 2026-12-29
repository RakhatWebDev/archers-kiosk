import { expect, it } from 'vitest'
import { SEED, ticketName, type L } from './data'
import { themesOf } from './themes'
import { discountRows, fillL, rowsToMenu, type MenuRows } from './menuRows'
import { sampleDiscounts, sampleHours, seedRows } from './dev/seedRows'
import type { DiscountRow } from './discount'

const l = (s: string): L => ({ ru: s, kk: s, en: s })

it('turns menu rows into the kiosk menu', () => {
  const art = { v: 'cup' as const }
  const { menu, paused } = rowsToMenu({
    categories: [{ id: 'coffee', sort: 0, name: l('Кофе') }],
    products: [
      { id: 'latte', category_id: 'coffee', name: l('Латте'), description: l('d'), badge: 'hit', art, sort: 0, available: true,
        archived: false, photo: null, ticket_name: 'Латте',
        product_sizes: [{ id: 12, ml: 450, price: 1390, sort: 1, archived: false }, { id: 11, ml: 350, price: 1290, sort: 0, archived: false }],
        product_modifier_groups: [{ group_id: 'syrup' }, { group_id: 'milk' }] },
      { id: 'iced-latte', category_id: 'coffee', name: l('Айс латте'), description: l('d'), badge: 'weird', art, sort: 1, available: false,
        archived: false, photo: null, ticket_name: 'Айс латте',
        product_sizes: [{ id: 13, ml: null, price: 1390, sort: 0, archived: false }], product_modifier_groups: [] },
      { id: 'ghost', category_id: 'coffee', name: l('Призрак'), description: l('d'), badge: null, art, sort: 2, available: true,
        archived: false, photo: null, ticket_name: 'Призрак', product_sizes: [], product_modifier_groups: [] },
    ],
    groups: [{ id: 'syrup', name: l('Сироп'), max_select: 2, sort: 1 }, { id: 'milk', name: l('Молоко'), max_select: 1, sort: 0 }],
    modifiers: [
      { id: 'm-oat', group_id: 'milk', name: l('Овсяное'), price: 690, available: false, archived: false, sort: 0 },
      { id: 's-caramel', group_id: 'syrup', name: l('Карамель'), price: 150, available: true, archived: false, sort: 1 },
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
      products: SEED.products.map((p) => ({ ...p, off: false, ticket: ticketName(p), sizes: p.sizes.map((s) => ({ ...s, id: ++id })) })),
    },
    paused: false,
    oldPause: false,
    canDiscount: true,
    hours: sampleHours(),
    override: null,
    shop: null,
    canShop: false,
    splash: null,
    canSplash: false,
    ownMax: 0,
    themes: themesOf(null),
    canThemes: false,
  })
})

it('the splash setting: absent on an old DB, null until the owner sets it, then as set', () => {
  const rows = seedRows()
  const as = (value: unknown) => rowsToMenu({ ...rows, settings: [...rows.settings, { key: 'splash', value }] })
  const set = { drinks: ['raf', 'latte'], films: ['s-lukom', 'puta'], off: ['puta'], every: 2 }
  expect(as(null)).toMatchObject({ splash: null, canSplash: true })
  expect(as(set)).toMatchObject({ splash: { ...set, own: [] }, canSplash: true, ownMax: 0 })
  expect(rowsToMenu({ ...rows, settings: [...rows.settings, { key: 'splash_own', value: 20 }] }).ownMax).toBe(20)   // a DB that takes his own films
  expect(as({ ...set, every: 0 }).splash).toBeNull()   // not one this build can read: its own order
})

it('the shop\'s discount: absent on an old DB, null until the owner sets it, then on every drink; a broken one is none', () => {
  const rule = { on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 300 }
  const read = (...value: unknown[]) => {
    const r = seedRows()
    return rowsToMenu({ ...r, settings: [...r.settings, ...value.map((v) => ({ key: 'shop_discount', value: v }))] })
  }
  expect(read()).toMatchObject({ shop: null, canShop: false })
  expect(read(null)).toMatchObject({ shop: null, canShop: true })
  expect(read(rule).shop).toEqual(rule)
  expect(read(rule).menu.products.every((p) => p.shop?.pct === 20)).toBe(true)
  for (const bad of [{ ...rule, pct: 0 }, { ...rule, on: 'yes' }, { ...rule, days: [] }, 20, []]) {
    expect(read(bad).shop).toBeNull()
    expect(read(bad).menu.products.some((p) => 'shop' in p)).toBe(false)
  }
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

const T = Date.parse('2026-12-08T12:00:00+05:00')   // a Tuesday

it('drops archived drinks, sizes and add-ons; a drink with no live size goes too', () => {
  const rows = seedRows()
  const p = (id: string) => rows.products.find((x) => x.id === id)!
  p('latte').archived = true
  p('raf').product_sizes[0].archived = true
  for (const s of p('cappuccino').product_sizes) s.archived = true
  rows.modifiers.find((m) => m.id === 'm-oat')!.archived = true
  const { menu } = rowsToMenu(rows, T)
  const ids = menu.products.map((x) => x.id)
  expect(ids).not.toContain('latte')
  expect(ids).not.toContain('cappuccino')
  const raf = menu.products.find((x) => x.id === 'raf')!
  expect(raf.sizes).toEqual([{ id: p('raf').product_sizes[1].id, ml: 450, price: p('raf').product_sizes[1].price }])
  expect(menu.mods.map((m) => m.id)).not.toContain('m-oat')
})

it('an empty kk/en text shows the ru one', () => {
  expect(fillL({ ru: 'Раф', kk: '', en: ' ' })).toEqual({ ru: 'Раф', kk: 'Раф', en: 'Раф' })
  const rows = seedRows()
  const latte = rows.products.find((x) => x.id === 'latte')!
  latte.name = { ru: 'Латте', kk: '', en: '' }
  latte.description = { ru: 'Описание', kk: 'Сипаттама', en: '' }
  rows.modifiers.find((m) => m.id === 'm-oat')!.name = { ru: 'Овсяное', kk: '', en: 'Oat' }
  const { menu } = rowsToMenu(rows, T)
  const p = menu.products.find((x) => x.id === 'latte')!
  expect(p.name).toEqual({ ru: 'Латте', kk: 'Латте', en: 'Латте' })
  expect(p.desc).toEqual({ ru: 'Описание', kk: 'Сипаттама', en: 'Описание' })
  expect(menu.mods.find((m) => m.id === 'm-oat')!.name).toEqual({ ru: 'Овсяное', kk: 'Овсяное', en: 'Oat' })
})

it('passes the photo and the barista name through', () => {
  const url = 'https://x.supabase.co/storage/v1/object/public/menu-photos/latte-1.webp'
  const rows = seedRows()
  const latte = rows.products.find((x) => x.id === 'latte')!
  latte.photo = url
  latte.ticket_name = 'Латте большой'
  const { menu } = rowsToMenu(rows, T)
  expect(menu.products.find((x) => x.id === 'latte')).toMatchObject({ photo: url, ticket: 'Латте большой' })
  expect(menu.products.find((x) => x.id === 'raf')).not.toHaveProperty('photo')
  expect(ticketName(menu.products.find((x) => x.id === 'latte')!)).toBe('Латте большой')
})

it('reads the hours and the override; broken hours are null, an old DB has neither', () => {
  const hours = sampleHours()
  expect(rowsToMenu(seedRows({ hours }), T)).toMatchObject({ hours, override: null })
  for (const bad of ['junk', { days: [] }, null, { days: Array(7).fill({ mode: 'open', from: 240, to: 600 }) }]) {
    const rows = seedRows()
    rows.settings.find((s) => s.key === 'hours')!.value = bad
    expect(rowsToMenu(rows, T).hours).toBeNull()
  }
  expect(rowsToMenu(seedRows({ hours: null }), T)).toMatchObject({ hours: null, override: null })
  const closed = { kind: 'closed', until: '2026-12-09T08:00:00+05:00' } as const
  expect(rowsToMenu(seedRows({ override: closed }), T).override).toEqual(closed)
  for (const bad of ['x', { kind: 'pause', until: null }, { kind: 'closed', until: 5 }, { kind: 'closed' }]) {
    const rows = seedRows()
    rows.settings.find((s) => s.key === 'hours_override')!.value = bad
    expect(rowsToMenu(rows, T).override).toBeNull()
  }
})

it('paused: the old «Пауза», or a «Закрыть сейчас» still in force', () => {
  const paused = (o: Parameters<typeof seedRows>[0]) => rowsToMenu(seedRows(o), T).paused
  expect(paused({})).toBe(false)
  expect(paused({ paused: true })).toBe(true)
  expect(paused({ override: { kind: 'closed', until: null } })).toBe(true)
  expect(paused({ override: { kind: 'closed', until: '2026-12-08T12:00:01+05:00' } })).toBe(true)
  expect(paused({ override: { kind: 'closed', until: '2026-12-08T12:00:00+05:00' } })).toBe(false)
  expect(paused({ override: { kind: 'open_until', until: '2026-12-09T01:00:00+05:00' } })).toBe(false)
  // the schedule alone never pauses: the closed screen (Task 7) asks isOpen() at the moment of the tap
  expect(paused({ hours: { days: Array.from({ length: 7 }, () => ({ mode: 'closed' as const, from: 0, to: 0 })) } })).toBe(false)
})

it('reads a cache from before the menu editor (no archived, photo, ticket_name, hours)', () => {
  const rows = seedRows({ hours: null }) as unknown as { products: Record<string, unknown>[]; modifiers: Record<string, unknown>[] }
  for (const p of rows.products) {
    delete p.archived; delete p.photo; delete p.ticket_name
    for (const s of p.product_sizes as Record<string, unknown>[]) delete s.archived
  }
  for (const m of rows.modifiers) delete m.archived
  const { menu, hours } = rowsToMenu(rows as unknown as MenuRows, T)
  expect(menu.products).toHaveLength(SEED.products.length)
  expect(menu.products.every((p) => p.ticket === undefined && p.photo === undefined)).toBe(true)
  expect(menu.mods).toHaveLength(SEED.mods.length)
  expect(hours).toBeNull()
})

it('keeps the old «Пауза» apart from «Закрыть сейчас»: paused is the read-time snapshot, oldPause has no end', () => {
  const t = Date.UTC(2026, 11, 8, 7)
  const closed = { kind: 'closed' as const, until: new Date(t + 60_000).toISOString() }
  expect(rowsToMenu(seedRows({ override: closed }), t)).toMatchObject({ paused: true, oldPause: false })
  expect(rowsToMenu(seedRows({ paused: true }), t)).toMatchObject({ paused: true, oldPause: true })
})

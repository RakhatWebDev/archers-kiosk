import { expect, it } from 'vitest'
import { bigChange, bizDay, currentOf, dayRange, errText, eventText, modChecks, modInput, num, parsePrice, report, revertPlan, type AdminEvent } from './adminMath'
import { SEED, tenge } from './data'
import type { Rule } from './discount'
import { rowsToMenu } from './menuRows'
import { seedRows } from './dev/seedRows'

it('parsePrice accepts whole tenge 0–100000', () => {
  expect(parsePrice('1390')).toBe(1390)
  expect(parsePrice('1 390 ₸')).toBe(1390)
  expect(parsePrice(tenge(1390))).toBe(1390)   // no-break spaces, as the kiosk and the confirm text print it
  expect(parsePrice('0')).toBe(0)
  expect(parsePrice('100000')).toBe(100000)
  for (const s of ['', '12a', '-5', '13.5', '100001']) expect(parsePrice(s), s).toBeNull()
})

it('bigChange flags more than 50%', () => {
  expect(bigChange(1000, 1500)).toBe(false)
  expect(bigChange(1000, 1501)).toBe(true)
  expect(bigChange(1000, 500)).toBe(false)
  expect(bigChange(1000, 499)).toBe(true)
  expect(bigChange(1390, 13900)).toBe(true)
  expect(bigChange(0, 0)).toBe(false)
  expect(bigChange(0, 150)).toBe(true)
})

// Same instants as db-check 'biz_day switches at 05:00 Almaty'.
it('bizDay switches at 05:00 Almaty', () => {
  expect(bizDay(new Date('2026-12-01T04:59:00+05:00'))).toBe('2026-11-30')
  expect(bizDay(new Date('2026-12-01T05:00:00+05:00'))).toBe('2026-12-01')
  expect(bizDay(new Date('2026-12-01T23:30:00+05:00'))).toBe('2026-12-01')
})

it('bizDay is fixed UTC+5: 23:59Z is still the previous business day, 00:00Z starts the next', () => {
  expect(bizDay(new Date('2026-12-01T23:59:00Z'))).toBe('2026-12-01')
  expect(bizDay(new Date('2026-12-02T00:00:00Z'))).toBe('2026-12-02')
  expect(dayRange('2026-12-01')).toEqual(['2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z'])
  expect(dayRange('2026-12-31')[1]).toBe('2027-01-01T00:00:00.000Z')
})

it('num prints a price field with spaces', () => {
  expect(num(1290)).toBe('1 290')
  expect(num(990)).toBe('990')
  expect(num(100000)).toBe('100 000')
  expect(parsePrice(num(12900))).toBe(12900)
})

const o = (total: number, ...items: [string, string, number][]) =>
  ({ total, order_items: items.map(([product_id, title, qty]) => ({ product_id, title, qty })) })

it('report counts, sums, averages and ranks the top five', () => {
  expect(report([
    o(2230, ['latte', 'Латте', 1]),
    o(5450, ['latte', 'Латте', 2], ['tea-kazakh', 'Чай Казахский', 1]),
    o(7000, ['raf', 'Раф', 1], ['mocha', 'Мокко', 1], ['cocoa', 'Какао', 1], ['bumble', 'Бамбл кофе', 1], ['espresso', 'Эспрессо', 3]),
  ])).toEqual({
    count: 3, sum: 14680, avg: 4893, discount: 0, discountCups: 0, mismatch: 0, notAccepted: 0,
    top: [{ title: 'Латте', qty: 3 }, { title: 'Эспрессо', qty: 3 }, { title: 'Бамбл кофе', qty: 1 }, { title: 'Какао', qty: 1 }, { title: 'Мокко', qty: 1 }],
  })
})

it('report groups by product, keeps the first title and rounds the average', () => {
  // 1001 / 2 = 500.5: Math.round gives 501, Math.floor 500; a renamed drink must not split into two top-5 entries
  expect(report([o(1001, ['latte', 'Латте', 1]), o(0, ['latte', 'Латте старый', 1])]))
    .toMatchObject({ count: 2, sum: 1001, avg: 501, top: [{ title: 'Латте', qty: 2 }] })
})

it('an empty day reports zeros', () => {
  expect(report([])).toEqual({ count: 0, sum: 0, avg: null, top: [], discount: 0, discountCups: 0, mismatch: 0, notAccepted: 0 })
})

it('report adds the discounts, the price mismatches and the unaccepted Shows', () => {
  const rows = [
    // 2 × 1 390 −20% → 1 110: 280 off each; a line without a discount; an old row without the columns
    { id: 'a', total: 3500, price_mismatch: false, order_items: [
      { product_id: 'latte', title: 'Латте', qty: 2, base_price: 1390, discount_pct: 20 },
      { product_id: 'raf', title: 'Раф', qty: 1, base_price: 1590, discount_pct: 0 },
    ] },
    { id: 'b', total: 1290, price_mismatch: true, order_items: [{ product_id: 'americano', title: 'Американо', qty: 1, base_price: 1290, discount_pct: 15 }] },
    { id: 'c', total: 990, order_items: [{ product_id: 'espresso', title: 'Эспрессо', qty: 1 }] },
  ]
  const r = report(rows, [
    { order_id: 'x' }, { order_id: 'x' },   // one Show, logged twice: one
    { order_id: 'b' },                      // accepted later from «Последние заказы»: not counted
    { order_id: 'y' }, { order_id: null },
  ])
  // 1290 −15% = 1096.5 → 1090: 200 off
  expect(r).toMatchObject({ count: 3, sum: 5780, discount: 2 * 280 + 200, discountCups: 3, mismatch: 1, notAccepted: 3 })
})

const menu = rowsToMenu(seedRows({ discounts: [{ product_id: 'raf', enabled: true, pct: 15, mode: 'always', days: [], from_min: 1200, to_min: 1320 }], off: ['espresso'] })).menu
const ev = (kind: string, ref: string | null, before: unknown, after: unknown): AdminEvent => ({ id: 1, at: '2026-12-07T15:00:00Z', kind, ref, before, after })
const latte350 = String(menu.products.find((p) => p.id === 'latte')!.sizes[0].id)
const raf: Rule = { on: true, pct: 15, mode: 'always', days: [], from: 1200, to: 1320 }
const evening: Rule = { on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 }

it('eventText says each entry in Russian', () => {
  const latte = SEED.products.find((p) => p.id === 'latte')!
  expect(eventText(ev('price', `size:${latte350}`, latte.sizes[0].price, 1350), menu)).toBe(`Латте 350 мл: ${tenge(latte.sizes[0].price)} → ${tenge(1350)}`)
  expect(eventText(ev('available', 'product:espresso', null, false), menu)).toBe('Эспрессо: сегодня нет')
  expect(eventText(ev('available', 'product:espresso', null, true), menu)).toBe('Эспрессо: в наличии')
  expect(eventText(ev('pause', 'kiosk_paused', null, true), menu)).toBe('Пауза: вкл')
  expect(eventText(ev('discount', 'product:raf', raf, null), menu)).toBe('Раф: −15% · всегда → без скидки')
  expect(eventText(ev('discount', 'product:raf', null, { ...evening, on: false }), menu)).toBe('Раф: без скидки → −20% · каждый день 20:00–22:00 (выключена)')
})

it('revertPlan: a price goes back to before, asking first when it changed again', () => {
  const e = ev('price', `size:${latte350}`, 1290, 1350)
  expect(revertPlan(e, 1350)).toEqual({ fn: 'set_price', args: { p_kind: 'size', p_id: latte350, p_price: 1290 }, needsConfirm: false })
  expect(revertPlan(e, 1400)).toMatchObject({ args: { p_price: 1290 }, needsConfirm: true })
  expect(revertPlan(e, 1290)).toBeNull()        // already the old price
  expect(revertPlan(e, undefined)).toBeNull()   // the size is gone
  expect(revertPlan(ev('price', 'modifier:oat', 300, 350), 350)).toMatchObject({ args: { p_kind: 'modifier', p_id: 'oat', p_price: 300 } })
  expect(revertPlan(ev('price', 'size:1', null, 350), 350)).toBeNull()   // no before
})

it('revertPlan: availability and pause flip back to !after', () => {
  expect(revertPlan(ev('available', 'product:espresso', null, false), false))
    .toEqual({ fn: 'set_available', args: { p_kind: 'product', p_id: 'espresso', p_available: true }, needsConfirm: false })
  expect(revertPlan(ev('available', 'product:espresso', null, false), true)).toBeNull()
  expect(revertPlan(ev('available', 'modifier:oat', null, true), true)).toMatchObject({ args: { p_kind: 'modifier', p_available: false } })
  expect(revertPlan(ev('pause', 'kiosk_paused', null, true), true)).toEqual({ fn: 'set_paused', args: { p_paused: false }, needsConfirm: false })
  expect(revertPlan(ev('pause', 'kiosk_paused', null, true), false)).toBeNull()
})

it('revertPlan: a discount goes back to its rule before, or to none', () => {
  expect(revertPlan(ev('discount', 'product:raf', raf, null), null))
    .toEqual({ fn: 'set_discount', args: { p_product_ids: ['raf'], p_rule: raf }, needsConfirm: false })
  expect(revertPlan(ev('discount', 'product:raf', null, raf), raf))
    .toEqual({ fn: 'set_discount', args: { p_product_ids: ['raf'], p_rule: null }, needsConfirm: false })
  // changed again after the entry: ask first
  expect(revertPlan(ev('discount', 'product:raf', null, raf), evening)).toMatchObject({ args: { p_rule: null }, needsConfirm: true })
  // the same rule with its days in another order is the same rule
  expect(revertPlan(ev('discount', 'product:raf', raf, evening), { ...evening, days: [6, 5, 4, 3, 2, 1, 0] })).toMatchObject({ needsConfirm: false })
  expect(revertPlan(ev('discount', 'product:raf', raf, null), raf)).toBeNull()
  expect(revertPlan(ev('weird', null, 1, 2), 2)).toBeNull()
})

it('currentOf reads the value now from the admin menu', () => {
  expect(currentOf(ev('price', `size:${latte350}`, 0, 0), menu, false)).toBe(menu.products.find((p) => p.id === 'latte')!.sizes[0].price)
  expect(currentOf(ev('available', 'product:espresso', null, false), menu, false)).toBe(false)
  expect(currentOf(ev('pause', 'kiosk_paused', null, true), menu, true)).toBe(true)
  expect(currentOf(ev('discount', 'product:raf', null, raf), menu, false)).toEqual(raf)
  expect(currentOf(ev('discount', 'product:latte', null, raf), menu, false)).toBeNull()
  expect(currentOf(ev('available', 'product:gone', null, false), menu, false)).toBeUndefined()
})

it('errText never shows the raw Postgres text', () => {
  expect(errText({ code: '42501', message: 'forbidden' })).toBe('Нет прав: войдите как администратор')
  expect(errText({ code: '22023', message: 'invalid_input: price' })).toBe('Сервер не принял значение')
  expect(errText({ code: '', message: 'TypeError: Failed to fetch' })).toBe('Нет связи с сервером')
  expect(errText({ code: 'P0001', message: 'boom' })).toBe('Не сохранилось. Попробуйте ещё раз')
})

it('modChecks: the limits save_modifier applies (ru 1..30, kk/en up to 30, price 1..100000)', () => {
  const ok = { name: { ru: 'Кокос', kk: '', en: '' }, price: '250' }
  expect(modChecks(ok)).toEqual({})
  expect(modChecks({ ...ok, name: { ru: '  ', kk: 'Кокос', en: '' } }).name).toBe('Введите название по-русски')
  expect(modChecks({ ...ok, name: { ru: 'К'.repeat(30), kk: '', en: '' } })).toEqual({})
  expect(modChecks({ ...ok, name: { ru: 'К'.repeat(31), kk: '', en: '' } }).name).toBe('Не длиннее 30 знаков')
  expect(modChecks({ ...ok, name: { ru: 'Кокос', kk: '', en: 'x'.repeat(31) } }).name).toBe('Не длиннее 30 знаков')
  expect(modChecks({ ...ok, name: { ru: `  ${'К'.repeat(30)}  `, kk: '', en: '' } })).toEqual({})   // the server trims
  for (const price of ['0', '', '12a', '100 001']) expect(modChecks({ ...ok, price }).price, price).toBe('Цена — целое число от 1 до 100 000')
  expect(modChecks({ ...ok, price: '100 000' })).toEqual({})
})

it('modInput: the save_modifier input that puts an add-on back as it is now', () => {
  expect(modInput({ id: 'm-1', group_id: 'syrup', name: { ru: 'Кокос' } as never, price: 250, available: false, archived: false, sort: 7 }))
    .toEqual({ id: 'm-1', group_id: 'syrup', name: { ru: 'Кокос', kk: '', en: '' }, price: 250 })
})

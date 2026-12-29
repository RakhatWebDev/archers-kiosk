import { expect, it } from 'vitest'
import { addClosed, bigChange, bizDay, closedDateText, currentOf, dayRange, draftHours, errText, everyDrink, everyMod, eventText, healthcheckUrlOk, hoursDraft, lostOrders, modChecks, modInput, neverOpenIn, num, openStatus, parsePrice, productJson, refusedToCheck, report, revertPlan, type AdminEvent } from './adminMath'
import { SEED, tenge } from './data'
import type { Rule } from './discount'
import { validateHours, type Day, type Hours } from './hours'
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

it('report counts, sums and averages', () => {
  expect(report([
    o(2230, ['latte', 'Латте', 1]),
    o(5450, ['latte', 'Латте', 2], ['tea-kazakh', 'Чай Казахский', 1]),
    o(7000, ['raf', 'Раф', 1], ['mocha', 'Мокко', 1], ['cocoa', 'Какао', 1], ['bumble', 'Бамбл кофе', 1], ['espresso', 'Эспрессо', 3]),
  ])).toEqual({
    count: 3, sum: 14680, avg: 4893, discount: 0, discountCups: 0, mismatch: 0, notAccepted: 0, notAcceptedSum: 0, notSaved: 0, cancelled: 0,
  })
})

it('report rounds the average', () => {
  // 1001 / 2 = 500.5: Math.round gives 501, Math.floor 500
  expect(report([o(1001, ['latte', 'Латте', 1]), o(0, ['latte', 'Латте', 1])])).toMatchObject({ count: 2, sum: 1001, avg: 501 })
})

it('an empty day reports zeros', () => {
  expect(report([])).toEqual({ count: 0, sum: 0, avg: null, discount: 0, discountCups: 0, mismatch: 0, notAccepted: 0, notAcceptedSum: 0, notSaved: 0, cancelled: 0 })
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
    { order_id: 'x', detail: { total: 1290 } }, { order_id: 'x', detail: { total: 1290 } },   // one Show, logged twice: one
    { order_id: 'b', detail: { total: 1290 } },   // accepted later from «Последние заказы»: not counted
    { order_id: 'y', detail: { total: 9e9 } }, { order_id: null, detail: { total: 500 } },   // no order is worth more than a million
  ])
  // 1290 −15% = 1096.5 → 1090: 200 off
  expect(r).toMatchObject({ count: 3, sum: 5780, discount: 2 * 280 + 200, discountCups: 3, mismatch: 1, notAccepted: 3, notAcceptedSum: 1290 + 1_000_000 + 500 })
})

it('report leaves a cancelled order out of every sum; it still was accepted and stored', () => {
  const rows = [
    { id: 'a', total: 1110, status: 'unpaid', price_mismatch: false, order_items: [{ product_id: 'latte', title: 'Латте', qty: 1, base_price: 1390, discount_pct: 20 }] },
    { id: 'b', total: 2580, status: 'cancelled', price_mismatch: true, order_items: [{ product_id: 'raf', title: 'Раф', qty: 2, base_price: 1590, discount_pct: 20 }] },
  ]
  expect(report(rows, [{ order_id: 'b' }], [{ order_id: 'b' }])).toEqual({
    count: 1, sum: 1110, avg: 1110, discount: 280, discountCups: 1, mismatch: 0,
    notAccepted: 0, notAcceptedSum: 0, notSaved: 0, cancelled: 1,
  })
})

it('lostOrders: each order nobody took once, the newest first, less those taken after all', () => {
  const at = (min: number) => `2026-12-22T07:${String(min).padStart(2, '0')}:00Z`
  const got = lostOrders([{ id: 'b' }], [
    { order_id: 'x', at: at(1), detail: { total: 1290, cups: 1 } }, { order_id: 'b', at: at(2), detail: { total: 990 } },
    { order_id: 'y', at: at(9), detail: { total: 9e9, no: 12, items: [{ id: 'latte', ml: 350, qty: 1 }] } },
    { order_id: 'x', at: at(4), detail: { total: 1290, cups: 1 } },   // the page was loaded again on the same Show
    { order_id: null, at: at(3), detail: null },
  ])
  expect(got).toEqual([
    { key: 'y', at: Date.parse(at(9)), no: 12, total: 1_000_000, cups: 0, items: [{ id: 'latte', ml: 350, qty: 1 }] },
    { key: 'x', at: Date.parse(at(4)), no: null, total: 1290, cups: 1, items: undefined },
    { key: 'event 4', at: Date.parse(at(3)), no: null, total: 0, cups: 0, items: undefined },
  ])
})

it('everyDrink: the whole menu by what was sold, and a drink since gone from it; a cancelled order counts for nothing', () => {
  const cups = (product_id: string, title: string, qty: number, unit_price: number) => ({ product_id, title, qty, unit_price })
  const got = everyDrink([
    { order_items: [cups('latte', 'Латте старый', 2, 1290), cups('gone', 'Старый', 1, 700)] },   // renamed since: one drink, by its name of today
    { order_items: [cups('latte', 'Латте', 1, 1980), cups('espresso', 'Эспрессо', 3, 650)] },
    { status: 'cancelled', order_items: [cups('raf', 'Раф', 5, 1390)] },
  ], [{ id: 'raf', name: { ru: 'Раф' } }, { id: 'espresso', name: { ru: 'Эспрессо' } }, { id: 'latte', name: { ru: 'Латте' } }, { id: 'cocoa', name: { ru: 'Какао' } }])
  expect(got).toEqual([
    { id: 'latte', title: 'Латте', qty: 3, sum: 4560 }, { id: 'espresso', title: 'Эспрессо', qty: 3, sum: 1950 }, { id: 'gone', title: 'Старый', qty: 1, sum: 700 },
    { id: 'raf', title: 'Раф', qty: 0, sum: 0 }, { id: 'cocoa', title: 'Какао', qty: 0, sum: 0 },
  ])
})

it('everyMod: the add-ons by how many cups they went into, by their names of today; what nobody took is not there', () => {
  const oat = { id: 'oat', name_ru: 'Овсяное старое', price: 690 }, nut = { id: 'nut', name_ru: 'Лесной орех', price: 150 }
  const cups = (qty: number, ...mods: (typeof oat)[]) => ({ product_id: 'latte', title: 'Латте', qty, mods })
  expect(everyMod([
    { order_items: [cups(2, oat, nut), cups(1)] },
    { order_items: [cups(1, { ...nut, price: 100 }), { product_id: 'tea', title: 'Чай', qty: 1 }] },   // a dearer syrup since, and a row without the column
    { status: 'cancelled', order_items: [cups(5, oat)] },
  ], [{ id: 'oat', name: { ru: 'Овсяное' } }, { id: 'lemon', name: { ru: 'Лимон' } }])).toEqual([
    { id: 'nut', title: 'Лесной орех', qty: 3, sum: 400 }, { id: 'oat', title: 'Овсяное', qty: 2, sum: 1380 },
  ])
})

it('report counts the refused orders once per id, less the ones stored that day or since', () => {
  const rows = [{ id: 'a', total: 990, order_items: [] }]
  const failed = [
    { order_id: 'x' }, { order_id: 'x' },   // one order in two slices (or logged twice): one
    { order_id: 'a' },                      // refused 5 times, then stored the same day
    { order_id: 'y' },                      // stored the next day: the caller found it
    { order_id: 'z' }, { order_id: null },  // an event about no order is not an order
  ]
  expect(refusedToCheck(rows, failed)).toEqual(['x', 'y', 'z'])
  expect(report(rows, [], failed, ['y']).notSaved).toBe(2)
  expect(report(rows, [], failed).notSaved).toBe(3)
  expect(report(rows).notSaved).toBe(0)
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

it('journal: the discount on all drinks is read, said and put back', () => {
  const till = { ...evening, to: 300 }, e = ev('discount', 'shop', null, till), r = seedRows()
  const rows = { ...r, settings: [...r.settings, { key: 'shop_discount', value: till }] }
  expect(eventText(e, menu)).toBe('Скидка на все напитки: без скидки → −20% · каждый день с 20:00 до закрытия')
  expect(currentOf(e, menu, false, rows)).toEqual(till)
  expect(revertPlan(e, till)).toEqual({ fn: 'set_shop_discount', args: { p_rule: null }, needsConfirm: false })
  expect(revertPlan(ev('discount', 'shop', evening, till), till)).toMatchObject({ args: { p_rule: evening } })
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
  expect(errText({ code: 'P0001', message: 'boom' })).toBe('Ошибка на сервере. Попробуйте ещё раз')   // after «Не сохранилось:» or «Не удалось загрузить:»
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

// ---- «Настройки» and the new journal kinds ----

// Almaty time → the UTC moment (Almaty = UTC+5). 2026-12-07 is a Monday.
const AT = (d: number, hh: number, mm = 0) => Date.UTC(2026, 11, d, hh - 5, mm)
const isoAt = (d: number, hh: number, mm = 0) => new Date(AT(d, hh, mm)).toISOString()
const open = (from: number, to: number): Day => ({ mode: 'open', from, to })
const week: Hours = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), { mode: 'closed', from: 600, to: 1200 }] }

it('hoursDraft / draftHours: the form rows and back; «00:00» as a closing time is midnight (24:00)', () => {
  const d = hoursDraft(week)
  expect(d[0]).toEqual({ mode: 'open', from: '08:00', to: '00:00' })
  expect(d[5]).toEqual({ mode: 'open', from: '12:00', to: '03:00' })
  expect(d[6]).toEqual({ mode: 'closed', from: '10:00', to: '20:00' })   // a day off keeps its times for later
  expect(draftHours(d)).toEqual(week)
  // no schedule yet (an old DB): every day 24h, with times to start from
  expect(hoursDraft(null).every((x) => x.mode === '24h' && x.from === '08:00' && x.to === '00:00')).toBe(true)
  // a time that is no time reaches validateHours as such
  const bad = draftHours([{ mode: 'open', from: '8', to: '22:00' }, ...d.slice(1)])
  expect(validateHours(bad).errors[0]).toBe('Время в формате ЧЧ:ММ, например 08:00')
})

it('openStatus: the admin\'s line «Открыто до …» / «Закрыто …»', () => {
  expect(openStatus(week, null, false, AT(7, 10))).toEqual({ open: true, text: 'Открыто до 24:00', manual: null })
  expect(openStatus(week, null, false, AT(12, 23))).toMatchObject({ open: true, text: 'Открыто до 03:00' })
  // to: 0 (as the SQL may store it) reads the same as 1440
  expect(openStatus({ days: week.days.map((d) => (d.mode === 'open' && d.to === 1440 ? { ...d, to: 0 } : d)) }, null, false, AT(7, 10)))
    .toMatchObject({ open: true, text: 'Открыто до 24:00' })
  const till22 = { days: Array.from({ length: 7 }, () => open(480, 1320)) }
  expect(openStatus(till22, { kind: 'open_until', until: isoAt(8, 0) }, false, AT(7, 21)))
    .toMatchObject({ open: true, text: 'Работаем дольше: до 24:00', manual: 'open_until' })
  expect(openStatus(week, null, false, AT(7, 7))).toEqual({ open: false, text: 'Закрыто. Откроемся сегодня в 08:00', manual: null })
  expect(openStatus(week, null, false, AT(13, 12))).toMatchObject({ open: false, text: 'Закрыто. Откроемся завтра в 08:00' })
  expect(openStatus({ days: Array.from({ length: 7 }, () => ({ mode: '24h', from: 0, to: 0 }) as Day) }, null, false, AT(7, 10)))
    .toMatchObject({ open: true, text: 'Открыто круглосуточно' })
  // more than a day away: with its weekday
  const allWeek = { days: [...Array.from({ length: 6 }, () => ({ mode: '24h', from: 0, to: 0 }) as Day), week.days[6]] }
  expect(openStatus(allWeek, null, false, AT(7, 10))).toMatchObject({ open: true, text: 'Открыто до вс 05:00' })
  // more than a day away and at midnight: the weekday that ends then («сб 24:00», not «вс 24:00»)
  const toSatNight = { days: [...Array.from({ length: 5 }, () => ({ mode: '24h', from: 0, to: 0 }) as Day), open(300, 0), week.days[6]] }
  expect(openStatus(toSatNight, null, false, AT(7, 10))).toMatchObject({ open: true, text: 'Открыто до сб 24:00' })
  expect(openStatus(null, { kind: 'closed', until: null }, false, AT(7, 10))).toEqual({ open: false, text: 'Закрыто до отмены', manual: 'closed' })
  expect(openStatus(week, { kind: 'closed', until: isoAt(8, 8) }, false, AT(7, 10)))
    .toEqual({ open: false, text: 'Закрыто вручную. Откроемся завтра в 08:00', manual: 'closed' })
  expect(openStatus(week, { kind: 'open_until', until: isoAt(8, 1) }, false, AT(7, 23)))
    .toEqual({ open: true, text: 'Работаем дольше: до 01:00', manual: 'open_until' })
  // an override that has run out is the schedule again
  expect(openStatus(week, { kind: 'closed', until: isoAt(7, 9) }, false, AT(7, 10))).toMatchObject({ open: true, manual: null })
  // the old «Пауза» is stronger than anything else
  expect(openStatus(week, { kind: 'open_until', until: isoAt(8, 1) }, true, AT(7, 23)))
    .toEqual({ open: false, text: 'Закрыто: пауза из старой админки', manual: 'pause' })
})

it('openStatus: «Работаем дольше» and «вручную» only where the hand changes what the schedule would do', () => {
  const till = (d: number, h: number, kind: 'open_until' | 'closed' = 'open_until') => ({ kind, until: isoAt(d, h) })
  const always = { days: Array.from({ length: 7 }, () => ({ mode: '24h', from: 0, to: 0 }) as Day) }
  // open at that time anyway: the schedule was changed after «Работать дольше», or it closes then itself
  expect(openStatus(always, till(7, 23), false, AT(7, 10))).toEqual({ open: true, text: 'Открыто круглосуточно', manual: null })
  for (const h of [23, 24]) expect(openStatus(week, till(7, h), false, AT(7, 10)), String(h)).toEqual({ open: true, text: 'Открыто до 24:00', manual: null })
  // through the night into the next day's hours: 09:00 set at 21:00 instead of 21:00
  expect(openStatus(week, till(8, 9), false, AT(7, 21))).toEqual({ open: true, text: 'Работаем дольше: до вт 24:00', manual: 'open_until' })
  // opened while the schedule keeps it closed: it closes as on any day, and «Закрыться по графику» can still take it back
  expect(openStatus(week, till(7, 9), false, AT(7, 7))).toEqual({ open: true, text: 'Открыто до 24:00', manual: 'open_until' })
  expect(openStatus(week, till(8, 9), false, AT(8, 1))).toEqual({ open: true, text: 'Открыто до вт 24:00', manual: 'open_until' })
  // closed by hand in the evening; at night the schedule has closed it too, and in the morning opens it
  expect(openStatus(week, till(8, 8, 'closed'), false, AT(8, 1))).toEqual({ open: false, text: 'Закрыто. Откроемся сегодня в 08:00', manual: null })
  expect(openStatus(week, till(8, 10, 'closed'), false, AT(8, 1))).toEqual({ open: false, text: 'Закрыто вручную. Откроемся сегодня в 10:00', manual: 'closed' })
  expect(openStatus(week, { kind: 'closed', until: null }, false, AT(8, 1))).toEqual({ open: false, text: 'Закрыто до отмены', manual: 'closed' })
})

const rows = seedRows({ hours: week })
const latteRow = rows.products.find((p) => p.id === 'latte')!
const lj = productJson(latteRow)
const at = (e: AdminEvent) => revertPlan(e, currentOf(e, menu, false, rows), AT(7, 10))

it('productJson: the drink as public.product_json has it; its save_product part is what «Вернуть» saves', () => {
  expect(lj).toMatchObject({ id: 'latte', category_id: 'coffee', archived: false, groups: ['milk', 'syrup'] })
  expect(lj.sizes).toEqual(latteRow.product_sizes.map((s) => ({ id: s.id, ml: s.ml, price: s.price })))
})

it('journal: a drink — edit, new, archive, order', () => {
  const was = { ...lj, name: { ...lj.name, ru: 'Латте классик' }, sizes: [lj.sizes[0]], photo: 'https://x/storage/v1/object/public/menu-photos/a.webp' }
  const edit = ev('product', 'product:latte', was, lj)
  expect(eventText(edit, menu, rows)).toBe('Напиток «Латте»: изменили название, размеры и цены, фото')
  const p = at(edit)
  expect(p).toMatchObject({ fn: 'save_product', needsConfirm: false })
  // only save_product's input goes back: never archived, available or sort
  expect(p!.args).toEqual({ p: { id: 'latte', category_id: 'coffee', name: was.name, description: lj.description, badge: lj.badge,
    ticket_name: lj.ticket_name, photo: was.photo, sizes: was.sizes, groups: lj.groups } })
  // changed again since: asks first; already as before: nothing to do
  expect(revertPlan(ev('product', 'product:latte', was, { ...lj, badge: 'hit' }), currentOf(edit, menu, false, rows), AT(7, 10))).toMatchObject({ needsConfirm: true })
  expect(at(ev('product', 'product:latte', lj, was))).toBeNull()

  const added = ev('product', 'product:latte', null, lj)
  expect(eventText(added, menu, rows)).toBe('Напиток «Латте»: добавили')
  expect(at(added)).toEqual({ fn: 'set_archived', args: { p_kind: 'product', p_id: 'latte', p_archived: true }, needsConfirm: false })

  const arch = ev('product', 'product:latte', false, true)
  expect(eventText(arch, menu, rows)).toBe('Напиток «Латте»: в архив')
  expect(eventText(ev('product', 'product:latte', true, false), menu, rows)).toBe('Напиток «Латте»: вернули из архива')
  expect(at(arch)).toBeNull()   // latte is not archived now
  expect(at(ev('product', 'product:latte', true, false))).toEqual({ fn: 'set_archived', args: { p_kind: 'product', p_id: 'latte', p_archived: true }, needsConfirm: false })

  // an archived drink still has its name (it is not in the menu)
  const gone = { ...rows, products: rows.products.map((r) => (r.id === 'latte' ? { ...r, archived: true } : r)) }
  const menuGone = rowsToMenu(gone).menu
  expect(eventText(arch, menuGone, gone)).toBe('Напиток «Латте»: в архив')
  expect(revertPlan(arch, currentOf(arch, menuGone, false, gone), AT(7, 10))).toMatchObject({ args: { p_archived: false } })
  // a drink unknown even to the rows: the name from the entry itself
  expect(eventText(ev('product', 'product:p-1', null, { ...lj, id: 'p-1', name: { ru: 'Новый', kk: '', en: '' } }), menu, rows)).toBe('Напиток «Новый»: добавили')

  const up = ev('product', 'product:latte', { sort: 4 }, { sort: 3, swapped: 'raf' })
  expect(eventText(up, menu, rows)).toBe('Напиток «Латте»: выше')
  expect(eventText(ev('product', 'product:latte', { sort: 3 }, { sort: 4, swapped: 'raf' }), menu, rows)).toBe('Напиток «Латте»: ниже')
  expect(at(up)).toBeNull()   // the order has its own «Отменить»; going back from the journal could swap with another drink
})

it('journal: an add-on — edit, new, archive; a group\'s limit', () => {
  const oat = { id: 'm-oat', group_id: 'milk', name: { ru: 'Овсяное', kk: 'Сұлы сүті', en: 'Oat' }, price: 690 }
  const edit = ev('modifier', 'modifier:m-oat', { ...oat, price: 590 }, oat)
  expect(eventText(edit, menu, rows)).toBe(`Добавка «Овсяное»: цена ${tenge(590)} → ${tenge(690)}`)
  expect(eventText(ev('modifier', 'modifier:m-oat', { ...oat, name: { ...oat.name, ru: 'Овёс' } }, oat), menu, rows)).toBe('Добавка «Овсяное»: изменили название')
  expect(at(edit)).toEqual({ fn: 'save_modifier', args: { m: { ...oat, price: 590 } }, needsConfirm: false })
  expect(at(ev('modifier', 'modifier:m-oat', oat, { ...oat, price: 590 }))).toBeNull()   // it is 690 now: as before
  expect(eventText(ev('modifier', 'modifier:m-oat', null, oat), menu, rows)).toBe('Добавка «Овсяное»: добавили')
  expect(at(ev('modifier', 'modifier:m-oat', null, oat))).toMatchObject({ fn: 'set_archived', args: { p_kind: 'modifier', p_id: 'm-oat', p_archived: true } })
  expect(eventText(ev('modifier', 'modifier:m-oat', false, true), menu, rows)).toBe('Добавка «Овсяное»: в архив')
  expect(at(ev('modifier', 'modifier:m-oat', true, false))).toMatchObject({ fn: 'set_archived', args: { p_archived: true } })

  const g = ev('group', 'group:syrup', 1, 2)
  expect(eventText(g, menu, rows)).toBe('Группа «Сироп»: можно выбрать 1 → 2')
  expect(at(g)).toEqual({ fn: 'set_group_max', args: { p_group: 'syrup', p_max: 1 }, needsConfirm: false })   // syrup max is 2 now
  expect(at(ev('group', 'group:syrup', 2, 3))).toBeNull()
  expect(at(ev('group', 'group:milk', 3, 2))).toMatchObject({ args: { p_group: 'milk', p_max: 3 }, needsConfirm: true })
})

it('journal: a theme', () => {
  const on = { on: true, from: '12-15', to: '01-14' }, off = { ...on, on: false }, e = (b: unknown, a: unknown) => ev('theme', 'theme:newyear', b, a)
  const text = (b: unknown, a: unknown) => eventText(e(b, a), menu, rows)
  expect(text(null, off)).toBe('Тема «Новый год»: выключили')
  expect(text(off, on)).toBe('Тема «Новый год»: включили')
  expect(text(on, { ...on, to: '01-07' })).toBe('Тема «Новый год»: с 15 декабря по 7 января')
  expect(text(off, null)).toBe('Тема «Новый год»: включили')   // back to the build's own rule
  const is = (value: unknown) => currentOf(e(null, null), menu, false, { ...rows, settings: [...rows.settings, { key: 'themes', value }] })
  expect(revertPlan(e(null, off), is({ newyear: off }))).toEqual({ fn: 'set_theme', args: { p_theme: 'newyear', p_rule: null }, needsConfirm: false })
  expect(revertPlan(e(on, off), is({ newyear: { ...on, to: '01-07' } }))).toEqual({ fn: 'set_theme', args: { p_theme: 'newyear', p_rule: on }, needsConfirm: true })
  expect(revertPlan(e(on, off), is({ newyear: on }))).toBeNull()   // already as before
  expect(at(e(null, off))).toBeNull()   // a DB without it
})

it('journal: the splash', () => {
  const s = { drinks: ['raf', 'latte'], films: ['s-lukom', 'puta', 'qalqan'], off: ['puta'], every: 3 }
  const text = (before: unknown, after: unknown) => eventText(ev('splash', 'splash', before, after), menu, rows)
  expect(text(null, s)).toBe('Заставка: настроили напитки и ролики')
  expect(text(s, null)).toBe('Заставка: вернули обычный показ')
  expect(text(s, { ...s, drinks: ['latte', 'raf'] })).toBe('Заставка: изменили порядок напитков')
  expect(text(s, { ...s, drinks: ['latte'], off: [] })).toBe('Заставка: изменили напитки и ролики')
  expect(text(s, { ...s, films: ['qalqan', 's-lukom', 'puta'], every: 2 })).toBe('Заставка: изменили порядок роликов, напитков между роликами 3 → 2')
  // what he brought himself is named, and does not count as a change of the films as well
  const film = { id: 'own-a1', kind: 'video', name: 'Новый год', src: 'a', pic: 'b', secs: 14, at: [50, 50] }, shot = { ...film, id: 'own-b2', kind: 'photo', name: 'Скидка' }
  const mine = { ...s, films: ['own-a1', ...s.films], own: [film] }
  expect(text(s, mine)).toBe('Заставка: добавили видео «Новый год»')
  expect(text(mine, { ...s, films: ['own-b2', ...s.films], own: [shot] })).toBe('Заставка: добавили фото «Скидка», убрали видео «Новый год»')
  expect(text(mine, { ...mine, every: 1, own: [{ ...film, name: 'Наурыз', at: [50, 0] }] })).toBe('Заставка: изменили видео «Наурыз», напитков между роликами 3 → 1')
  expect(text(mine, { ...mine, films: [...s.films, 'own-a1'] })).toBe('Заставка: изменили порядок роликов')
  expect(text(null, mine)).toBe('Заставка: настроили напитки и ролики, добавили видео «Новый год»')
  const is = (value: unknown) => currentOf(ev('splash', 'splash', null, null), menu, false, { ...rows, settings: [...rows.settings, { key: 'splash', value }] })
  expect(revertPlan(ev('splash', 'splash', null, s), is(s))).toEqual({ fn: 'set_splash', args: { p_splash: null }, needsConfirm: false })
  expect(revertPlan(ev('splash', 'splash', s, null), is({ ...s, every: 1 }))).toEqual({ fn: 'set_splash', args: { p_splash: { ...s, own: [] } }, needsConfirm: true })
  expect(revertPlan(ev('splash', 'splash', s, null), is(s))).toBeNull()   // already as before
  expect(at(ev('splash', 'splash', s, null))).toBeNull()   // a DB without it
})

it('journal: opening hours and «Закрыть сейчас» / «Работать дольше»', () => {
  const was: Hours = { days: [...week.days.slice(0, 6), open(600, 1200)] }
  const h = ev('hours', 'hours', was, week)
  expect(eventText(h, menu, rows)).toBe('Режим работы: Вс 10:00–20:00 → выходной')
  // a schedule from before closed dates goes back with none, or set_hours would keep today's
  expect(at(h)).toEqual({ fn: 'set_hours', args: { p_hours: { ...was, closed: [] } }, needsConfirm: false })
  expect(eventText(ev('hours', 'hours', week, { days: week.days.map(() => ({ mode: '24h', from: 0, to: 0 })) }), menu, rows))
    .toBe('Режим работы: график изменён (7 дней)')
  expect(at(ev('hours', 'hours', week, was))).toBeNull()   // rows have `week`: already as before
  expect(at(ev('hours', 'hours', { days: [] }, week))).toBeNull()   // nothing valid to put back

  // closed dates (the event is on 07.12): added, removed; a date dropped as past is not «убрали»
  const dates = (closed: string[]) => ({ ...week, closed })
  expect(eventText(ev('hours', 'hours', week, dates(['2026-12-31', '2027-01-01'])), menu, rows))
    .toBe('Режим работы: выходные дни: добавили 31.12.2026, 01.01.2027')
  expect(eventText(ev('hours', 'hours', dates(['2026-12-06', '2026-12-31']), dates([])), menu, rows))
    .toBe('Режим работы: выходные дни: убрали 31.12.2026')
  expect(eventText(ev('hours', 'hours', dates(['2026-12-06']), week), menu, rows)).toBe('Режим работы: сохранили без изменений')
  expect(eventText(ev('hours', 'hours', was, dates(['2026-12-31'])), menu, rows))
    .toBe('Режим работы: Вс 10:00–20:00 → выходной; выходные дни: добавили 31.12.2026')
  // the rows have `week` without dates: going back to the dates is a change, going back to none is not
  expect(at(ev('hours', 'hours', dates(['2026-12-31']), week))).toEqual({ fn: 'set_hours', args: { p_hours: dates(['2026-12-31']) }, needsConfirm: false })
  expect(at(ev('hours', 'hours', week, dates(['2026-12-31'])))).toBeNull()

  const closedRows = seedRows({ hours: week, override: { kind: 'closed', until: isoAt(8, 8) } })
  const close = ev('hours', 'override', null, { kind: 'closed', until: isoAt(8, 8) })
  const plan = (e: AdminEvent, r = closedRows) => revertPlan(e, currentOf(e, menu, false, r), AT(7, 10))
  expect(eventText(close, menu, rows)).toBe('Режим работы: закрыли до 08:00 08.12')
  expect(plan(close)).toEqual({ fn: 'set_override', args: { p_override: null }, needsConfirm: false })
  expect(plan(close, rows)).toBeNull()   // nothing is in force now
  expect(eventText(ev('hours', 'override', null, { kind: 'closed', until: null }), menu, rows)).toBe('Режим работы: закрыли до отмены')
  const longer = { kind: 'open_until', until: isoAt(8, 1) }
  expect(eventText(ev('hours', 'override', null, longer), menu, rows)).toBe('Режим работы: работать дольше до 01:00 08.12')
  expect(eventText(ev('hours', 'override', longer, null), menu, rows)).toBe('Режим работы: отменили ручное переключение')
  // «Работать дольше» to midnight on 07.12 ends at 24:00 of 07.12; a «Закрыть сейчас» until midnight is an opening: 00:00
  expect(eventText(ev('hours', 'override', null, { kind: 'open_until', until: isoAt(8, 0) }), menu, rows))
    .toBe('Режим работы: работать дольше до 24:00 07.12')
  expect(eventText(ev('hours', 'override', null, { kind: 'closed', until: isoAt(8, 0) }), menu, rows))
    .toBe('Режим работы: закрыли до 00:00 08.12')
  // a closing at midnight is «24:00», stored as 1440 (the form) or 0 (the SQL takes both); an opening stays «00:00»
  const night = { days: [...week.days.slice(0, 6), open(600, 0)] }
  expect(eventText(ev('hours', 'hours', was, night), menu, rows)).toBe('Режим работы: Вс 10:00–20:00 → 10:00–24:00')
  expect(eventText(ev('hours', 'hours', night, week), menu, rows)).toBe('Режим работы: Вс 10:00–24:00 → выходной')
  // back to an override that is still in force; one that has run out is «nothing»
  expect(plan(ev('hours', 'override', longer, { kind: 'closed', until: isoAt(8, 8) })))
    .toEqual({ fn: 'set_override', args: { p_override: longer }, needsConfirm: false })
  expect(plan(ev('hours', 'override', { kind: 'open_until', until: isoAt(7, 1) }, { kind: 'closed', until: isoAt(8, 8) })))
    .toEqual({ fn: 'set_override', args: { p_override: null }, needsConfirm: false })
  // a barista's PIN entry: the same, «через PIN»
  const viaPin = ev('hours', 'override', null, { kind: 'closed', until: isoAt(8, 8), via: 'pin' })
  expect(eventText(viaPin, menu, rows)).toBe('Режим работы: закрыли до 08:00 08.12 · через PIN')
  expect(plan(viaPin)).toEqual({ fn: 'set_override', args: { p_override: null }, needsConfirm: false })
  expect(eventText(ev('hours', 'override', longer, { via: 'pin' }), menu, rows)).toBe('Режим работы: отменили ручное переключение · через PIN')
  // the time of an until as the server writes it (+00:00) is the same moment
  expect(plan(ev('hours', 'override', null, { kind: 'closed', until: '2026-12-08T03:00:00+00:00' }))).toMatchObject({ needsConfirm: false })
})

it('journal: stop-list through the PIN, PIN and Telegram (no «Вернуть» for those two)', () => {
  const pin = ev('available', 'product:espresso', null, { available: false, via: 'pin' })
  expect(eventText(pin, menu, rows)).toBe('Эспрессо: сегодня нет · через PIN')
  expect(at(pin)).toEqual({ fn: 'set_available', args: { p_kind: 'product', p_id: 'espresso', p_available: true }, needsConfirm: false })
  expect(at(ev('available', 'product:espresso', null, { available: true, via: 'pin' }))).toBeNull()   // espresso is off: already so
  expect(eventText(ev('pin', 'pin', null, null), menu, rows)).toBe('PIN бариста: задали новый')
  expect(at(ev('pin', 'pin', null, null))).toBeNull()
  expect(eventText(ev('telegram', 'telegram_chat_id', null, '-1001234567890'), menu, rows)).toBe('Telegram: chat id -1001234567890')
  expect(eventText(ev('telegram', 'telegram_chat_id', '-100123', null), menu, rows)).toBe('Telegram: chat id убрали')
  expect(at(ev('telegram', 'telegram_chat_id', '-100123', '-100456'))).toBeNull()
  // the watchdog: only whether a URL is set is journaled (the barista reads the journal)
  expect(eventText(ev('healthcheck', 'healthcheck_url', false, true), menu, rows)).toBe('Сторож: адрес задали')
  expect(eventText(ev('healthcheck', 'healthcheck_url', true, true), menu, rows)).toBe('Сторож: адрес заменили')
  expect(eventText(ev('healthcheck', 'healthcheck_url', true, false), menu, rows)).toBe('Сторож: адрес убрали')
  expect(at(ev('healthcheck', 'healthcheck_url', false, true))).toBeNull()
  // a cancel or a restore (cancel_order, staff_cancel_order): put back in «Отчёт», not here
  const cancel = ev('order', 'order:00000000-0000-4000-8000-000000000001', null, { cancelled: true, reason: 'no_show', no: 7, via: 'pin' })
  expect(eventText(cancel, menu, rows)).toBe('Заказ № 7: отменили (гость передумал) · через PIN')
  expect(eventText(ev('order', 'order:x', null, { cancelled: true, reason: 'out_of_stock', no: 3 }), menu, rows)).toBe('Заказ № 3: отменили (закончился напиток)')
  expect(eventText(ev('order', 'order:x', null, { cancelled: true, reason: 'toString', no: 3 }), menu, rows)).toBe('Заказ № 3: отменили')
  expect(eventText(ev('order', 'order:x', null, { cancelled: false, no: 12 }), menu, rows)).toBe('Заказ № 12: вернули')
  expect(at(cancel)).toBeNull()
  // the old «Пауза» reads the old setting only
  expect(revertPlan(ev('pause', 'kiosk_paused', null, true), currentOf(ev('pause', 'kiosk_paused', null, true), menu, true, rows), AT(7, 10)))
    .toMatchObject({ fn: 'set_paused', args: { p_paused: false } })
  // and never puts it back on: «Закрыть сейчас» took its place
  expect(revertPlan(ev('pause', 'kiosk_paused', null, false), false, AT(7, 10))).toBeNull()
})

it('«Выходные дни»: add a date in order; past, repeated, empty, the 61st refused; the list shows the weekday', () => {
  const today = '2026-12-09'
  expect(addClosed(['2027-01-01'], '2026-12-31', today)).toEqual({ list: ['2026-12-31', '2027-01-01'], err: '' })
  expect(addClosed([], today, today)).toEqual({ list: [today], err: '' })
  expect(addClosed([], '2026-12-08', today).err).toBe('Эта дата уже прошла')
  expect(addClosed(['2026-12-31'], '2026-12-31', today).err).toBe('Эта дата уже в списке')
  expect(addClosed([], '', today).err).toBe('Выберите дату')
  const sixty = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))
  expect(addClosed(sixty, '2026-12-31', today).err).toBe('Не больше 60 выходных дней')
  // dates set_hours drops do not count and leave the list; yesterday's stays (keptClosed) and counts
  expect(addClosed(['2026-12-01', ...sixty.slice(1)], '2026-12-31', today)).toEqual({ list: ['2026-12-31', ...sixty.slice(1)], err: '' })
  expect(addClosed(['2026-12-08', ...sixty.slice(1)], '2026-12-31', today).err).toBe('Не больше 60 выходных дней')
  expect(addClosed(['2026-12-08'], '2026-12-31', today).list).toEqual(['2026-12-08', '2026-12-31'])
  expect(closedDateText('2026-12-31')).toBe('31.12.2026, чт')
  expect(closedDateText('2027-01-04')).toBe('04.01.2027, пн')
})

it('healthcheckUrlOk: a healthchecks.io ping URL only (set_healthcheck_url in 20261209000400_pilot.sql)', () => {
  for (const ok of ['https://hc-ping.com/0f6b1c2a-3d4e-4f50-8a6b-7c8d9e0f1a2b', 'https://hc-ping.com/AbC_12-x/kiosk-cron',
    `https://hc-ping.com/${'a'.repeat(180)}`]) expect(healthcheckUrlOk(ok), ok).toBe(true)
  for (const bad of ['', 'http://hc-ping.com/abc', 'https://hc-ping.com/', 'https://hc-ping.com.evil.io/abc', 'https://evil.io/hc-ping.com/abc',
    'https://hc-ping.com/abc?x=1', 'https://hc-ping.com/a/b/c', 'https://hc-ping.com/a b', 'https://healthchecks.io/abc',
    ' https://hc-ping.com/abc', `https://hc-ping.com/${'a'.repeat(181)}`]) expect(healthcheckUrlOk(bad), bad).toBe(false)
})

it('neverOpenIn: a discount no guest will see, its window and the opening hours never meet', () => {
  const now = Date.parse('2026-12-07T12:00:00+05:00'), from = (from: number, to: number): Rule => ({ ...evening, on: false, from, to })
  const day = (mode: 'open' | 'closed') => ({ mode, from: 540, to: 1200 }), till20: Hours = { days: Array.from({ length: 7 }, () => day('open')) }
  expect(neverOpenIn(from(1200, 300), till20, now)).toBe(true)
  expect(neverOpenIn(from(1140, 300), till20, now)).toBe(false)
  expect(neverOpenIn({ ...evening, from: 600, days: [6] }, { days: till20.days.map((d, i) => (i === 6 ? day('closed') : d)) }, now)).toBe(true)
  expect(neverOpenIn(evening, null, now)).toBe(false)   // no hours set: always open
})

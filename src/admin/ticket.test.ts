import { expect, it } from 'vitest'
import { SEED, tenge } from '../data'
import { contents } from '../next/day'
import { cupsOf, lostLines, ticketOf, type DbOrder } from './ticket'

const row = (o: Partial<DbOrder>): DbOrder => ({
  id: 'a', number: 7, kiosk_no: 5, status: 'unpaid', total: 0, here: true, name: 'Тимур', comment: null, created_at: '2026-12-22T06:00:00Z', order_items: [], ...o,
})

it('an order of the database reads as the ticket the barista had', () => {
  const t = ticketOf(row({
    total: 6640, comment: 'без сахара', price_mismatch: true, order_items: [
      // the database gives them in any order
      { id: 12, product_id: 'raf', title: 'Раф', qty: 1, unit_price: 1180, size_ml: 350, mods: [], base_price: 1390, discount_pct: 15 },
      { id: 11, product_id: 'cappuccino', title: 'Капучино', qty: 2, unit_price: 2230, size_ml: 450, base_price: 1390, discount_pct: 0,
        mods: [{ id: 'm-coco', name_ru: 'Кокосовое', price: 690 }, { id: 's-vanilla', name_ru: 'Ваниль', price: 150 }] },
    ],
  }), SEED)
  expect(t).toMatchObject({ no: 5, name: 'Тимур', here: true, note: 'без сахара', total: 6640, saving: 210, status: 'accepted' })
  expect(t.lines).toEqual([
    { qty: 2, name: 'Капучино', ml: 450, mods: ['Кокосовое молоко', 'Ваниль'], disc: null, sum: 4460 },
    { qty: 1, name: 'Раф', ml: 350, mods: [], disc: `${tenge(1390).slice(0, -2)} → ${tenge(1180)} · скидка 15%`, sum: 1180 },
  ])
})

it('an old database has no number of the kiosk, no discounts and maybe no name', () => {
  const t = ticketOf(row({ kiosk_no: undefined, name: null, status: 'cancelled', order_items: [{ product_id: 'x', title: 'Старый', qty: 3, unit_price: 500 }] }), SEED)
  expect(t).toMatchObject({ no: 7, name: '', note: '', saving: 0, status: 'cancelled', lines: [{ qty: 3, name: 'Старый', ml: null, mods: [], disc: null, sum: 1500 }] })
})

it('cups: of the orders that count', () => {
  const two = { product_id: 'latte', title: 'Латте', qty: 2, unit_price: 1 }
  expect(cupsOf([row({ order_items: [two, two] }), row({ status: 'cancelled', order_items: [two] }), row({ order_items: [two] })])).toBe(6)
})

it('what was in an order nobody took, by the names of today; the device is in a public place, so anything may come', () => {
  const says = (items: unknown) => contents({ lines: lostLines(items, SEED), note: '' }).replaceAll('\u00a0', ' ')
  expect(says([{ id: 'latte', ml: 450, qty: 2, mods: ['m-oat'] }, { id: 'tea-kazakh', ml: 350, qty: 1 }, { id: 'gone', ml: null, qty: 1 }]))
    .toBe('2 × Латте 450 мл + Овсяное молоко, Чай Казахский 350 мл, Напитка уже нет в меню')
  for (const bad of [undefined, null, 'x', {}, [1], [{ id: 1, qty: 1 }], [{ id: 'latte', qty: 'много' }], [{ id: 'latte', qty: 900 }]]) expect(says(bad)).toBe('')
  expect(says([{ id: 'latte', ml: '9', qty: 1, mods: 'm-oat' }])).toBe('Латте')
})

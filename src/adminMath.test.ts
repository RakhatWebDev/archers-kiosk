import { expect, it } from 'vitest'
import { bigChange, bizDay, parsePrice, report } from './adminMath'
import { tenge } from './data'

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

const o = (total: number, ...items: [string, string, number][]) =>
  ({ total, order_items: items.map(([product_id, title, qty]) => ({ product_id, title, qty })) })

it('report counts, sums, averages and ranks the top five', () => {
  expect(report([
    o(2230, ['latte', 'Латте', 1]),
    o(5450, ['latte', 'Латте', 2], ['tea-kazakh', 'Чай Казахский', 1]),
    o(7000, ['raf', 'Раф', 1], ['mocha', 'Мокко', 1], ['cocoa', 'Какао', 1], ['bumble', 'Бамбл кофе', 1], ['espresso', 'Эспрессо', 3]),
  ])).toEqual({
    count: 3, sum: 14680, avg: 4893,
    top: [{ title: 'Латте', qty: 3 }, { title: 'Эспрессо', qty: 3 }, { title: 'Бамбл кофе', qty: 1 }, { title: 'Какао', qty: 1 }, { title: 'Мокко', qty: 1 }],
  })
})

it('report groups by product, keeps the first title and rounds the average', () => {
  // 1001 / 2 = 500.5: Math.round gives 501, Math.floor 500; a renamed drink must not split into two top-5 entries
  expect(report([o(1001, ['latte', 'Латте', 1]), o(0, ['latte', 'Латте старый', 1])]))
    .toEqual({ count: 2, sum: 1001, avg: 501, top: [{ title: 'Латте', qty: 2 }] })
})

it('an empty day reports zeros', () => {
  expect(report([])).toEqual({ count: 0, sum: 0, avg: null, top: [] })
})

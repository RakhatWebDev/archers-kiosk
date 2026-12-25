import { expect, it } from 'vitest'
import { allRows, byDay, byHour, dayTitle, daysOf, earlier, growth, periodOf, type Sold } from './period'

const sold = (at: string, total: number, more: Partial<Sold> = {}): Sold => ({ created_at: at, total, biz_day: at.slice(0, 10), ...more })
const thu = { from: '2026-12-24', to: '2026-12-24' }, week = { from: '2026-12-18', to: '2026-12-24' }

it('the days of a period, and what it is compared with', () => {
  expect(daysOf(thu)).toEqual(['2026-12-24'])
  expect(daysOf(week)).toHaveLength(7)
  expect(daysOf({ from: '2026-12-30', to: '2027-01-02' })).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  expect(earlier(thu)).toEqual({ from: '2026-12-17', to: '2026-12-17', ago: 7 })
  expect(earlier(week)).toEqual({ from: '2026-12-11', to: '2026-12-17', ago: 7 })
})

it('growth: a whole percent against the same weekday; cancelled orders are in no sum; nothing then, nothing said', () => {
  const now = Date.parse('2026-12-25T06:00:00Z'), then = [sold('2026-12-17T06:00:00Z', 1000), sold('2026-12-17T15:00:00Z', 5000, { status: 'cancelled' })]
  expect(growth(1124, thu, then, '2026-12-25', now)).toEqual({ pct: 12, text: '+12% к прошлому четвергу' })
  expect(growth(800, thu, then, '2026-12-25', now)?.text).toBe('−20% к прошлому четвергу')
  expect(growth(1000, thu, then, '2026-12-25', now)?.text).toBe('0% к прошлому четвергу')
  expect(growth(1000, week, then, '2026-12-25', now)?.text).toBe('0% к предыдущим 7 дням')
  expect(growth(1000, thu, [], '2026-12-25', now)).toBeNull()
})

it('growth: a day that still runs is compared up to the same moment', () => {
  const now = Date.parse('2026-12-24T07:00:00Z'), then = [sold('2026-12-17T06:00:00Z', 1000), sold('2026-12-17T08:00:00Z', 9000)]
  expect(growth(1500, thu, then, '2026-12-24', now)).toEqual({ pct: 50, text: '+50% к прошлому четвергу на это же время' })
  expect(growth(1500, thu, then.slice(1), '2026-12-24', now)).toBeNull() // that morning had no orders yet
})

it('byHour: 08–21 in Almaty, wider for an early or a late order; the night belongs to the day before', () => {
  const b = byHour([sold('2026-12-24T03:10:00Z', 500), sold('2026-12-24T03:50:00Z', 700), sold('2026-12-24T04:00:00Z', 900, { status: 'cancelled' })])
  expect([b.length, b[0].label, b.at(-1)!.label]).toEqual([14, '08', '21'])
  expect(b[0]).toEqual({ key: '8', label: '08', full: '08:00–09:00', sum: 1200, count: 2 })
  expect(b[1].count).toBe(0)
  const wide = byHour([sold('2026-12-24T01:00:00Z', 1), sold('2026-12-24T20:30:00Z', 2)]) // 06:00 and 01:30
  expect([wide[0].label, wide.at(-1)!.label, wide.at(-1)!.full, wide.at(-1)!.sum]).toEqual(['06', '01', '01:00–02:00', 2])
})

it('byDay: every day of the period, also an empty one', () => {
  const b = byDay([sold('2026-12-24T06:00:00Z', 300), sold('2026-12-24T07:00:00Z', 200)], week)
  expect(b.map((x) => x.sum)).toEqual([0, 0, 0, 0, 0, 0, 500])
  expect(b.at(-1)).toMatchObject({ label: 'чт', full: 'чт 24.12', count: 2 })
  expect(byDay([], { from: '2026-11-25', to: '2026-12-24' })[0].label).toBe('25')
})

it('allRows asks page after page, and passes an error on', async () => {
  const rows = Array.from({ length: 2100 }, (_, i) => i), asked: number[] = []
  expect(await allRows<number>(async (a, b) => { asked.push(a); return { data: rows.slice(a, b + 1), error: null } })).toHaveLength(2100)
  expect(asked).toEqual([0, 1000, 2000])
  await expect(allRows(async () => ({ data: null, error: { code: '42501' } }))).rejects.toEqual({ code: '42501' })
})

it('the days the owner picks: one, or so many up to today', () => {
  expect(periodOf('today', '2026-12-22')).toEqual({ from: '2026-12-22', to: '2026-12-22' })
  expect(periodOf('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' })
  expect(periodOf(7, '2026-12-22')).toEqual({ from: '2026-12-16', to: '2026-12-22' })
  expect(periodOf({ from: '2026-12-05', to: '2026-12-05' }, '2026-12-22')).toEqual({ from: '2026-12-05', to: '2026-12-05' })
})

it('a day by its name', () => {
  expect(['2026-12-22', '2026-12-21', '2026-12-20', '2026-01-03'].map((d) => dayTitle(d, '2026-12-22'))).toEqual(['Сегодня', 'Вчера', '20 декабря', '3 января'])
})

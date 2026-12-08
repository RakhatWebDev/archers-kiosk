// The opening-hours rules plus the shared vectors that db-check runs against the SQL twins (public.hours_open,
// public.next_opening). Times are built in UTC: the answers must not depend on the machine's time zone.
import { describe, expect, it } from 'vitest'
import * as H from './hours'
import V from './hours.vectors.json'

// Almaty time → the UTC moment: Almaty = UTC+5. 2026-12-07 is a Monday.
const at = (y: number, mo: number, d: number, hh: number, mm: number) => Date.UTC(y, mo - 1, d, hh - 5, mm)
const MON = (hh: number, mm = 0) => at(2026, 12, 7, hh, mm)
const TUE = (hh: number, mm = 0) => at(2026, 12, 8, hh, mm)
const SAT = (hh: number, mm = 0) => at(2026, 12, 12, hh, mm)
const SUN = (hh: number, mm = 0) => at(2026, 12, 13, hh, mm)

const open = (from: number, to: number): H.Day => ({ mode: 'open', from, to })
const closed: H.Day = { mode: 'closed', from: 0, to: 0 }
const allDays = (d: H.Day) => ({ days: Array.from({ length: 7 }, () => d) })
const oneDay = (d: unknown) => ({ days: [d, ...H.ALWAYS_OPEN.days.slice(1)] })
const DAY_ERROR = 'Закрытие — после открытия и не позже 05:00'

describe('Векторы: открыто ли (общие с SQL)', () => {
  for (const v of V.open) {
    it(v.name, () => expect(H.isOpen(v.hours as H.Hours | null, v.override as H.Override, new Date(v.at))).toBe(v.open))
  }
})

describe('Векторы: следующее открытие (общие с SQL)', () => {
  for (const v of V.next) {
    it(v.name, () => expect(H.nextOpening(v.hours as H.Hours | null, Date.parse(v.at))).toBe(v.next === null ? null : Date.parse(v.next)))
  }
})

describe('Проверка графика', () => {
  it('открытие в 04:00 — ошибка', () => {
    const r = H.validateHours(oneDay(open(240, 1320)))
    expect(r.ok).toBe(false)
    expect(Object.keys(r.errors)).toEqual(['0'])
  })
  it('с 08:00 до 22:00 — можно', () => expect(H.validateHours(allDays(open(480, 1320)))).toEqual({ ok: true, errors: {} }))
  it('с 08:00 до 24:00 — можно', () => expect(H.validateHours(allDays(open(480, 1440))).ok).toBe(true))
  it('с 12:00 до 03:00 (после полуночи) — можно', () => expect(H.validateHours(allDays(open(720, 180))).ok).toBe(true))
  it('с 20:00 до 05:00 — можно', () => expect(H.validateHours(allDays(open(1200, 300))).ok).toBe(true))
  it('до 05:30 после полуночи — ошибка', () => {
    const r = H.validateHours(oneDay(open(1200, 330)))
    expect(r).toEqual({ ok: false, errors: { 0: DAY_ERROR } })
  })
  it('закрытие раньше открытия днём — ошибка', () => expect(H.validateHours(oneDay(open(720, 600))).errors[0]).toBe(DAY_ERROR))
  it('закрытие = открытию — ошибка', () => expect(H.validateHours(oneDay(open(720, 720))).errors[0]).toBe(DAY_ERROR))
  it('не целые минуты — ошибка', () => expect(H.validateHours(oneDay(open(480.5, 1320))).ok).toBe(false))
  it('ошибка у нужного дня', () => {
    const h = { days: [...H.ALWAYS_OPEN.days] }
    h.days[5] = open(720, 400)
    expect(Object.keys(H.validateHours(h).errors)).toEqual(['5'])
  })
  it('6 дней — ошибка', () => expect(H.validateHours({ days: H.ALWAYS_OPEN.days.slice(1) }).ok).toBe(false))
  it('8 дней — ошибка', () => expect(H.validateHours({ days: [...H.ALWAYS_OPEN.days, closed] }).ok).toBe(false))
  it('не график — ошибка', () => {
    for (const h of [null, undefined, 7, 'x', {}, { days: 'x' }]) expect(H.validateHours(h).ok).toBe(false)
  })
  it('неизвестный режим — ошибка', () => expect(H.validateHours(oneDay({ mode: 'pause', from: 0, to: 0 })).ok).toBe(false))
  it('выходной и круглосуточно — без времени', () => {
    expect(H.validateHours({ days: Array.from({ length: 7 }, () => ({ mode: 'closed' })) }).ok).toBe(true)
    expect(H.validateHours(H.ALWAYS_OPEN)).toEqual({ ok: true, errors: {} })
  })
})

describe('Ручная кнопка', () => {
  it('нет кнопки — не действует', () => expect(H.overrideActive(null, MON(12))).toBe(false))
  it('без срока — действует, пока не отменят', () => expect(H.overrideActive({ kind: 'closed', until: null }, MON(12))).toBe(true))
  it('до срока — действует, в срок — нет', () => {
    const o: H.Override = { kind: 'open_until', until: '2026-12-08T04:00:00+05:00' }
    expect(H.overrideActive(o, TUE(3, 59))).toBe(true)
    expect(H.overrideActive(o, TUE(4))).toBe(false)
  })
  it('срок в UTC читается так же', () => expect(H.overrideActive({ kind: 'closed', until: '2026-12-07T23:00:00Z' }, TUE(3, 59))).toBe(true))
  it('битый срок — не действует', () => expect(H.overrideActive({ kind: 'closed', until: 'завтра' }, MON(12))).toBe(false))
  it('«Закрыть сейчас» при круглосуточном графике держится до отмены', () => {
    const o: H.Override = { kind: 'closed', until: null }
    expect(H.nextOpening(H.ALWAYS_OPEN, MON(12))).toBeNull()
    expect(H.isOpen(H.ALWAYS_OPEN, o, MON(12))).toBe(false)
    expect(H.isOpen(H.ALWAYS_OPEN, o, at(2027, 1, 7, 12, 0))).toBe(false)
    expect(H.isOpen(H.ALWAYS_OPEN, null, MON(12))).toBe(true)
  })
  it('«Закрыть сейчас» до следующего открытия снимается само', () => {
    const week = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), closed] }
    const until = H.nextOpening(week, MON(10))!
    const o: H.Override = { kind: 'closed', until: new Date(until).toISOString() }
    expect(H.isOpen(week, o, MON(10))).toBe(false)
    expect(H.isOpen(week, o, until - 1)).toBe(false)
    expect(H.isOpen(week, o, until)).toBe(true)
  })
  it('принимает Date и число', () => {
    expect(H.isOpen(H.ALWAYS_OPEN, null, new Date(MON(12)))).toBe(true)
    expect(H.nextOpening(allDays(open(480, 1320)), new Date(MON(7)))).toBe(MON(8))
  })
})

describe('Текст «закрыто»', () => {
  // Mon–Fri 08:00–24:00, Sat 12:00–03:00, Sun closed
  const week = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), closed] }
  it('сегодня', () => {
    expect(H.closedText(week, MON(7), 'ru')).toBe('Мы закрыты. Откроемся сегодня в 08:00')
    expect(H.closedText(week, MON(7), 'kk')).toContain('бүгін 08:00')
    expect(H.closedText(week, MON(7), 'en')).toBe('We are closed. We open today at 08:00')
  })
  it('после полуночи «сегодня» — по календарю', () => expect(H.closedText(week, TUE(1), 'ru')).toBe('Мы закрыты. Откроемся сегодня в 08:00'))
  it('завтра', () => {
    expect(H.closedText(week, SAT(11), 'ru')).toBe('Мы закрыты. Откроемся сегодня в 12:00')
    expect(H.closedText(week, SUN(3, 30), 'ru')).toBe('Мы закрыты. Откроемся завтра в 08:00')
    expect(H.closedText(week, SUN(3, 30), 'kk')).toContain('ертең 08:00')
    expect(H.closedText(week, SUN(3, 30), 'en')).toBe('We are closed. We open tomorrow at 08:00')
  })
  it('день недели', () => {
    const tueOnly = { days: [closed, open(540, 1200), closed, closed, closed, closed, closed] }
    expect(H.closedText(tueOnly, SAT(13), 'ru')).toBe('Мы закрыты. Откроемся во вторник в 09:00')
    expect(H.closedText(tueOnly, SAT(13), 'kk')).toContain('сейсенбі 09:00')
    expect(H.closedText(tueOnly, SAT(13), 'en')).toBe('We are closed. We open on Tuesday at 09:00')
    expect(H.closedText(week, SAT(13), 'ru')).toBe('Мы закрыты. Откроемся в понедельник в 08:00')
  })
  it('без следующего открытия — только «закрыто»', () => {
    expect(H.closedText(H.ALWAYS_OPEN, MON(12), 'ru')).toBe('Мы закрыты')
    expect(H.closedText(null, MON(12), 'kk')).toBe('Біз жабықпыз')
    expect(H.closedText(H.ALWAYS_OPEN, MON(12), 'en')).toBe('We are closed')
  })
})

// The opening-hours rules plus the shared vectors that the SQL suite and db-check run against the SQL twins (public.hours_open,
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

describe('Векторы: график читается (общие с SQL)', () => {
  for (const v of V.valid) it(v.name, () => expect(H.validateHours(v.hours).ok).toBe(v.ok))
})

describe('Выходные дни', () => {
  it('сохраняются со вчерашнего рабочего дня: вчерашний нужен итогам дня (public.set_hours)', () => {
    expect(H.keptClosed(['2026-12-06', '2026-12-07', '2026-12-08', '2027-01-01'], '2026-12-08')).toEqual(['2026-12-07', '2026-12-08', '2027-01-01'])
    // across a month and a year
    expect(H.keptClosed(['2026-12-30', '2026-12-31'], '2027-01-01')).toEqual(['2026-12-31'])
    expect(H.keptClosed(['2024-02-28', '2024-02-29'], '2024-03-01')).toEqual(['2024-02-29'])
  })

  const week = allDays(open(480, 1320))
  it('ошибка выходных дней — под ключом -2', () => {
    expect(H.validateHours({ ...week, closed: ['2027-02-30'] }).errors).toEqual({ [-2]: 'Выходные дни — даты, например 2026-12-31' })
    expect(H.validateHours({ ...week, closed: ['2027-01-02', '2027-01-01'] }).errors).toEqual({ [-2]: 'Выходные дни — по порядку, без повторов' })
    expect(H.validateHours({ ...week, closed: Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)) }).errors)
      .toEqual({ [-2]: 'Выходных дней — не больше 60' })
  })
  it('текст «закрыто» в выходной день: открытие на следующий день', () => {
    const h = { ...week, closed: ['2026-12-08'] }
    expect(H.closedText(h, TUE(12), 'ru')).toBe('Мы закрыты. Откроемся завтра в 08:00')
    expect(H.closedText(h, MON(23), 'ru')).toBe('Мы закрыты. Откроемся в среду в 08:00')
  })
  it('текст «закрыто» больше чем на неделю вперёд — с датой, а не днём недели', () => {
    const h = { ...week, closed: Array.from({ length: 10 }, (_, i) => `2026-12-${String(8 + i).padStart(2, '0')}`) }
    expect(H.closedText(h, TUE(12), 'ru')).toBe('Мы закрыты. Откроемся 18 декабря в 08:00')
    expect(H.closedText(h, TUE(12), 'kk')).toBe('Біз жабықпыз. Ашылу уақыты: 18 желтоқсан 08:00')
    expect(H.closedText(h, TUE(12), 'en')).toBe('We are closed. We open on 18 December at 08:00')
    // a week ahead is still the weekday
    const w = { ...week, closed: Array.from({ length: 6 }, (_, i) => `2026-12-${String(8 + i).padStart(2, '0')}`) }
    expect(H.closedText(w, MON(23), 'ru')).toBe('Мы закрыты. Откроемся в понедельник в 08:00')
  })
  it('«Закрыть сейчас» перед долгими выходными (больше недели) — до отмены: сервер не примет срок дальше 8 дней', () => {
    const h = { ...allDays({ mode: '24h', from: 0, to: 0 } as H.Day), closed: ['2026-12-16'] }
    expect(H.nextOpening(h, MON(12))).toBe(at(2026, 12, 17, 5, 0))
    expect(H.closeNow(h, MON(12))).toEqual({ kind: 'closed', until: null })
    expect(H.closeNowWarn(h, MON(12))).toBe('Киоск будет закрыт, пока кто-нибудь не нажмёт «Отменить». Закрыть?')
    expect(H.closeNowForeverWhy(h, MON(12))).toBe('Следующее открытие по графику — больше чем через неделю')
    expect(H.closeNowForeverWhy(H.ALWAYS_OPEN, MON(12))).toBe('По графику киоск работает круглосуточно')
    expect(H.closeNowForeverWhy(allDays({ mode: 'closed', from: 0, to: 0 } as H.Day), MON(12))).toBe('По графику киоск больше не откроется')
    // within a week: until that opening
    expect(H.closeNow(h, at(2026, 12, 10, 12, 0))).toEqual({ kind: 'closed', until: new Date(at(2026, 12, 17, 5, 0)).toISOString() })
  })
  it('«Закрыть сейчас» перед долгими выходными при обычном графике — на неделю, дальше держит график, откроется сам', () => {
    // 08:00–22:00 every day, New Year holidays 31.12–08.01: tapped on 30.12 at 20:00, the next opening is 09.01 08:00
    const h = { ...week, closed: Array.from({ length: 9 }, (_, i) => new Date(Date.UTC(2026, 11, 31 + i)).toISOString().slice(0, 10)) }
    const t = at(2026, 12, 30, 20, 0)
    expect(H.nextOpening(h, t)).toBe(at(2027, 1, 9, 8, 0))
    const o = H.closeNow(h, t)
    expect(o).toEqual({ kind: 'closed', until: new Date(at(2027, 1, 6, 20, 0)).toISOString() })
    expect(H.reopensAt(h, o, t)).toBe(at(2027, 1, 9, 8, 0))
    expect(H.closeNowUntil(h, t)).toBe('08:00 9 января')
    expect(H.closeNowWarn(h, t)).toBe('Гости не смогут заказывать до 08:00 9 января. Закрыть?')
    expect(H.closedText(h, at(2027, 1, 7, 12, 0), 'ru', o)).toBe('Мы закрыты. Откроемся в субботу в 08:00')
    // the override has run out; the schedule opens the kiosk by itself on the first working day
    expect(H.isOpen(h, o, at(2027, 1, 8, 12, 0))).toBe(false)
    expect(H.isOpen(h, o, at(2027, 1, 9, 9, 0))).toBe(true)
  })
  it('когда закроемся: круглосуточно до выходного дня — в 05:00 его утра', () => {
    const h = { ...allDays({ mode: '24h', from: 0, to: 0 } as H.Day), closed: ['2026-12-20'] }
    expect(H.closesAt(h, null, MON(12))).toBe(at(2026, 12, 20, 5, 0))
    expect(H.closesAt(H.ALWAYS_OPEN, null, MON(12))).toBeNull()
  })
  it('прошедшие даты ничего не меняют', () => {
    const h = { ...week, closed: ['2026-12-01'] }
    expect(H.isOpen(h, null, MON(12))).toBe(true)
    expect(H.nextOpening(h, MON(23))).toBe(TUE(8))
  })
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

describe('Время закрытия: полночь — «24:00»', () => {
  it('endHm: полночь → «24:00», остальное — часы Алматы', () => {
    expect(H.endHm(TUE(0))).toBe('24:00')
    expect(H.endHm(TUE(2, 30))).toBe('02:30')
    expect(H.endHm(MON(23, 59))).toBe('23:59')
  })
  it('closesAt дня «08:00–24:00» показывается как 24:00, хоть to = 0, хоть 1440', () => {
    for (const to of [0, 1440]) expect(H.endHm(H.closesAt(allDays(open(480, to)), null, MON(12))!)).toBe('24:00')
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
  it('открытие в полночь остаётся «00:00» (закрыли вручную до 00:00, по графику уже открыто)', () => {
    const late = allDays(open(480, 120))   // 08:00–02:00
    const o: H.Override = { kind: 'closed', until: new Date(TUE(0)).toISOString() }
    expect(H.closedText(late, MON(23), 'ru', o)).toBe('Мы закрыты. Откроемся завтра в 00:00')
    expect(H.closedText(late, MON(23), 'en', o)).toBe('We are closed. We open tomorrow at 00:00')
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
  it('по-казахски время стоит отдельно: ни одного падежного окончания после цифр', () => {
    const tueOnly = { days: [closed, open(540, 1200), closed, closed, closed, closed, closed] }
    for (const h of [week, tueOnly, allDays(open(0, 1440)), allDays(open(570, 1350))]) {
      for (let m = 0; m < 7 * 1440; m += 37) {
        const s = H.closedText(h, MON(0) + m * 60000, 'kk')
        expect(s, s).not.toMatch(/\d-?\p{L}/u)
      }
    }
    expect(H.closedText(week, MON(7), 'kk')).toBe('Біз жабықпыз. Ашылу уақыты: бүгін 08:00')
  })
  it('без следующего открытия — только «закрыто»', () => {
    expect(H.closedText(H.ALWAYS_OPEN, MON(12), 'ru')).toBe('Мы закрыты')
    expect(H.closedText(null, MON(12), 'kk')).toBe('Біз жабықпыз')
    expect(H.closedText(H.ALWAYS_OPEN, MON(12), 'en')).toBe('We are closed')
  })
})

describe('«Закрыть сейчас» и «Работать дольше» (экран персонала, админка)', () => {
  const week = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), closed] }
  it('следующее наступление времени: сегодня, если ещё впереди, иначе завтра', () => {
    expect(H.nextTime(MON(15), 23 * 60)).toBe(MON(23))
    expect(H.nextTime(MON(15), 0)).toBe(TUE(0))
    expect(H.nextTime(MON(15), 14 * 60)).toBe(TUE(14))
    expect(H.nextTime(MON(15), 15 * 60)).toBe(TUE(15))
    // seconds of «now» do not shift the answer off the minute
    expect(H.nextTime(MON(15) + 42_000, 16 * 60)).toBe(MON(16))
    // after midnight: 02:00 is still ahead today (the calendar day), not tomorrow
    expect(H.nextTime(TUE(1), 2 * 60)).toBe(TUE(2))
  })
  it('«Закрыть сейчас» — до следующего открытия по графику', () => {
    expect(H.closeNow(week, MON(10))).toEqual({ kind: 'closed', until: new Date(TUE(8)).toISOString() })
    expect(H.closeNow(week, SAT(23))).toEqual({ kind: 'closed', until: new Date(at(2026, 12, 14, 8, 0)).toISOString() })
  })
  it('«Закрыть сейчас» при круглосуточном графике — до отмены', () => {
    expect(H.closeNow(H.ALWAYS_OPEN, MON(10))).toEqual({ kind: 'closed', until: null })
    expect(H.closeNow(null, MON(10))).toEqual({ kind: 'closed', until: null })
  })
  it('подтверждение «Закрыть сейчас» говорит, до какого времени гости не смогут заказывать', () => {
    expect(H.closeNowUntil(week, MON(10))).toBe('08:00 завтра')
    expect(H.closeNowWarn(week, MON(10))).toBe('Гости не смогут заказывать до 08:00 завтра. Закрыть?')
    expect(H.closeNowWarn(week, TUE(1))).toBe('Гости не смогут заказывать до 08:00 сегодня. Закрыть?')
    expect(H.closeNowWarn(week, SAT(23))).toBe('Гости не смогут заказывать до 08:00 в понедельник. Закрыть?')
    const tueOnly = { days: [closed, open(540, 1200), closed, closed, closed, closed, closed] }
    expect(H.closeNowWarn(tueOnly, TUE(12))).toBe('Гости не смогут заказывать до 09:00 во вторник. Закрыть?')
    // the splash says the same moment once closed
    expect(H.closedText(week, MON(23), 'ru', H.closeNow(week, MON(23)))).toBe('Мы закрыты. Откроемся завтра в 08:00')
    expect(H.closeNowWarn(week, MON(23))).toBe('Гости не смогут заказывать до 08:00 завтра. Закрыть?')
  })
  it('подтверждение «Закрыть сейчас» при круглосуточном графике — до отмены', () => {
    const forever = 'Киоск будет закрыт, пока кто-нибудь не нажмёт «Отменить». Закрыть?'
    expect(H.closeNowUntil(H.ALWAYS_OPEN, MON(10))).toBeNull()
    expect(H.closeNowWarn(H.ALWAYS_OPEN, MON(10))).toBe(forever)
    expect(H.closeNowWarn(null, MON(10))).toBe(forever)
  })
  it('«Работать дольше: до …» — до ближайшего наступления этого времени', () => {
    expect(H.workLonger(MON(23), 60)).toEqual({ kind: 'open_until', until: new Date(TUE(1)).toISOString() })
    expect(H.workLonger(MON(23), 23 * 60 + 30)).toEqual({ kind: 'open_until', until: new Date(MON(23, 30)).toISOString() })
  })
  it('«Работать дольше» на следующий рабочий день (после 05:00) — «на всю ночь», спросить', () => {
    expect(H.longerOvernight(MON(14), 13 * 60 + 30)).toBe(true) // a tap of − too many: tomorrow 13:30
    expect(H.longerOvernight(MON(22), 9 * 60)).toBe(true) // 09:00 typed for 23:00
    expect(H.longerOvernight(MON(15), 15 * 60)).toBe(true)
    expect(H.longerOvernight(MON(23), 60)).toBe(false) // 01:00 is still today's business day
    expect(H.longerOvernight(MON(23), 4 * 60 + 30)).toBe(false)
    expect(H.longerOvernight(MON(23), 5 * 60 + 30)).toBe(true)
    expect(H.longerOvernight(MON(14), 23 * 60)).toBe(false)
  })
  it('«завтра» — только когда продление кончается в следующий календарный день; полночь — «24:00» того дня, когда закрываемся', () => {
    expect(H.longerEnd(MON(14), 13 * 60 + 30)).toEqual({ hm: '13:30', tomorrow: true })
    expect(H.longerEnd(MON(22), 9 * 60)).toEqual({ hm: '09:00', tomorrow: true })
    expect(H.longerEnd(MON(23), 0)).toEqual({ hm: '24:00', tomorrow: false }) // in an hour, not overnight
    expect(H.longerEnd(MON(23), 60)).toEqual({ hm: '01:00', tomorrow: false })
    // set after midnight: the end is later today, overnight or not
    expect(H.longerEnd(TUE(0, 30), 0)).toEqual({ hm: '24:00', tomorrow: false })
    expect(H.longerOvernight(TUE(0, 30), 0)).toBe(true) // still asks first: open through the night
    expect(H.longerEnd(TUE(4, 10), 0)).toEqual({ hm: '24:00', tomorrow: false })
    expect(H.longerEnd(TUE(0, 30), 6 * 60)).toEqual({ hm: '06:00', tomorrow: false })
    expect(H.longerEnd(TUE(5, 30), 0)).toEqual({ hm: '24:00', tomorrow: false }) // a new business day: simply tonight
    expect(H.longerEnd(TUE(4, 10), 4 * 60)).toEqual({ hm: '04:00', tomorrow: true }) // nearly a whole day ahead
  })
  it('первое предложение «до» — через час после закрытия, на получасе; иначе через час от сейчас', () => {
    const late = { days: Array.from({ length: 7 }, () => open(480, 1320)) }
    expect(H.longerGuess(late, null, MON(14))).toBe(23 * 60)
    expect(H.longerGuess(week, null, MON(14))).toBe(60) // closes at 24:00
    expect(H.longerGuess(week, null, SAT(13))).toBe(4 * 60) // closes Sunday 03:00
    expect(H.longerGuess(late, null, MON(22, 10))).toBe(23 * 60 + 30) // closed: from now
    expect(H.longerGuess(H.ALWAYS_OPEN, null, MON(14, 10))).toBe(15 * 60 + 30)
    expect(H.longerGuess(null, null, MON(14))).toBe(15 * 60)
    // a day to 05:00: an hour past it would be tomorrow
    expect(H.longerGuess({ days: Array.from({ length: 7 }, () => open(480, 300)) }, null, MON(14))).toBe(15 * 60)
    // an extension in force: past its end
    expect(H.longerGuess(week, H.workLonger(MON(23), 60), MON(23))).toBe(2 * 60)
  })
})

describe('Текст «закрыто» с ручной кнопкой', () => {
  const week = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), closed] }
  it('«Закрыть сейчас» без срока — просто «Мы закрыты»', () => {
    const o: H.Override = { kind: 'closed', until: null }
    expect(H.closedText(week, MON(10), 'ru', o)).toBe('Мы закрыты')
    expect(H.closedText(week, MON(10), 'en', o)).toBe('We are closed')
  })
  it('«Закрыть сейчас» до срока — откроемся в срок', () => {
    expect(H.closedText(week, MON(10), 'ru', H.closeNow(week, MON(10)))).toBe('Мы закрыты. Откроемся завтра в 08:00')
  })
  it('срок, когда по графику закрыто, — следующее открытие после срока', () => {
    const o: H.Override = { kind: 'closed', until: new Date(SUN(12)).toISOString() }
    expect(H.closedText(week, SAT(13), 'ru', o)).toBe('Мы закрыты. Откроемся в понедельник в 08:00')
  })
  it('прошедший срок — решает график', () => {
    const o: H.Override = { kind: 'closed', until: new Date(MON(6)).toISOString() }
    expect(H.closedText(week, MON(7), 'ru', o)).toBe('Мы закрыты. Откроемся сегодня в 08:00')
  })
})

describe('Когда закроемся (строка «Открыто до …» в админке)', () => {
  const week = { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), closed] }
  it('по графику: конец сегодняшнего дня, в том числе после полуночи', () => {
    expect(H.closesAt(week, null, MON(10))).toBe(TUE(0))
    expect(H.closesAt(week, null, SAT(23))).toBe(SUN(3))
    expect(H.closesAt(week, null, SUN(2, 59))).toBe(SUN(3))
  })
  it('сейчас закрыто или график не закрывается никогда — null', () => {
    expect(H.closesAt(week, null, MON(7))).toBeNull()
    expect(H.closesAt(week, H.closeNow(week, MON(10)), MON(10))).toBeNull()
    expect(H.closesAt(H.ALWAYS_OPEN, null, MON(10))).toBeNull()
    expect(H.closesAt(null, null, MON(10))).toBeNull()
  })
  it('сам не закроется никогда: круглые сутки на все дни и нет выходных впереди', () => {
    expect(H.neverCloses(H.ALWAYS_OPEN, MON(10))).toBe(true)
    expect(H.neverCloses(null, MON(10))).toBe(true)
    for (const t of [MON(10), MON(7), SUN(12)]) expect(H.neverCloses(week, t), String(t)).toBe(false)   // открыто, ещё закрыто, выходной
    const off = { ...H.ALWAYS_OPEN, closed: ['2026-12-08'] }
    expect(H.neverCloses(off, MON(10))).toBe(false)
    expect(H.neverCloses(off, TUE(10))).toBe(false)
  })
  it('день, переходящий в следующий без перерыва, закрывается в конце следующего', () => {
    const h = { days: [{ mode: '24h', from: 0, to: 0 } as H.Day, open(300, 600), closed, closed, closed, closed, closed] }
    expect(H.closesAt(h, null, MON(12))).toBe(TUE(10))
  })
  it('«Работать дольше»: до срока, а если по графику тогда ещё открыто — до конца графика', () => {
    expect(H.closesAt(week, H.workLonger(MON(23), 60), MON(23))).toBe(TUE(1))
    expect(H.closesAt(week, H.workLonger(MON(7), 9 * 60), MON(7))).toBe(TUE(0))
  })
})

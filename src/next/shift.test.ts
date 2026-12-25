// «Режим работы» of the barista's screen, hour by hour, on the sample week: Mon–Fri 08:00–24:00, Sat 12:00–03:00, Sun off.
import { describe, expect, it } from 'vitest'
import { sampleHours } from '../dev/seedRows'
import { almaty } from '../discount'
import type { Hours, Override } from '../hours'
import { shiftOf, weekOf, type Shift } from './shift'

const WEEK = sampleHours(), MO = 0, TU = 1, WE = 2, TH = 3, SA = 5, SU = 6
const at = (dow: number, hour: number, min = 0) => Date.UTC(2026, 11, 21 + dow, hour - 5, min) // 21 December 2026 is a Monday
const longer = (t: number): Override => ({ kind: 'open_until', until: new Date(t).toISOString() })
const shut = (t: number | null): Override => ({ kind: 'closed', until: t === null ? null : new Date(t).toISOString() })
const say = (t: number | null) => (t === null ? null : `${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'][almaty(t).dow]} ${almaty(t).hm}`)
const read = (s: Shift) => ({
  open: s.open, end: say(s.end), next: say(s.next), day: s.day && s.day.map(say).join('–'),
  later: s.later && [s.later.first, s.later.guess, s.later.last].map(say).join(', '), early: say(s.early),
})
const look = (now: number, o: Override = null, h: Hours | null = WEEK) => shiftOf(h, o, now)

describe('open', () => {
  it('by the schedule: today’s hours, and a later closing to choose, never one before the usual', () => {
    const s = look(at(TU, 12))
    expect(read(s)).toEqual({ open: true, end: 'ср 00:00', next: 'ср 08:00', day: 'вт 08:00–ср 00:00', later: 'ср 00:30, ср 01:00, ср 07:30', early: null })
    expect([s.longer, say(s.usual)]).toEqual([false, 'ср 00:00'])
  })
  it('longer: the end is the chosen one, the usual one is still known until it passes', () => {
    const s = look(at(TU, 12), longer(at(WE, 1)))
    expect(read(s)).toMatchObject({ end: 'ср 01:00', next: 'ср 08:00', day: 'вт 08:00–ср 00:00' })
    expect([s.longer, say(s.usual)]).toEqual([true, 'ср 00:00'])
    const past = look(at(WE, 0, 30), longer(at(WE, 1)))
    expect(read(past)).toMatchObject({ open: true, end: 'ср 01:00', day: 'вт 08:00–ср 00:00' })
    expect([past.longer, past.usual, say(past.later!.first)]).toEqual([true, null, 'ср 01:00'])
  })
  it('longer through the night, past the next opening, as only the owner can say: it can still be taken back', () => {
    const s = look(at(TU, 21), longer(at(WE, 9)))
    expect([say(s.end), say(s.usual), s.longer, s.day]).toEqual(['чт 00:00', 'ср 00:00', true, null]) // no line for the day: it would read as this midnight
  })
  it('a chosen time before the usual closing changes nothing', () => {
    expect(look(at(TU, 12), longer(at(TU, 18)))).toEqual(look(at(TU, 12)))
  })
  it('opened before the opening: it goes on to the usual closing', () => {
    const s = look(at(WE, 7, 20), longer(at(WE, 8)))
    expect(read(s)).toEqual({ open: true, end: 'чт 00:00', next: 'чт 08:00', day: null, later: 'чт 00:30, чт 01:00, чт 07:00', early: null })
    expect(s.longer).toBe(false)
  })
  it('a day past midnight, and one round the clock', () => {
    expect(read(look(at(SA, 12, 30)))).toMatchObject({ end: 'вс 03:00', next: 'пн 08:00', day: 'сб 12:00–вс 03:00', later: 'вс 03:30, вс 04:00, вс 12:00' })
    const h: Hours = { days: WEEK.days.map((d, i) => (i === MO ? { ...d, mode: '24h' } : i === TU ? { ...d, mode: 'closed' } : d)) }
    expect(read(look(at(MO, 12), null, h))).toMatchObject({ end: 'вт 05:00', day: null })
    expect(read(look(at(TU, 12), null, null))).toEqual({ open: true, end: null, next: null, day: null, later: null, early: null })
  })
})

describe('closed', () => {
  it('at night: opens by itself in the morning, or now for a chosen time', () => {
    const s = look(at(WE, 0, 30))
    expect(read(s)).toEqual({ open: false, end: null, next: 'ср 08:00', day: null, later: 'ср 01:00, ср 01:30, ср 07:30', early: null })
    expect([s.byHand, s.back]).toEqual([false, false])
  })
  it('shortly before the opening: no time to choose', () => {
    for (const now of [at(WE, 7, 20), at(WE, 5), at(WE, 4, 30)]) expect(read(look(now))).toMatchObject({ open: false, early: 'ср 08:00', later: null })
  })
  it('a day off', () => {
    expect(read(look(at(SU, 15)))).toEqual({ open: false, end: null, next: 'пн 08:00', day: null, later: 'вс 15:30, вс 16:00, пн 07:30', early: null })
  })
  it('with the button: the way back is to take it back', () => {
    const s = look(at(TU, 12), shut(at(WE, 8)))
    expect([s.byHand, s.back, s.later, s.early, say(s.next)]).toEqual([true, true, null, null, 'ср 08:00'])
    const round = look(at(TU, 12), shut(null), null) // round the clock: nothing opens it but the button
    expect([round.byHand, round.back, round.next]).toEqual([true, true, null])
    // closed again after an early opening: the schedule is not open yet, so there is nothing to take back
    const early = look(at(TH, 7, 30), shut(at(TH, 8)))
    expect([early.byHand, early.back, say(early.early)]).toEqual([true, false, 'чт 08:00'])
    expect([s, round, early].map((x) => x.held)).toEqual([false, false, false])
  })
  it('held past an opening by the schedule: only the button keeps it closed then, so the schedule can be given back', () => {
    // closed round the clock, and only then the hours were set; or the week was moved to an earlier opening
    const before = look(at(WE, 1), shut(null)), moved = look(at(WE, 1), shut(at(WE, 9)))
    expect([before.held, before.back, before.next, say(before.later!.guess)]).toEqual([true, false, null, 'ср 02:00'])
    expect([moved.held, say(moved.next)]).toEqual([true, 'ср 09:00'])
    expect(look(at(WE, 1)).held).toBe(false)
  })
})

describe('the week', () => {
  const read7 = (h: Hours | null, now: number) => weekOf(h, now, true).map((d) => (Array.isArray(d.hours) ? d.hours.map((t) => almaty(t).hm).join('–') : d.hours))
  it('Monday first, today marked: after midnight still yesterday’s day while open, the new one once closed', () => {
    expect(read7(WEEK, at(TU, 12))).toEqual([...Array(5).fill('08:00–00:00'), '12:00–03:00', null])
    const today = (now: number, open: boolean) => weekOf(WEEK, now, open).findIndex((d) => d.today)
    expect([today(at(TU, 12), true), today(at(SU, 2), true), today(at(WE, 0, 30), false)]).toEqual([TU, SA, WE])
    for (const open of [true, false]) expect(weekOf(WEEK, at(WE, 1), open)[SA].hours).toEqual([at(SA, 12), at(SA, 27)])
    expect(read7(null, at(TU, 12))).toEqual(Array(7).fill('all'))
  })
  it('a closed date is a day off in the coming seven days, not after it has passed', () => {
    const h = { ...WEEK, closed: ['2026-12-21', '2026-12-25'] }
    expect(read7(h, at(TU, 12)).map((x) => x === null)).toEqual([false, false, false, false, true, false, true])
  })
})

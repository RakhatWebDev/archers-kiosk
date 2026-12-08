// The closed splash decides at the moment asked, from what the last menu read left (never from a flag it froze).
import { expect, it } from 'vitest'
import { UI } from './data'
import { closedLines, closedNow } from './closed'
import { rowsToMenu } from './menuRows'
import { seedRows } from './dev/seedRows'
import { ALWAYS_OPEN, type Hours, type Override } from './hours'

// Almaty = UTC+5; 2026-12-08 is a Tuesday
const T = (hh: number, mm = 0) => Date.UTC(2026, 11, 8, hh - 5, mm)
const iso = (t: number) => new Date(t).toISOString()
const DAYTIME: Hours = { days: Array.from({ length: 7 }, () => ({ mode: 'open' as const, from: 480, to: 1320 })) }
// what sync keeps of a read at `at`
const read = (o: { hours?: Hours | null; override?: Override; paused?: boolean }, at: number) => {
  const r = rowsToMenu(seedRows(o), at)
  return { ready: true, oldPause: r.oldPause, hours: r.hours, override: r.override }
}

it('a «Закрыть сейчас» read while in force ends at its until with no re-read', () => {
  const s = read({ hours: ALWAYS_OPEN, override: { kind: 'closed', until: iso(T(12) + 20_000) } }, T(12))
  expect(closedNow(s, T(12))).toBe(true)
  expect(closedLines(s, T(12)).ru).toMatch(/^Мы закрыты\. Откроемся/)
  expect(closedNow(s, T(12) + 56_000)).toBe(false)
})

it('a night «Закрыть сейчас» until the morning opens by the schedule offline', () => {
  const s = read({ hours: DAYTIME, override: { kind: 'closed', until: iso(T(8)) } }, T(1))
  expect(closedLines(s, T(7, 55)).ru).toBe('Мы закрыты. Откроемся сегодня в 08:00')
  expect(closedNow(s, T(8, 1))).toBe(false)
})

it('the old admin «Пауза» has no end and wins over any override: plain «Мы закрыты»', () => {
  const s = read({ hours: DAYTIME, paused: true, override: { kind: 'open_until', until: iso(T(23)) } }, T(12))
  expect(closedNow(s, T(12))).toBe(true)
  expect(closedNow(s, T(12) + 86_400_000)).toBe(true)
  expect(closedLines(s, T(12))).toEqual({ ru: 'Мы закрыты', kk: 'Біз жабықпыз', en: 'We are closed' })
  const c = read({ hours: DAYTIME, paused: true, override: { kind: 'closed', until: iso(T(13)) } }, T(12))
  expect(closedLines(c, T(12)).ru).toBe('Мы закрыты')
})

it('a closed override with no end says plain «Мы закрыты»; the schedule says when it opens', () => {
  const s = read({ hours: DAYTIME, override: { kind: 'closed', until: null } }, T(12))
  expect(closedNow(s, T(12))).toBe(true)
  expect(closedLines(s, T(12)).en).toBe('We are closed')
  const night = read({ hours: DAYTIME }, T(23))
  expect(closedNow(night, T(23))).toBe(true)
  expect(closedLines(night, T(23)).ru).toBe('Мы закрыты. Откроемся завтра в 08:00')
  expect(closedNow(night, T(12))).toBe(false)
})

it('no menu read yet sends the guest to the counter, whatever the rest says', () => {
  const s = { ready: false, oldPause: false, hours: null, override: null }
  expect(closedNow(s, T(12))).toBe(true)
  expect(closedLines(s, T(12))).toBe(UI.atCounter)
})

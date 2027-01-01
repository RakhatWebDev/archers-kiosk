import { expect, it } from 'vitest'
import { THEMES, dayName, inDays, isDay, ruleSays, themeAt, themesOf } from './themes'

const at = (iso: string) => Date.parse(`${iso}:00+05:00`)
it('The holidays come and go by themselves, by the clock of the shop', () => {
  const s = themesOf(null)
  for (const [when, is] of [['2026-12-14T23:59', null], ['2026-12-15T00:00', 'newyear'], ['2026-12-31T23:59', 'newyear'], ['2027-01-14T23:59', 'newyear'], ['2027-01-15T00:00', null], ['2027-03-13T23:59', null], ['2027-03-14T00:00', 'nauryz'], ['2027-03-23T23:59', 'nauryz'], ['2027-03-24T00:00', null], ['2027-07-01T12:00', null], ['2027-12-20T12:00', 'newyear']] as const)
    expect(themeAt(s, at(when)), when).toBe(is)
})
it('the owner\'s switch and days hold; what this build cannot read is the theme\'s own rule', () => {
  const day = at('2026-12-29T12:00'), ny = (r: unknown) => themeAt(themesOf({ newyear: r }), day)
  expect(ny({ on: false, from: '12-15', to: '01-14' })).toBeNull()
  expect(ny({ on: true, from: '12-30', to: '01-14' })).toBeNull()
  expect(ny({ on: true, from: '12-29', to: '12-29' })).toBe('newyear')
  for (const v of [null, 'x', {}, { on: 1, from: '12-15', to: '01-14' }, { on: false, from: '12-15', to: '02-30' }]) expect(ny(v)).toBe('newyear')
  for (const v of [undefined, null, [], 'x', { kozhanasyr: { on: true, from: '01-01', to: '12-31' } }]) expect(themesOf(v)).toEqual({ newyear: THEMES[0].rule, nauryz: THEMES[1].rule })
})
it('a day of the year', () => {
  expect(['01-01', '02-29', '12-31'].every(isDay)).toBe(true)
  expect(['1-1', '00-10', '13-01', '02-30', '04-31', '01-00', 115, null].some(isDay)).toBe(false)
  expect(inDays({ on: true, from: '03-14', to: '03-25' }, '03-21')).toBe(true)
  expect(inDays({ on: true, from: '03-14', to: '03-25' }, '12-21')).toBe(false)
  expect(dayName('03-08')).toBe('8 марта')
  expect(ruleSays({ on: true, from: '12-15', to: '01-14' })).toBe('включили, с 15 декабря по 14 января')
})

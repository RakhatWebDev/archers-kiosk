// The kiosk's holiday themes («Тема киоска» in the admin; settings.themes, written by set_themes). A theme dresses every
// guest screen at once, from the splash to «Заказ принят». Each has a switch and its days of the year, both included, so it
// comes and goes by itself; on any other day, or with its switch off, the kiosk has its ordinary look. Pure.
//
// A new theme: its id and days here, its look in src/next (season.ts says where), its picture in src/admin/Themes.tsx. The
// database takes any id, so it needs no migration.
import { ALMATY_OFFSET_MIN } from './discount.ts'

export type ThemeId = 'newyear' | 'nauryz'
/** from, to: «MM-DD». from later than to: over the New Year. */
export type ThemeRule = { on: boolean; from: string; to: string }
/** In the order they are looked at: on a day that two of them share, the first one holds. rule: until the owner sets his own. */
export const THEMES: { id: ThemeId; name: string; about: string; rule: ThemeRule }[] = [
  { id: 'newyear', name: 'Новый год', about: 'Снег, ёлка и гирлянды, напиток уходит в заказ подарком', rule: { on: true, from: '12-15', to: '01-14' } },
  { id: 'nauryz', name: 'Наурыз', about: 'Киоск внутри юрты: солнце через шаңырақ, кереге и басқұр, напиток уходит в заказ в сундуке', rule: { on: true, from: '03-14', to: '03-23' } }, // the ten days of Наурызнама, from Көрісу күні on
]

export const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
/** How many days the month has; 29 February is a day too, in other years 1 March comes right after the 28th. */
export const daysIn = (month: number) => [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0
export const isDay = (v: unknown): v is string => {
  const m = typeof v === 'string' && /^(\d\d)-(\d\d)$/.exec(v)
  return !!m && +m[2] >= 1 && +m[2] <= daysIn(+m[1])
}
/** «15 декабря» */
export const dayName = (d: string) => `${+d.slice(3)} ${MONTHS[+d.slice(0, 2) - 1]}`

/** A theme's rule as the database keeps it, or null: none, or one this build cannot read. */
export function ruleOf(v: unknown): ThemeRule | null {
  const r = (v ?? {}) as Record<string, unknown>
  return typeof r.on === 'boolean' && isDay(r.from) && isDay(r.to) ? { on: r.on, from: r.from, to: r.to } : null
}
/** The setting as read. Not set, or a theme it does not name or this build cannot read: the theme's own rule. */
export function themesOf(v: unknown): Record<ThemeId, ThemeRule> {
  const s = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>
  return Object.fromEntries(THEMES.map((t) => [t.id, ruleOf(s[t.id]) ?? t.rule])) as Record<ThemeId, ThemeRule>
}

/** The day of the year in the shop at this moment, «MM-DD». */
export const dayOf = (at: number) => new Date(at + ALMATY_OFFSET_MIN * 60_000).toISOString().slice(5, 10)
export const inDays = (r: ThemeRule, day: string) => (r.from <= r.to ? day >= r.from && day <= r.to : day >= r.from || day <= r.to)
/** The theme the kiosk wears at this moment; null: its ordinary look. */
export const themeAt = (s: Record<ThemeId, ThemeRule>, at: number): ThemeId | null =>
  THEMES.find((t) => s[t.id].on && inDays(s[t.id], dayOf(at)))?.id ?? null

/** «с 15 декабря по 14 января» */
export const daysText = (r: ThemeRule) => `с ${dayName(r.from)} по ${dayName(r.to)}`
/** What happened to a theme, for the journal and the toast. */
export function ruleSays(now: ThemeRule, was?: ThemeRule): string {
  const moved = !was || was.from !== now.from || was.to !== now.to
  return [...(!was || was.on !== now.on ? [now.on ? 'включили' : 'выключили'] : []), ...(moved ? [daysText(now)] : [])].join(', ') || 'без изменений'
}

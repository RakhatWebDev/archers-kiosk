// The report's days, pure: which business days it covers, what they are compared with, and the sum by hours and by days.
// The words and the counting are those of public.day_summary («Итоги дня» in Telegram), so both say the same.
import { almaty } from '../discount'
import { dayMonth } from '../hours'

/** Business days (05:00–05:00 in Almaty), both ends included. */
export type Period = { from: string; to: string }
/** An order's row, as far as time and money go. */
export type Sold = { total: number; status?: string; biz_day?: string; created_at: string; accepted_at?: string | null }

const DAY = 86_400_000
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`)
export const addDays = (day: string, n: number) => new Date(ms(day) + n * DAY).toISOString().slice(0, 10)
export const daysOf = (p: Period): string[] => Array.from({ length: Math.round((ms(p.to) - ms(p.from)) / DAY) + 1 }, (_, i) => addDays(p.from, i))
export const soldAt = (o: Sold) => Date.parse(o.accepted_at ?? o.created_at)

/** What the owner picks: a day, so many days up to today, or a date. */
export type Choice = 'today' | 'yesterday' | 7 | 30 | Period
export function periodOf(c: Choice, today: string): Period {
  if (typeof c === 'object') return c
  if (typeof c === 'number') return { from: addDays(today, 1 - c), to: today }
  const day = c === 'today' ? today : addDays(today, -1)
  return { from: day, to: day }
}
/** «Сегодня», «Вчера», «20 декабря». */
export const dayTitle = (day: string, today: string) => (day === today ? 'Сегодня' : day === addDays(today, -1) ? 'Вчера' : dayMonth(+day.slice(8), +day.slice(5, 7)))

/** A day is compared with the same weekday a week before (a Friday against a Thursday says little about a coffee shop), several days with as many before them. */
export function earlier(p: Period): Period & { ago: number } {
  const ago = p.from === p.to ? 7 : daysOf(p).length
  return { from: addDays(p.from, -ago), to: addDays(p.to, -ago), ago }
}

const WEEKDAY = ['прошлому понедельнику', 'прошлому вторнику', 'прошлой среде', 'прошлому четвергу', 'прошлой пятнице', 'прошлой субботе', 'прошлому воскресенью']
const weekday = (day: string) => (new Date(ms(day)).getUTCDay() + 6) % 7

/**
 * «+12% к прошлому четвергу», or null with nothing to compare with. While the period still runs, the earlier one counts only up to
 * the same moment: a morning against a whole day would always read as a loss. One day says so; among 7 or 30 it hardly shows.
 */
export function growth(sum: number, p: Period, then: Sold[], today: string, now: number): { pct: number; text: string } | null {
  const { ago } = earlier(p), running = p.to >= today
  const was = then.reduce((s, o) => (o.status === 'cancelled' || (running && soldAt(o) > now - ago * DAY) ? s : s + o.total), 0)
  if (!was) return null
  const pct = Math.round(((sum - was) * 100) / was)
  const to = p.from === p.to ? `${WEEKDAY[weekday(p.from)]}${running ? ' на это же время' : ''}` : `предыдущим ${ago} дням`
  return { pct, text: `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}% к ${to}` }
}

export type Bar = { key: string; label: string; full: string; sum: number; count: number }
const fill = (bars: Bar[], sold: Sold[], keyOf: (o: Sold) => string) => {
  for (const o of sold) {
    const b = o.status === 'cancelled' ? undefined : bars.find((x) => x.key === keyOf(o))
    if (b) { b.sum += o.total; b.count++ }
  }
  return bars
}
const hourOf = (o: Sold) => +almaty(soldAt(o)).hm.slice(0, 2)
/** Hours of the clock from 08 to 21, wider when somebody ordered earlier or later; the day begins at 05:00, so 01:00 stands after 23:00. */
export function byHour(sold: Sold[]): Bar[] {
  const at = sold.filter((o) => o.status !== 'cancelled').map((o) => (hourOf(o) + 19) % 24), from = Math.min(3, ...at), to = Math.max(16, ...at)
  const pad = (h: number) => String(h % 24).padStart(2, '0')
  return fill(Array.from({ length: to - from + 1 }, (_, i) => {
    const h = from + i + 5
    return { key: String(h % 24), label: pad(h), full: `${pad(h)}:00–${pad(h + 1)}:00`, sum: 0, count: 0 }
  }), sold, (o) => String(hourOf(o)))
}
const DOW = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
export const byDay = (sold: Sold[], p: Period): Bar[] => fill(daysOf(p).map((d) => {
  const n = `${+d.slice(8)}.${d.slice(5, 7)}`
  return { key: d, label: p.from === p.to || daysOf(p).length > 7 ? String(+d.slice(8)) : DOW[weekday(d)], full: `${DOW[weekday(d)]} ${n}`, sum: 0, count: 0 }
}), sold, (o) => o.biz_day ?? '')

type Page = PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
/** Every row of a query: PostgREST gives a thousand at a time and says nothing about the rest. */
export async function allRows<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = []
  for (;;) {
    const { data, error } = await page(out.length, out.length + 999)
    if (error) throw error
    out.push(...(data as T[]))
    if ((data as T[]).length < 1000) return out
  }
}

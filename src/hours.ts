// Opening hours: the one place the kiosk and the admin decide whether the coffee shop is open and when it opens next.
// Pure, like discount.ts: every question is about a moment (ms) the caller gives, answered in Almaty time (fixed UTC+5).
// public.hours_open() and public.next_opening() in SQL are the same rules: change both together (see
// hours.vectors.json, which the tests, the SQL suite (npm run test:sql) and db-check share).
//
// - Day attribution. Local time L in minutes. Before 05:00 (L < 300) the moment belongs to the previous weekday's
//   rule, with L += 1440: «Сб 12:00–03:00» is still Saturday at Sunday 02:59.
// - `open`: from ∈ [300, 1440) and either to ∈ (from, 1440], or to ∈ [0, 300], closing after midnight (to' = to + 1440).
//   Open when from ≤ L < to'.
// - `24h`: open the whole business day, 05:00 to 05:00. `closed`: never.
// - Closed dates: `closed` lists business days (YYYY-MM-DD, the day from its 05:00 to the next 05:00) when the
//   coffee shop does not open, whatever their weekday says: at most 60, sorted, no repeats. A day before a closed date
//   keeps its own rule, including a closing after midnight. Optional: a schedule without it has none.
// - Override: `closed` while active → closed; `open_until` while active → open; inactive (until passed) → schedule.
//   until null = until cancelled.
// - No hours (an old database) or broken hours = always open: a bad setting must not shut the kiosk.

import { DAY_CUTOFF_HOUR, almaty, bizDay, fmtEnd, fmtTime } from './discount'
import type { Lang } from './data'

export type DayMode = 'closed' | 'open' | '24h'
/** from/to: minutes since Almaty midnight, used only when mode = 'open'. */
export type Day = { mode: DayMode; from: number; to: number }
/** days: length 7, index 0 = Monday. closed: closed business days, YYYY-MM-DD, sorted, unique, at most MAX_CLOSED. */
export type Hours = { days: Day[]; closed?: string[] }
/** until: an ISO timestamptz; null = until cancelled. */
export type Override = { kind: 'closed' | 'open_until'; until: string | null } | null

export const ALWAYS_OPEN: Hours = { days: Array.from({ length: 7 }, () => ({ mode: '24h', from: 0, to: 0 }) as Day) }

const CUT = DAY_CUTOFF_HOUR * 60 // 300: the business day turns at 05:00
const MIN_MS = 60000
const DAY_MS = 1440 * MIN_MS
export const MAX_CLOSED = 60
const ms = (t: number | Date) => (t instanceof Date ? t.getTime() : Number(t))
const isInt = (v: unknown): v is number => Number.isInteger(v)

/** A calendar date as YYYY-MM-DD that exists (no 30 February). public.hours_valid checks the same. */
export function isYmd(s: unknown): s is string {
  const m = typeof s === 'string' ? /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(s) : null
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const last = mo === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(mo) ? 30 : 31
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= last
}

/**
 * The closed dates set_hours keeps when saved on business day `today`: from yesterday on. Yesterday's stays because
 * ops_tick reads it until yesterday's summary is settled (a closed date with no orders sends none) and the opening
 * rule reads the day before. public.set_hours drops the same ones.
 */
export function keptClosed(list: string[], today: string): string[] {
  const [y, m, d] = today.split('-').map(Number)
  const from = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
  return list.filter((x) => x >= from)
}

/** Errors by day index; -1 = the schedule itself (not 7 days); -2 = the closed dates. Russian, for the admin form. */
export function validateHours(h: unknown): { ok: boolean; errors: Record<number, string> } {
  const errors: Record<number, string> = {}
  const days = h && typeof h === 'object' ? (h as { days?: unknown }).days : undefined
  if (!Array.isArray(days) || days.length !== 7) return { ok: false, errors: { [-1]: 'В графике должно быть 7 дней' } }
  if ('closed' in (h as object)) {
    const c = (h as { closed?: unknown }).closed
    if (!Array.isArray(c) || !c.every(isYmd)) errors[-2] = 'Выходные дни — даты, например 2026-12-31'
    else if (c.length > MAX_CLOSED) errors[-2] = `Выходных дней — не больше ${MAX_CLOSED}`
    else if (c.some((x, i) => i > 0 && c[i - 1] >= x)) errors[-2] = 'Выходные дни — по порядку, без повторов'
  }
  days.forEach((d: unknown, i) => {
    const x = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
    if (x.mode === 'closed' || x.mode === '24h') return
    if (x.mode !== 'open') errors[i] = 'Выберите: выходной, с … до … или круглосуточно'
    else if (!isInt(x.from) || !isInt(x.to)) errors[i] = 'Время в формате ЧЧ:ММ, например 08:00'
    else if (x.from < CUT || x.from >= 1440) errors[i] = `Открытие — не раньше ${fmtTime(CUT)}`
    else if (!((x.to > x.from && x.to <= 1440) || (x.to >= 0 && x.to <= CUT))) errors[i] = `Закрытие — после открытия и не позже ${fmtTime(CUT)}`
  })
  return { ok: Object.keys(errors).length === 0, errors }
}

const valid = (h: Hours | null): Hours => (h && validateHours(h).ok ? h : ALWAYS_OPEN)

/** The open interval of a day's rule in business-day minutes (05:00 = 300 … next 05:00 = 1740); null when closed. */
function span(d: Day): [number, number] | null {
  if (d.mode === '24h') return [CUT, 1440 + CUT]
  if (d.mode !== 'open') return null
  return [d.from, d.to > d.from ? d.to : d.to + 1440]
}

/** The open interval of the business day starting at `start` (its 05:00, ms) with weekday `dow`; null when closed by
 *  its rule or listed in h.closed. That 05:00 is 00:00 UTC, so the UTC date is the business day. */
function daySpan(h: Hours, dow: number, start: number): [number, number] | null {
  if (h.closed?.includes(new Date(start).toISOString().slice(0, 10))) return null
  return span(h.days[dow])
}

/** How many days ahead the next opening or closing can be: a weekly schedule repeats, so today's rule plus the next
 *  7 days hold every one there is; each closed date can take away one week's. public.next_opening scans as far. */
const horizon = (h: Hours) => 7 * (1 + (h.closed?.length ?? 0))

/** The business day of a moment: its weekday (0 = Monday), L (minutes, 300…1739) and the ms of its 05:00 start. */
function businessDayOf(v: number) {
  const a = almaty(v)
  const prev = a.min < CUT
  const L = prev ? a.min + 1440 : a.min
  return { dow: prev ? (a.dow + 6) % 7 : a.dow, L, start: v - (L - CUT) * MIN_MS - (((v % MIN_MS) + MIN_MS) % MIN_MS) }
}

/** The open interval (ms) of the business day of t, whatever the hour now: «сегодня 08:00–22:00». null = a day off. */
export function dayOpen(h: Hours | null, t: number | Date): [number, number] | null {
  const { dow, start } = businessDayOf(ms(t))
  const s = daySpan(valid(h), dow, start)
  return s && [start + (s[0] - CUT) * MIN_MS, start + (s[1] - CUT) * MIN_MS]
}

export function overrideActive(o: Override, t: number | Date): boolean {
  if (!o || (o.kind !== 'closed' && o.kind !== 'open_until')) return false
  // an unreadable until is treated as passed: the schedule decides
  return o.until === null || ms(t) < Date.parse(o.until)
}

/** h null = ALWAYS_OPEN (an old database without hours). */
export function isOpen(h: Hours | null, o: Override, t: number | Date): boolean {
  if (overrideActive(o, t)) return o!.kind === 'open_until'
  const { dow, L, start } = businessDayOf(ms(t))
  const s = daySpan(valid(h), dow, start)
  return !!s && s[0] <= L && L < s[1]
}

/** The next moment (ms) after t when the schedule turns from closed to open; null = it never does (never closes). */
export function nextOpening(h: Hours | null, t: number | Date): number | null {
  const v = ms(t)
  const hv = valid(h)
  const { dow, start } = businessDayOf(v)
  for (let k = 0; k <= horizon(hv); k++) {
    const day = start + k * DAY_MS
    const s = daySpan(hv, (dow + k) % 7, day)
    if (!s) continue
    // opening right at 05:00 is no opening when the previous day runs to 05:00 (24h, or «до 05:00»)
    const prev = daySpan(hv, (dow + k + 6) % 7, day - DAY_MS)
    if (s[0] === CUT && prev && prev[1] === 1440 + CUT) continue
    const when = day + (s[0] - CUT) * MIN_MS
    if (when > v) return when
  }
  return null
}

/**
 * The next moment (ms) after t when the kiosk closes, while it is open at t: a «Работать дольше» ends at its until
 * unless the schedule is open then; a day that runs on into the next one without a break closes at the next one's end.
 * null = closed at t, or it never closes (every day 24h).
 */
export function closesAt(h: Hours | null, o: Override, t: number | Date): number | null {
  if (!isOpen(h, o, t)) return null
  let from = ms(t)
  if (o?.kind === 'open_until' && overrideActive(o, t)) {
    const u = Date.parse(o.until!)
    if (!isOpen(h, null, u)) return u
    from = u
  }
  const hv = valid(h)
  const { dow, start } = businessDayOf(from)
  for (let k = 0; k <= horizon(hv); k++) {
    const s = daySpan(hv, (dow + k) % 7, start + k * DAY_MS)
    if (!s) continue
    const end = start + k * DAY_MS + (s[1] - CUT) * MIN_MS
    if (end > from && !isOpen(h, null, end)) return end
  }
  return null
}

/** Left to its schedule the kiosk never closes: round the clock on every day, as a new database has it, and no day off ahead. */
export const neverCloses = (h: Hours | null, t: number | Date): boolean => isOpen(h, null, t) && closesAt(h, null, t) === null

const CLOSED: Record<Lang, string> ={ ru: 'Мы закрыты', kk: 'Біз жабықпыз', en: 'We are closed' }
const WEEKDAY: Record<Lang, string[]> = {
  ru: ['в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу', 'в воскресенье'],
  // kk: no case ending after the time, so its vowel harmony never depends on the hour
  kk: ['дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі', 'жексенбі'],
  en: ['on Monday', 'on Tuesday', 'on Wednesday', 'on Thursday', 'on Friday', 'on Saturday', 'on Sunday'],
}
// a date more than a week ahead (closed dates): «5 января», «5 қаңтар» (no case ending after the number), «5 January»
const MONTH: Record<Lang, string[]> = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  kk: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
export const dayMonth = (day: number, m: number, lang: Lang = 'ru') => `${day} ${MONTH[lang][m - 1]}`
const WHEN: Record<Lang, [string, string, (day: string, time: string) => string]> = {
  ru: ['сегодня', 'завтра', (day, time) => `Откроемся ${day} в ${time}`],
  kk: ['бүгін', 'ертең', (day, time) => `Ашылу уақыты: ${day} ${time}`],
  en: ['today', 'tomorrow', (day, time) => `We open ${day} at ${time}`],
}

/**
 * When the kiosk opens again, seen at t while it is closed: a «Закрыть сейчас» ends at its until (or, if the schedule
 * is closed then, at the schedule's next opening after it); otherwise the schedule's next opening. null = not known:
 * closed until cancelled, or a schedule that never opens.
 */
export function reopensAt(h: Hours | null, o: Override, t: number | Date): number | null {
  if (o?.kind !== 'closed' || !overrideActive(o, t)) return nextOpening(h, t)
  if (o.until === null) return null
  const u = Date.parse(o.until)
  return isOpen(h, null, u) ? u : nextOpening(h, u)
}

/** The next moment at or after the next minute when Almaty clocks show `min` (minutes since midnight): «до 23:00». */
export function nextTime(t: number | Date, min: number): number {
  const v = ms(t)
  const a = almaty(v)
  const at = v - (((v % MIN_MS) + MIN_MS) % MIN_MS) + (min - a.min) * MIN_MS
  return at > v ? at : at + 1440 * MIN_MS
}

/** The Almaty clock time of a moment something ends or closes: midnight is «24:00» (fmtEnd); an opening keeps
 *  almaty(t).hm («00:00»). */
export const endHm = (t: number | Date) => fmtEnd(almaty(t).min)

const iso = (v: number) => new Date(v).toISOString()
/** The furthest «Закрыть сейчас» sets a time: the server takes up to 8 days (write_override); a day less for a clock
 *  that runs fast. Without closed dates the next opening is never further than this. */
const CLOSE_NOW_MAX_MS = 7 * DAY_MS
/**
 * «Закрыть сейчас»: closed until the schedule's next opening. When that is more than a week ahead (closed dates), the
 * override ends a week from now if the schedule is closed by then: no opening lies between, so the schedule keeps the
 * kiosk closed up to that opening and it reopens by itself. Until cancelled only when the schedule never opens (every
 * day 24h) or is still open a week from now (24h days up to a long run of closed dates).
 */
export function closeNow(h: Hours | null, t: number | Date): Override {
  const next = nextOpening(h, t)
  if (next === null) return { kind: 'closed', until: null }
  if (next - ms(t) <= CLOSE_NOW_MAX_MS) return { kind: 'closed', until: iso(next) }
  const cap = ms(t) + CLOSE_NOW_MAX_MS
  return { kind: 'closed', until: isOpen(h, null, cap) ? null : iso(cap) }
}
/** «Работать дольше: до ЧЧ:ММ»: open until the next time the clocks show it (always within a day, as the server asks). */
export const workLonger = (t: number | Date, min: number): Override => ({ kind: 'open_until', until: iso(nextTime(t, min)) })
/**
 * «Работать дольше» to `min` would run into the next business day (past 05:00): the kiosk stays open overnight. The
 * time is then «завтра» and the buttons ask first (spec anti-goal: open all night because of a manual button).
 */
export const longerOvernight = (t: number | Date, min: number): boolean => bizDay(nextTime(t, min)) !== bizDay(t)

/**
 * «Работать дольше» to `min` as words: the end's clock time (midnight «24:00») and whether to say «завтра». Only an
 * overnight extension says it, and only when it ends on a later calendar day than now, judged on the minute before the
 * end: set at 00:30, «до 24:00» (or «до 06:00») closes today, not tomorrow.
 */
export function longerEnd(t: number | Date, min: number): { hm: string; tomorrow: boolean } {
  const end = nextTime(t, min)
  return { hm: fmtEnd(min), tomorrow: longerOvernight(t, min) && almaty(end - 1).ymd !== almaty(t).ymd }
}

/**
 * A first guess for «Работать дольше: до» (minutes since midnight): an hour past today's closing, on the half hour, so
 * the suggestion extends something. From now when the kiosk is closed, never closes, or the guess would be overnight.
 */
export function longerGuess(h: Hours | null, o: Override, t: number | Date): number {
  const after = (v: number) => (Math.ceil((almaty(v).min + 60) / 30) * 30) % 1440
  const end = closesAt(h, o, t)
  if (end !== null && bizDay(end) === bizDay(t)) {
    const guess = after(end)
    if (!longerOvernight(t, guess)) return guess
  }
  return after(ms(t))
}

/** «Мы закрыты. Откроемся сегодня в 12:00» / «завтра в 08:00» / «во вторник в 09:00». Today and tomorrow are
 *  calendar days (at 01:00, an 08:00 opening is «сегодня»). With o, a «Закрыть сейчас» in force decides (reopensAt).
 *  No next opening → «Мы закрыты». */
export function closedText(h: Hours | null, t: number | Date, lang: Lang, o: Override = null): string {
  const next = reopensAt(h, o, t)
  if (next === null) return CLOSED[lang]
  return `${CLOSED[lang]}. ${WHEN[lang][2](dayWord(t, next, lang), almaty(next).hm)}`
}

/** The day of `next` as seen at t: «сегодня», «завтра» or «в пятницу» (by the calendar, as the splash says it); more
 *  than a week ahead, where a weekday would be the wrong one, the date: «5 января». */
export function dayWord(t: number | Date, next: number, lang: Lang): string {
  const a = almaty(t), b = almaty(next)
  const days = Math.round((Date.UTC(b.y, b.m - 1, b.day) - Date.UTC(a.y, a.m - 1, a.day)) / 86400000)
  const [today, tomorrow] = WHEN[lang]
  if (days > 7) return `${lang === 'en' ? 'on ' : ''}${dayMonth(b.day, b.m, lang)}`
  return days === 0 ? today : days === 1 ? tomorrow : WEEKDAY[lang][b.dow]
}

/**
 * Until when a «Закрыть сейчас» at t keeps guests from ordering, in staff Russian: «08:00 завтра», «09:00 во вторник».
 * Judged on the override the button would set, so it matches what the splash will say. null = until cancelled.
 */
export function closeNowUntil(h: Hours | null, t: number | Date): string | null {
  const next = reopensAt(h, closeNow(h, t), t)
  return next === null ? null : `${almaty(next).hm} ${dayWord(t, next, 'ru')}`
}

/**
 * Why a «Закрыть сейчас» at t would last until cancelled (closeNow sets until null), in staff Russian, for the
 * explanations on the staff screen and the admin's dialog. Meaningful only then.
 */
export function closeNowForeverWhy(h: Hours | null, t: number | Date): string {
  if (nextOpening(h, t) !== null) return 'Следующее открытие по графику — больше чем через неделю'
  return isOpen(h, null, t) ? 'По графику киоск работает круглосуточно' : 'По графику киоск больше не откроется'
}

/** The staff screen's question before «Закрыть сейчас» at t: until when guests cannot order. */
export function closeNowWarn(h: Hours | null, t: number | Date): string {
  const until = closeNowUntil(h, t)
  return until === null ? 'Киоск будет закрыт, пока кто-нибудь не нажмёт «Отменить». Закрыть?'
    : `Гости не смогут заказывать до ${until}. Закрыть?`
}

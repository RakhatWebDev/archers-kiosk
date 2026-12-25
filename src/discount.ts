// The discount rule: the one place the kiosk and the admin decide a discounted price and whether a rule is on now.
// A port of prototype/admin/discount.js. Pure: no DOM, no storage, no clock of its own. Every time question is asked
// about a moment (ms) given by the caller and answered in Almaty time (fixed UTC+5) through the UTC getters, so the
// device's own time zone never matters. public.discounted() and public.discount_pct() in SQL are the same rule:
// change both together (see discount.vectors.json, which the tests, the SQL suite (npm run test:sql) and db-check share).

export const ALMATY_OFFSET_MIN = 5 * 60
export const ROUND_STEP = 10 // a discounted cup price is rounded DOWN to 10 ₸ (in the guest's favour)
export const PCT_MIN = 1
export const PCT_MAX = 90
export const DAY_CUTOFF_HOUR = 5 // the business day turns at 05:00
export const PRICE_MAX = 100000
/** «До закрытия» as the end of a window: the turn of the business day. No shift goes past it, so the closing itself ends the discount. */
export const TILL_CLOSING = DAY_CUTOFF_HOUR * 60

export const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] // index 0 = Monday
const DAYS_LOWER = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
const DAYS_ACC = ['понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу', 'воскресенье']

/** One discount per drink, for all its sizes. days: 0 = Monday; from/to: minutes since Almaty midnight, as in the DB. */
export type Rule = { on: boolean; pct: number; mode: 'always' | 'schedule'; days: number[]; from: number; to: number }
/** A product_discounts row. */
export type DiscountRow = { product_id: string; enabled: boolean; pct: number; mode: string; days: number[]; from_min: number; to_min: number }

const pad = (n: number) => String(n).padStart(2, '0')
const ms = (t: number | Date) => (t instanceof Date ? t.getTime() : Number(t))

/** Almaty wall-clock parts of a moment. dow: 0 = Monday … 6 = Sunday; min: minutes since Almaty midnight. */
export function almaty(t: number | Date) {
  const v = ms(t)
  if (!Number.isFinite(v)) throw new TypeError('almaty: not a date')
  const d = new Date(v + ALMATY_OFFSET_MIN * 60000)
  const hh = d.getUTCHours(), mm = d.getUTCMinutes()
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate()
  return { dow: (d.getUTCDay() + 6) % 7, min: hh * 60 + mm, hh, mm, y, m, day, ymd: `${y}-${pad(m)}-${pad(day)}`, hm: `${pad(hh)}:${pad(mm)}` }
}

/** The business day (YYYY-MM-DD) of a moment: the Almaty date, turning at 05:00, not at midnight. */
export const bizDay = (t: number | Date) => almaty(ms(t) - DAY_CUTOFF_HOUR * 3600000).ymd

export const ACCEPT_PAST_MS = 48 * 3600000   // how old an order's moment of acceptance may be and still be believed
export const ACCEPT_AHEAD_MS = 5 * 60000     // how far ahead of the server (an iPad clock running fast)
/**
 * The moment an order's business day is taken from (public.acceptance_time in place_order): the kiosk's moment of
 * acceptance `at` when within [now − 48 h, now + 5 min], bounds included; else (none, a wrong clock, a forged call) now.
 */
export const acceptanceTime = (at: number | null | undefined, now: number) =>
  typeof at === 'number' && at >= now - ACCEPT_PAST_MS && at <= now + ACCEPT_AHEAD_MS ? at : now

/** The moment (ms) an Almaty day-of-week and minute happen in the same Almaty week (Monday-based) as `t`. */
export function almatyMoment(t: number | Date, dow: number, min: number) {
  const a = almaty(t), v = ms(t)
  return v + ((dow - a.dow) * 1440 + (min - a.min)) * 60000 - (((v % 60000) + 60000) % 60000)
}

// ---- input parsing (admin fields) ----

export type Parsed = { ok: true; value: number } | { ok: false; error: string }

/** «20», « 20 % », «−20» → 20. Integers 1…90 only; the error is Russian, for the field. */
export function parsePct(input: unknown): Parsed {
  const s = String(input ?? '').trim().replace(/^[−–-]\s*/, '').replace(/\s*%$/, '').trim()
  if (s === '') return { ok: false, error: 'Введите процент' }
  if (!/^\d+$/.test(s)) return { ok: false, error: 'Только целое число, без запятой' }
  const n = Number(s)
  if (n < PCT_MIN || n > PCT_MAX) return { ok: false, error: `От ${PCT_MIN} до ${PCT_MAX} %` }
  return { ok: true, value: n }
}

/** A price field: an integer 0…100 000 (spaces allowed: «1 290»). null when it is not one. */
export function parsePrice(input: unknown): number | null {
  const s = String(input ?? '').replace(/[\s  ]/g, '').replace(/₸$/, '')
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n <= PRICE_MAX ? n : null
}

/** «20:00» → 1200 minutes. «9:05» is fine; «24:00», «12:60», «» are null. */
export function parseTime(s: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim())
  if (!m) return null
  const h = Number(m[1]), mi = Number(m[2])
  return h <= 23 && mi <= 59 ? h * 60 + mi : null
}
export const fmtTime = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
/** An end time («до …», a closing, a discount's last minute): midnight reads «24:00» (stored as 0 or 1440), never
 *  «00:00»; any other minute as fmtTime. Start times and time inputs keep fmtTime («00:00»). */
export const fmtEnd = (min: number) => (min % 1440 === 0 ? '24:00' : fmtTime(min % 1440))

// ---- money ----

/** The discounted cup price, rounded down to 10 ₸; pct 0 = no discount. Throws on anything out of range. */
export function discounted(price: number, pct: number): number {
  if (!Number.isInteger(price) || price < 0 || price > PRICE_MAX) throw new RangeError('discounted: price must be an integer 0…100000')
  if (!Number.isInteger(pct) || pct < 0 || pct > PCT_MAX) throw new RangeError('discounted: pct must be an integer 0…90')
  if (pct === 0) return price
  // integers all the way: price*(100-pct) is exact, one floor division, no float rounding at the .5 edges
  return Math.floor((price * (100 - pct)) / (100 * ROUND_STEP)) * ROUND_STEP
}

// ---- rules ----
// For a window over midnight (22:00–02:00) the day is the day it STARTS: «Пт 22:00–02:00» runs to 02:00 on Saturday.

const isMin = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1439

export function validateRule(rule: unknown): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  if (!rule || typeof rule !== 'object') return { ok: false, errors: { rule: 'Нет скидки' } }
  const r = rule as Record<string, unknown>
  // a stored rule is checked strictly: an integer 1…90, not the lenient field parser («−20», «20 %» are typing, not data)
  if (!Number.isInteger(r.pct) || (r.pct as number) < PCT_MIN || (r.pct as number) > PCT_MAX) {
    const typed = typeof r.pct === 'string' ? parsePct(r.pct) : null
    errors.pct = typed && !typed.ok ? typed.error : `Целое число от ${PCT_MIN} до ${PCT_MAX}`
  }
  if (r.mode !== 'always' && r.mode !== 'schedule') errors.mode = 'Выберите: всегда или по расписанию'
  if (r.mode === 'schedule') {
    const all = Array.isArray(r.days) ? (r.days as unknown[]) : []
    const days = all.filter((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)
    if (!days.length || days.length !== all.length) errors.days = 'Выберите хотя бы один день'
    const f = r.from, t = r.to
    if (!isMin(f) || !isMin(t)) errors.time = 'Время в формате ЧЧ:ММ, например 20:00'
    else if (f === t) errors.time = 'Время «с» и «до» совпадает'
    // over midnight is fine up to the 05:00 business-day turn; «10:00–06:00» is almost surely a typo for 16:00
    else if (f > t && t > DAY_CUTOFF_HOUR * 60) errors.time = `Через полночь — до ${pad(DAY_CUTOFF_HOUR)}:00 самое позднее: в это время начинается новый рабочий день`
  }
  return { ok: Object.keys(errors).length === 0, errors }
}

/** The window runs «до закрытия»: a discount that starts in the day and stops with the shop, whatever the schedule says. */
export const tillClosing = (rule: Pick<Rule, 'from' | 'to'>) => rule.to === TILL_CLOSING && rule.from > TILL_CLOSING
const endText = (rule: Rule) => (tillClosing(rule) ? 'закрытия' : fmtEnd(rule.to))

export const overMidnight = (rule: Rule | null | undefined) => rule?.mode === 'schedule' && rule.from > rule.to
/** The admin's «Через полночь» hint: a window that runs into the next day. One that ends at 00:00 ends at 24:00 the same day. */
export const runsPastMidnight = (rule: Rule | null | undefined) => overMidnight(rule) && rule?.mode === 'schedule' && rule.to !== 0 && !tillClosing(rule)

/** Is the rule giving its discount at this moment? Off or broken rules never are. */
export function isActive(rule: Rule | null | undefined, t: number | Date): boolean {
  if (!rule || !rule.on || !validateRule(rule).ok) return false
  if (rule.mode === 'always') return true
  const a = almaty(t)
  const { from: f, to } = rule
  const has = (d: number) => rule.days.includes(d)
  if (f < to) return has(a.dow) && a.min >= f && a.min < to
  return (has(a.dow) && a.min >= f) || (has((a.dow + 6) % 7) && a.min < to) // over midnight: the tail of yesterday's window
}

/** What a rule gives at this moment, in %. */
export const pctOf = (rule: Rule | null | undefined, t: number | Date) => (rule && isActive(rule, t) ? rule.pct : 0)
/** The cup price a guest sees at this moment. */
export const priceAt = (price: number, rule: Rule | null | undefined, t: number | Date) =>
  discounted(price, pctOf(rule, t))

/** «каждый день 20:00–22:00», «пн, ср, пт 22:00–02:00», «каждый день с 20:00 до закрытия», «всегда». */
export function describeWhen(rule: Rule | null | undefined): string {
  if (!rule) return ''
  if (rule.mode === 'always') return 'всегда'
  const d = [...new Set(Array.isArray(rule.days) ? rule.days : [])].sort((a, b) => a - b)
  let days
  if (d.length === 7) days = 'каждый день'
  else if (d.join() === '0,1,2,3,4') days = 'по будням'
  else if (d.join() === '5,6') days = 'по выходным'
  else if (d.length === 1) days = `в ${DAYS_ACC[d[0]]}`
  else days = d.map((x) => DAYS_LOWER[x]).join(', ')
  const time = !isMin(rule.from) || !isMin(rule.to) ? '' : tillClosing(rule) ? `с ${fmtTime(rule.from)} до закрытия` : `${fmtTime(rule.from)}–${fmtEnd(rule.to)}`
  return `${days} ${time}`
}
export const describeRule = (rule: Rule | null | undefined) => (rule ? `−${Number(rule.pct)}% · ${describeWhen(rule)}` : '')

export type Status = { kind: 'none' | 'invalid' | 'off' | 'now' | 'today' | 'later'; text: string; sub?: string }

/** The admin row's status chip: «Действует сейчас» (sub «до 22:00»), «Сегодня с 20:00», «Завтра с 20:00», «Пт с 20:00», «Выключена». */
export function ruleStatus(rule: Rule | null | undefined, t: number | Date): Status {
  if (!rule) return { kind: 'none', text: 'Без скидки' }
  if (!validateRule(rule).ok) return { kind: 'invalid', text: 'Ошибка в настройке' }
  if (!rule.on) return { kind: 'off', text: 'Выключена' }
  if (rule.mode === 'always') return { kind: 'now', text: 'Действует сейчас', sub: 'всегда' }
  const a = almaty(t)
  const from = fmtTime(rule.from)
  if (isActive(rule, t)) return { kind: 'now', text: 'Действует сейчас', sub: `до ${endText(rule)}` }
  if (rule.days.includes(a.dow) && a.min < rule.from) return { kind: 'today', text: `Сегодня с ${from}` }
  for (let k = 1; k <= 7; k++) {
    const d = (a.dow + k) % 7
    if (rule.days.includes(d)) return { kind: 'later', text: k === 1 ? `Завтра с ${from}` : `${DAYS[d]} с ${from}` }
  }
  return { kind: 'invalid', text: 'Ошибка в настройке' }
}

/** A fresh rule for the editor: every day 20:00–22:00, 20 %, on (the owner's example). */
export const defaultRule = (): Rule => ({ on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 })

/** The shop's own first draft: the same, until the kiosk closes. */
export const defaultShopRule = (): Rule => ({ ...defaultRule(), to: TILL_CLOSING })

/** Normalise a valid rule for storage: days sorted and unique. */
export const cleanRule = (rule: Rule): Rule => ({
  on: !!rule.on,
  pct: rule.pct,
  mode: rule.mode,
  days: [...new Set(rule.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b),
  from: isMin(rule.from) ? rule.from : 1200,
  to: isMin(rule.to) ? rule.to : 1320,
})

/** A product_discounts row → a rule (not validated: callers check validateRule). */
export const ruleFromRow = (row: Pick<DiscountRow, 'enabled' | 'pct' | 'mode' | 'days' | 'from_min' | 'to_min'>): Rule => ({
  on: row.enabled,
  pct: row.pct,
  mode: row.mode as Rule['mode'],
  days: row.days,
  from: row.from_min,
  to: row.to_min,
})
export const ruleToRow = (rule: Rule) => ({ enabled: rule.on, pct: rule.pct, mode: rule.mode, days: rule.days, from_min: rule.from, to_min: rule.to })

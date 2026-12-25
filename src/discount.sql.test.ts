// The review's mirror of the SQL side of the rule (supabase/migrations/20261208000000_discounts.sql), written the way
// Postgres computes it, checked against src/discount.ts over a table of rules and moments. It cannot run the SQL itself
// (no database here); the SQL suite (supabase/tests/discounts.sql, npm run test:sql, CI) and scripts/db-check.ts do that
// against discount.vectors.json.
import { describe, expect, it } from 'vitest'
import * as D from './discount'

// v_l := (p_at at time zone 'UTC') + interval '5 hours': a timestamp without zone, read here through the UTC getters.
const local = (ms: number) => new Date(ms + 5 * 3600_000)
// extract(isodow from v_l): Monday 1 … Sunday 7; the migration subtracts 1 (Monday = 0).
const isodow = (l: Date) => (l.getUTCDay() === 0 ? 7 : l.getUTCDay())

/** public.discount_pct(), statement by statement (the row is a product_discounts row the table's checks accept). */
function sqlPct(r: D.DiscountRow | null, ms: number): number {
  if (!r || !r.enabled) return 0
  if (r.mode === 'always') return r.pct
  const l = local(ms)
  const dow = isodow(l) - 1
  const min = l.getUTCHours() * 60 + l.getUTCMinutes()
  if (r.from_min < r.to_min) return r.days.includes(dow) && min >= r.from_min && min < r.to_min ? r.pct : 0
  return (r.days.includes(dow) && min >= r.from_min) || (r.days.includes((dow + 6) % 7) && min < r.to_min) ? r.pct : 0
}
/** public.discounted(): (p_price * (100 - p_pct)) / 1000 * 10, integer division truncating toward zero. */
const sqlDiscounted = (p: number, q: number) => (q >= 1 && q <= 90 ? Math.trunc((p * (100 - q)) / 1000) * 10 : p)
/** public.biz_day(ts, 5): ((ts at time zone 'UTC') + interval '5 hours' - 5 hours)::date. */
const sqlBizDay = (ms: number) => new Date(ms + 5 * 3600_000 - 5 * 3600_000).toISOString().slice(0, 10)
/** The table's checks on a product_discounts row. */
const tableOk = (r: D.DiscountRow) =>
  r.pct >= 1 && r.pct <= 90 && (r.mode === 'always' || r.days.length > 0)
  && (r.mode === 'always' || (r.from_min !== r.to_min && (r.from_min < r.to_min || r.to_min <= 300)))

// A deterministic spread of rules the table accepts: every mode, single days, weekends, weekdays, every day, windows
// inside a day, ending at midnight-adjacent minutes and running over midnight up to 05:00.
const DAYSETS = [[0], [4], [6], [5, 6], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5, 6], [2, 6]]
const WINDOWS: [number, number][] = [[1200, 1320], [0, 1439], [1, 2], [600, 601], [1320, 120], [1439, 0], [1380, 300], [60, 300], [300, 1200]]
const ROWS: D.DiscountRow[] = [
  { product_id: 'a', enabled: true, pct: 15, mode: 'always', days: [], from_min: 1200, to_min: 1320 },
  { product_id: 'b', enabled: false, pct: 15, mode: 'always', days: [], from_min: 1200, to_min: 1320 },
  ...DAYSETS.flatMap((days) => WINDOWS.map(([f, t]): D.DiscountRow =>
    ({ product_id: 'x', enabled: true, pct: 20, mode: 'schedule', days, from_min: f, to_min: t }))),
  { product_id: 'off', enabled: false, pct: 20, mode: 'schedule', days: [0], from_min: 1200, to_min: 1320 },
]
// Two weeks from Sunday 2026-12-06 00:00 Almaty, every 13 minutes, plus each window edge ±1 ms/±1 min on every day.
const T0 = Date.UTC(2026, 11, 5, 19, 0) // 2026-12-06 00:00 Almaty
const MOMENTS: number[] = []
for (let m = 0; m < 14 * 1440; m += 13) MOMENTS.push(T0 + m * 60_000)
for (let d = 0; d < 9; d++) for (const [f, t] of WINDOWS) for (const e of [f, t]) for (const dx of [-60_000, -1, 0, 1, 59_999])
  MOMENTS.push(T0 + (d * 1440 + e) * 60_000 + dx)

describe('SQL mirror: discount_pct (isodow, fixed +5 h) = isActive in discount.ts', () => {
  it('every row of the table is valid both for the table and for validateRule', () => {
    for (const r of ROWS) expect([tableOk(r), D.validateRule(D.ruleFromRow(r)).ok]).toEqual([true, true])
  })
  it(`${ROWS.length} rules × ${MOMENTS.length} moments agree`, () => {
    let n = 0
    for (const r of ROWS) for (const ms of MOMENTS) {
      const rule = D.ruleFromRow(r)
      const ts = D.isActive(rule, ms) ? rule.pct : 0
      if (ts !== sqlPct(r, ms)) expect({ row: r, at: new Date(ms).toISOString(), ts }).toEqual({ sql: sqlPct(r, ms) })
      n++
    }
    expect(n).toBeGreaterThan(100_000)
  })
  it('no row → 0', () => expect(sqlPct(null, T0)).toBe(0))
  it('isodow, not dow: Sunday 23:59 and Monday 00:00 Almaty are days 6 and 0', () => {
    expect(isodow(local(Date.UTC(2026, 11, 13, 18, 59))) - 1).toBe(6)
    expect(isodow(local(Date.UTC(2026, 11, 13, 19, 0))) - 1).toBe(0)
    expect(D.almaty(Date.UTC(2026, 11, 13, 18, 59)).dow).toBe(6)
    expect(D.almaty(Date.UTC(2026, 11, 13, 19, 0)).dow).toBe(0)
  })
})

describe('SQL mirror: discounted and biz_day', () => {
  it('discounted: every price 0…100 000 (step 7, plus the top) at every % 0…90', () => {
    const prices = [...Array.from({ length: 14_286 }, (_, i) => i * 7), 100_000]
    for (const p of prices) for (let q = 0; q <= 90; q++) {
      if (D.discounted(p, q) !== sqlDiscounted(p, q)) expect([p, q, D.discounted(p, q)]).toEqual([p, q, sqlDiscounted(p, q)])
    }
  })
  it('biz_day turns at 05:00 Almaty = 00:00 UTC, the same day as bizDay', () => {
    for (let m = 0; m < 3 * 1440; m += 7) {
      const ms = T0 + m * 60_000
      expect(D.bizDay(ms)).toBe(sqlBizDay(ms))
    }
    expect(sqlBizDay(Date.UTC(2026, 11, 7, 23, 59))).toBe('2026-12-07') // 04:59 Almaty on the 8th
    expect(sqlBizDay(Date.UTC(2026, 11, 8, 0, 0))).toBe('2026-12-08') // 05:00 Almaty on the 8th
  })
})

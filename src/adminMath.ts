// Admin decisions, pure: price input checks and the business-day report. Admin.tsx is the glue.

/** Whole tenge 0–100000 (the set_price range) after dropping spaces and ₸; anything else is null. */
export function parsePrice(s: string): number | null {
  const t = s.replace(/[\s₸]/g, '')   // \s covers the no-break spaces tenge() prints
  return /^\d{1,6}$/.test(t) && +t <= 100_000 ? +t : null
}

/** More than 50% up or down: likely a typo (13900 for 1390), so the admin confirms it. Any change from 0 is big. */
export const bigChange = (before: number, after: number): boolean => after > before * 1.5 || after < before * 0.5

export const DAY_CUTOFF_HOUR = 5   // shortcut: mirrors settings.day_cutoff_hour; read the setting if the owner changes it

/** The server's biz_day(ts, cutoff_hour): the Almaty date of `now` minus the cutoff, as 'YYYY-MM-DD'. */
export const bizDay = (now: Date, cutoffHour = DAY_CUTOFF_HOUR): string =>
  new Date(now.getTime() - cutoffHour * 3_600_000).toLocaleDateString('sv', { timeZone: 'Asia/Almaty' })

export type ReportRow = { total: number; order_items: { product_id: string; title: string; qty: number }[] }

/** Accepted orders, their sum, the average check (null with no orders) and the five drinks with the most cups. */
export function report(rows: ReportRow[]): { count: number; sum: number; avg: number | null; top: { title: string; qty: number }[] } {
  const sum = rows.reduce((s, r) => s + r.total, 0)
  const byProduct = new Map<string, { title: string; qty: number }>()
  for (const it of rows.flatMap((r) => r.order_items)) {
    const t = byProduct.get(it.product_id)
    if (t) t.qty += it.qty
    else byProduct.set(it.product_id, { title: it.title, qty: it.qty })
  }
  const top = [...byProduct.values()].sort((a, b) => b.qty - a.qty || a.title.localeCompare(b.title, 'ru')).slice(0, 5)
  return { count: rows.length, sum, avg: rows.length ? Math.round(sum / rows.length) : null, top }
}

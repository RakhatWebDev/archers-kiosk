// SEED as database rows (the inverse of rowsToMenu): the offline dev routes, the S2 admin fake and headless cache
// injection start from it. DEV and tests only: nothing in the production bundle imports this file.
import { SEED, ticketName } from '../data'
import type { DiscountRow } from '../discount'
import type { Day, Hours, Override } from '../hours'
import type { MenuRows } from '../menuRows'

/** The sample discounts of the dev routes: iced drinks and lemonades −20% every day 20:00–22:00, Раф −15% always. */
export function sampleDiscounts(): DiscountRow[] {
  const evening = SEED.products.filter((p) => p.cat === 'cold' || p.cat === 'lemonade').map((p): DiscountRow =>
    ({ product_id: p.id, enabled: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from_min: 1200, to_min: 1320 }))
  return [...evening, { product_id: 'raf', enabled: true, pct: 15, mode: 'always', days: [], from_min: 1200, to_min: 1320 }]
}

/** The sample opening hours of the dev routes: Mon–Fri 08:00–24:00, Sat 12:00–03:00, Sun closed. */
export function sampleHours(): Hours {
  const open = (from: number, to: number): Day => ({ mode: 'open', from, to })
  return { days: [...Array.from({ length: 5 }, () => open(480, 1440)), open(720, 180), { mode: 'closed', from: 0, to: 0 }] }
}

/**
 * Rows the way gen-menu-seed.ts writes SEED into the database, size ids from a counter (1, 2, …).
 * discounts: the product_discounts rows (default none; null = an old DB without the table). off: stop-listed product
 * or modifier ids. hours: default sampleHours(); null = an old DB without the hours settings. override: hours_override.
 */
export function seedRows(o: { discounts?: DiscountRow[] | null; off?: string[]; paused?: boolean; hours?: Hours | null; override?: Override } = {}): MenuRows {
  const off = new Set(o.off ?? [])
  let id = 0
  return {
    categories: SEED.cats.map((c, i) => ({ id: c.id, sort: i, name: c.name })),
    products: SEED.products.map((p, i) => ({
      id: p.id, category_id: p.cat, name: p.name, description: p.desc, badge: p.badge ?? null, art: p.art, sort: i, available: !off.has(p.id),
      archived: false, photo: null, ticket_name: ticketName(p),
      product_sizes: p.sizes.map((s, j) => ({ id: ++id, ml: s.ml ?? null, price: s.price, sort: j, archived: false })),
      product_modifier_groups: (p.mods ?? []).map((g) => ({ group_id: g })),
    })),
    groups: Object.entries(SEED.groups).map(([g, v], i) => ({ id: g, name: v.name, max_select: v.max, sort: i })),
    modifiers: SEED.mods.map((m, i) => ({ id: m.id, group_id: m.group, name: m.name, price: m.price, available: !off.has(m.id), archived: false, sort: i })),
    settings: [
      { key: 'kiosk_paused', value: o.paused ?? false },
      ...(o.hours === null ? [] : [{ key: 'hours', value: o.hours ?? sampleHours() }, { key: 'hours_override', value: o.override ?? null }]),
    ],
    discounts: o.discounts === undefined ? [] : o.discounts,
  }
}

// ---- the offline #/dev-kiosk (sync.ts reads it instead of Supabase on the dev server only) ----

export const DEV_KEY = 'ak.dev.v1'
/** off: stop-listed ids; now: an ISO time the kiosk clock is set to (absent = the real clock). */
export type DevState = { off: string[]; now?: string }

export function readDev(): DevState {
  try {
    const v = JSON.parse(localStorage.getItem(DEV_KEY) ?? '{}') as Partial<DevState>
    return { off: Array.isArray(v.off) ? v.off.filter((x) => typeof x === 'string') : [], ...(typeof v.now === 'string' ? { now: v.now } : {}) }
  } catch {
    return { off: [] }
  }
}
export function writeDev(s: DevState) {
  try { localStorage.setItem(DEV_KEY, JSON.stringify(s)) } catch { /* dev only */ }
}

/** The clock offset (ms) that makes the kiosk's serverNow() read s.now; 0 when unset or unparsable. */
export function devOffset(s = readDev(), now = Date.now()) {
  const t = s.now ? Date.parse(s.now) : NaN
  return Number.isFinite(t) ? t - now : 0
}

// Admin decisions, pure: price input checks, the business-day report, the journal's words and its «Вернуть», plain
// error texts, the «Настройки» form's hours rows and status line. Admin.tsx and src/admin/* are the glue.
import { serverNow, tenge, type L, type Menu } from './data'
import { DAYS, almaty, bizDay, describeRule, discounted, fmtEnd, fmtTime, isActive, parseTime, type Rule } from './discount'
import { MAX_CLOSED, closedText, closesAt, endHm, isOpen, isYmd, keptClosed, nextOpening, overrideActive, reopensAt, validateHours, type Day, type DayMode, type Hours, type Override } from './hours'
import type { MenuRows } from './menuRows'
import { CANCEL_REASONS } from './orders'
import { splashOf, type OwnFilm, type Splash } from './splash'
import { THEMES, ruleOf, ruleSays } from './themes'

export { bizDay, DAY_CUTOFF_HOUR } from './discount'

/** Whole tenge 0–100000 (the set_price range) after dropping spaces and ₸; anything else is null. */
export function parsePrice(s: string): number | null {
  const t = s.replace(/[\s₸]/g, '')   // \s covers the no-break spaces tenge() prints
  return /^\d{1,6}$/.test(t) && +t <= 100_000 ? +t : null
}

/** More than 50% up or down: likely a typo (13900 for 1390), so the admin confirms it. Any change from 0 is big. */
export const bigChange = (before: number, after: number): boolean => after > before * 1.5 || after < before * 0.5

/** A price field's text: «1 290» (plain spaces; parsePrice takes them back out). */
export const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

// ---- add-on editor ----

export type ModDraft = { name: L; price: string }

/** The add-on form's own checks, the same limits save_modifier applies; {} = fine. Field → what to say there. */
export function modChecks(d: ModDraft): { name?: string; price?: string } {
  const out: { name?: string; price?: string } = {}
  const len = (s: string) => [...s.trim()].length
  if (!d.name.ru.trim()) out.name = 'Введите название по-русски'
  else if ((['ru', 'kk', 'en'] as const).some((k) => len(d.name[k] ?? '') > 30)) out.name = 'Не длиннее 30 знаков'
  const p = parsePrice(d.price)
  if (p === null || p < 1) out.price = 'Цена — целое число от 1 до 100 000'
  return out
}

/** save_modifier's input for the add-on as it is now: what «Отменить» saves back. */
export function modInput(r: MenuRows['modifiers'][number]) {
  return { id: r.id, group_id: r.group_id, name: { ru: r.name.ru, kk: r.name.kk ?? '', en: r.name.en ?? '' }, price: r.price }
}

// ---- «Настройки»: opening hours ----

/** One form row: times as the lists of the form hold them («08:00»; a closing at midnight is «00:00»). */
export type HoursDraft = { mode: DayMode; from: string; to: string }[]
const DEFAULT_DAY = { from: 480, to: 1440 }   // what «По часам» starts from on a day that has no usable times yet
const openPair = (from: number, to: number) => validateHours({ days: Array.from({ length: 7 }, () => ({ mode: 'open', from, to })) }).ok

/** The schedule → the form. A day off or 24h keeps its times (set_hours stores them), so «По часам» brings them back. */
export function hoursDraft(h: Hours | null): HoursDraft {
  return Array.from({ length: 7 }, (_, i) => {
    const d: Day = h?.days[i] ?? { mode: '24h', ...DEFAULT_DAY }
    const t = d.mode === 'open' || openPair(d.from, d.to) ? d : { ...d, ...DEFAULT_DAY }
    // «00:00» as a closing time reads back as midnight, «24:00»
    return { mode: d.mode, from: fmtTime(t.from % 1440), to: fmtTime(t.to % 1440) }
  })
}

/** The form → the schedule set_hours takes. A time that is not one is NaN, so validateHours names it on an open day. */
export function draftHours(d: HoursDraft): Hours {
  const time = (s: string, open: boolean) => parseTime(s) ?? (open ? NaN : 0)
  return {
    days: d.map((x) => {
      const to = time(x.to, x.mode === 'open')
      return { mode: x.mode, from: time(x.from, x.mode === 'open'), to: to === 0 ? 1440 : to }
    }),
  }
}

/**
 * «Выходные дни»: the list to save with `ymd` added, in order (the dates set_hours drops already gone: keptClosed), or
 * why not. today: the current business day (bizDay).
 */
export function addClosed(list: string[], ymd: string, today: string): { list: string[]; err: string } {
  if (!isYmd(ymd)) return { list, err: 'Выберите дату' }
  if (ymd < today) return { list, err: 'Эта дата уже прошла' }
  if (list.includes(ymd)) return { list, err: 'Эта дата уже в списке' }
  const kept = keptClosed(list, today)
  if (kept.length >= MAX_CLOSED) return { list, err: `Не больше ${MAX_CLOSED} выходных дней` }
  return { list: [...kept, ymd].sort(), err: '' }
}

/** «31.12.2026, чт»: a closed date as the list shows it. */
export function closedDateText(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return `${ymd.split('-').reverse().join('.')}, ${DAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7].toLowerCase()}`
}

/** «24:00» for midnight, as the owner writes a closing time; with the weekday when it is not today's (the day that ends
 *  then: a closing at Monday 00:00 is «вс 24:00»). */
function closeTime(end: number, now: number) {
  const hm = endHm(end)
  return bizDay(end - 1) === bizDay(now) ? hm : `${DAYS[almaty(end - 1).dow].toLowerCase()} ${hm}`
}

/**
 * The admin's status line, as the kiosk decides at `now`. manual: what holds it there besides the schedule — a
 * «Закрыть сейчас», a «Работать дольше» or the old «Пауза» (kiosk_paused, stronger than anything; only the admin
 * lifts it); null also where the hand changes nothing: open till a time when the schedule is open, closed for the night
 * that the schedule closes too.
 */
export function openStatus(h: Hours | null, o: Override, oldPause: boolean, now: number): {
  open: boolean; text: string; manual: 'closed' | 'open_until' | 'pause' | null
} {
  if (oldPause) return { open: false, text: 'Закрыто: пауза из старой админки', manual: 'pause' }
  const manual = o && overrideActive(o, now) ? o.kind : null
  if (isOpen(h, o, now)) {
    const end = closesAt(h, o, now), usual = closesAt(h, null, now)   // usual: null while the schedule keeps it closed
    if (end === null) return { open: true, text: 'Открыто круглосуточно', manual: null }
    const longer = end !== usual && (usual !== null || end === Date.parse(o!.until!))   // else opened by hand, and it closes as on any day
    return { open: true, text: `${longer ? 'Работаем дольше: до' : 'Открыто до'} ${closeTime(end, now)}`, manual: end === usual ? null : manual }
  }
  if (manual === 'closed' && o!.until === null) return { open: false, text: 'Закрыто до отмены', manual }
  const t = closedText(h, now, 'ru', o), held = isOpen(h, null, now) || reopensAt(h, o, now) !== nextOpening(h, now) ? manual : null
  if (t === 'Мы закрыты') return { open: false, text: 'Закрыто: по графику все дни выходные', manual: held }
  return { open: false, text: `Закрыто${held ? ' вручную' : ''}. ${t.slice('Мы закрыты. '.length)}`, manual: held }
}

// ---- report ----

export type ReportItem = {
  product_id: string; title: string; qty: number; base_price?: number | null; discount_pct?: number | null; mods?: { id: string; name_ru: string; price: number }[] | null
}
/** An orders row with its items (select '*, order_items(*)'); the discount columns are absent on an old DB. */
export type ReportRow = { id?: string; total: number; price_mismatch?: boolean | null; status?: string; order_items: ReportItem[] }
/** A kiosk_events row of kind 'not_accepted'. detail: orderFlow.ts notAccepted(); total is what the guest saw on the screen. */
export type NotAccepted = { order_id: string | null; at?: string; detail?: unknown }
/** An order nobody took. no, items: null and undefined from a kiosk whose build did not say. */
export type Lost = { key: string; at: number; no: number | null; total: number; cups: number; items?: unknown }
/** A kiosk_events row of kind 'send_failed': an order the server did not take (null: an event about no order). */
export type SendFailed = { order_id: string | null }

export type Report = {
  count: number; sum: number; avg: number | null
  discount: number      // Σ (base − discounted base)·qty: what the guests saved
  discountCups: number  // cups sold with a discount
  mismatch: number      // orders whose server sum differed from the kiosk's (kept with the kiosk's total)
  notAccepted: number   // Shows that ended without «Бариста: удерживайте», less those accepted later
  notAcceptedSum: number  // what they were worth; the event comes from a device in a public place, so at most a million each
  notSaved: number      // orders the server refused (send_failed), less those it stored since
  cancelled: number     // orders cancelled since (cancel_order, staff_cancel_order): in none of the numbers above
}

/**
 * The orders nobody took, the newest first. One whose order is among the day's orders was taken later, from the barista's window. A Show
 * logged twice (the page was loaded again under it) is one order. The event comes from a device in a public place: at most a million each.
 */
export function lostOrders(all: { id?: string }[], notAccepted: NotAccepted[]): Lost[] {
  const ids = new Set(all.map((r) => r.id)), by = new Map<string, Lost>()
  notAccepted.forEach((e, i) => {
    if (e.order_id !== null && ids.has(e.order_id)) return
    const key = e.order_id ?? `event ${i}`, d = isObj(e.detail) ? e.detail : {}, n = (v: unknown, max: number) => (typeof v === 'number' ? Math.min(Math.max(v, 0), max) : 0)
    const o: Lost = { key, at: e.at ? Date.parse(e.at) : 0, no: typeof d.no === 'number' ? d.no : null, total: n(d.total, 1_000_000), cups: n(d.cups, 1000), items: d.items }
    const had = by.get(key)
    if (!had || o.at > had.at || (o.at === had.at && o.total > had.total)) by.set(key, o)
  })
  return [...by.values()].sort((a, b) => b.at - a.at)
}

/** What was sold of every drink, the most cups first; then those of the menu nobody bought, in its own order. sum: with the add-ons, discount in. */
export function everyDrink(all: { status?: string; order_items: (ReportItem & { unit_price?: number })[] }[], menu: { id: string; name: { ru: string } }[]) {
  const by = new Map<string, { id: string; title: string; qty: number; sum: number }>()
  for (const it of all.flatMap((r) => (r.status === 'cancelled' ? [] : r.order_items))) {
    const d = by.get(it.product_id) ?? { id: it.product_id, title: menu.find((p) => p.id === it.product_id)?.name.ru ?? it.title, qty: 0, sum: 0 }
    d.qty += it.qty
    d.sum += it.qty * (it.unit_price ?? 0)
    by.set(it.product_id, d)
  }
  return [...[...by.values()].sort(most), ...menu.filter((p) => !by.has(p.id)).map((p) => ({ id: p.id, title: p.name.ru, qty: 0, sum: 0 }))]
}
const most = (a: { qty: number; title: string }, b: { qty: number; title: string }) => b.qty - a.qty || a.title.localeCompare(b.title, 'ru')

/** The add-ons by how many cups they went into. sum: what they brought. */
export function everyMod(all: { status?: string; order_items: ReportItem[] }[], menu: { id: string; name: { ru: string } }[]) {
  const by = new Map<string, { id: string; title: string; qty: number; sum: number }>()
  for (const it of all.flatMap((r) => (r.status === 'cancelled' ? [] : r.order_items))) for (const m of it.mods ?? []) {
    const d = by.get(m.id) ?? { id: m.id, title: menu.find((x) => x.id === m.id)?.name.ru ?? m.name_ru, qty: 0, sum: 0 }
    d.qty += it.qty
    d.sum += it.qty * m.price
    by.set(m.id, d)
  }
  return [...by.values()].sort(most)
}

/**
 * Accepted orders that were not cancelled, their sum, the average check (null with no orders), the discounts given, the price
 * mismatches, the Shows nobody accepted (lostOrders) and the orders the server did not store. A refused order counts once per id,
 * unless it is among the day's orders or `stored` (the ids of those refused that day which the server has stored since, on any day):
 * public.day_summary counts the same. A cancelled order was still accepted and stored: it counts for those two, in no sum.
 */
export function report(all: ReportRow[], notAccepted: NotAccepted[] = [], failed: SendFailed[] = [], stored: string[] = []): Report {
  const rows = all.filter((r) => r.status !== 'cancelled')
  const sum = rows.reduce((s, r) => s + r.total, 0)
  let discount = 0, discountCups = 0
  for (const it of rows.flatMap((r) => r.order_items)) {
    const pct = it.discount_pct ?? 0
    if (pct > 0 && typeof it.base_price === 'number') {
      discount += (it.base_price - discounted(it.base_price, pct)) * it.qty
      discountCups += it.qty
    }
  }
  const missed = lostOrders(all, notAccepted), saved = new Set<string | undefined>([...all.map((r) => r.id), ...stored])
  const notSaved = new Set(failed.flatMap((e) => (e.order_id !== null && !saved.has(e.order_id) ? [e.order_id] : [])))
  return {
    count: rows.length, sum, avg: rows.length ? Math.round(sum / rows.length) : null,
    discount, discountCups, mismatch: rows.filter((r) => r.price_mismatch === true).length,
    notAccepted: missed.length, notAcceptedSum: missed.reduce((n, o) => n + o.total, 0), notSaved: notSaved.size, cancelled: all.length - rows.length,
  }
}

/** The refused orders' ids a report has to ask the server about: those not among the day's orders. */
export function refusedToCheck(rows: ReportRow[], failed: SendFailed[]): string[] {
  const ids = new Set(rows.map((r) => r.id))
  return [...new Set(failed.flatMap((e) => (e.order_id !== null && !ids.has(e.order_id) ? [e.order_id] : [])))]
}

/** The kiosk_events interval of a business day, or of the days up to LAST: [day 00:00Z, last+1 00:00Z) is exactly 05:00–05:00 in Almaty. */
export function dayRange(day: string, last = day): [string, string] {
  const at = (d: string, plus: number) => new Date(Date.parse(`${d}T00:00:00Z`) + plus).toISOString()
  return [at(day, 0), at(last, 86_400_000)]
}

// ---- journal (admin_events) ----

/** The discount's window and the opening hours never meet in the week ahead: no guest will see it. A rule switched off is asked as if on. */
export function neverOpenIn(rule: Rule, hours: Hours | null, now: number): boolean {
  const on = { ...rule, on: true }
  for (let t = now; t < now + 7 * 864e5; t += 15 * 60_000) if (isActive(on, t) && isOpen(hours, null, t)) return false
  return true
}

export type AdminEvent = { id: number; at: string; kind: string; ref: string | null; before: unknown; after: unknown }
export type Call = {
  fn: 'set_price' | 'set_available' | 'set_paused' | 'set_discount' | 'set_shop_discount' | 'save_product' | 'set_archived' | 'move_product' | 'save_modifier'
    | 'set_group_max' | 'set_hours' | 'set_override' | 'set_splash' | 'set_theme' | 'set_staff_pin' | 'set_telegram_chat' | 'set_healthcheck_url'
  args: Record<string, unknown>
}
/**
 * What the journal entry's thing is now: a price, a boolean (available / paused), a discount rule (null = none), a
 * drink or an add-on as productJson / modJson, a group's limit, the hours, the override, the splash setting or a theme's rule. undefined: gone.
 */
export type Current = unknown

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const ref = (e: AdminEvent) => {
  const i = (e.ref ?? '').indexOf(':')
  return i < 0 ? { kind: '', id: '' } : { kind: (e.ref ?? '').slice(0, i), id: (e.ref ?? '').slice(i + 1) }
}

const SHOP = 'shop' // the ref of «Скидка на все напитки» among the discounts, the rest are product:<id>
const isRule = (v: unknown): v is Rule => !!v && typeof v === 'object' && typeof (v as Rule).pct === 'number'
const sameRule = (a: unknown, b: unknown) => {
  const k = (r: unknown) => (isRule(r) ? JSON.stringify([!!r.on, r.pct, r.mode, [...r.days].sort(), r.from, r.to]) : 'null')
  return k(a) === k(b)
}
const same = (a: unknown, b: unknown) => (isRule(a) || isRule(b) ? sameRule(a, b) : (a ?? null) === (b ?? null))

/** A drink as public.product_json writes it into the journal; its save_product part is what «Вернуть» saves back. */
export function productJson(r: MenuRows['products'][number]) {
  return {
    id: r.id, category_id: r.category_id, name: r.name, description: r.description, badge: r.badge, ticket_name: r.ticket_name,
    photo: r.photo, archived: r.archived, available: r.available, sort: r.sort,
    sizes: r.product_sizes.filter((s) => !s.archived).sort((a, b) => a.sort - b.sort || a.id - b.id)
      .map((s) => ({ id: s.id, ml: s.ml, price: s.price })),
    groups: r.product_modifier_groups.map((g) => g.group_id).sort(),
  }
}
const PRODUCT_INPUT = ['id', 'category_id', 'name', 'description', 'badge', 'ticket_name', 'photo', 'sizes', 'groups'] as const
const MOD_INPUT = ['id', 'group_id', 'name', 'price'] as const
const pick = (o: Obj, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]))

const lText = (v: unknown) => (isObj(v) ? ['ru', 'kk', 'en'].map((k) => (typeof v[k] === 'string' ? v[k] : '')).join('\u0000') : '')
const sizesKey = (v: unknown) => JSON.stringify(Array.isArray(v) ? v.map((s: Obj) => [s?.id ?? null, s?.ml ?? null, s?.price ?? null]) : null)
const groupsKey = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : null)
/** What changed between two save_product / save_modifier shapes, as the journal names it, in form order. */
const FIELDS: [string, string, (v: unknown) => string][] = [
  ['category_id', 'категорию', String], ['name', 'название', lText], ['description', 'описание', lText], ['sizes', 'размеры и цены', sizesKey],
  ['badge', 'значок', (v) => String(v ?? '')], ['groups', 'добавки', groupsKey], ['ticket_name', 'название для бариста', (v) => String(v ?? '')],
  ['photo', 'фото', (v) => String(v ?? '')], ['group_id', 'группу', String], ['price', 'цену', String],
]
const changed = (a: Obj, b: Obj, keys: readonly string[]) =>
  FIELDS.filter(([k, , f]) => keys.includes(k) && f(a[k]) !== f(b[k])).map(([k, word]) => ({ k, word }))
const sameAs = (a: unknown, b: unknown, keys: readonly string[]) => isObj(a) && isObj(b) && !changed(a, b, keys).length

const dayKey = (d: unknown) => (isObj(d) ? (d.mode === 'open' ? `open ${d.from} ${d.to}` : String(d.mode)) : '?')
/** A schedule's closed dates; none when it has no list (a schedule from before them). */
const closedOf = (h: Obj): string[] => (Array.isArray(h.closed) ? h.closed.map(String) : [])
const sameHours = (a: unknown, b: unknown) =>
  isObj(a) && isObj(b) && Array.isArray(a.days) && Array.isArray(b.days) && a.days.map(dayKey).join() === b.days.map(dayKey).join()
  && closedOf(a).join() === closedOf(b).join()

/** An override as it acts at `now`: {kind, until} while in force, else null (none, run out, or a PIN cancel row). */
function liveOverride(v: unknown, now: number): Override {
  if (!isObj(v) || (v.kind !== 'closed' && v.kind !== 'open_until') || (v.until !== null && typeof v.until !== 'string')) return null
  const o: Override = { kind: v.kind, until: v.until }
  return overrideActive(o, now) ? o : null
}
const sameOverride = (a: Override, b: Override) =>
  (a === null) === (b === null) && (a === null || (a.kind === b!.kind && (a.until === null ? b!.until === null : b!.until !== null && Date.parse(a.until) === Date.parse(b!.until))))

/** A stop-list entry's new state: a boolean, or {available, via: 'pin'} from the kiosk's staff screen. */
const availOf = (v: unknown) => (typeof v === 'boolean' ? v : isObj(v) && typeof v.available === 'boolean' ? v.available : undefined)

/**
 * The current value of the thing an entry changed, from the admin's copy of the menu and its rows (drinks and add-ons
 * in the archive, the hours settings). paused: the old «Пауза» setting itself. undefined: it is gone.
 */
export function currentOf(e: AdminEvent, menu: Menu, paused: boolean, rows?: MenuRows): Current {
  const r = ref(e)
  if (e.kind === 'pause') return paused
  if (e.kind === 'price') {
    if (r.kind === 'modifier') return menu.mods.find((m) => m.id === r.id)?.price
    for (const p of menu.products) for (const s of p.sizes) if (String(s.id) === r.id) return s.price
    return undefined
  }
  if (e.kind === 'available') {
    const x = r.kind === 'modifier' ? menu.mods.find((m) => m.id === r.id) : menu.products.find((p) => p.id === r.id)
    return x ? !x.off : undefined
  }
  if (e.kind === 'discount') {
    if (e.ref === SHOP) {
      const s = rows?.settings.find((x) => x.key === 'shop_discount')
      return s && (s.value ?? null)
    }
    const p = menu.products.find((x) => x.id === r.id)
    return p ? (p.disc ?? null) : undefined
  }
  if (e.kind === 'product') {
    const p = rows?.products.find((x) => x.id === r.id)
    return p && productJson(p)
  }
  if (e.kind === 'modifier') {
    const m = rows?.modifiers.find((x) => x.id === r.id)
    return m && { ...modInput(m), archived: m.archived }
  }
  if (e.kind === 'group') return menu.groups[r.id as keyof Menu['groups']]?.max
  if (e.kind === 'hours') {
    const s = rows?.settings.find((x) => x.key === (e.ref === 'override' ? 'hours_override' : 'hours'))
    return s && (s.value ?? null)
  }
  if (e.kind === 'splash') {
    const s = rows?.settings.find((x) => x.key === 'splash')
    return s && splashOf(s.value)
  }
  if (e.kind === 'theme') {
    const s = rows?.settings.find((x) => x.key === 'themes')
    return s && ruleOf(isObj(s.value) ? s.value[r.id] : null)
  }
  return undefined
}

const sameSplash = (a: unknown, b: unknown) => JSON.stringify(splashOf(a)) === JSON.stringify(splashOf(b))
/** What changed on the splash between two settings: «добавили видео «Новый год», изменили напитки и порядок роликов». */
function splashText(b: Splash | null, a: Splash | null): string {
  if (!a) return 'вернули обычный показ'
  const name = (f: OwnFilm) => `${f.kind === 'photo' ? 'фото' : 'видео'} «${f.name}»`
  const [came, gone] = [[a, b], [b, a]].map(([x, y]) => (x?.own ?? []).filter((f) => !y?.own.some((g) => g.id === f.id)))
  const other = a.own.filter((f) => b?.own.some((g) => g.id === f.id && JSON.stringify(g) !== JSON.stringify(f)))
  const own = ([['добавили', came], ['изменили', other], ['убрали', gone]] as const).flatMap(([did, fs]) => (fs.length ? [`${did} ${fs.map(name).join(', ')}`] : []))
  if (!b) return ['настроили напитки и ролики', ...own].join(', ')
  const change = (was: string[], is: string[], word: string) =>
    [...was].sort().join() !== [...is].sort().join() ? [word] : was.join() !== is.join() ? [`порядок ${word === 'напитки' ? 'напитков' : 'роликов'}`] : []
  const shown = (s: Splash) => s.films.filter((id) => !s.off.includes(id) && ![...came, ...gone].some((f) => f.id === id))
  const what = [...change(b.drinks, a.drinks, 'напитки'), ...change(shown(b), shown(a), 'ролики')]
  return [
    ...own,
    ...(what.length ? [`изменили ${what.join(' и ')}`] : []),
    ...(a.every !== b.every ? [`напитков между роликами ${b.every} → ${a.every}`] : []),
  ].join(', ') || 'сохранили без изменений'
}

/**
 * «Вернуть» for one entry: the RPC that puts back the value from before it.
 * - price, group → before; available → the opposite of after (it logs no before); the old pause → off, never on;
 *   discount → before, or none;
 * - a drink or an add-on: an edit → save_product / save_modifier with before; a new one (before null) → the archive;
 *   archive / back → the opposite; the order (↑ / ↓) has none: swapping back could swap with another drink by now;
 * - hours → before; an override → the one before if it is still in force, else none; the splash, a theme → before;
 * - pin, telegram, healthcheck: none (the PIN and the ping URL are never logged; a chat id is typed again); order:
 *   none, «Отчёт» puts a cancelled order back.
 * needsConfirm: the value was changed again after this entry, so going back also undoes that. null: nothing to put
 * back (unknown kind or thing, no before, or the value already is the one it would set). now: overrides end by the clock.
 */
export function revertPlan(e: AdminEvent, current: Current, now: number = serverNow()): (Call & { needsConfirm: boolean }) | null {
  if (current === undefined) return null
  const r = ref(e)
  let call: Call, isTarget: (v: unknown) => boolean, isAfter: (v: unknown) => boolean
  if (e.kind === 'price' || e.kind === 'group') {
    if (typeof e.before !== 'number') return null
    if (e.kind === 'price' && r.kind !== 'size' && r.kind !== 'modifier') return null
    call = e.kind === 'price'
      ? { fn: 'set_price', args: { p_kind: r.kind, p_id: r.id, p_price: e.before } }
      : { fn: 'set_group_max', args: { p_group: r.id, p_max: e.before } }
    isTarget = (v) => v === e.before
    isAfter = (v) => v === e.after
  } else if (e.kind === 'available') {
    const a = availOf(e.after)
    if (a === undefined || (r.kind !== 'product' && r.kind !== 'modifier')) return null
    call = { fn: 'set_available', args: { p_kind: r.kind, p_id: r.id, p_available: !a } }
    isTarget = (v) => v === !a
    isAfter = (v) => v === a
  } else if (e.kind === 'pause') {
    // only ever lifts the old «Пауза»: it has no end, and «Закрыть сейчас» took its place
    if (e.after !== true) return null
    call = { fn: 'set_paused', args: { p_paused: !e.after } }
    isTarget = (v) => v === !e.after
    isAfter = (v) => v === e.after
  } else if (e.kind === 'discount') {
    if ((e.ref !== SHOP && r.kind !== 'product') || (e.before != null && !isRule(e.before))) return null
    const before = isRule(e.before) ? e.before : null
    call = e.ref === SHOP ? { fn: 'set_shop_discount', args: { p_rule: before } } : { fn: 'set_discount', args: { p_product_ids: [r.id], p_rule: before } }
    isTarget = (v) => same(v, before)
    isAfter = (v) => same(v, e.after)
  } else if (e.kind === 'product' || e.kind === 'modifier') {
    if (r.kind !== e.kind || !isObj(current)) return null
    const keys = e.kind === 'product' ? PRODUCT_INPUT : MOD_INPUT
    const archive = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: e.kind, p_id: r.id, p_archived: a } })
    if (typeof e.after === 'boolean') {
      call = archive(!e.after)
      isTarget = (v) => isObj(v) && v.archived === !e.after
      isAfter = (v) => isObj(v) && v.archived === e.after
    } else if (isObj(e.after) && 'name' in e.after && (e.before === null || isObj(e.before))) {
      const before = e.before, after = e.after
      if (before === null) {
        call = archive(true)
        isTarget = (v) => isObj(v) && v.archived === true
      } else {
        call = e.kind === 'product'
          ? { fn: 'save_product', args: { p: pick(before, PRODUCT_INPUT) } }
          : { fn: 'save_modifier', args: { m: pick(before, MOD_INPUT) } }
        isTarget = (v) => sameAs(v, before, keys)
      }
      isAfter = (v) => sameAs(v, after, keys)
    } else return null
  } else if (e.kind === 'hours' && e.ref === 'hours') {
    if (!validateHours(e.before).ok) return null
    // a schedule from before closed dates had none: say so, or set_hours keeps the ones stored now
    call = { fn: 'set_hours', args: { p_hours: { ...(e.before as Obj), closed: closedOf(e.before as Obj) } } }
    isTarget = (v) => sameHours(v, e.before)
    isAfter = (v) => sameHours(v, e.after)
  } else if (e.kind === 'hours' && e.ref === 'override') {
    const target = liveOverride(e.before, now)
    call = { fn: 'set_override', args: { p_override: target } }
    isTarget = (v) => sameOverride(liveOverride(v, now), target)
    isAfter = (v) => sameOverride(liveOverride(v, now), liveOverride(e.after, now))
  } else if (e.kind === 'splash') {
    call = { fn: 'set_splash', args: { p_splash: splashOf(e.before) } }
    isTarget = (v) => sameSplash(v, e.before)
    isAfter = (v) => sameSplash(v, e.after)
  } else if (e.kind === 'theme') {
    const key = (v: unknown) => JSON.stringify(ruleOf(v)), before = ruleOf(e.before)
    call = { fn: 'set_theme', args: { p_theme: r.id, p_rule: before } }
    isTarget = (v) => key(v) === key(before)
    isAfter = (v) => key(v) === key(e.after)
  } else return null
  if (isTarget(current)) return null
  return { ...call, needsConfirm: !isAfter(current) }
}

const ruleText = (v: unknown) => (isRule(v) ? `${describeRule(v)}${v.on ? '' : ' (выключена)'}` : 'без скидки')
const dayText = (d: unknown) => {
  if (!isObj(d)) return '—'
  if (d.mode === 'closed') return 'выходной'
  if (d.mode === '24h') return 'круглосуточно'
  return typeof d.from === 'number' && typeof d.to === 'number' ? `${fmtTime(d.from)}–${fmtEnd(d.to)}` : '—'
}
const ddmmyyyy = (ymd: string) => ymd.split('-').reverse().join('.')
/** «выходные дни: добавили 31.12.2026; убрали 01.01.2027»; null when the closed dates did not change. Dates that only
 *  dropped off as past by the save at `at` are not «убрали». */
function closedDatesText(before: Obj, after: Obj, at: string): string | null {
  const b = closedOf(before), a = closedOf(after)
  const today = Number.isFinite(Date.parse(at)) ? bizDay(Date.parse(at)) : ''
  const added = a.filter((x) => !b.includes(x))
  const removed = b.filter((x) => !a.includes(x) && x >= today)
  const parts = [added.length ? `добавили ${added.map(ddmmyyyy).join(', ')}` : '', removed.length ? `убрали ${removed.map(ddmmyyyy).join(', ')}` : '']
    .filter(Boolean)
  return parts.length ? `выходные дни: ${parts.join('; ')}` : null
}
const nDays = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'день' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'дня' : 'дней'}`
/** «до 08:00 09.12». end: the until is a closing («Работать дольше»), so midnight is «24:00» of the day before;
 *  a «Закрыть сейчас» until is an opening and keeps «00:00». */
const untilText = (u: unknown, end: boolean) => {
  if (typeof u !== 'string' || !Number.isFinite(Date.parse(u))) return 'до отмены'
  const t = Date.parse(u)
  const a = almaty(end ? t - 1 : t)
  return `до ${end ? endHm(t) : a.hm} ${String(a.day).padStart(2, '0')}.${String(a.m).padStart(2, '0')}`
}

/**
 * The entry in Russian: «Латте 350 мл: 1 290 → 1 350 ₸», «Эспрессо: сегодня нет», «Пауза: вкл», «Раф: −15% · всегда →
 * без скидки», «Напиток «Латте»: изменили название, фото», «Режим работы: Вс 10:00–20:00 → выходной». A barista's
 * entry from the kiosk's staff screen ends with «· через PIN». rows: names of archived drinks and add-ons.
 */
export function eventText(e: AdminEvent, menu: Menu, rows?: MenuRows): string {
  const r = ref(e)
  const before = isObj(e.before) ? e.before : null, after = isObj(e.after) ? e.after : null
  const named = (o: Obj | null) => (isObj(o?.name) && typeof o.name.ru === 'string' ? o.name.ru : undefined)
  const product = (id: string) => rows?.products.find((p) => p.id === id)?.name.ru ?? menu.products.find((p) => p.id === id)?.name.ru
  const mod = (id: string) => rows?.modifiers.find((m) => m.id === id)?.name.ru ?? menu.mods.find((m) => m.id === id)?.name.ru
  const what = () => {
    if (r.kind === 'modifier') return `${mod(r.id) ?? r.id} (добавка)`
    if (r.kind === 'product') return product(r.id) ?? r.id
    for (const p of menu.products) {
      const s = p.sizes.find((x) => String(x.id) === r.id)
      if (s) return s.ml ? `${p.name.ru} ${s.ml} мл` : p.name.ru
    }
    return `размер ${r.id}`
  }
  const via = isObj(e.after) && e.after.via === 'pin' ? ' · через PIN' : ''
  // what a drink or an add-on entry did: added, an edit (which fields), archive / back, the order
  const editText = (keys: readonly string[]) => {
    if (typeof e.after === 'boolean') return e.after ? 'в архив' : 'вернули из архива'
    if (after && !('name' in after) && typeof after.sort === 'number') return before && typeof before.sort === 'number' && after.sort > before.sort ? 'ниже' : 'выше'
    if (!before) return 'добавили'
    const ch = changed(before, after ?? {}, keys)
    if (!ch.length) return 'сохранили без изменений'
    const words = ch.filter((c) => c.k !== 'price').map((c) => c.word)
    const price = ch.some((c) => c.k === 'price') ? `цена ${tenge(Number(before.price))} → ${tenge(Number(after!.price))}` : ''
    return [words.length ? `изменили ${words.join(', ')}` : '', price].filter(Boolean).join(', ')
  }
  switch (e.kind) {
    case 'price': return `${what()}: ${typeof e.before === 'number' ? tenge(e.before) : '—'} → ${typeof e.after === 'number' ? tenge(e.after) : '—'}`
    case 'available': return `${what()}: ${availOf(e.after) ? 'в наличии' : 'сегодня нет'}${via}`
    case 'pause': return `Пауза: ${e.after ? 'вкл' : 'выкл'}`
    case 'discount': return `${e.ref === SHOP ? 'Скидка на все напитки' : what()}: ${ruleText(e.before)} → ${ruleText(e.after)}`
    case 'product': return `Напиток «${product(r.id) ?? named(after) ?? named(before) ?? r.id}»: ${editText(PRODUCT_INPUT)}`
    case 'modifier': return `Добавка «${mod(r.id) ?? named(after) ?? named(before) ?? r.id}»: ${editText(MOD_INPUT)}`
    case 'group': return `Группа «${menu.groups[r.id as keyof Menu['groups']]?.name.ru ?? r.id}»: можно выбрать ${String(e.before ?? '—')} → ${String(e.after ?? '—')}`
    case 'hours': {
      if (e.ref === 'override') {
        const o = after && (after.kind === 'closed' || after.kind === 'open_until') ? after : null
        const t = !o ? 'отменили ручное переключение' : o.kind === 'closed' ? `закрыли ${untilText(o.until, false)}` : `работать дольше ${untilText(o.until, true)}`
        return `Режим работы: ${t}${via}`
      }
      const b = before && Array.isArray(before.days) ? before.days : null
      const a = after && Array.isArray(after.days) ? after.days : []
      if (!b || b.length !== a.length) return 'Режим работы: график изменён'
      const days = a.map((_, i) => i).filter((i) => dayKey(b[i]) !== dayKey(a[i]))
      const closed = closedDatesText(before!, after ?? {}, e.at)
      if (!days.length) return `Режим работы: ${closed ?? 'сохранили без изменений'}`
      const text = days.length > 2 ? `график изменён (${nDays(days.length)})`
        : days.map((i) => `${DAYS[i]} ${dayText(b[i])} → ${dayText(a[i])}`).join('; ')
      return `Режим работы: ${text}${closed ? `; ${closed}` : ''}`
    }
    case 'splash': return `Заставка: ${splashText(splashOf(e.before), splashOf(e.after))}`
    case 'theme': {
      const t = THEMES.find((x) => x.id === r.id), a = ruleOf(e.after) ?? t?.rule, b = ruleOf(e.before) ?? t?.rule
      return `Тема «${t?.name ?? r.id}»: ${a ? ruleSays(a, b) : 'вернули как было'}`
    }
    case 'pin': return 'PIN бариста: задали новый'
    case 'telegram': return typeof e.after === 'string' ? `Telegram: chat id ${e.after}` : 'Telegram: chat id убрали'
    case 'order': {
      const no = typeof after?.no === 'number' ? `Заказ № ${after.no}` : 'Заказ'
      if (after?.cancelled !== true) return `${no}: вернули${via}`
      const why = typeof after.reason === 'string' && Object.hasOwn(CANCEL_REASONS, after.reason)
        ? ` (${CANCEL_REASONS[after.reason as keyof typeof CANCEL_REASONS].short})` : ''
      return `${no}: отменили${why}${via}`
    }
    case 'healthcheck': return `Сторож: адрес ${e.after !== true ? 'убрали' : e.before === true ? 'заменили' : 'задали'}`
    default: return `${e.kind}: ${e.ref ?? ''}`
  }
}

// ---- the outside watchdog ----

/** A healthchecks.io ping URL as set_healthcheck_url (20261209000400_pilot.sql) takes it: https://hc-ping.com/ then a
 *  check's uuid or a ping key and a slug, at most 200 characters, nothing else. */
export const healthcheckUrlOk = (url: string) =>
  url.length <= 200 && /^https:\/\/hc-ping\.com\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)?$/.test(url)

// ---- errors ----

/** A server or network error in plain Russian: never the raw Postgres text. */
export function errText(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return 'Ошибка на сервере. Попробуйте ещё раз'
  if (err.code === '42501') return 'Нет прав: войдите как администратор'
  if (err.code === '22023') return 'Сервер не принял значение'
  if (err.code === 'upload') return 'файл не загрузился. Проверьте интернет и попробуйте ещё раз'
  if (!err.code || /fetch|network|timeout|failed to/i.test(err.message ?? '')) return 'Нет связи с сервером'
  return 'Ошибка на сервере. Попробуйте ещё раз'
}

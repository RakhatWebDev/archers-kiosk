// Menu rows from Supabase (or their localStorage cache) → the kiosk menu. Pure: sync.ts and Admin.tsx do the fetching.
// A cache or a database from before the menu editor has no archived, photo or ticket_name, and no hours settings:
// read as «not archived», «bundled photo», «the default barista name» and «always open».
import { serverNow, type Art, type CatId, type GroupId, type L, type Menu, type Product } from './data'
import { ruleFromRow, validateRule, type DiscountRow, type Rule } from './discount'
import { overrideActive, validateHours, type Hours, type Override } from './hours'
import { splashOf, type Splash } from './splash'
import { themesOf, type ThemeId, type ThemeRule } from './themes'

export const MENU_KEY = 'ak.menu.v1'

export type MenuRows = {
  categories: { id: string; sort: number; name: L }[]
  // photo: null = the bundled photos/<id>.webp; else a bundled photo's name or a menu-photos Storage URL
  products: { id: string; category_id: string; name: L; description: L; badge: string | null; art: Art; sort: number; available: boolean
              archived: boolean; photo: string | null; ticket_name: string
              product_sizes: { id: number; ml: number | null; price: number; sort: number; archived: boolean }[]
              product_modifier_groups: { group_id: string }[] }[]
  groups: { id: string; name: L; max_select: number; sort: number }[]
  modifiers: { id: string; group_id: string; name: L; price: number; available: boolean; archived: boolean; sort: number }[]
  settings: { key: string; value: unknown }[]
  // null: the DB has no product_discounts yet (the migration is not applied); absent: a cache from before discounts
  discounts?: DiscountRow[] | null
}

/** The product_discounts select: a missing table (old DB) is null = «no discounts»; any other error throws, so the old menu stays. */
export function discountRows(r: { data: unknown; error: { code?: string; message: string } | null }): DiscountRow[] | null {
  if (r.error) {
    if (r.error.code === 'PGRST205' || r.error.code === '42P01') return null
    throw Object.assign(new Error(r.error.message), { code: r.error.code })
  }
  return (r.data ?? []) as DiscountRow[]
}

const bySort = <T extends { sort: number }>(a: T[]) => [...a].sort((x, y) => x.sort - y.sort)
const live = <T extends { archived?: boolean }>(a: T[]) => a.filter((x) => x.archived !== true)
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

/** Empty kk / en (only ru is required) show the ru text. */
export const fillL = (l: L): L => ({ ru: l.ru, kk: text(l.kk) ? l.kk : l.ru, en: text(l.en) ? l.en : l.ru })

/** The hours setting, or null (an old DB, or a schedule the kiosk cannot read = always open). */
function hoursOf(v: unknown): Hours | null {
  return validateHours(v).ok ? (v as Hours) : null
}

/** The shop_discount setting, or null: none, or a rule the kiosk cannot read (full prices, never a thrown menu). */
function shopOf(v: unknown): Rule | null {
  return validateRule(v).ok && typeof (v as Rule).on === 'boolean' ? (v as Rule) : null
}

/** The override setting, or null when it is not one (the schedule decides). */
function overrideOf(v: unknown): Override {
  const o = v as { kind?: unknown; until?: unknown } | null
  if (!o || typeof o !== 'object' || (o.kind !== 'closed' && o.kind !== 'open_until')) return null
  return typeof o.until === 'string' || o.until === null ? { kind: o.kind, until: o.until } : null
}

/**
 * canDiscount: the DB has the discounts table (the admin shows the discount editor only then). paused: the old
 * «Пауза» (kiosk_paused, still written by a cached old admin) or a «Закрыть сейчас» in force at `at`. That is a
 * snapshot of the read: whatever keeps a copy for later (the kiosk) asks oldPause, which has no end, and asks the
 * override and the schedule themselves (isOpen at that moment), so a «Закрыть сейчас» lifts itself on time offline too.
 * shop: «Скидка на все напитки», also on every drink of the menu; canShop: the DB has the setting, so the admin can save one.
 * canSplash: the DB has the splash setting, so the admin can save one. ownMax: how many films and photos of his own the
 * owner may put on it; 0: a DB that does not take them yet. themes: the holiday themes' switches and days; canThemes: the DB
 * has the setting, so the admin can save them.
 */
export function rowsToMenu(rows: MenuRows, at = serverNow()): {
  menu: Menu; paused: boolean; oldPause: boolean; canDiscount: boolean; hours: Hours | null; override: Override
  shop: Rule | null; canShop: boolean; splash: Splash | null; canSplash: boolean; ownMax: number
  themes: Record<ThemeId, ThemeRule>; canThemes: boolean
} {
  const { categories, products, groups, modifiers, settings } = rows
  const discounts = Array.isArray(rows.discounts) ? rows.discounts : []
  if (![categories, products, groups, modifiers, settings].every(Array.isArray)) throw new Error('menu: bad rows')
  const setting = (key: string) => settings.find((s) => s.key === key)
  const shop = shopOf(setting('shop_discount')?.value)
  const groupIds = bySort(groups).map((g) => g.id)
  const kept = bySort(live(products)).filter((p) => live(p.product_sizes).length).map((p): Product => {
    const d = discounts.find((x) => x?.product_id === p.id)
    const disc = d && ruleFromRow(d)
    const mods = groupIds.filter((g) => p.product_modifier_groups.some((x) => x.group_id === g)) as GroupId[]
    return {
      id: p.id,
      cat: p.category_id as CatId,
      name: fillL(p.name),
      desc: fillL(p.description),
      sizes: bySort(live(p.product_sizes)).map((s) => ({ id: s.id, ml: s.ml ?? undefined, price: s.price })),
      ...(text(p.photo) ? { photo: p.photo } : {}),
      ...(text(p.ticket_name) ? { ticket: p.ticket_name } : {}),
      ...(mods.length ? { mods } : {}),
      badge: p.badge === 'hit' || p.badge === 'season' ? p.badge : undefined,
      art: p.art,
      off: !p.available,
      // a rule the kiosk cannot read is dropped, never thrown: the drink is sold at its full price
      ...(disc && validateRule(disc).ok ? { disc } : {}),
      ...(shop ? { shop } : {}),
    }
  })
  const pause = setting('kiosk_paused')
  // The seed always has all three: an empty answer is a request without a kiosk session, never a real menu.
  if (!categories.length || !kept.length || !pause) throw new Error('menu: empty')
  const override = overrideOf(setting('hours_override')?.value)
  return {
    menu: {
      cats: bySort(categories).map((c) => ({ id: c.id as CatId, name: c.name })),
      groups: Object.fromEntries(bySort(groups).map((g) => [g.id, { name: g.name, max: g.max_select }])) as Menu['groups'],
      mods: bySort(live(modifiers)).filter((m) => groupIds.includes(m.group_id))
        .map((m) => ({ id: m.id, group: m.group_id as GroupId, name: fillL(m.name), price: m.price, off: !m.available })),
      products: kept,
    },
    paused: pause.value === true || (override?.kind === 'closed' && overrideActive(override, at)),
    oldPause: pause.value === true,
    canDiscount: rows.discounts != null,
    hours: hoursOf(setting('hours')?.value),
    override,
    shop,
    canShop: !!setting('shop_discount'),
    splash: splashOf(setting('splash')?.value),
    canSplash: !!setting('splash'),
    ownMax: Number(setting('splash_own')?.value ?? 0),
    themes: themesOf(setting('themes')?.value),
    canThemes: !!setting('themes'),
  }
}

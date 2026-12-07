// Menu rows from Supabase (or their localStorage cache) → the kiosk menu. Pure: sync.ts and Admin.tsx do the fetching.
import type { Art, CatId, GroupId, L, Menu, Product } from './data'
import { ruleFromRow, validateRule, type DiscountRow } from './discount'

export const MENU_KEY = 'ak.menu.v1'

export type MenuRows = {
  categories: { id: string; sort: number; name: L }[]
  products: { id: string; category_id: string; name: L; description: L; badge: string | null; art: Art; sort: number; available: boolean
              product_sizes: { id: number; ml: number | null; price: number; sort: number }[]
              product_modifier_groups: { group_id: string }[] }[]
  groups: { id: string; name: L; max_select: number; sort: number }[]
  modifiers: { id: string; group_id: string; name: L; price: number; available: boolean; sort: number }[]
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

/** canDiscount: the DB has the discounts table (the admin shows the discount editor only then). */
export function rowsToMenu(rows: MenuRows): { menu: Menu; paused: boolean; canDiscount: boolean } {
  const { categories, products, groups, modifiers, settings } = rows
  const discounts = Array.isArray(rows.discounts) ? rows.discounts : []
  if (![categories, products, groups, modifiers, settings].every(Array.isArray)) throw new Error('menu: bad rows')
  const groupIds = bySort(groups).map((g) => g.id)
  const kept = bySort(products).filter((p) => p.product_sizes.length).map((p): Product => {
    const d = discounts.find((x) => x?.product_id === p.id)
    const disc = d && ruleFromRow(d)
    const mods = groupIds.filter((g) => p.product_modifier_groups.some((x) => x.group_id === g)) as GroupId[]
    return {
      id: p.id,
      cat: p.category_id as CatId,
      name: p.name,
      desc: p.description,
      sizes: bySort(p.product_sizes).map((s) => ({ id: s.id, ml: s.ml ?? undefined, price: s.price })),
      ...(mods.length ? { mods } : {}),
      badge: p.badge === 'hit' || p.badge === 'season' ? p.badge : undefined,
      art: p.art,
      off: !p.available,
      // a rule the kiosk cannot read is dropped, never thrown: the drink is sold at its full price
      ...(disc && validateRule(disc).ok ? { disc } : {}),
    }
  })
  const pause = settings.find((s) => s.key === 'kiosk_paused')
  // The seed always has all three: an empty answer is a request without a kiosk session, never a real menu.
  if (!categories.length || !kept.length || !pause) throw new Error('menu: empty')
  return {
    menu: {
      cats: bySort(categories).map((c) => ({ id: c.id as CatId, name: c.name })),
      groups: Object.fromEntries(bySort(groups).map((g) => [g.id, { name: g.name, max: g.max_select }])) as Menu['groups'],
      mods: bySort(modifiers).filter((m) => groupIds.includes(m.group_id))
        .map((m) => ({ id: m.id, group: m.group_id as GroupId, name: m.name, price: m.price, off: !m.available })),
      products: kept,
    },
    paused: pause.value === true,
    canDiscount: rows.discounts != null,
  }
}

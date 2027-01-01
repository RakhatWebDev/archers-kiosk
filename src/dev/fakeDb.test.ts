// The fake DB answers like the SQL of 20261209000000_menu_editor.sql, 20261209000100_hours_ops.sql,
// 20261209000300_quality.sql, 20261209000400_pilot.sql, 20261225130000_splash.sql, 20261226000000_splash_own.sql and
// 20261226000100_waiting.sql: the dev routes and later tests trust it, so its answers are pinned here.
import { beforeEach, expect, it, vi } from 'vitest'
import { addDays } from '../admin/period'
import { bizDay, dayRange, refusedToCheck, report, type NotAccepted, type ReportRow, type SendFailed } from '../adminMath'
import { rowsToMenu, type MenuRows } from '../menuRows'
import { fetchMenuRows } from '../sync'
import { discounted } from '../discount'
import { THEMES } from '../themes'
import { createFakeDb, DEV_PIN, type FakeDb } from './fakeDb'

vi.mock('../lib/supabase', () => ({ supabase: {} }))

const T0 = Date.parse('2026-12-08T12:00:00+05:00')   // a Tuesday
let now = T0
let db: FakeDb
beforeEach(() => {
  now = T0
  db = createFakeDb({ delay: 0, now: T0, clock: () => now })
})

type Answer = { data: unknown; error: { code: string; message: string } | null }
const call = (fn: string, args: Record<string, unknown> = {}) => db.rpc(fn, args) as unknown as Promise<Answer>
const ok = async (fn: string, args: Record<string, unknown> = {}) => {
  const r = await call(fn, args)
  expect(r.error).toBeNull()
  return r.data
}
const refused = async (fn: string, args: Record<string, unknown>, message: string) =>
  expect((await call(fn, args)).error).toMatchObject({ code: '22023', message })
const journal = async () => (await db.from('admin_events').select('*').order('id', { ascending: false })).data as
  { kind: string; ref: string; before: unknown; after: unknown }[]
const L = (ru: string) => ({ ru, kk: '', en: '' })
const drink = (o: Record<string, unknown> = {}) => ({
  category_id: 'tea', name: L('Тестовый'), description: L('Описание'), badge: null,
  sizes: [{ ml: 350, price: 900 }, { ml: 450, price: 1100 }], groups: ['syrup'], ...o,
})
const product = (id: string) => db.rows().products.find((p) => p.id === id)!

it('fetchMenuRows reads the fake: new columns, the kiosk\'s settings, the hours', async () => {
  const rows = await fetchMenuRows(db)
  expect(rows.settings.map((s) => s.key).sort()).toEqual(['hours', 'hours_override', 'kiosk_paused', 'shop_discount', 'splash', 'splash_own', 'themes'])
  expect(rows.products[0]).toMatchObject({ archived: false, photo: null, ticket_name: 'Эспрессо' })
  expect(rowsToMenu(rows, T0).hours?.days[6].mode).toBe('closed')
})

it('fetchMenuRows on a database before the menu editor: the old columns', async () => {
  const fake = createFakeDb({ delay: 0 })
  const selects: string[] = []
  const old = {
    from: (t: string) => ({
      select: (cols: string) => {
        selects.push(`${t}: ${cols}`)
        if (!/archived|photo|ticket_name/.test(cols)) return fake.from(t).select(cols)
        const missing = Promise.resolve({ data: null, error: { code: '42703', message: `column ${t}.archived does not exist` } })
        return Object.assign(missing, { in: () => missing })
      },
    }),
  }
  const rows = await fetchMenuRows(old as unknown as FakeDb)
  expect(rowsToMenu(rows, T0).menu.products.length).toBeGreaterThan(0)
  expect(selects.filter((s) => s.startsWith('products:'))).toHaveLength(2)
  // any other error still throws
  const broken = { from: () => ({ select: () => Object.assign(Promise.resolve({ data: null, error: { code: '42501', message: 'denied' } }), { in: () => Promise.resolve({ data: null, error: { code: '42501', message: 'denied' } }) }) }) }
  await expect(fetchMenuRows(broken as unknown as FakeDb)).rejects.toThrow('denied')
})

it('save_product: a new drink, its defaults and its journal row', async () => {
  const id = await ok('save_product', { p: drink() }) as string
  expect(id).toMatch(/^p-[0-9a-f]{8}$/)
  const p = product(id)
  const teas = db.rows().products.filter((x) => x.category_id === 'tea' && x.id !== id)
  expect(p).toMatchObject({ ticket_name: 'Чай Тестовый', photo: null, archived: false, available: true, badge: null,
    sort: Math.max(...teas.map((x) => x.sort)) + 1, art: [...teas].sort((a, b) => a.sort - b.sort)[0].art,
    name: { ru: 'Тестовый', kk: '', en: '' } })
  expect(p.product_sizes.map((s) => [s.ml, s.price, s.sort, s.archived])).toEqual([[350, 900, 0, false], [450, 1100, 1, false]])
  expect(p.product_modifier_groups).toEqual([{ group_id: 'syrup' }])
  const [row] = await journal()
  expect(row).toMatchObject({ kind: 'product', ref: `product:${id}`, before: null })
  expect(row.after).toMatchObject({ id, ticket_name: 'Чай Тестовый', groups: ['syrup'], sizes: [{ ml: 350, price: 900 }, { ml: 450, price: 1100 }] })
  // the kiosk menu shows it with the ru text in kk and en
  expect(rowsToMenu(db.rows(), T0).menu.products.find((x) => x.id === id)?.name.kk).toBe('Тестовый')
})

it('save_product: sizes keep their ids, an omitted one is archived and comes back by id', async () => {
  const id = await ok('save_product', { p: drink({ photo: 'latte' }) }) as string
  const [a, b] = product(id).product_sizes
  await ok('save_product', { p: drink({ id, name: L('  Другой  '), sizes: [{ id: b.id, ml: 500, price: 1200 }, { ml: null, price: 700 }] }) })
  const sizes = product(id).product_sizes
  expect(sizes.find((s) => s.id === b.id)).toMatchObject({ ml: 500, price: 1200, sort: 0, archived: false })
  expect(sizes.find((s) => s.id === a.id)).toMatchObject({ archived: true, sort: 100 })
  expect(sizes.filter((s) => !s.archived).map((s) => s.sort)).toEqual([0, 1])
  expect(product(id)).toMatchObject({ photo: 'latte', name: { ru: 'Другой' }, ticket_name: 'Чай Другой' })   // photo left out = kept
  const [row] = await journal()
  expect(row.before).toMatchObject({ sizes: [{ id: a.id }, { id: b.id }] })
  await ok('save_product', { p: drink({ id, photo: null, sizes: [{ id: a.id, ml: 350, price: 900 }] }) })
  expect(product(id).product_sizes.find((s) => s.id === a.id)).toMatchObject({ archived: false, sort: 0 })
  expect(product(id).photo).toBeNull()
})

it('save_product refuses like the SQL and changes nothing', async () => {
  const before = JSON.stringify(db.rows())
  await refused('save_product', { p: drink({ name: L('  ') }) }, 'invalid_input: name')
  await refused('save_product', { p: drink({ name: L('x'.repeat(41)) }) }, 'invalid_input: name')
  await refused('save_product', { p: drink({ description: { ru: 'd', kk: 5 } }) }, 'invalid_input: description')
  await refused('save_product', { p: drink({ sizes: [] }) }, 'invalid_input: sizes')
  await refused('save_product', { p: drink({ sizes: Array(4).fill({ ml: 1, price: 1 }) }) }, 'invalid_input: sizes')
  await refused('save_product', { p: drink({ sizes: [{ ml: 2001, price: 1 }] }) }, 'invalid_input: sizes')
  await refused('save_product', { p: drink({ sizes: [{ ml: 300, price: 0 }] }) }, 'invalid_input: price')
  await refused('save_product', { p: drink({ sizes: [{ ml: 300, price: 100001 }] }) }, 'invalid_input: price')
  await refused('save_product', { p: drink({ sizes: [{ id: 1, ml: 300, price: 10 }] }) }, 'invalid_input: sizes')   // a new drink owns no size
  await refused('save_product', { p: drink({ category_id: 'pastry' }) }, 'invalid_input: category')
  await refused('save_product', { p: drink({ badge: 'new' }) }, 'invalid_input: badge')
  await refused('save_product', { p: drink({ ticket_name: 'x'.repeat(61) }) }, 'invalid_input: ticket_name')
  await refused('save_product', { p: drink({ photo: 'https://evil.example/x.webp' }) }, 'invalid_input: photo')
  await refused('save_product', { p: drink({ groups: ['coffee'] }) }, 'invalid_input: groups')
  await refused('save_product', { p: drink({ id: 'nope' }) }, 'invalid_input: id')
  await refused('save_product', { p: drink({ id: 'latte', sizes: [{ id: product('raf').product_sizes[0].id, ml: 1, price: 1 }] }) }, 'invalid_input: sizes')
  await refused('save_product', { p: 'x' }, 'invalid_input: product')
  expect(JSON.stringify(db.rows())).toBe(before)
  expect(await journal()).toHaveLength(4)   // only the seeded rows
})

it('set_archived and move_product', async () => {
  await ok('set_archived', { p_kind: 'product', p_id: 'latte', p_archived: true })
  expect(rowsToMenu(db.rows(), T0).menu.products.some((p) => p.id === 'latte')).toBe(false)
  expect((await journal())[0]).toMatchObject({ kind: 'product', ref: 'product:latte', before: false, after: true })
  await ok('set_archived', { p_kind: 'modifier', p_id: 'm-oat', p_archived: true })
  expect(rowsToMenu(db.rows(), T0).menu.mods.some((m) => m.id === 'm-oat')).toBe(false)
  await refused('set_archived', { p_kind: 'size', p_id: 'latte', p_archived: true }, 'invalid_input: kind')
  await refused('set_archived', { p_kind: 'product', p_id: 'nope', p_archived: true }, 'invalid_input: id')
  await refused('set_archived', { p_kind: 'product', p_id: 'latte', p_archived: null }, 'invalid_input: archived')

  const coffee = () => db.rows().products.filter((p) => p.category_id === 'coffee').sort((a, b) => a.sort - b.sort).map((p) => p.id)
  const first = coffee()
  // latte (archived) is skipped: the drink after it swaps with the one before it
  const i = first.indexOf('latte')
  await ok('move_product', { p_id: first[i + 1], p_dir: -1 })
  expect((await journal())[0]).toMatchObject({ kind: 'product', ref: `product:${first[i + 1]}`, after: { swapped: first[i - 1] } })
  const moved = coffee()
  expect(moved.indexOf(first[i + 1])).toBe(i - 1)
  const rows = (await journal()).length
  await ok('move_product', { p_id: moved[0], p_dir: -1 })   // nothing above: no-op, no journal row
  expect(coffee()).toEqual(moved)
  expect(await journal()).toHaveLength(rows)
  await refused('move_product', { p_id: 'latte', p_dir: 2 }, 'invalid_input: dir')
})

it('save_modifier and set_group_max', async () => {
  const id = await ok('save_modifier', { m: { group_id: 'syrup', name: L('Лаванда'), price: 200 } }) as string
  expect(id).toMatch(/^m-[0-9a-f]{8}$/)
  const sorts = db.rows().modifiers.map((m) => m.sort)
  expect(db.rows().modifiers.find((m) => m.id === id)).toMatchObject({ sort: Math.max(...sorts), available: true, archived: false })
  expect((await journal())[0]).toMatchObject({ kind: 'modifier', before: null, after: { id, group_id: 'syrup', name: L('Лаванда'), price: 200 } })
  await ok('save_modifier', { m: { id, group_id: 'syrup', name: L('Лавандовый'), price: 250 } })
  expect((await journal())[0]).toMatchObject({ before: { price: 200 }, after: { price: 250 } })
  expect(rowsToMenu(db.rows(), T0).menu.mods.find((m) => m.id === id)?.name.en).toBe('Лавандовый')
  await refused('save_modifier', { m: { group_id: 'syrup', name: L('x'.repeat(31)), price: 1 } }, 'invalid_input: name')
  await refused('save_modifier', { m: { group_id: 'syrup', name: L('x'), price: 0 } }, 'invalid_input: price')
  await refused('save_modifier', { m: { group_id: 'sauce', name: L('x'), price: 1 } }, 'invalid_input: group')

  await ok('set_group_max', { p_group: 'syrup', p_max: 3 })
  expect(rowsToMenu(db.rows(), T0).menu.groups.syrup.max).toBe(3)
  expect((await journal())[0]).toMatchObject({ kind: 'group', ref: 'group:syrup', before: 2, after: 3 })
  await refused('set_group_max', { p_group: 'syrup', p_max: 6 }, 'invalid_input: max')
  await refused('set_group_max', { p_group: 'sauce', p_max: 1 }, 'invalid_input: group')
})

const line = (pid: string, mods: string[] = [], o: Record<string, unknown> = {}) =>
  ({ product_id: pid, size_id: product(pid)?.product_sizes[0].id ?? 1, qty: 1, modifier_ids: mods, priced_at: new Date(now).toISOString(), ...o })
const price = (pid: string) => product(pid).product_sizes[0].price
const place = (o: Record<string, unknown>): Record<string, unknown> =>
  ({ p_id: crypto.randomUUID(), p_name: 'Аня', p_here: true, p_comment: null, ...o })

it('place_order stores a stop-listed, archived or over-the-limit order with kiosk_no, noting it', async () => {
  await ok('set_available', { p_kind: 'product', p_id: 'latte', p_available: false })
  await ok('set_archived', { p_kind: 'product', p_id: 'espresso', p_archived: true })
  await ok('set_paused', { p_paused: true })
  const args = place({ p_lines: [line('latte', ['m-oat']), line('espresso')], p_expected_total: price('latte') + 690 + price('espresso'), p_kiosk_no: 12 })
  const r = await ok('place_order', args) as Record<string, unknown>
  expect(r).toMatchObject({ status: 'ok', id: args.p_id, total: args.p_expected_total, number: 4 })
  const orders = (await db.from('orders').select('*').eq('id', args.p_id)).data as Record<string, unknown>[]
  expect(orders[0]).toMatchObject({ kiosk_no: 12, price_mismatch: false, name: 'Аня' })
  expect((orders[0].order_items as Record<string, unknown>[])[0]).toMatchObject({ title: 'Латте', mods: [{ id: 'm-oat', name_ru: 'Овсяное', price: 690 }] })
  const ev = (await db.from('kiosk_events').select('*').eq('order_id', args.p_id)).data as Record<string, unknown>[]
  expect(ev).toEqual([expect.objectContaining({ kind: 'unavailable', detail: { product_ids: ['espresso', 'latte'], modifier_ids: [], kept: true } })])
  // the same id again: the same order, nothing new
  expect(await ok('place_order', args)).toMatchObject({ status: 'ok', number: 4 })
  expect((await db.from('orders').select('*')).data).toHaveLength(4)
  // an add-on over its group's limit is kept and noted
  await ok('set_group_max', { p_group: 'syrup', p_max: 1 })
  const two = place({ p_lines: [line('latte', ['s-caramel', 's-vanilla'])], p_expected_total: price('latte') + 300, p_kiosk_no: 0 })
  expect(await ok('place_order', two)).toMatchObject({ status: 'ok', number: 5 })
  const kept = (await db.from('kiosk_events').select('*').eq('order_id', two.p_id)).data as { detail: { modifier_ids: string[] } }[]
  expect(kept[0].detail.modifier_ids).toEqual(['s-caramel', 's-vanilla'])
  expect(((await db.from('orders').select('*').eq('id', two.p_id)).data as Record<string, unknown>[])[0].kiosk_no).toBeNull()
})

it('place_order: 22023 for unknown or repeated ids, price_changed for an old kiosk, mismatch kept for a new one', async () => {
  await refused('place_order', place({ p_lines: [line('nope')], p_expected_total: 1 }), 'invalid_input: product at lines[0]')
  await refused('place_order', place({ p_lines: [line('latte', ['m-oat', 'm-oat'])], p_expected_total: 1 }), 'invalid_input: modifier at lines[0]')
  await refused('place_order', place({ p_lines: [line('latte', [], { qty: 21 })], p_expected_total: 1 }), 'invalid_input: qty at lines[0]')
  await refused('place_order', place({ p_lines: [], p_expected_total: 0 }), 'invalid_input: lines')
  const old = { ...line('latte'), priced_at: undefined }
  delete old.priced_at
  expect(await ok('place_order', place({ p_lines: [old], p_expected_total: 1 }))).toEqual({ status: 'price_changed', total: price('latte'), lines: [{ index: 0, unit_price: price('latte') }] })
  const r = await ok('place_order', place({ p_lines: [line('latte')], p_expected_total: 1 }))
  expect(r).toMatchObject({ status: 'ok', total: 1, mismatch: true })
  // the discount of the priced_at moment: Раф −15% always in the sample discounts
  const raf = await ok('place_order', place({ p_lines: [line('raf')], p_expected_total: Math.floor(price('raf') * 0.85 / 10) * 10 }))
  expect(raf).not.toHaveProperty('mismatch')
})

it('place_order dates the order by p_accepted_at within [now − 48 h, now + 5 min], else by now', async () => {
  // accepted offline Wednesday 04:50, sent 06:00: Tuesday's order, the next number of Tuesday
  now = Date.parse('2026-12-09T06:00:00+05:00')
  const accepted = '2026-12-09T04:50:00+05:00'
  const late = place({ p_lines: [line('latte')], p_expected_total: price('latte'), p_accepted_at: accepted })
  expect(await ok('place_order', late)).toMatchObject({ status: 'ok', biz_day: '2026-12-08', number: 4 })
  const stored = ((await db.from('orders').select('*').eq('id', late.p_id)).data as Record<string, unknown>[])[0]
  expect([stored.accepted_at, stored.created_at]).toEqual([new Date(Date.parse(accepted)).toISOString(), new Date(now).toISOString()])
  const day = async (p_accepted_at: unknown) =>
    ((await ok('place_order', place({ p_lines: [line('latte')], p_expected_total: price('latte'), p_accepted_at }))) as { biz_day: string }).biz_day
  expect(await day(new Date(now - 48 * 3600_000).toISOString())).toBe('2026-12-07')
  expect(await day(new Date(now - 48 * 3600_000 - 1).toISOString())).toBe('2026-12-09')
  expect(await day(new Date(now + 300_000).toISOString())).toBe('2026-12-09')
  expect(await day('2001-01-01T00:00:00Z')).toBe('2026-12-09')
  expect(await day(null)).toBe('2026-12-09')
  // text Postgres cannot cast is refused before the call
  expect((await call('place_order', place({ p_lines: [line('latte')], p_expected_total: price('latte'), p_accepted_at: 'вчера' }))).error)
    .toMatchObject({ code: '22007' })
  // a retry with another time keeps the first answer
  expect(await ok('place_order', { ...late, p_accepted_at: new Date(now).toISOString() })).toMatchObject({ biz_day: '2026-12-08', number: 4 })
})

it('place_order on a database before migration E: PGRST202 for p_accepted_at, the old arguments still work', async () => {
  const old = createFakeDb({ delay: 0, oldDb: true, now: T0, clock: () => now })
  const args = place({ p_lines: [line('latte')], p_expected_total: price('latte') })
  expect((await old.rpc('place_order', { ...args, p_accepted_at: new Date(now).toISOString() })).error).toMatchObject({ code: 'PGRST202' })
  expect((await old.from('orders').select('*').eq('id', args.p_id)).data).toEqual([])
  expect((await old.rpc('place_order', args)).data).toMatchObject({ status: 'ok' })
})

it('closed dates (20261209000400_pilot.sql): stored, past ones dropped, kept for an old admin, hours_valid knows them', async () => {
  const days = Array.from({ length: 7 }, () => ({ mode: 'open', from: 480, to: 1320 }))
  // T0 is Tuesday 2026-12-08 12:00: business day 2026-12-08
  // the day before yesterday drops off; yesterday stays (ops_tick reads it for yesterday's summary)
  await ok('set_hours', { p_hours: { days, closed: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-31'] } })
  expect(rowsToMenu(db.rows(), T0).hours).toEqual({ days, closed: ['2026-12-07', '2026-12-08', '2026-12-31'] })
  expect((await journal())[0]).toMatchObject({ kind: 'hours', after: { days, closed: ['2026-12-07', '2026-12-08', '2026-12-31'] } })
  expect(rowsToMenu(db.rows(), T0).hours).not.toBeNull()
  // an old cached admin sends no key: the dates stay
  await ok('set_hours', { p_hours: { days } })
  expect(rowsToMenu(db.rows(), T0).hours).toEqual({ days, closed: ['2026-12-07', '2026-12-08', '2026-12-31'] })
  // an empty list clears them, and no key is stored
  await ok('set_hours', { p_hours: { days, closed: [] } })
  expect(rowsToMenu(db.rows(), T0).hours).toEqual({ days })
  await refused('set_hours', { p_hours: { days, closed: ['2026-12-31', '2026-12-30'] } }, 'invalid_input: hours')
  expect((await call('hours_valid', { p: { days, closed: 'x' } })).data).toBe(false)
  expect((await call('hours_valid', { p: { days, closed: ['2026-12-31'] } })).data).toBe(true)
})

it('hours and «Закрыть сейчас»: set_hours, set_override', async () => {
  const hours = { days: Array.from({ length: 7 }, (_, i) => (i === 6 ? { mode: 'closed', from: 480, to: 1320 } : { mode: 'open', from: 480, to: 120 })) }
  await ok('set_hours', { p_hours: hours })
  expect(rowsToMenu(db.rows(), T0).hours).toEqual(hours)
  expect((await journal())[0]).toMatchObject({ kind: 'hours', ref: 'hours', after: hours })
  await refused('set_hours', { p_hours: { days: [] } }, 'invalid_input: hours')
  await refused('set_hours', { p_hours: { days: Array(7).fill({ mode: 'open', from: 240, to: 600 }) } }, 'invalid_input: hours')

  const until = new Date(T0 + 3_600_000).toISOString()
  await ok('set_override', { p_override: { kind: 'closed', until } })
  expect(rowsToMenu(db.rows(), T0)).toMatchObject({ paused: true, override: { kind: 'closed' } })
  expect(Date.parse(rowsToMenu(db.rows(), T0).override!.until!)).toBe(T0 + 3_600_000)
  expect((await journal())[0]).toMatchObject({ kind: 'hours', ref: 'override', before: null, after: { kind: 'closed' } })
  await ok('set_override', { p_override: null })
  expect(rowsToMenu(db.rows(), T0)).toMatchObject({ paused: false, override: null })
  expect((await journal())[0]).toMatchObject({ ref: 'override', after: null, before: { kind: 'closed' } })
  await ok('set_override', { p_override: { kind: 'closed', until: null } })
  await refused('set_override', { p_override: { kind: 'open_until', until: null } }, 'invalid_input: until')
  await refused('set_override', { p_override: { kind: 'open_until', until: new Date(T0 + 25 * 3_600_000).toISOString() } }, 'invalid_input: until')
  await refused('set_override', { p_override: { kind: 'closed', until: new Date(T0 + 9 * 86_400_000).toISOString() } }, 'invalid_input: until')
  await refused('set_override', { p_override: { kind: 'closed', until: 'tomorrow' } }, 'invalid_input: until')
  await refused('set_override', { p_override: { kind: 'pause', until: null } }, 'invalid_input: override')
  // «Пауза» of an old admin touches only its own row
  await ok('set_paused', { p_paused: true })
  expect(rowsToMenu(db.rows(), T0)).toMatchObject({ paused: true, hours, override: { kind: 'closed', until: null } })
})

it('the splash: set_splash stores, logs and refuses like the SQL', async () => {
  const set = { drinks: ['raf', 'latte'], films: ['s-lukom', 'puta'], off: ['puta'], every: 2 }
  expect(rowsToMenu(db.rows(), T0)).toMatchObject({ splash: null, canSplash: true })
  await ok('set_splash', { p_splash: { ...set, more: 1 } })
  expect(rowsToMenu(db.rows(), T0).splash).toEqual({ ...set, own: [] })
  expect((await journal())[0]).toMatchObject({ kind: 'splash', ref: 'splash', before: null, after: set })
  const n = (await journal()).length
  await ok('set_splash', { p_splash: set })   // a repeat logs nothing
  expect(await journal()).toHaveLength(n)
  await refused('set_splash', { p_splash: [] }, 'invalid_input: splash')
  await refused('set_splash', { p_splash: { ...set, drinks: ['no-such'] } }, 'invalid_input: drinks')
  await refused('set_splash', { p_splash: { ...set, drinks: ['raf', 'raf'] } }, 'invalid_input: drinks')
  await refused('set_splash', { p_splash: { ...set, off: ['qalqan'] } }, 'invalid_input: films')
  await refused('set_splash', { p_splash: { ...set, every: 11 } }, 'invalid_input: every')
  await ok('set_splash', { p_splash: null })
  expect(rowsToMenu(db.rows(), T0).splash).toBeNull()
  const old = createFakeDb({ delay: 0, now: T0, clock: () => now, oldDb: true })
  expect(rowsToMenu(old.rows(), T0)).toMatchObject({ canSplash: false, ownMax: 0 })
})

it('the themes: set_theme stores, logs and refuses like the SQL', async () => {
  const rule = { on: false, from: '12-20', to: '01-07' }
  expect(rowsToMenu(db.rows(), T0)).toMatchObject({ canThemes: true, themes: { newyear: { on: true } } })
  await ok('set_theme', { p_theme: 'newyear', p_rule: { ...rule, more: 1 } })
  await ok('set_theme', { p_theme: 'kozhanasyr', p_rule: rule })   // one this build does not have: kept, not shown
  expect(rowsToMenu(db.rows(), T0).themes).toEqual({ newyear: rule, nauryz: THEMES[1].rule })
  expect((await journal())[1]).toMatchObject({ kind: 'theme', ref: 'theme:newyear', before: null, after: rule })
  const n = (await journal()).length
  await ok('set_theme', { p_theme: 'newyear', p_rule: rule })   // a repeat logs nothing
  expect(await journal()).toHaveLength(n)
  await refused('set_theme', { p_theme: 'New Year', p_rule: rule }, 'invalid_input: theme')
  await refused('set_theme', { p_theme: 'newyear', p_rule: { ...rule, on: 1 } }, 'invalid_input: rule')
  await refused('set_theme', { p_theme: 'newyear', p_rule: { ...rule, to: '02-30' } }, 'invalid_input: days')
  await ok('set_theme', { p_theme: 'newyear', p_rule: null })
  expect(rowsToMenu(db.rows(), T0).themes.newyear.on).toBe(true)
  const old = createFakeDb({ delay: 0, now: T0, clock: () => now, oldDb: true })
  expect(rowsToMenu(old.rows(), T0)).toMatchObject({ canThemes: false, themes: { newyear: { on: true } } })
})

it('the splash: the owner\'s own films and photos, taken and refused like the SQL', async () => {
  const url = 'https://ab.supabase.co/storage/v1/object/public/splash/'
  const film = { id: 'own-a1', kind: 'video', name: 'Новый год', src: `${url}own-a1.mp4`, pic: `${url}own-a1-s.webp`, secs: 14, at: [50, 0] }
  const shot = { ...film, id: 'own-b2', kind: 'photo', src: `${url}own-b2.webp`, secs: 6, at: null }
  const base = { drinks: ['raf'], films: ['own-a1', 's-lukom', 'own-b2'], off: ['own-b2'], every: 2 }, set = { ...base, own: [film, shot] }
  expect(rowsToMenu(db.rows(), T0).ownMax).toBe(20)
  await ok('set_splash', { p_splash: { ...base, own: [{ ...film, name: ' Новый год ', extra: 1 }, shot] } })
  expect(rowsToMenu(db.rows(), T0).splash).toEqual(set)
  await ok('set_splash', { p_splash: { drinks: [], films: [], off: [], every: 1, own: [] } })
  expect((await journal())[0].after).toEqual({ drinks: [], films: [], off: [], every: 1 })   // none: no such key

  const many = Array.from({ length: 21 }, (_, i) => ({ ...film, id: `own-${i}` })), of = (n: number) => ({ drinks: [], films: many.slice(0, n).map((o) => o.id), off: [], every: 1, own: many.slice(0, n) })
  await ok('set_splash', { p_splash: of(20) })
  await refused('set_splash', { p_splash: of(21) }, 'invalid_input: own')
  for (const bad of [{ id: 's-lukom' }, { id: 'own-A' }, { id: null }, { kind: 'gif' }, { kind: null }, { name: '  ' }, { name: 5 }, { name: 'я'.repeat(41) },
    { src: 'https://example.com/own-a1.mp4' }, { src: null }, { src: 'https://ab.supabase.co/storage/v1/object/public/menu-photos/a.webp' }, { pic: 'own-a1-s.webp' },
    { secs: 0 }, { secs: 1000 }, { secs: 2.5 }, { secs: '14' }, { at: [50] }, { at: [50, 101] }, { at: [-1, 50] }, { at: [1.5, 50] }, { at: ['1', 50] }, { at: '50% 50%' }, { at: undefined }])
    await refused('set_splash', { p_splash: { ...base, own: [{ ...film, ...bad }, shot] } }, 'invalid_input: own')
  for (const own of [{}, 'own-a1', null, [1, 2], [film], [film, shot, shot], [film, shot, { ...shot, id: 'own-c3' }], undefined])
    await refused('set_splash', { p_splash: { ...base, own } }, 'invalid_input: own')
})

it(`staff PIN: the seed is ${DEV_PIN}; wrong answers pin, the 5th pin_locked, a minute later it works`, async () => {
  const local = await ok('staff_pin_local') as { salt: string; iterations: number; hash: string }
  // the PBKDF2-SHA256 that Task 7's kiosk checks offline: 32 bytes over the base64 salt's bytes
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(DEV_PIN), 'PBKDF2', false, ['deriveBits'])
  const salt = Uint8Array.from(atob(local.salt), (c) => c.charCodeAt(0))
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: local.iterations }, key, 256)
  expect(btoa(String.fromCharCode(...new Uint8Array(bits)))).toBe(local.hash)
  for (let i = 1; i <= 4; i++) expect(await ok('staff_set_available', { p_pin: '0000', p_kind: 'product', p_id: 'raf', p_available: false })).toEqual({ status: 'pin' })
  now += 30_000
  expect(await ok('staff_set_override', { p_pin: '1111', p_override: null })).toEqual({ status: 'pin_locked' })
  expect(await ok('staff_set_available', { p_pin: DEV_PIN, p_kind: 'product', p_id: 'raf', p_available: false })).toEqual({ status: 'pin_locked' })
  expect(product('raf').available).toBe(true)
  now += 61_000
  expect(await ok('staff_set_available', { p_pin: DEV_PIN, p_kind: 'product', p_id: 'raf', p_available: false })).toEqual({ status: 'ok' })
  expect(product('raf').available).toBe(false)
  expect((await journal())[0]).toMatchObject({ kind: 'available', ref: 'product:raf', before: null, after: { available: false, via: 'pin' } })
  expect(await ok('staff_set_override', { p_pin: DEV_PIN, p_override: { kind: 'closed', until: null } })).toEqual({ status: 'ok' })
  expect((await journal())[0]).toMatchObject({ kind: 'hours', ref: 'override', after: { kind: 'closed', until: null, via: 'pin' } })
  expect(await ok('staff_set_override', { p_pin: DEV_PIN, p_override: null })).toEqual({ status: 'ok' })
  expect((await journal())[0]).toMatchObject({ after: { via: 'pin' } })
  // bad input after a right PIN is 22023, and rolls the attempt back like the SQL transaction
  await refused('staff_set_available', { p_pin: DEV_PIN, p_kind: 'size', p_id: 'raf', p_available: true }, 'invalid_input: kind')
})

it('set_staff_pin replaces the PIN, clears the lock and journals nothing secret', async () => {
  for (let i = 0; i < 5; i++) await call('staff_set_available', { p_pin: '0000', p_kind: 'product', p_id: 'raf', p_available: false })
  const local = { salt: 'c2FsdHNhbHQ=', iterations: 210000, hash: 'aGFzaGhhc2hoYXNo' }
  await refused('set_staff_pin', { p_pin: '123', p_local: local }, 'invalid_input: pin')
  await refused('set_staff_pin', { p_pin: '1234', p_local: { ...local, iterations: 1000 } }, 'invalid_input: local')
  await ok('set_staff_pin', { p_pin: '123456', p_local: local })
  expect(await ok('staff_pin_local')).toEqual(local)
  expect((await journal())[0]).toMatchObject({ kind: 'pin', ref: 'pin', before: null, after: null })
  expect(await ok('staff_set_override', { p_pin: '123456', p_override: null })).toEqual({ status: 'ok' })
  expect(await ok('staff_set_override', { p_pin: DEV_PIN, p_override: null })).toEqual({ status: 'pin' })
})

it('heartbeat keeps pending_since across a non-empty outbox and clears it at 0', async () => {
  const dev = async () => ((await db.from('devices').select('*').eq('id', 'kiosk-1')).data as Record<string, unknown>[])[0]
  await ok('heartbeat', { p_device: 'kiosk-1', p_version: 'index-abc.js', p_pending: 2, p_error: null })
  const since = (await dev()).pending_since
  expect(since).toBe(new Date(T0).toISOString())
  now += 300_000
  await ok('heartbeat', { p_device: 'kiosk-1', p_version: 'index-abc.js', p_pending: 3, p_error: new Date(now + 60_000).toISOString() })
  expect(await dev()).toMatchObject({ pending: 3, pending_since: since, last_error: new Date(now).toISOString(), last_seen: new Date(now).toISOString() })
  await ok('heartbeat', { p_device: 'kiosk-1', p_version: 'index-abc.js' })   // an old kiosk: pending untouched
  expect(await dev()).toMatchObject({ pending: 3, pending_since: since })
  await ok('heartbeat', { p_device: 'kiosk-1', p_version: 'index-abc.js', p_pending: 0 })
  expect(await dev()).toMatchObject({ pending: 0, pending_since: null })
  await refused('heartbeat', { p_device: '', p_version: 'x' }, 'invalid_input: device')
  await refused('heartbeat', { p_device: 'kiosk-1', p_version: 'x', p_pending: -1 }, 'invalid_input: pending')
})

it('Telegram: set_telegram_chat, tg_test says what is missing', async () => {
  expect(await ok('tg_test')).toEqual({ token: false, chat: false })
  await refused('set_telegram_chat', { p_chat: '12ab' }, 'invalid_input: chat')
  await ok('set_telegram_chat', { p_chat: ' -1001234567890 ' })
  expect((await journal())[0]).toMatchObject({ kind: 'telegram', ref: 'telegram_chat_id', before: null, after: '-1001234567890' })
  expect(await ok('tg_test')).toEqual({ token: false, chat: true })
  expect(await createFakeDb({ delay: 0, tgToken: true }).rpc('tg_test')).toMatchObject({ data: { token: true, chat: false } })
  await ok('set_telegram_chat', { p_chat: '' })
  expect(await ok('tg_test')).toEqual({ token: false, chat: false })
})

it('the watchdog (20261209000400_pilot.sql): set_healthcheck_url validates, clears, journals only whether one is set', async () => {
  const url = 'https://hc-ping.com/0f6b1c2a-3d4e-4f50-8a6b-7c8d9e0f1a2b'
  expect(await ok('healthcheck_url')).toBeNull()
  await refused('set_healthcheck_url', { p_url: 'https://evil.io/abc' }, 'invalid_input: url')
  await ok('set_healthcheck_url', { p_url: ` ${url} ` })
  expect(await ok('healthcheck_url')).toBe(url)
  const n = (await journal()).length
  await ok('set_healthcheck_url', { p_url: url })   // the same again: no journal row
  expect(await journal()).toHaveLength(n)
  await ok('set_healthcheck_url', { p_url: '' })
  expect(await ok('healthcheck_url')).toBeNull()
  expect((await journal()).slice(0, 2).map((e) => [e.kind, e.ref, e.before, e.after]))
    .toEqual([['healthcheck', 'healthcheck_url', true, false], ['healthcheck', 'healthcheck_url', false, true]])
  // a database before migration E has neither
  const old = createFakeDb({ delay: 0, oldDb: true })
  expect((await old.rpc('healthcheck_url')).error).toMatchObject({ code: 'PGRST202' })
  expect((await old.rpc('set_healthcheck_url', { p_url: url })).error).toMatchObject({ code: 'PGRST202' })
})

it('log_kiosk_event takes client_error', async () => {
  await ok('log_kiosk_event', { p_kind: 'client_error', p_order: null, p_detail: { where: 'window', msg: 'boom' } })
  expect((await db.from('kiosk_events').select('*').eq('kind', 'client_error')).data).toHaveLength(1)
  await refused('log_kiosk_event', { p_kind: 'oops', p_order: null, p_detail: {} }, 'invalid_input: kind')
  await refused('log_kiosk_event', { p_kind: 'client_error', p_order: null, p_detail: { msg: 'x'.repeat(2000) } }, 'invalid_input: detail')
})

// The report's reads as Admin.tsx makes them: the day's orders, its Shows nobody accepted, its refused orders and
// which of those the server stored after all (on any day).
async function dayReport(day: string, d: FakeDb = db) {
  const [from, to] = dayRange(day)
  const rows = (await d.from('orders').select('*, order_items(*)').eq('biz_day', day)).data as ReportRow[]
  const missed = (await d.from('kiosk_events').select('order_id, at').eq('kind', 'not_accepted').gte('at', from).lt('at', to)).data as NotAccepted[]
  const failed = (await d.from('kiosk_events').select('order_id').eq('kind', 'send_failed').gte('at', from).lt('at', to)).data as SendFailed[]
  const stored = (await d.from('orders').select('id').in('id', refusedToCheck(rows, failed))).data as { id: string }[]
  return report(rows, missed, failed, stored.map((x) => x.id))
}

it('the seed has one refused order; the report counts refused orders by id, less those stored since', async () => {
  const day = bizDay(T0)
  expect(await dayReport(day)).toMatchObject({ count: 3, notAccepted: 1, notSaved: 1 })
  const late = place({ p_lines: [line('latte')], p_expected_total: price('latte'), p_kiosk_no: 9 })
  // the same refused order again, and the fifth refusal of an order still on the iPad
  await ok('log_kiosk_event', { p_kind: 'send_failed', p_order: '00000000-0000-4000-8000-0000000000bb', p_detail: { reason: '22023 x' } })
  await ok('log_kiosk_event', { p_kind: 'send_failed', p_order: late.p_id, p_detail: { reason: '42501 forbidden' } })
  await ok('log_kiosk_event', { p_kind: 'send_failed', p_order: null, p_detail: {} })
  expect((await dayReport(day)).notSaved).toBe(2)
  // it gets through the next business day: not «не сохранён» on the day it was refused
  now = T0 + 86_400_000
  await ok('place_order', late)
  expect(await dayReport(day)).toMatchObject({ count: 3, notSaved: 1 })
})

it('a Show left unaccepted counts in «Не приняты»: once per order, and not once the order is placed', async () => {
  const day = bizDay(T0)
  const shown = '00000000-0000-4000-8000-0000000000cc'
  await ok('log_kiosk_event', { p_kind: 'not_accepted', p_order: shown, p_detail: { reason: 'new_order', total: 1290, cups: 1, shown_s: 5 } })
  expect((await dayReport(day)).notAccepted).toBe(2)   // the seed's one + this one
  // a reload in the middle of the same Show logs it again: still one order
  await ok('log_kiosk_event', { p_kind: 'not_accepted', p_order: shown, p_detail: { reason: 'reload', total: 1290, cups: 1 } })
  expect((await dayReport(day)).notAccepted).toBe(2)
  await ok('place_order', place({ p_id: shown, p_lines: [line('latte')], p_expected_total: price('latte'), p_kiosk_no: 9 }))
  expect((await dayReport(day)).notAccepted).toBe(1)   // accepted later from «Последние заказы»
})

it('cancel (20261210000100_cancel_order.sql): the admin any day, the kiosk by PIN today only; the report leaves it out', async () => {
  const day = bizDay(T0)
  const id = '00000000-0000-4000-8000-000000000001'   // the seed's № 1: 2 Латте + Эспрессо
  const before = await dayReport(day)
  const state = async () => ((await db.from('orders').select('*').eq('id', id)).data as { status: string; cancel_reason: string | null }[])
    .map((o) => [o.status, o.cancel_reason])[0]
  await refused('cancel_order', { p_id: id, p_cancel: true, p_reason: 'lost' }, 'invalid_input: reason')
  await refused('cancel_order', { p_id: id, p_cancel: true }, 'invalid_input: reason')
  await refused('cancel_order', { p_id: id, p_cancel: null, p_reason: 'no_show' }, 'invalid_input: cancel')
  await refused('cancel_order', { p_id: crypto.randomUUID(), p_cancel: true, p_reason: 'no_show' }, 'invalid_input: order')
  await ok('cancel_order', { p_id: id, p_cancel: true, p_reason: 'no_show' })
  expect(await state()).toEqual(['cancelled', 'no_show'])
  const n = (await journal()).length
  await ok('cancel_order', { p_id: id, p_cancel: true, p_reason: 'mistake' })   // a repeat: nothing
  expect([await state(), (await journal()).length]).toEqual([['cancelled', 'no_show'], n])
  const r = await dayReport(day)
  expect(r).toMatchObject({ count: before.count - 1, cancelled: 1, notAccepted: before.notAccepted, notSaved: before.notSaved })
  expect(r.sum).toBeLessThan(before.sum)
  await ok('cancel_order', { p_id: id, p_cancel: false })
  expect(await state()).toEqual(['unpaid', null])
  expect(await dayReport(day)).toEqual(before)

  // the kiosk: a wrong PIN changes nothing; today's order by PIN; tomorrow it is the owner's
  expect(await ok('staff_cancel_order', { p_pin: '0000', p_id: id, p_cancel: true, p_reason: 'mistake' })).toEqual({ status: 'pin' })
  expect(await state()).toEqual(['unpaid', null])
  expect(await ok('staff_cancel_order', { p_pin: DEV_PIN, p_id: id, p_cancel: true, p_reason: 'out_of_stock' })).toEqual({ status: 'ok' })
  expect(await state()).toEqual(['cancelled', 'out_of_stock'])
  expect(await ok('staff_cancel_order', { p_pin: DEV_PIN, p_id: id, p_cancel: false })).toEqual({ status: 'ok' })
  now = T0 + 86_400_000
  await refused('staff_cancel_order', { p_pin: DEV_PIN, p_id: id, p_cancel: true, p_reason: 'mistake' }, 'invalid_input: day')
  await ok('cancel_order', { p_id: id, p_cancel: true, p_reason: 'mistake' })
  expect((await journal()).slice(0, 4).map((e) => [e.kind, e.ref, e.after])).toEqual([
    ['order', `order:${id}`, { cancelled: true, reason: 'mistake', no: 1 }],
    ['order', `order:${id}`, { cancelled: false, no: 1, via: 'pin' }],
    ['order', `order:${id}`, { cancelled: true, reason: 'out_of_stock', no: 1, via: 'pin' }],
    ['order', `order:${id}`, { cancelled: false, no: 1 }],
  ])
})

it('cancelled_orders (20261226000100_waiting.sql): the orders ever cancelled of today and yesterday, and whether they are now', async () => {
  const [a, b] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']
  expect(await ok('cancelled_orders')).toEqual([])
  for (const p_id of [a, b]) await ok('cancel_order', { p_id, p_cancel: true, p_reason: 'no_show' })
  await ok('cancel_order', { p_id: b, p_cancel: false })
  expect(await ok('cancelled_orders')).toEqual([{ id: a, cancelled: true }, { id: b, cancelled: false }])
  now = T0 + 86_400_000
  expect(await ok('cancelled_orders')).toHaveLength(2)
  now = T0 + 2 * 86_400_000
  expect(await ok('cancelled_orders')).toEqual([])
})

it('a database before 20261226000100_waiting.sql knows neither the two kinds of events nor cancelled_orders', async () => {
  for (const p_kind of ['accepted', 'left']) await ok('log_kiosk_event', { p_kind, p_order: null, p_detail: {} })
  const old = createFakeDb({ delay: 0, oldDb: true })
  for (const p_kind of ['accepted', 'left']) expect((await old.rpc('log_kiosk_event', { p_kind, p_order: null, p_detail: {} })).error).toMatchObject({ code: '22023' })
  expect((await old.rpc('cancelled_orders')).error).toMatchObject({ code: 'PGRST202' })
})

it('the seed lies on the clock\'s business day, so a dev clock set to another day still shows it', async () => {
  const later = T0 + 3 * 86_400_000
  const moved = createFakeDb({ delay: 0, clock: () => later })
  expect(await dayReport(bizDay(later), moved)).toMatchObject({ count: 3, notAccepted: 1, notSaved: 1 })
})

it('storage: an uploaded photo gets a public URL that save_product takes', async () => {
  const bucket = db.storage.from('menu-photos')
  const up = await bucket.upload('new-1.webp', new Blob(['x'], { type: 'image/webp' }), { contentType: 'image/webp' })
  expect(up.error).toBeNull()
  const url = bucket.getPublicUrl('new-1.webp').data.publicUrl
  expect(url).toMatch(/^blob:/)
  const id = await ok('save_product', { p: drink({ photo: url }) }) as string
  expect(rowsToMenu(db.rows(), T0).menu.products.find((p) => p.id === id)?.photo).toBe(url)
  expect((await bucket.upload('big.webp', new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: 'image/webp' }))).error).not.toBeNull()
  expect((await bucket.upload('a.png', new Blob(['x'], { type: 'image/png' }), { contentType: 'image/png' })).error).not.toBeNull()
  expect((await db.storage.from('other').upload('a.webp', new Blob(['x'], { type: 'image/webp' }))).error).not.toBeNull()
})

it('storage: the bucket of the splash takes films and pictures under new names, lists them and deletes', async () => {
  const bucket = db.storage.from('splash'), film = (type = 'video/mp4', size = 1) => new Blob([new Uint8Array(size)], { type })
  expect((await bucket.upload('own-a1.mp4', film())).error).toBeNull()
  expect((await bucket.upload('own-a1.mp4', film())).error).not.toBeNull()
  expect((await bucket.upload('own-a1.webm', film('video/webm'))).error).not.toBeNull()
  expect((await bucket.upload('own-b2.mp4', film('video/mp4', 50 * 1024 * 1024 + 1))).error).not.toBeNull()
  expect((await bucket.list()).data).toMatchObject([{ name: 'own-a1.mp4', created_at: new Date(now).toISOString() }])
  expect((await db.storage.from('menu-photos').list()).data).toEqual([])
  const src = bucket.getPublicUrl('own-a1.mp4').data.publicUrl
  await ok('set_splash', { p_splash: { drinks: [], films: ['own-a1'], off: [], every: 1, own: [{ id: 'own-a1', kind: 'video', name: 'А', src, pic: src, secs: 1, at: [50, 50] }] } })
  expect((await bucket.remove(['own-a1.mp4'])).data).toMatchObject([{ name: 'own-a1.mp4' }])
  expect((await bucket.list()).data).toEqual([])
})

it('rows() is what fetchMenuRows returns', async () => {
  const rows: MenuRows = db.rows()
  expect(rows).toEqual({ ...(await fetchMenuRows(db)) })
})

it('past fills the days before today, the same at every start, and leaves today as it was', async () => {
  const d = createFakeDb({ delay: 0, now: T0, past: 40 }), again = createFakeDb({ delay: 0, now: T0, past: 40 }), day = bizDay(T0)
  const all = (await d.from('orders').select('*').order('id').range(0, 999)).data as { id: string; biz_day: string }[]
  expect(all.filter((o) => o.biz_day === day)).toHaveLength(3)
  expect(new Set(all.map((o) => o.biz_day)).size).toBe(41)
  expect(new Set(all.map((o) => o.id)).size).toBe(all.length)
  expect((await again.from('orders').select('*').order('id').range(0, 999)).data).toEqual(all)
  expect((await d.from('orders').select('*').order('id').range(10, 19)).data).toEqual(all.slice(10, 20))
  expect((await d.from('orders').select('*').gte('biz_day', addDays(day, -1)).lte('biz_day', addDays(day, -1))).data).toEqual(expect.arrayContaining(all.filter((o) => o.biz_day === addDays(day, -1))))
})

it('set_shop_discount: checked as a drink\'s own, journaled, on every drink of the menu; place_order prices by it', async () => {
  const rule = { on: true, pct: 20, mode: 'always', days: [], from: 1200, to: 300 }
  await ok('set_shop_discount', { p_rule: rule })
  expect(rowsToMenu(db.rows(), T0).menu.products.every((p) => p.shop?.pct === 20)).toBe(true)
  const americano = product('americano'), s = americano.product_sizes[0]
  const order = await ok('place_order', {
    p_id: crypto.randomUUID(), p_name: '', p_here: true, p_comment: '', p_expected_total: discounted(s.price, 20),
    p_lines: [{ product_id: 'americano', size_id: s.id, modifier_ids: [], qty: 1, priced_at: new Date(T0).toISOString() }],
  })
  expect(order).toMatchObject({ status: 'ok', total: discounted(s.price, 20) })
  expect(order).not.toHaveProperty('mismatch')
  expect((await db.rpc('set_shop_discount', { p_rule: { ...rule, pct: 91 } })).error?.message).toBe('invalid_input: pct')
  await ok('set_shop_discount', { p_rule: null })
  expect(rowsToMenu(db.rows(), T0).shop).toBeNull()
})

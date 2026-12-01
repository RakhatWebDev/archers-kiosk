import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'

loadEnv()
const url = process.env.VITE_SUPABASE_URL ?? ''
const anonKey = process.env.VITE_SUPABASE_ANON_KEY ?? ''

type Fn = () => Promise<void>
const checks: [string, Fn][] = []
const finals: [string, Fn][] = []

export const check = (name: string, fn: Fn): void => void checks.push([name, fn])
// Runs after every check(), whatever order later tasks register them in.
export const finalCheck = (name: string, fn: Fn): void => void finals.push([name, fn])

const opts = { auth: { persistSession: false, autoRefreshToken: false } }

export function service(): SupabaseClient {
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', opts)
}

type Role = 'kiosk' | 'barista' | 'admin' | 'testkiosk' | 'anon'
// One sign-in per role per run: Auth allows 30 sign-ins per 5 minutes per IP, and reruns add up.
const clients = new Map<Role, Promise<SupabaseClient>>()
export function as(role: Role): Promise<SupabaseClient> {
  let c = clients.get(role)
  if (!c) clients.set(role, (c = signIn(role)))
  return c
}

async function signIn(role: Role): Promise<SupabaseClient> {
  const sb = createClient(url, anonKey, opts)
  if (role === 'anon') return sb
  const R = role.toUpperCase()
  const { error } = await sb.auth.signInWithPassword({
    email: process.env[`${R}_EMAIL`] ?? '',
    password: process.env[`${R}_PASSWORD`] ?? '',
  })
  if (error) throw new Error(`sign-in as ${role} failed: ${error.message}`)
  return sb
}

export function expectEq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`)
}

// Passes only if the call returns an error (or rejects); with `code`, the error's code or message must match.
export async function expectError(
  p: PromiseLike<{ error: { code?: string; message?: string } | null }>,
  code?: string,
): Promise<void> {
  const { error } = await p
  if (!error) throw new Error('expected an error, got none')
  if (code && error.code !== code && !error.message?.includes(code))
    throw new Error(`expected error ${code}, got ${error.code}: ${error.message}`)
}

async function run(): Promise<void> {
  let failed = 0
  for (const [name, fn] of [...checks, ...finals]) {
    try {
      await fn()
      console.log(`PASS ${name}`)
    } catch (e) {
      failed++
      console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  process.exit(failed ? 1 : 0)
}

check('env has project url and anon key', async () => {
  if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is empty')
})

// --- Task 3: roles and read access ---

// A real order row, so a read check cannot pass on an empty table. Past biz_day and negative number keep it
// clear of place_order numbering; the fixed id lets upsert reuse a row left by a crashed run.
const SENTINEL = '00000000-0000-4000-8000-000000000001'
async function withSentinelOrder(fn: () => Promise<void>): Promise<void> {
  const svc = service()
  const { error } = await svc.from('orders')
    .upsert({ id: SENTINEL, biz_day: '2000-01-01', number: -1, here: true, total: 0 })
  if (error) throw new Error(`sentinel order: ${error.message}`)
  try {
    await fn()
  } finally {
    await svc.from('orders').delete().eq('id', SENTINEL)
  }
}

async function readSentinel(role: 'testkiosk' | 'barista'): Promise<unknown> {
  const { data, error } = await (await as(role)).from('orders').select('id').eq('id', SENTINEL)
  if (error) throw new Error(error.message)
  return data
}

check('kiosk cannot read orders', () => withSentinelOrder(async () => {
  expectEq(await readSentinel('testkiosk'), [], 'orders visible to kiosk')
}))

check('barista can read orders table', () => withSentinelOrder(async () => {
  expectEq(await readSentinel('barista'), [{ id: SENTINEL }], 'orders visible to barista')
}))

check('anon reads nothing', async () => {
  const { data, error } = await (await as('anon')).from('settings').select()
  if (error) throw new Error(error.message)
  expectEq(data, [], 'settings visible to anon')
})

check('nobody can write tables directly', async () => {
  const svc = service()
  const { data: orig, error: readError } = await svc.from('settings').select('value').eq('key', 'kiosk_paused').single()
  if (readError) throw new Error(`read kiosk_paused: ${readError.message}`)
  try {
    const { data, error } = await (await as('admin'))
      .from('settings').update({ value: true }).eq('key', 'kiosk_paused').select()
    // 42501 = no UPDATE grant; a missing table must not count as "refused"
    if (error) return expectEq(error.code, '42501', 'error code')
    expectEq(data, [], 'rows updated by admin')
  } finally {
    // a write hole must not leave the kiosk paused for every later check
    await svc.from('settings').update({ value: orig.value }).eq('key', 'kiosk_paused')
  }
})

// --- Task 6: menu seed ---

check('menu is seeded', async () => {
  const sb = await as('kiosk')
  const [products, categories, modifiers, sizes, groups, extra] = await Promise.all([
    sb.from('products').select('id, ticket_name'),
    sb.from('categories').select('id'),
    sb.from('modifiers').select('id'),
    sb.from('product_sizes').select('ml, price').eq('product_id', 'latte').order('sort'),
    sb.from('product_modifier_groups').select('group_id').eq('product_id', 'latte').order('group_id'),
    sb.from('modifier_groups').select('name').eq('id', 'extra'),
  ])
  for (const r of [products, categories, modifiers, sizes, groups, extra]) if (r.error) throw new Error(r.error.message)
  expectEq(products.data?.length, 35, 'products')
  expectEq(categories.data?.length, 7, 'categories')
  expectEq(modifiers.data?.length, 11, 'modifiers')
  expectEq(sizes.data, [{ ml: 350, price: 1290 }, { ml: 450, price: 1390 }], 'latte sizes')
  expectEq(groups.data, [{ group_id: 'milk' }, { group_id: 'syrup' }], 'latte groups')
  expectEq(products.data?.find((p) => p.id === 'tea-kazakh')?.ticket_name, 'Чай Казахский', 'tea-kazakh ticket_name')
  expectEq(extra.data?.[0]?.name?.ru, 'Дополнительно', 'extra group name')
})

// --- Task 4: biz_day and place_order ---

type Line = { product_id: string; size_id: number; modifier_ids: string[]; qty: number }
type Placed = {
  status: 'ok' | 'price_changed' | 'unavailable' | 'paused' | 'rate_limited'
  id?: string
  number?: number
  total?: number
  biz_day?: string
  lines?: { index: number; unit_price: number }[]
  product_ids?: string[]
  modifier_ids?: string[]
}

// Sets a settings row for the duration of fn and always puts the previous value back.
async function withSetting(key: string, value: unknown, fn: Fn): Promise<void> {
  const svc = service()
  const { data: orig, error } = await svc.from('settings').select('value').eq('key', key).single()
  if (error) throw new Error(`read ${key}: ${error.message}`)
  const set = async (v: unknown): Promise<void> => {
    const { error } = await svc.from('settings').update({ value: v }).eq('key', key)
    if (error) throw new Error(`set ${key}: ${error.message}`)
  }
  await set(value)
  try {
    await fn()
  } finally {
    await set(orig.value)
  }
}

// Checks that place orders lift the per-minute limit; 'rate limit' runs last with the real one.
const orderCheck = (name: string, fn: Fn): void =>
  check(name, () => withSetting('max_orders_per_min', 1000, fn))

// Real size ids, read with the service role so the checks follow the seed.
async function line(product_id: string, ml: number, modifier_ids: string[] = [], qty = 1): Promise<Line> {
  const { data, error } = await service().from('product_sizes').select('id')
    .eq('product_id', product_id).eq('ml', ml).single()
  if (error) throw new Error(`size ${product_id} ${ml}: ${error.message}`)
  return { product_id, size_id: data.id, modifier_ids, qty }
}

const LATTE_TOTAL = 1390 + 690 + 150 // latte 450 ml + oat milk + caramel
const latte = (): Promise<Line> => line('latte', 450, ['m-oat', 's-caramel'])

const orderArgs = (p_lines: Line[], p_expected_total: number, p_id: string = randomUUID()) =>
  ({ p_id, p_lines, p_name: 'db-check', p_here: true, p_comment: null, p_expected_total })

async function place(sb: SupabaseClient, p_lines: Line[], p_expected_total: number, p_id?: string): Promise<Placed> {
  const { data, error } = await sb.rpc('place_order', orderArgs(p_lines, p_expected_total, p_id))
  if (error) throw new Error(`place_order: ${error.code} ${error.message}`)
  return data as Placed
}

// [order rows, item rows] stored under this id
async function stored(id: string): Promise<[number, number]> {
  const svc = service()
  const [o, i] = await Promise.all([
    svc.from('orders').select('id', { count: 'exact', head: true }).eq('id', id),
    svc.from('order_items').select('id', { count: 'exact', head: true }).eq('order_id', id),
  ])
  const error = o.error ?? i.error
  if (error) throw new Error(`count rows: ${error.message}`)
  return [o.count ?? 0, i.count ?? 0]
}

// place_order must raise 22023 'invalid_input: <what>…' and store nothing.
async function expectInvalid(lines: Line[], what: string): Promise<void> {
  const id = randomUUID()
  const { error } = await (await as('testkiosk')).rpc('place_order', orderArgs(lines, 0, id))
  if (error?.code !== '22023' || !error.message.startsWith(`invalid_input: ${what}`))
    throw new Error(`expected 22023 invalid_input: ${what}, got ${error?.code}: ${error?.message}`)
  expectEq(await stored(id), [0, 0], 'stored rows')
}

check('biz_day switches at 05:00 Almaty', async () => {
  const sb = await as('testkiosk')
  for (const [ts, day] of [['2026-12-01T04:59:00+05:00', '2026-11-30'], ['2026-12-01T05:00:00+05:00', '2026-12-01']]) {
    const { data, error } = await sb.rpc('biz_day', { ts, cutoff_hour: 5 })
    if (error) throw new Error(`biz_day: ${error.code} ${error.message}`)
    expectEq(data, day, ts)
  }
})

orderCheck('places an order', async () => {
  const r = await place(await as('testkiosk'), [await latte()], LATTE_TOTAL)
  expectEq([r.status, r.total], ['ok', LATTE_TOTAL], 'status, total')
  if (!(r.number && r.number >= 1)) throw new Error(`number: got ${r.number}`)
  const [{ data: order, error }, { data: product }] = await Promise.all([
    (await as('barista')).from('orders').select('status, order_items(title, size_ml, mods)').eq('id', r.id).single(),
    service().from('products').select('ticket_name').eq('id', 'latte').single(),
  ])
  if (error) throw new Error(`read order: ${error.message}`)
  expectEq(order.status, 'unpaid', 'status')
  expectEq(order.order_items.length, 1, 'items')
  const [item] = order.order_items
  expectEq([item.title, item.size_ml], [product?.ticket_name, 450], 'title, size_ml')
  expectEq(item.mods.map((m: { id: string }) => m.id), ['m-oat', 's-caramel'], 'mods')
})

orderCheck('same id returns the original order', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const first = await place(sb, [await latte()], LATTE_TOTAL, id)
  const again = await place(sb, [await line('latte', 350)], 1290, id)
  expectEq([again.status, again.number, again.total], ['ok', first.number, LATTE_TOTAL], 'retry')
  expectEq(await stored(id), [1, 1], 'stored rows')
})

orderCheck('price change round-trip', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const lines = [await latte()]
  const changed = await place(sb, lines, LATTE_TOTAL - 1, id)
  expectEq([changed.status, changed.total, changed.lines], ['price_changed', LATTE_TOTAL,
    [{ index: 0, unit_price: LATTE_TOTAL }]], 'first send')
  expectEq(await stored(id), [0, 0], 'stored rows after price_changed')
  const ok = await place(sb, lines, changed.total ?? -1, id)
  expectEq([ok.status, ok.total], ['ok', LATTE_TOTAL], 'resend')
})

orderCheck('rejects qty 0', async () => expectInvalid([{ ...await latte(), qty: 0 }], 'qty'))

orderCheck('rejects size of another product', async () =>
  expectInvalid([{ ...await latte(), size_id: (await line('tea-kazakh', 350)).size_id }], 'size'))

orderCheck('rejects modifier not allowed for the drink', async () =>
  expectInvalid([await line('tea-kazakh', 350, ['m-oat'])], 'modifier'))

orderCheck('rejects three syrups', async () =>
  expectInvalid([await line('latte', 450, ['s-vanilla', 's-caramel', 's-hazel'])], 'too many modifiers'))

check('kiosk role required', async () => {
  const lines = [await latte()]
  await expectError((await as('barista')).rpc('place_order', orderArgs(lines, LATTE_TOTAL)), '42501')
  // The privilege error itself: without the revoke, anon would reach the body and get 42501 'forbidden'.
  const { error } = await (await as('anon')).rpc('place_order', orderArgs(lines, LATTE_TOTAL))
  expectEq([error?.code, error?.message], ['42501', 'permission denied for function place_order'], 'anon')
})

orderCheck('parallel orders get distinct consecutive numbers', async () => {
  const sb = await as('testkiosk')
  const lines = [await latte()]
  const rs = await Promise.all(Array.from({ length: 5 }, () => place(sb, lines, LATTE_TOTAL)))
  expectEq(rs.map((r) => r.status), Array(5).fill('ok'), 'statuses')
  const nums = rs.map((r) => r.number ?? 0).sort((a, b) => a - b)
  expectEq(nums, nums.map((_, i) => nums[0] + i), 'numbers')
})

orderCheck('concurrent same id returns one order', async () => {
  const sb = await as('testkiosk')
  const id = randomUUID()
  const lines = [await latte()]
  const [a, b] = await Promise.all([place(sb, lines, LATTE_TOTAL, id), place(sb, lines, LATTE_TOTAL, id)])
  expectEq([a.status, b.status, b.number], ['ok', 'ok', a.number], 'both sends')
  expectEq(await stored(id), [1, 1], 'stored rows')
})

// Last, with the real limit: orders from the checks above count towards it too.
finalCheck('rate limit', async () => {
  const sb = await as('testkiosk')
  const lines = [await latte()]
  let accepted = ''
  await withSetting('max_orders_per_min', 1000, async () => {
    accepted = (await place(sb, lines, LATTE_TOTAL)).id ?? ''
  })
  await withSetting('max_orders_per_min', 6, async () => {
    for (let i = 1; i <= 7; i++) {
      const id = randomUUID()
      const r = await place(sb, lines, LATTE_TOTAL, id)
      if (r.status === 'rate_limited') {
        expectEq(await stored(id), [0, 0], 'stored rows when limited')
        // a kiosk retrying an accepted order must still get it back
        expectEq((await place(sb, lines, LATTE_TOTAL, accepted)).status, 'ok', 'retry while limited')
        return
      }
      expectEq(r.status, 'ok', `attempt ${i}`)
    }
    throw new Error('no rate_limited within 7 attempts')
  })
})

setTimeout(run) // deferred so checks appended anywhere in this file still register

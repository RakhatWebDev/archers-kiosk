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

export async function as(role: 'kiosk' | 'barista' | 'admin' | 'testkiosk' | 'anon'): Promise<SupabaseClient> {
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

setTimeout(run) // deferred so checks appended anywhere in this file still register

// Removes what db:check leaves in the working database: every order (items and events cascade) and kiosk event
// of the TESTKIOSK account, and the admin journal rows of the round-trips db:check makes and puts back.
// `since` limits the journal rows to one run, so real admin/barista edits outside it stay; with `since` it also deletes
// the drinks and add-ons that run made in the menu editor and its hours, PIN, Telegram and PIN-mode journal rows.
// Prints counts only.
// Alone: `npm run db:clean` (whole history). db:check calls it last with its own start time.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'

export async function cleanTestData(since?: string): Promise<string> {
  loadEnv()
  const sb = createClient(process.env.VITE_SUPABASE_URL ?? '', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: list, error: listError } = await sb.auth.admin.listUsers({ perPage: 1000 })
  if (listError) throw new Error(`list users: ${listError.message}`)
  const id = (role: string): string => {
    const u = list.users.find((x) => x.email === process.env[`${role}_EMAIL`])
    if (!u) throw new Error(`no ${role} user`)
    return u.id
  }
  const [test, admin, barista] = [id('TESTKIOSK'), id('ADMIN'), id('BARISTA')]
  const { data: size, error: sizeError } = await sb.from('product_sizes').select('id')
    .eq('product_id', 'latte').eq('ml', 350).single()
  if (sizeError) throw new Error(`latte 350: ${sizeError.message}`)

  // The same rows db-check.ts writes: price/pause/oat round-trip, red-arrow stop-list, latte discount, the shop's.
  const journal: [string, string, string | null][] = [
    [admin, 'price', `size:${size.id}`],
    [barista, 'available', 'modifier:m-oat'],
    [barista, 'pause', null],
    [admin, 'available', 'product:red-arrow'],
    [admin, 'discount', 'product:latte'],
    ...(since ? [[admin, 'discount', 'shop'] as [string, string, string]] : []),   // the whole history of it is the owner's
  ]
  const out: string[] = []
  const del = async (label: string, q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await q
    if (error) throw new Error(`${label}: ${error.message}`)
    return count ?? 0
  }
  out.push(`orders ${await del('orders', sb.from('orders').delete({ count: 'exact' }).eq('kiosk_user', test))}`)
  out.push(`kiosk_events ${await del('kiosk_events', sb.from('kiosk_events').delete({ count: 'exact' }).eq('kiosk_user', test))}`)
  out.push(`devices ${await del('devices', sb.from('devices').delete({ count: 'exact' }).eq('id', 'db-check-kiosk'))}`)
  let n = 0
  for (const [actor, kind, ref] of journal) {
    let q = sb.from('admin_events').delete({ count: 'exact' }).eq('actor', actor).eq('kind', kind)
    if (ref) q = q.eq('ref', ref)
    if (since) q = q.gte('at', since)
    n += await del(`admin_events ${kind} ${ref}`, q)
  }
  out.push(`admin_events ${n}`)
  // Menu-editor rows only with `since`: outside one run they are the owner's real edits. db-check makes its own
  // drinks and add-ons (a 'product'/'modifier' row with no `before`) and touches no real one but the extra group.
  // A drink the owner adds with the same admin account during the run is deleted too: db-check warns at its start.
  if (since) out.push(await cleanMenuEdits(sb, admin, since, del))
  // Hours, PIN and Telegram rows only with `since` too: the owner's real settings changes are kept.
  if (since) {
    const ops = await del('admin_events hours/pin/telegram', sb.from('admin_events').delete({ count: 'exact' })
      .eq('actor', admin).in('kind', ['hours', 'pin', 'telegram']).gte('at', since))
      + await del('admin_events via pin', sb.from('admin_events').delete({ count: 'exact' })
        .eq('actor', test).eq('after->>via', 'pin').gte('at', since))
    out.push(`ops journal ${ops}`)
  }
  return out.join(', ')
}

type Del = (label: string, q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => Promise<number>

async function cleanMenuEdits(sb: SupabaseClient, admin: string, since: string, del: Del): Promise<string> {
  const { data: made, error } = await sb.from('admin_events').select('kind, ref').eq('actor', admin)
    .in('kind', ['product', 'modifier']).is('before', null).gte('at', since)
  if (error) throw new Error(`created rows: ${error.message}`)
  const ids = (kind: string) => made.filter((r) => r.kind === kind).map((r) => (r.ref ?? '').slice(kind.length + 1))
  const [products, modifiers] = [ids('product'), ids('modifier')]
  let n = 0
  for (const table of ['product_modifier_groups', 'product_sizes', 'product_discounts', 'products'])
    n += await del(table, sb.from(table).delete({ count: 'exact' }).in(table === 'products' ? 'id' : 'product_id', products))
  n += await del('modifiers', sb.from('modifiers').delete({ count: 'exact' }).in('id', modifiers))
  const refs = [...products.map((id) => `product:${id}`), ...modifiers.map((id) => `modifier:${id}`)]
  const journal = await del('admin_events product/modifier', sb.from('admin_events').delete({ count: 'exact' })
    .eq('actor', admin).in('kind', ['product', 'modifier']).in('ref', refs).gte('at', since))
    + await del('admin_events group', sb.from('admin_events').delete({ count: 'exact' })
      .eq('actor', admin).eq('kind', 'group').eq('ref', 'group:extra').gte('at', since))
  return `menu rows ${n}, menu journal ${journal}`
}

if (import.meta.main) console.log(`removed: ${await cleanTestData()}`)

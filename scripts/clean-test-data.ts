// Removes what db:check leaves in the working database: every order (items and events cascade) and kiosk event
// of the TESTKIOSK account, and the admin journal rows of the round-trips db:check makes and puts back.
// `since` limits the journal rows to one run, so real admin/barista edits outside it stay. Prints counts only.
// Alone: `npm run db:clean` (whole history). db:check calls it last with its own start time.
import { createClient } from '@supabase/supabase-js'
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

  // The same rows db-check.ts writes: price/pause/oat round-trip, red-arrow stop-list, latte discount.
  const journal: [string, string, string | null][] = [
    [admin, 'price', `size:${size.id}`],
    [barista, 'available', 'modifier:m-oat'],
    [barista, 'pause', null],
    [admin, 'available', 'product:red-arrow'],
    [admin, 'discount', 'product:latte'],
  ]
  const out: string[] = []
  const del = async (label: string, q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await q
    if (error) throw new Error(`${label}: ${error.message}`)
    return count ?? 0
  }
  out.push(`orders ${await del('orders', sb.from('orders').delete({ count: 'exact' }).eq('kiosk_user', test))}`)
  out.push(`kiosk_events ${await del('kiosk_events', sb.from('kiosk_events').delete({ count: 'exact' }).eq('kiosk_user', test))}`)
  let n = 0
  for (const [actor, kind, ref] of journal) {
    let q = sb.from('admin_events').delete({ count: 'exact' }).eq('actor', actor).eq('kind', kind)
    if (ref) q = q.eq('ref', ref)
    if (since) q = q.gte('at', since)
    n += await del(`admin_events ${kind} ${ref}`, q)
  }
  out.push(`admin_events ${n}`)
  return out.join(', ')
}

if (import.meta.main) console.log(`removed: ${await cleanTestData()}`)

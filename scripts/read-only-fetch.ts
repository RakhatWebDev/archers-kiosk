// `npm run db:check` without --write must not change the live database: every Supabase client it makes goes through
// readOnlyFetch, which lets reads through (GET, HEAD; PostgREST runs them in a read-only transaction) and, of the POSTs,
// only calls of the functions below, which read and write nothing (PostgREST calls a function with POST). Anything
// else (an insert, an RPC that writes, a sign-in, which creates an Auth session, an upload) is refused before it leaves.

export const READ_RPCS = ['biz_day', 'cancelled_orders', 'discounted', 'hours_open', 'hours_valid', 'next_opening', 'server_now', 'staff_pin_local'] as const

export function readOnlyAllowed(method: string, url: string): boolean {
  const m = method.toUpperCase()
  if (m === 'GET' || m === 'HEAD') return true
  if (m !== 'POST') return false
  let path: string
  try {
    path = new URL(url).pathname
  } catch {
    return false
  }
  return READ_RPCS.some((fn) => path === `/rest/v1/rpc/${fn}`)
}

export const readOnlyFetch: typeof fetch = (input, init) => {
  const req = input instanceof Request ? input : null
  const method = init?.method ?? req?.method ?? 'GET'
  const url = req ? req.url : String(input)
  if (!readOnlyAllowed(method, url)) {
    return Promise.reject(new Error(`read-only db:check refused ${method} ${url.replace(/\?.*$/, '')} (the full suite: --write)`))
  }
  return fetch(input, init)
}

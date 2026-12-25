// Supabase for the browser tests of the kiosk as guests get it (route /, live.spec.ts): the in-memory database of
// src/dev/fakeDb.ts behind the addresses supabase-js asks. The page runs its own code whole: the session, the menu read
// and its cache, the outbox. Nothing listens at API (playwright.config.ts), so what is not answered here fails.
import type { BrowserContext, Route } from '@playwright/test'
import { createFakeDb, type FakeDb } from '../src/dev/fakeDb'

const API = 'http://127.0.0.1:9'
const SESSION = 'sb-127-auth-token' // supabase-js names it after the host
export const NOON = Date.parse('2026-12-22T07:00:00Z') // a Tuesday, 12:00 in Almaty: open by the sample hours

type Call = { fn: string; args: Record<string, unknown> }
export type Backend = {
  db: FakeDb
  /** Every function the kiosk has called, in order; the refused and the unanswered ones are not here. */
  calls: Call[]
  /** The internet is gone: no request gets an answer. */
  down: boolean
  /** How many requests got none. */
  lost: number
  /** The server does not renew the kiosk's sign-in any more. */
  refuse: boolean
  /** The orders the database has got from this kiosk. */
  orders: () => Call['args'][]
}

const session = (now: number) => ({
  access_token: 'e2e', refresh_token: 'e2e', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(now / 1000) + 3600,
  user: { id: '00000000-0000-4000-8000-0000000000ff', aud: 'authenticated', role: 'authenticated', email: 'kiosk@example.com', app_metadata: { role: 'kiosk' }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' },
})

/** The server for all pages of the context, and the kiosk signed in on them. Both clocks go on from NOON. */
export async function backend(context: BrowserContext): Promise<Backend> {
  const from = Date.now(), clock = () => NOON + Date.now() - from
  const b: Backend = { db: createFakeDb({ clock, now: NOON, delay: 0 }), calls: [], down: false, lost: 0, refuse: false, orders: () => b.calls.filter((c) => c.fn === 'place_order').map((c) => c.args) }
  const answer = (route: Route, status: number, json: unknown) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } })
  await context.route(`${API}/**`, async (route) => {
    if (b.down) {
      b.lost++
      return route.abort('internetdisconnected')
    }
    const url = new URL(route.request().url()), name = url.pathname.split('/').pop()!
    if (url.pathname === '/auth/v1/token') {
      return b.refuse && url.searchParams.get('grant_type') === 'refresh_token'
        ? answer(route, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' })
        : answer(route, 200, session(clock()))
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      if (name === 'server_now') return answer(route, 200, new Date(clock()).toISOString())
      const args = (route.request().postDataJSON() ?? {}) as Call['args'], r = await b.db.rpc(name, args)
      if (r.error) return answer(route, 400, r.error)
      b.calls.push({ fn: name, args })
      return answer(route, 200, r.data)
    }
    const r = await b.db.from(name).select('*')
    return answer(route, r.error ? 404 : 200, r.error ?? r.data)
  })
  await context.clock.install({ time: NOON })
  await context.addInitScript(([key, value]) => {
    if (localStorage.getItem('e2e')) return // once: a page opened later finds what the kiosk has made of it
    localStorage.setItem('e2e', '1')
    localStorage.setItem(key, value)
  }, [SESSION, JSON.stringify(session(NOON))] as const)
  return b
}

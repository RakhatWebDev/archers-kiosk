import { afterEach, describe, expect, it, vi } from 'vitest'
import { readOnlyAllowed, readOnlyFetch } from './read-only-fetch.ts'

const BASE = 'https://abcdefghijklmnop.supabase.co'

describe('readOnlyAllowed', () => {
  it('lets reads through', () => {
    expect(readOnlyAllowed('GET', `${BASE}/rest/v1/settings?select=key,value`)).toBe(true)
    expect(readOnlyAllowed('head', `${BASE}/rest/v1/orders?select=*`)).toBe(true)
    expect(readOnlyAllowed('GET', `${BASE}/storage/v1/bucket/menu-photos`)).toBe(true)
  })

  it('lets the functions that only read be called', () => {
    for (const fn of ['biz_day', 'cancelled_orders', 'discounted', 'hours_open', 'hours_valid', 'next_opening', 'server_now', 'staff_pin_local'])
      expect(readOnlyAllowed('POST', `${BASE}/rest/v1/rpc/${fn}`), fn).toBe(true)
  })

  it('refuses every RPC that writes, and lookalike paths', () => {
    for (const fn of ['place_order', 'heartbeat', 'log_kiosk_event', 'set_available', 'set_discount', 'ops_tick', 'tg_test',
      'staff_set_available', 'save_product', 'biz_day_x', 'biz_day/x'])
      expect(readOnlyAllowed('POST', `${BASE}/rest/v1/rpc/${fn}`), fn).toBe(false)
    expect(readOnlyAllowed('POST', `${BASE}/rest/v1/x/rpc/biz_day`)).toBe(false)
  })

  it('refuses table writes, sign-ins and uploads', () => {
    expect(readOnlyAllowed('POST', `${BASE}/rest/v1/orders`)).toBe(false)
    expect(readOnlyAllowed('PATCH', `${BASE}/rest/v1/settings?key=eq.kiosk_paused`)).toBe(false)
    expect(readOnlyAllowed('DELETE', `${BASE}/rest/v1/orders?id=eq.1`)).toBe(false)
    expect(readOnlyAllowed('PUT', `${BASE}/rest/v1/settings`)).toBe(false)
    expect(readOnlyAllowed('POST', `${BASE}/auth/v1/token?grant_type=password`)).toBe(false)
    expect(readOnlyAllowed('POST', `${BASE}/storage/v1/object/menu-photos/x.jpg`)).toBe(false)
    expect(readOnlyAllowed('POST', 'not a url')).toBe(false)
  })
})

describe('readOnlyFetch', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('passes an allowed request on and refuses the rest without sending them', async () => {
    const sent = vi.fn(async () => new Response('[]'))
    vi.stubGlobal('fetch', sent)
    await readOnlyFetch(`${BASE}/rest/v1/settings`)
    await readOnlyFetch(`${BASE}/rest/v1/rpc/biz_day`, { method: 'POST', body: '{}' })
    await expect(readOnlyFetch(`${BASE}/rest/v1/rpc/place_order`, { method: 'POST' })).rejects.toThrow('read-only db:check refused POST')
    await expect(readOnlyFetch(new Request(`${BASE}/rest/v1/orders`, { method: 'POST', body: '{}' }))).rejects.toThrow('refused POST')
    expect(sent).toHaveBeenCalledTimes(2)
  })
})

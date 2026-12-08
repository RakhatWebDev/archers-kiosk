import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The Supabase glue against a fake client: what the heartbeat and the error reporter actually send.
const rpc = vi.fn(async (_fn: string, _args?: Record<string, unknown>) => ({ data: null, error: null }))
vi.mock('./lib/supabase', () => {
  // every select fails: refresh() gives up and the test sees only RPCs
  const q: Record<string, unknown> = {
    select: () => q, in: () => q,
    then: (done: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { code: 'x', message: 'offline' } }).then(done),
  }
  return { supabase: { auth: { getSession: async () => ({ data: { session: {} } }) }, rpc, from: () => q } }
})

let store: Map<string, string>
beforeEach(() => {
  vi.resetModules()
  rpc.mockClear()
  store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  vi.stubGlobal('location', { hash: '', pathname: '/' })
  vi.stubGlobal('document', { querySelector: () => ({ getAttribute: () => '/assets/index-Ab12.js' }) })
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('removeEventListener', () => {})
  vi.useFakeTimers({ now: Date.parse('2026-12-08T10:00:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1])

it('beats at start and every SYNC_MS with the build, the outbox and the last client error', async () => {
  const sync = await import('./sync')
  const stop = sync.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('heartbeat')).toEqual([{ p_device: 'kiosk-1', p_version: 'index-Ab12.js', p_pending: 0, p_error: null }])

  sync.reportError(new Error('boom'), 'test')
  const at = new Date().toISOString()
  await vi.advanceTimersByTimeAsync(sync.SYNC_MS)
  expect(calls('heartbeat')).toHaveLength(2)
  expect(calls('heartbeat')[1]).toMatchObject({ p_error: at })
  stop()
})

it('reports at most 5 client errors per page load, short and without the order; staff pages report none', async () => {
  const sync = await import('./sync')
  for (let i = 0; i < 7; i++) sync.reportError(i === 0 ? new Error('x'.repeat(300)) : `e${i}`, 'window')
  await vi.advanceTimersByTimeAsync(0)
  const sent = calls('log_kiosk_event')
  expect(sent).toHaveLength(5)
  expect(sent[0]).toEqual({ p_kind: 'client_error', p_order: null, p_detail: { where: 'window', msg: `Error: ${'x'.repeat(193)}` } })
  expect(sent.slice(1).map((a) => (a!.p_detail as { msg: string }).msg)).toEqual(['e1', 'e2', 'e3', 'e4'])

  vi.resetModules()
  vi.stubGlobal('location', { hash: '#/admin', pathname: '/' })
  const admin = await import('./sync')
  admin.reportError(new Error('x'), 'render')
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('log_kiosk_event')).toHaveLength(5)
})

it('sends the kiosk number with the order', async () => {
  const { setMenu, SEED, lineKey } = await import('./data')
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) })
  const sync = await import('./sync')
  sync.accept({ lines: [{ key: lineKey('latte', 0, []), pid: 'latte', size: 0, mods: [], qty: 1, at: Date.now() }], name: '', here: true, note: '', no: 7 })
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('place_order')[0]).toMatchObject({ p_kiosk_no: 7 })
})

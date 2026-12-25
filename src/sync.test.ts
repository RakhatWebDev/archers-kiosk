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
  rpc.mockReset()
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

it('a full storage: accept answers null and queues nothing, logEvent and reportError do not throw', async () => {
  const { setMenu, SEED, lineKey } = await import('./data')
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: () => { throw new DOMException('quota', 'QuotaExceededError') },
    removeItem: (k: string) => store.delete(k),
  })
  const sync = await import('./sync')
  const line = { key: lineKey('latte', 0, []), pid: 'latte', size: 0, mods: [], qty: 1, at: Date.now() }
  expect(sync.accept({ lines: [line], name: '', here: true, note: '' })).toBeNull()
  expect(sync.getStatus().pending).toBe(0)
  expect(sync.logEvent('not_accepted', null, { reason: 'timeout' })).toBe(false)
  expect(() => sync.reportError(new Error('x'), 'accept', { reason: 'storage_full' })).not.toThrow()
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('place_order')).toEqual([])
  expect(store.has('ak.outbox.v1')).toBe(false)
})

it('a blocked storage: accept answers null and nothing is written over the outbox', async () => {
  const { setMenu, SEED, lineKey } = await import('./data')
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) })
  const sync = await import('./sync')
  const line = { key: lineKey('latte', 0, []), pid: 'latte', size: 0, mods: [], qty: 1, at: Date.now() }
  const queued = sync.accept({ lines: [line], name: '', here: true, note: '' })
  const before = store.get('ak.outbox.v1')
  rpc.mockImplementation(async () => { throw new Error('offline') })
  await vi.advanceTimersByTimeAsync(0)
  const set = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => { throw new DOMException('denied', 'SecurityError') }, setItem: set, removeItem: () => {} })
  expect(sync.accept({ lines: [line], name: '', here: true, note: '' })).toBeNull()
  expect(sync.logEvent('not_accepted', null, {})).toBe(false)
  sync.sync()
  await vi.advanceTimersByTimeAsync(0)
  expect(set).not.toHaveBeenCalled()
  expect(JSON.parse(before!)[0].id).toBe(queued)
})

it('orders this build cannot read are kept, not sent, and counted as pending', async () => {
  const newer = { id: '00000000-0000-4000-8000-00000000000c', fn: 'place_order', args: { p_id: '00000000-0000-4000-8000-00000000000c', p_future: 1 } }
  store.set('ak.outbox.v1', JSON.stringify([newer]))
  const sync = await import('./sync')
  expect(sync.getStatus().pending).toBe(1)
  expect(sync.logEvent('not_accepted', null, { reason: 'x' })).toBe(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('place_order')).toEqual([])
  expect(calls('log_kiosk_event')).toHaveLength(1)
  expect(JSON.parse(store.get('ak.outbox.v1')!)).toEqual([newer])
  expect(sync.getStatus().pending).toBe(1)
})

it('reportError carries a known reason', async () => {
  const sync = await import('./sync')
  sync.reportError(new Error('outbox write failed'), 'accept', { reason: 'storage_full' })
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('log_kiosk_event')).toEqual([
    { p_kind: 'client_error', p_order: null, p_detail: { where: 'accept', msg: 'Error: outbox write failed', reason: 'storage_full' } },
  ])
})

const PIN = { salt: 'c2FsdHNhbHRzYWx0c2FsdA==', iterations: 210000, hash: 'aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g=' }
const answer = (fn: string, r: { data: unknown; error: unknown }) =>
  rpc.mockImplementation((async (f: string) => (f === fn ? r : { data: null, error: null })) as never)

it('caches the staff PIN record on every re-read; null (no PIN) clears it, a failed read keeps it', async () => {
  answer('staff_pin_local', { data: PIN, error: null })
  const sync = await import('./sync')
  expect(sync.getPinLocal()).toBeNull()
  sync.sync()
  await vi.advanceTimersByTimeAsync(0)
  expect(calls('staff_pin_local')).toHaveLength(1)
  expect(sync.getPinLocal()).toEqual(PIN)
  expect(JSON.parse(store.get('ak.pin.v1')!)).toEqual(PIN)

  // an old DB (no such function) or no network: the kiosk keeps the PIN it knows
  answer('staff_pin_local', { data: null, error: { code: 'PGRST202', message: 'not found' } })
  sync.sync()
  await vi.advanceTimersByTimeAsync(0)
  expect(sync.getPinLocal()).toEqual(PIN)

  // the admin has not set a PIN (or a record the kiosk cannot use): none
  answer('staff_pin_local', { data: { ...PIN, iterations: 5 }, error: null })
  sync.sync()
  await vi.advanceTimersByTimeAsync(0)
  expect(sync.getPinLocal()).toBeNull()
  expect(store.has('ak.pin.v1')).toBe(false)
})

it('a corrupt PIN cache reads as no PIN', async () => {
  store.set('ak.pin.v1', '{"salt":1}')
  const sync = await import('./sync')
  expect(sync.getPinLocal()).toBeNull()
  store.set('ak.pin.v1', 'not json')
  expect(sync.getPinLocal()).toBeNull()
})

it('staff writes: the server answer, offline, or an error; an ok re-reads the menu', async () => {
  const sync = await import('./sync')
  const args = { p_pin: '1234', p_kind: 'product', p_id: 'latte', p_available: false }

  answer('staff_set_available', { data: { status: 'ok' }, error: null })
  const ok = sync.staffCall('staff_set_available', args)
  await vi.advanceTimersByTimeAsync(0)
  expect(await ok).toBe('ok')
  expect(calls('staff_set_available')).toEqual([args])
  expect(calls('server_now').length).toBeGreaterThan(0) // the re-read ran

  for (const [r, want] of [
    [{ data: { status: 'pin' }, error: null }, 'pin'],
    [{ data: { status: 'pin_locked' }, error: null }, 'pin_locked'],
    [{ data: { status: 'what' }, error: null }, 'error'],
    [{ data: null, error: { code: '42501', message: 'forbidden' } }, 'error'],
    // supabase-js answers a failed fetch with an error that has no code
    [{ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }, 'offline'],
  ] as const) {
    answer('staff_set_override', r)
    const p = sync.staffCall('staff_set_override', { p_pin: '1234', p_override: null })
    await vi.advanceTimersByTimeAsync(0)
    expect(await p, JSON.stringify(r)).toBe(want)
  }

  // no answer in time
  rpc.mockImplementation((() => new Promise(() => {})) as never)
  const slow = sync.staffCall('staff_set_override', { p_pin: '1234', p_override: null })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await slow).toBe('offline')
})

it('an order the owner cancels or puts back in the admin follows on the iPad, and the screens hear of it', async () => {
  const { list, mark, record, snapshot } = await import('./orders'), { addLine } = await import('./data')
  const sync = await import('./sync'), heard = vi.fn()
  record(snapshot({ id: 'a', name: '', here: true, note: '', lines: addLine([], 'latte', 0, []) }))
  mark('a', 'accepted')
  sync.subscribe(heard)
  const ask = async (r: { data: unknown; error: unknown }) => { answer('cancelled_orders', r); sync.sync(); await vi.advanceTimersByTimeAsync(0) }
  await ask({ data: [{ id: 'a', cancelled: true }], error: null })
  expect(list()[0].status).toBe('cancelled')
  expect(heard).toHaveBeenCalledTimes(1)
  await ask({ data: null, error: { code: 'PGRST202', message: 'an older database' } })
  expect(list()[0].status).toBe('cancelled')
  await ask({ data: [{ id: 'a', cancelled: false }], error: null })
  expect(list()[0].status).toBe('accepted')
})

it('what the server said before the barista cancelled an order does not put it back', async () => {
  const { list, mark, record, snapshot } = await import('./orders'), { addLine } = await import('./data')
  const sync = await import('./sync'), late: ((r: unknown) => void)[] = []
  record(snapshot({ id: 'a', name: '', here: true, note: '', lines: addLine([], 'latte', 0, []) }))
  mark('a', 'accepted')
  rpc.mockImplementation(((fn: string) => fn === 'cancelled_orders' ? new Promise((done) => late.push(done))
    : Promise.resolve({ data: fn === 'staff_cancel_order' ? { status: 'ok' } : null, error: null })) as never)
  sync.sync()
  await vi.advanceTimersByTimeAsync(0)
  expect(await sync.staffCall('staff_cancel_order', { p_id: 'a' })).toBe('ok')
  mark('a', 'cancelled')
  late[0]({ data: [{ id: 'a', cancelled: false }], error: null })
  await vi.advanceTimersByTimeAsync(0)
  expect(list()[0].status).toBe('cancelled')
})

it('sends the moment of acceptance (server clock) with the order; a database without it gets the order without it', async () => {
  const { setMenu, SEED, lineKey, setClockOffset } = await import('./data')
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) })
  setClockOffset(-60_000)   // the iPad runs a minute fast
  const sync = await import('./sync')
  rpc.mockImplementation(async (_fn, args) => (args && 'p_accepted_at' in args
    ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } as never
    : { data: { status: 'ok' }, error: null } as never))
  sync.accept({ lines: [{ key: lineKey('latte', 0, []), pid: 'latte', size: 0, mods: [], qty: 1, at: Date.now() }], name: '', here: true, note: '' })
  await vi.advanceTimersByTimeAsync(0)
  const sent = calls('place_order')
  expect(sent).toHaveLength(2)
  expect(sent[0]).toMatchObject({ p_accepted_at: '2026-12-08T09:59:00.000Z' })
  expect(sent[1]).not.toHaveProperty('p_accepted_at')
  expect(sync.getStatus().pending).toBe(0)
  setClockOffset(0)
})

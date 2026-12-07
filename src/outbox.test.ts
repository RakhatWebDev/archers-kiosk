import { afterEach, expect, it, vi } from 'vitest'
import { lineKey, SEED, setMenu, type CartLine, type Menu } from './data'
import { parseOutbox, pushJob, rpcArgs, settle, uuid, within, type Answer, type EventArgs, type Job } from './outbox'

afterEach(() => setMenu(SEED))

/** The prototype menu with server size ids: 1000 + the size's index. */
const IDS: Menu = { ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) }
const AT = Date.UTC(2026, 11, 7, 7, 30) // Mon 12:30 Almaty
const latte = (mods: string[], qty: number): CartLine => ({ key: lineKey('latte', 1, mods), pid: 'latte', size: 1, mods, qty, at: AT })
setMenu(IDS)
const ARGS = rpcArgs({ id: 'X', lines: [latte(['m-oat', 's-caramel'], 1)], name: '', here: true, note: '' })
setMenu(SEED)
const A = '00000000-0000-4000-8000-00000000000a'
const job: Job = { id: A, fn: 'place_order', args: { ...ARGS, p_id: A, p_expected_total: 2230 } }
const answer = (data: unknown, error: { code: string; message: string } | null = null): Answer => ({ data, error })
const fetchFailed = answer(null, { code: '', message: 'TypeError: Failed to fetch' })

it('makes v4 uuids', () => {
  const a = uuid()
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(uuid()).not.toBe(a)
})

it('builds place_order arguments', () => {
  const o = { id: 'X', lines: [latte(['s-caramel', 'm-oat'], 2)], name: ' Анна ', here: false, note: '' }
  setMenu(IDS)
  expect(rpcArgs(o)).toEqual({
    p_id: 'X', p_lines: [{ product_id: 'latte', size_id: 1001, modifier_ids: ['s-caramel', 'm-oat'], qty: 2, priced_at: '2026-12-07T07:30:00.000Z' }],
    p_name: 'Анна', p_here: false, p_comment: null, p_expected_total: 4460,
  })
  // a recovered order sends the total its barista card showed, not the current menu's
  expect(rpcArgs({ ...o, total: 4200 }).p_expected_total).toBe(4200)
  setMenu(SEED)
  expect(() => rpcArgs(o)).toThrow()
})

it('within gives up on a call that hangs', async () => {
  vi.useFakeTimers()
  const hung = within(3000, new Promise(() => {}))
  vi.advanceTimersByTime(3000)
  expect(await hung).toBe('timeout')
  expect(await within(3000, Promise.resolve(1))).toBe(1)
  vi.useRealTimers()
})

it('reads only well-formed jobs', () => {
  for (const s of [null, '', '{', '{}']) expect(parseOutbox(s)).toEqual([])
  const ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'unavailable', p_order: A, p_detail: {} } }
  const list = [
    job, { id: 1, fn: 'place_order', args: {} }, { id: 'x', fn: 'drop_table', args: {} }, null, { id: 'y', fn: 'log_kiosk_event' },
    { id: 'x', fn: 'place_order', args: {} }, { ...job, id: uuid() }, { id: uuid(), fn: 'log_kiosk_event', args: {} }, ev,
    // One broken rule each. PostgREST answers these with PGRST202 or 22P02, which settle keeps: they would block every later order.
    { ...job, args: { ...job.args, p_extra: 1 } }, { ...job, args: { ...job.args, p_comment: undefined, p_note: null } },
    { ...job, id: 'x', args: { ...job.args, p_id: 'x' } }, { ...job, args: { ...job.args, p_lines: 'x' } },
    { ...job, args: { ...job.args, p_here: 'maybe' } }, { ...job, args: { ...job.args, p_expected_total: 22.3 } },
    { ...ev, args: { ...ev.args, p_kind: 'drop' } }, { ...ev, args: { ...ev.args, p_order: 'x' } }, { ...ev, args: { ...ev.args, p_detail: 'x' } },
  ]
  expect(parseOutbox(JSON.stringify(list))).toEqual([job, ev])
})

it('carries priced_at per line; a job queued by an older build (no priced_at) still parses', () => {
  expect(job.args.p_lines[0].priced_at).toBe(new Date(AT).toISOString())
  expect(Object.keys(job.args)).toHaveLength(6)
  const old: Job = { ...job, id: uuid(), args: { ...job.args, p_lines: job.args.p_lines.map(({ product_id, size_id, modifier_ids, qty }) => ({ product_id, size_id, modifier_ids, qty })) } }
  old.args.p_id = old.id
  expect('priced_at' in old.args.p_lines[0]).toBe(false)
  expect(parseOutbox(JSON.stringify([old, job]))).toEqual([old, job])
})

it('a not_accepted event is well-formed and settles like any event', () => {
  const ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'not_accepted', p_order: A, p_detail: { reason: 'show_timeout' } } }
  expect(parseOutbox(JSON.stringify([ev]))).toEqual([ev])
  // an old DB refuses the unknown kind with 22023: the event is dropped, not retried forever
  expect(settle(ev, answer(null, { code: '22023', message: 'invalid_input: kind' }))).toEqual({ keep: null, log: null, stop: false })
})

it('a stored mismatch (the server kept the kiosk\'s total) leaves the outbox', () => {
  expect(settle(job, answer({ status: 'ok', id: A, number: 2, total: 2230, mismatch: true, biz_day: '2026-12-02' })))
    .toEqual({ keep: null, log: null, stop: false })
})

it('keeps the newest 200 jobs', () => {
  const jobs = Array.from({ length: 201 }, (): Job => ({ ...job, id: uuid() }))
  const list = jobs.reduce<Job[]>((l, j) => pushJob(l, j), [])
  expect(list).toHaveLength(200)
  expect(list[0]).toBe(jobs[1])
})

it('a recorded order leaves the outbox', () => {
  expect(settle(job, answer({ status: 'ok', id: A, number: 1, total: 2230, biz_day: '2026-12-02' })))
    .toEqual({ keep: null, log: null, stop: false })
})

it('keeps the order on network, session, timeout, rate-limit, auth and unknown answers', () => {
  for (const a of [
    'no_session', 'timeout', fetchFailed,
    answer(null, { code: '42501', message: 'permission denied for function place_order' }),
    answer(null, { code: 'PGRST301', message: 'JWT expired' }),
    answer({ status: 'rate_limited' }), answer({ status: 'weird' }), answer(null),
  ] as Answer[]) {
    const s = settle(job, a)
    expect(s.keep, JSON.stringify(a)).toBe(job)
    expect(s).toEqual({ keep: job, log: null, stop: true })
  }
})

it('resends once with the server total', () => {
  const first = settle(job, answer({ status: 'price_changed', total: 2300, lines: [{ index: 0, unit_price: 2300 }] }))
  expect(first).toEqual({
    keep: { ...job, repriced: true, args: { ...job.args, p_expected_total: 2300 } },
    log: { p_kind: 'price_changed', p_order: A, p_detail: { was: 2230, now: 2300 } },
    stop: false,
  })
  expect(settle(first.keep!, answer({ status: 'price_changed', total: 2400, lines: [{ index: 0, unit_price: 2400 }] }))).toEqual({
    keep: null, log: { p_kind: 'price_changed', p_order: A, p_detail: { was: 2300, now: 2400, dropped: true } }, stop: false,
  })
})

it('drops sold-out, paused and invalid orders and logs why', () => {
  const dropped = (p_kind: EventArgs['p_kind'], p_detail: object) => ({ keep: null, log: { p_kind, p_order: A, p_detail }, stop: false })
  expect(settle(job, answer({ status: 'unavailable', product_ids: ['latte'], modifier_ids: ['m-oat'] })))
    .toEqual(dropped('unavailable', { product_ids: ['latte'], modifier_ids: ['m-oat'] }))
  expect(settle(job, answer({ status: 'paused' }))).toEqual(dropped('send_failed', { reason: 'paused' }))
  expect(settle(job, answer(null, { code: '22023', message: 'invalid_input: name' })))
    .toEqual(dropped('send_failed', { reason: '22023 invalid_input: name' }))
})

it('event jobs leave on success or bad input, stay otherwise', () => {
  const ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'send_failed', p_order: A, p_detail: { reason: 'paused' } } }
  for (const a of [answer(null), answer(null, { code: '22023', message: 'invalid_input: detail' })]) {
    expect(settle(ev, a)).toEqual({ keep: null, log: null, stop: false })
  }
  for (const a of ['no_session', fetchFailed] as Answer[]) {
    const s = settle(ev, a)
    expect(s.keep).toBe(ev)
    expect(s).toEqual({ keep: ev, log: null, stop: true })
  }
})

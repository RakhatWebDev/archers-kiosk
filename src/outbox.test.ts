import { afterEach, expect, it, vi } from 'vitest'
import { lineKey, SEED, setMenu, type CartLine, type Menu } from './data'
import {
  DETAIL_MAX, MAX_ATTEMPTS, drain, jsonbBytes, orderFailed, parseOutbox, pushJob, rpcArgs, settle, uuid, within, type Answer, type EventArgs,
  type Job, type PlaceArgs,
} from './outbox'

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
  expect(settle(ev, answer(null, { code: '22023', message: 'invalid_input: kind' }))).toEqual({ keep: null, log: [], stop: false })
})

it('a stored mismatch (the server kept the kiosk\'s total) leaves the outbox', () => {
  expect(settle(job, answer({ status: 'ok', id: A, number: 2, total: 2230, mismatch: true, biz_day: '2026-12-02' })))
    .toEqual({ keep: null, log: [], stop: false })
})

const event = (p_kind: EventArgs['p_kind'] = 'unavailable', p_detail: Record<string, unknown> = {}): Job =>
  ({ id: uuid(), fn: 'log_kiosk_event', args: { p_kind, p_order: A, p_detail } })
const order = (): Job => { const id = uuid(); return { ...job, id, args: { ...job.args, p_id: id } } }
const fill = (jobs: Job[]) => jobs.reduce<Job[]>((l, j) => pushJob(l, j), [])

it('past 200 jobs the oldest event goes, never an order', () => {
  const events = Array.from({ length: 200 }, () => event())
  const o = order()
  const list = pushJob(fill(events), o)
  expect(list).toHaveLength(200)
  expect(list).toEqual([...events.slice(1), o])
  // plain events alone keep the newest 200
  const more = Array.from({ length: 201 }, () => event())
  expect(fill(more)).toEqual(more.slice(1))
})

it('keeps every order however many queue up; an event beyond the cap goes', () => {
  const orders = Array.from({ length: 250 }, order)
  const list = pushJob(fill(orders), event())
  expect(list).toEqual(orders)
  // events mixed between orders: only the oldest events leave
  const e1 = event(), e2 = event(), o1 = order()
  expect(pushJob([e1, o1, e2], order(), 3)).toEqual([o1, e2, expect.objectContaining({ fn: 'place_order' })])
})

it('never evicts a send_failed holding a refused order; one without the order can go', () => {
  const whole = event('send_failed', { reason: '22023 x', order: job.args })
  const sliced = event('send_failed', { reason: '22023 x', part: 1, parts: 2, order_json: '{' })
  const bare = event('send_failed', { reason: '42501 forbidden' })
  const later = Array.from({ length: 200 }, () => event())
  const list = fill([whole, sliced, bare, ...later])
  expect(list).toHaveLength(200)
  expect(list.slice(0, 2)).toEqual([whole, sliced])
  expect(list).not.toContain(bare)
  expect(list.at(-1)).toBe(later.at(-1))
})

it('a recorded order leaves the outbox', () => {
  expect(settle(job, answer({ status: 'ok', id: A, number: 1, total: 2230, biz_day: '2026-12-02' })))
    .toEqual({ keep: null, log: [], stop: false })
})

it('stops the run, job untouched, on network, session, timeout and rate-limit answers', () => {
  for (const a of ['no_session', 'timeout', fetchFailed, answer({ status: 'rate_limited' })] as Answer[]) {
    const s = settle(job, a)
    expect(s.keep, JSON.stringify(a)).toBe(job)
    expect(s).toEqual({ keep: job, log: [], stop: true })
  }
})

it('keeps an accepted order on paused, unavailable, auth, unknown and empty answers, counting attempts', () => {
  for (const a of [
    answer({ status: 'paused' }), answer({ status: 'unavailable', product_ids: ['latte'], modifier_ids: ['m-oat'] }),
    answer(null, { code: '42501', message: 'permission denied for function place_order' }),
    answer(null, { code: 'PGRST202', message: 'Could not find the function' }), answer({ status: 'weird' }), answer(null),
  ] as Answer[]) {
    expect(settle(job, a), JSON.stringify(a)).toEqual({ keep: { ...job, attempts: 1 }, log: [], stop: false })
  }
  expect(settle({ ...job, attempts: 2 }, answer({ status: 'paused' })).keep).toEqual({ ...job, attempts: 3 })
})

it('the fifth failed attempt logs send_failed once; the order stays', () => {
  let j: Job = job
  const logs: unknown[] = []
  for (let i = 0; i < 8; i++) {
    const s = settle(j, answer(null, { code: '42501', message: 'forbidden' }))
    logs.push(...s.log)
    j = s.keep!
  }
  expect(MAX_ATTEMPTS).toBe(5)
  expect(j).toEqual({ ...job, attempts: 8 })
  expect(logs).toEqual([{ p_kind: 'send_failed', p_order: A, p_detail: { reason: '42501 forbidden' } }])
  expect(settle({ ...job, attempts: 4 }, answer({ status: 'unavailable' })).log)
    .toEqual([{ p_kind: 'send_failed', p_order: A, p_detail: { reason: 'unavailable' } }])
})

it('resends with the server total; a second disagreement keeps the order too', () => {
  const first = settle(job, answer({ status: 'price_changed', total: 2300, lines: [{ index: 0, unit_price: 2300 }] }))
  expect(first).toEqual({
    keep: { ...job, repriced: true, args: { ...job.args, p_expected_total: 2300 } },
    log: [{ p_kind: 'price_changed', p_order: A, p_detail: { was: 2230, now: 2300 } }],
    stop: false,
  })
  expect(settle(first.keep!, answer({ status: 'price_changed', total: 2400, lines: [{ index: 0, unit_price: 2400 }] }))).toEqual({
    keep: { ...job, repriced: true, attempts: 1, args: { ...job.args, p_expected_total: 2400 } },
    log: [{ p_kind: 'price_changed', p_order: A, p_detail: { was: 2300, now: 2400 } }],
    stop: false,
  })
  // a total that would make the job malformed (parseOutbox would drop it) is not taken
  expect(settle(job, answer({ status: 'price_changed', total: 'x' }))).toEqual({ keep: { ...job, attempts: 1 }, log: [], stop: false })
})

it('only bad input (22023) drops an order, logging the whole order', () => {
  expect(settle(job, answer(null, { code: '22023', message: 'invalid_input: name' }))).toEqual({
    keep: null,
    log: [{ p_kind: 'send_failed', p_order: A, p_detail: { reason: '22023 invalid_input: name', order: job.args } }],
    stop: false,
  })
})

it('event jobs leave on success or bad input, stop on the network, retry other errors up to 5 times', () => {
  const ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'send_failed', p_order: A, p_detail: { reason: 'paused' } } }
  for (const a of [answer(null), answer(null, { code: '22023', message: 'invalid_input: detail' })]) {
    expect(settle(ev, a)).toEqual({ keep: null, log: [], stop: false })
  }
  for (const a of ['no_session', fetchFailed] as Answer[]) {
    const s = settle(ev, a)
    expect(s.keep).toBe(ev)
    expect(s).toEqual({ keep: ev, log: [], stop: true })
  }
  const denied = answer(null, { code: '42501', message: 'forbidden' })
  expect(settle(ev, denied)).toEqual({ keep: { ...ev, attempts: 1 }, log: [], stop: false })
  // an event is not an order: after the fifth refusal it goes, without a send_failed about itself
  expect(settle({ ...ev, attempts: 4 }, denied)).toEqual({ keep: null, log: [], stop: false })
})

it('a server that is down or restarting (transient codes) keeps every job as it was and counts nothing', () => {
  const ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'not_accepted', p_order: A, p_detail: { reason: 'timeout' } } }
  for (const code of ['PGRST000', 'PGRST002', 'PGRST003', 'PGRST301', '57014', '57P01', '40001', '53300', '08006'])
    for (const j of [job, ev, { ...ev, attempts: 4 }]) {
      const s = settle(j, answer(null, { code, message: 'x' }))
      expect(s.keep, code).toBe(j)
      expect(s, code).toEqual({ keep: j, log: [], stop: false })
    }
})

it('a send_failed that holds a refused order is never dropped, whatever the refusal', () => {
  const [held] = orderFailed(job.args, '22023 invalid_input: name')
  let ev: Job = { id: uuid(), fn: 'log_kiosk_event', args: held }
  for (const code of ['42501', '22023', 'PGRST202', '22P02', '42501', '42501', '42501']) {
    const s = settle(ev, answer(null, { code, message: 'x' }))
    expect(s.keep, code).not.toBeNull()
    ev = s.keep!
  }
  expect(ev.attempts).toBe(7)
  expect(settle(ev, answer(null))).toEqual({ keep: null, log: [], stop: false })
})

// what Postgres prints for these values as jsonb (checked with psql: select octet_length(v::jsonb::text))
it('measures p_detail the way log_kiosk_event does', () => {
  expect(jsonbBytes({ a: 1, b: [1, 'x'], c: { d: null }, e: [], f: {} })).toBe('{"a": 1, "b": [1, "x"], "c": {"d": null}, "e": [], "f": {}}'.length)
  expect(jsonbBytes({ name: 'Әлия "Ә"\n' })).toBe(29)
  expect(jsonbBytes({ a: undefined, b: true })).toBe('{"b": true}'.length)
})

it('a refused order too big for one event is logged in slices that each fit and join back to the order', () => {
  const big: PlaceArgs = {
    ...job.args, p_name: 'Әлия'.repeat(6), p_comment: 'без сахара, "погорячее"\n'.repeat(4), p_kiosk_no: 12,
    p_lines: Array.from({ length: 30 }, (_, i) => ({
      product_id: `p-${i}abcdef`, size_id: 100_000 + i, modifier_ids: ['m-1a2b3c4d', 'm-5e6f7a8b', 'm-9c0d1e2f'], qty: 20,
      priced_at: new Date(AT).toISOString(),
    })),
  }
  const reason = `22023 ${'invalid_input: lines '.repeat(20)}`
  const events = orderFailed(big, reason)
  expect(events.length).toBeGreaterThan(2)
  for (const [i, e] of events.entries()) {
    expect(e).toMatchObject({ p_kind: 'send_failed', p_order: A, p_detail: { reason: reason.slice(0, 100), part: i + 1, parts: events.length } })
    expect(jsonbBytes(e.p_detail)).toBeLessThanOrEqual(DETAIL_MAX)
  }
  expect(JSON.parse(events.map((e) => e.p_detail.order_json).join(''))).toEqual(big)
  // and settle logs all of them for a 22023 order
  expect(settle({ ...job, args: big }, answer(null, { code: '22023', message: 'invalid_input: lines '.repeat(20) })).log).toEqual(events)
})

it('an old-build job whose price keeps moving logs price_changed only until the fifth time, then send_failed once', () => {
  let j: Job = job
  const logs: string[] = []
  for (let i = 0; i < 9; i++) {
    const s = settle(j, answer({ status: 'price_changed', total: 2300 + i }))
    logs.push(...s.log.map((e) => e.p_kind))
    j = s.keep!
  }
  expect(logs).toEqual(['price_changed', 'price_changed', 'price_changed', 'price_changed', 'price_changed', 'send_failed'])
  expect(j).toMatchObject({ repriced: true, attempts: 8, args: { p_expected_total: 2308 } })
})

it('client_error events and the kiosk number are well-formed; attempts must be a count', () => {
  const ce: Job = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'client_error', p_order: null, p_detail: { where: 'window', msg: 'x' } } }
  const numbered: Job = { ...job, id: uuid(), attempts: 3, args: { ...job.args, p_kiosk_no: 12 } }
  numbered.args.p_id = numbered.id
  expect(parseOutbox(JSON.stringify([ce, numbered]))).toEqual([ce, numbered])
  for (const bad of [{ ...numbered, attempts: -1 }, { ...numbered, attempts: 1.5 }, { ...numbered, args: { ...numbered.args, p_kiosk_no: 'x' } },
    { ...numbered, args: { ...numbered.args, p_kiosk_no: 0 } }])
    expect(parseOutbox(JSON.stringify([bad])), JSON.stringify(bad)).toEqual([])
  setMenu(IDS)
  expect(rpcArgs({ id: 'X', lines: [latte([], 1)], name: '', here: true, note: '', no: 7 }).p_kiosk_no).toBe(7)
  expect('p_kiosk_no' in rpcArgs({ id: 'X', lines: [latte([], 1)], name: '', here: true, note: '' })).toBe(false)
})

/** An outbox in memory and a server that answers per job. */
function harness(jobs: Job[], reply: (j: Job, n: number) => Answer) {
  let list = jobs
  const calls: string[] = []
  const io = {
    read: () => list,
    write: (l: Job[]) => void (list = l),
    call: async (j: Job) => {
      calls.push(j.fn === 'place_order' ? j.id : `${j.fn}:${j.args.p_kind}`)
      return reply(j, calls.length)
    },
  }
  return { io, calls, list: () => list }
}
const B = '00000000-0000-4000-8000-00000000000b'
const jobB: Job = { ...job, id: B, args: { ...job.args, p_id: B } }
const ok = answer({ status: 'ok' })

it('a stuck job at the head does not hold back the ones behind it', async () => {
  const h = harness([job, jobB], (j) => (j.id === A ? answer(null, { code: '42501', message: 'forbidden' }) : ok))
  await drain(h.io)
  expect(h.calls).toEqual([A, B])
  expect(h.list()).toEqual([{ ...job, attempts: 1 }])
})

it('an order for a drink the owner just stop-listed or archived: an old server\'s answer keeps it, the rest go out', async () => {
  const h = harness([job, jobB], (j) => (j.id === A ? answer({ status: 'unavailable', product_ids: ['latte'] }) : ok))
  await drain(h.io)
  expect(h.calls).toEqual([A, B])
  expect(h.list()).toEqual([{ ...job, attempts: 1 }])
  // the next run tries it again; today's server stores it
  const again = harness(h.list(), () => ok)
  await drain(again.io)
  expect(again.list()).toEqual([])
})

it('a run calls each job once, re-sends a just-repriced order at once, and stops on the network', async () => {
  const h = harness([job, jobB], (_, n) => (n === 1 ? answer({ status: 'price_changed', total: 2300 }) : n === 4 ? 'timeout' : ok))
  await drain(h.io)
  // A repriced → A again (ok) → B (ok) → the price_changed event (timeout: stop)
  expect(h.calls).toEqual([A, A, B, 'log_kiosk_event:price_changed'])
  expect(h.list()).toEqual([expect.objectContaining({ fn: 'log_kiosk_event', args: expect.objectContaining({ p_kind: 'price_changed' }) })])
  const stuck = harness([job, jobB], () => answer({ status: 'weird' }))
  await drain(stuck.io)
  expect(stuck.calls).toEqual([A, B])
})

it('a job queued while a call is out is kept and sent in the same run', async () => {
  const late: Job = { ...jobB }
  const h = harness([job], (j) => {
    if (j.id === A) h.io.write([...h.io.read(), late])
    return ok
  })
  await drain(h.io)
  expect(h.calls).toEqual([A, B])
  expect(h.list()).toEqual([])
})

it('a line sends the size it was added with, even after the editor moved that size', () => {
  setMenu(IDS)
  const moved = { ...latte([], 1), sid: 1000 } // added as index 0; the 350 ml now sits at index 1
  expect(rpcArgs({ id: 'X', lines: [moved], name: '', here: true, note: '' }).p_lines[0].size_id).toBe(1000)
  // rpcArgs needs only the sid; whether a drink archived since may be sent is acceptBlock's call (orders.ts)
  expect(rpcArgs({ id: 'X', lines: [{ ...moved, pid: 'gone' }], name: '', here: true, note: '', total: 1 }).p_lines[0].size_id).toBe(1000)
  expect(() => rpcArgs({ id: 'X', lines: [{ ...moved, pid: 'gone', sid: undefined }], name: '', here: true, note: '', total: 1 })).toThrow()
})

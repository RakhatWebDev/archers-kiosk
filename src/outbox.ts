// Accepted orders and kiosk events wait in a localStorage outbox until the server answers. Pure: sync.ts does the calls.
import { cartTotal, productById, type CartLine } from './data'

export const OUTBOX_KEY = 'ak.outbox.v1'
export const OUTBOX_MAX = 200   // shortcut: days offline evict the oldest jobs; raise if the pilot ever gets near it
export const REQUEST_MS = 10_000   // one Supabase call, auth step included (sync.ts and the session gate)

// priced_at (ISO): the moment the line's price was fixed (CartLine.at); place_order applies the discount of that moment.
// It sits inside p_lines because an old place_order ignores unknown line keys, and a job queued by an older build has none.
// p_kiosk_no: the number the guest was shown (orders.ts nextKioskNo); a job queued by an older build has none.
export type PlaceArgs = { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number; priced_at?: string }[]
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number; p_kiosk_no?: number }
export type EventArgs = { p_kind: 'send_failed' | 'price_changed' | 'unavailable' | 'not_accepted' | 'client_error'; p_order: string | null; p_detail: Record<string, unknown> }
// attempts: calls the server answered without taking the job (see settle)
export type Job = { id: string; fn: 'place_order'; args: PlaceArgs; repriced?: true; attempts?: number }
                | { id: string; fn: 'log_kiosk_event'; args: EventArgs; attempts?: number }
export type Answer = 'no_session' | 'timeout' | { data: unknown; error: { code?: string; message: string } | null }
export type Settled = { keep: Job | null; log: EventArgs | null; stop: boolean }

/** v4 from crypto.getRandomValues: randomUUID needs https. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** total: the figure the guest was shown, when it is not the cart's current sum (a recovered order; see staffAccept). */
export function rpcArgs(o: { id: string; lines: CartLine[]; name: string; here: boolean; note: string; total?: number; no?: number }): PlaceArgs {
  const args: PlaceArgs = {
    p_id: o.id,
    p_lines: o.lines.map((l) => {
      const size_id = productById[l.pid].sizes[l.size].id
      if (size_id === undefined) throw new Error(`no size id: ${l.pid}`)
      return { product_id: l.pid, size_id, modifier_ids: l.mods, qty: l.qty, priced_at: new Date(l.at).toISOString() }
    }),
    p_name: o.name.trim() || null,
    p_here: o.here,
    p_comment: o.note.trim() || null,
    p_expected_total: o.total ?? cartTotal(o.lines),
  }
  if (o.no !== undefined) args.p_kiosk_no = o.no
  return args
}

export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'timeout'>((done) => { timer = setTimeout(() => done('timeout'), ms) })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const KINDS: unknown[] = ['send_failed', 'price_changed', 'unavailable', 'not_accepted', 'client_error']
const ARG_KEYS = { place_order: ['p_id', 'p_lines', 'p_name', 'p_here', 'p_comment', 'p_expected_total'], log_kiosk_event: ['p_kind', 'p_order', 'p_detail'] }
const OPTIONAL_KEYS: Record<Job['fn'], string[]> = { place_order: ['p_kiosk_no'], log_kiosk_event: [] }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isUuid = (v: unknown) => typeof v === 'string' && UUID.test(v)
const isCount = (v: unknown, lo: number) => Number.isInteger(v) && (v as number) >= lo

// Only jobs settle() can move past: an unknown function (PGRST202) or a bad cast (22P02) would sit at the head forever.
function wellFormed(j: unknown): j is Job {
  if (!isObj(j) || !isUuid(j.id) || !isObj(j.args) || (j.fn !== 'place_order' && j.fn !== 'log_kiosk_event')) return false
  const a = j.args, keys = ARG_KEYS[j.fn], optional = OPTIONAL_KEYS[j.fn]
  if (!keys.every((k) => k in a) || !Object.keys(a).every((k) => keys.includes(k) || optional.includes(k))) return false
  if (j.attempts !== undefined && !isCount(j.attempts, 0)) return false
  return j.fn === 'place_order'
    ? a.p_id === j.id && Array.isArray(a.p_lines) && typeof a.p_here === 'boolean' && Number.isInteger(a.p_expected_total)
      && (a.p_kiosk_no === undefined || isCount(a.p_kiosk_no, 1))
    : KINDS.includes(a.p_kind) && (a.p_order === null || isUuid(a.p_order)) && isObj(a.p_detail)
}

/** Never throws: a malformed list is empty, a malformed job is dropped. */
export function parseOutbox(json: string | null): Job[] {
  try {
    const list: unknown = JSON.parse(json ?? '')
    return Array.isArray(list) ? list.filter(wellFormed) : []
  } catch {
    return []
  }
}

/** Keeps the newest `max`. */
export const pushJob = (list: Job[], job: Job, max = OUTBOX_MAX): Job[] => [...list, job].slice(-max)

/** A job the server answered but did not take this many times logs send_failed (an order stays; an event goes). */
export const MAX_ATTEMPTS = 5

/**
 * What to do with a job after its call: leave it (`keep`), log an event, end this flush (`stop`). An accepted order
 * leaves only when the server stored it or refused its input (22023): any other answer keeps it without holding back
 * the jobs behind it. Only the network (no answer at all) or rate_limited ends the run.
 */
export function settle(job: Job, a: Answer): Settled {
  const stay: Settled = { keep: job, log: null, stop: true }   // unchanged and stopping, so a flush never loops
  const gone: Settled = { keep: null, log: null, stop: false }
  // a failed fetch comes back as an error with no code: no server answered
  if (a === 'no_session' || a === 'timeout' || (a.error && !a.error.code)) return stay
  const attempts = (job.attempts ?? 0) + 1
  if (job.fn === 'log_kiosk_event') {
    if (!a.error || a.error.code === '22023') return gone
    return attempts >= MAX_ATTEMPTS ? gone : { keep: { ...job, attempts }, log: null, stop: false }
  }
  const { args } = job
  const event = (p_kind: EventArgs['p_kind'], p_detail: Record<string, unknown>): EventArgs => ({ p_kind, p_order: args.p_id, p_detail })
  const retry = (reason: string): Settled =>
    ({ keep: { ...job, attempts }, log: attempts === MAX_ATTEMPTS ? event('send_failed', { reason }) : null, stop: false })
  if (a.error) {
    const reason = `${a.error.code} ${a.error.message}`
    return a.error.code === '22023' ? { keep: null, log: event('send_failed', { reason, order: args }), stop: false } : retry(reason)
  }
  const d = a.data as { status?: unknown; total?: unknown } | null
  switch (d?.status) {
    case 'ok': return gone
    case 'rate_limited': return stay
    case 'price_changed': {
      // only a job without priced_at (queued by an older build) gets it; a total parseOutbox would reject is not taken
      const now = d.total
      if (!Number.isInteger(now)) return retry('price_changed')
      const keep: Job = { ...job, repriced: true, args: { ...args, p_expected_total: now as number } }
      if (job.repriced) keep.attempts = attempts   // a second disagreement: the prices moved again, the order stays
      return { keep, log: event('price_changed', { was: args.p_expected_total, now }), stop: false }
    }
    // paused and unavailable come only from a server before 20261209000000_menu_editor.sql: the order was accepted
    default: return retry(typeof d?.status === 'string' ? d.status.slice(0, 40) : 'unknown')
  }
}

/**
 * One flush: every job is called once, in order (a just-repriced order twice, so it goes out at once), and a kept job
 * does not stop the ones behind it. The outbox is re-read after each call: accept() may push a job meanwhile.
 */
export async function drain(io: { read: () => Job[]; write: (list: Job[]) => void; call: (job: Job) => Promise<Answer> }): Promise<void> {
  const done = new Set<string>()
  for (;;) {
    const job = io.read().find((j) => !done.has(j.id))
    if (!job) return
    const { keep, log, stop } = settle(job, await io.call(job))
    let list = io.read()
    list = keep ? list.map((j) => (j.id === job.id ? keep : j)) : list.filter((j) => j.id !== job.id)
    if (log) list = pushJob(list, { id: uuid(), fn: 'log_kiosk_event', args: log })
    io.write(list)
    if (stop) return
    const repriced = keep?.fn === 'place_order' && keep.repriced && job.fn === 'place_order' && !job.repriced
    if (!repriced) done.add(job.id)
  }
}

// Accepted orders and kiosk events wait in a localStorage outbox until the server answers. Pure: sync.ts does the calls.
import { cartTotal, productById, type CartLine } from './data'

export const OUTBOX_KEY = 'ak.outbox.v1'
// shortcut: past this many jobs the oldest plain events go; an order (or a send_failed holding one) is never evicted, so
// days offline can grow the list beyond it: ~1-2 KB a job, far under localStorage's ~5 MB, and a write that fails
// surfaces (sync.ts accept returns null) instead of dropping anything
export const OUTBOX_MAX = 200
export const REQUEST_MS = 10_000   // one Supabase call, auth step included (sync.ts and the session gate)

// priced_at (ISO): the moment the line's price was fixed (CartLine.at); place_order applies the discount of that moment.
// It sits inside p_lines because an old place_order ignores unknown line keys, and a job queued by an older build has none.
// p_kiosk_no: the number the guest was shown (orders.ts nextKioskNo); a job queued by an older build has none.
// p_accepted_at (ISO, server clock): the moment the order was accepted; place_order takes its business day from it
// (20261209000400_pilot.sql). A job queued by an older build has none; a database without it answers PGRST202 (callJob).
export type PlaceArgs = { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number; priced_at?: string }[]
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number; p_kiosk_no?: number; p_accepted_at?: string }
// accepted {shown_s}: how long the guest waited for the barista; left {cups, total}: a guest chose drinks and walked away
// before the ticket. A database before 20261226000100_waiting.sql refuses both (22023), and they leave the outbox.
export type EventArgs = { p_kind: 'send_failed' | 'price_changed' | 'unavailable' | 'not_accepted' | 'client_error' | 'accepted' | 'left'; p_order: string | null; p_detail: Record<string, unknown> }
// attempts: calls the server answered without taking the job (see settle)
export type Job = { id: string; fn: 'place_order'; args: PlaceArgs; repriced?: true; attempts?: number }
                | { id: string; fn: 'log_kiosk_event'; args: EventArgs; attempts?: number }
export type Answer = 'no_session' | 'timeout' | { data: unknown; error: { code?: string; message: string } | null }
export type Settled = { keep: Job | null; log: EventArgs[]; stop: boolean }

/** v4 from crypto.getRandomValues: randomUUID needs https. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * total: the figure the guest was shown, when it is not the cart's current sum (a recovered order; see staffAccept).
 * accepted: the moment (ms, server clock) the order was accepted.
 */
export function rpcArgs(o: { id: string; lines: CartLine[]; name: string; here: boolean; note: string; total?: number; no?: number; accepted?: number }): PlaceArgs {
  const args: PlaceArgs = {
    p_id: o.id,
    p_lines: o.lines.map((l) => {
      // sid: the size the guest picked, wherever the editor has moved it since (a recovered order is not pruned)
      const size_id = l.sid ?? productById[l.pid]?.sizes?.[l.size]?.id
      if (size_id === undefined) throw new Error(`no size id: ${l.pid}`)
      return { product_id: l.pid, size_id, modifier_ids: l.mods, qty: l.qty, priced_at: new Date(l.at).toISOString() }
    }),
    p_name: o.name.trim() || null,
    p_here: o.here,
    p_comment: o.note.trim() || null,
    p_expected_total: o.total ?? cartTotal(o.lines),
  }
  if (o.no !== undefined) args.p_kiosk_no = o.no
  if (o.accepted !== undefined) args.p_accepted_at = new Date(o.accepted).toISOString()
  return args
}

export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'timeout'>((done) => { timer = setTimeout(() => done('timeout'), ms) })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const KINDS: unknown[] = ['send_failed', 'price_changed', 'unavailable', 'not_accepted', 'client_error', 'accepted', 'left']
const ARG_KEYS = { place_order: ['p_id', 'p_lines', 'p_name', 'p_here', 'p_comment', 'p_expected_total'], log_kiosk_event: ['p_kind', 'p_order', 'p_detail'] }
const OPTIONAL_KEYS: Record<Job['fn'], string[]> = { place_order: ['p_kiosk_no', 'p_accepted_at'], log_kiosk_event: [] }
// what Date.toISOString writes: text Postgres reads as a timestamptz (anything else would be 22007 on every flush)
const ISO_MS = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
const isIso = (v: unknown) => typeof v === 'string' && ISO_MS.test(v) && Number.isFinite(Date.parse(v))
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
      && (a.p_kiosk_no === undefined || isCount(a.p_kiosk_no, 1)) && (a.p_accepted_at === undefined || isIso(a.p_accepted_at))
    : KINDS.includes(a.p_kind) && (a.p_order === null || isUuid(a.p_order)) && isObj(a.p_detail)
}

/**
 * The stored text split: the jobs this build sends, and the raw elements it cannot read (`foreign`: e.g. a job queued
 * by a newer build before a rollback), which it never sends and never drops. unreadable: stored text that is not a
 * JSON array at all. Never throws.
 */
export function splitOutbox(json: string | null): { jobs: Job[]; foreign: unknown[]; unreadable: boolean } {
  if (json === null) return { jobs: [], foreign: [], unreadable: false }
  let list: unknown
  try {
    list = JSON.parse(json)
  } catch {
    return { jobs: [], foreign: [], unreadable: true }
  }
  if (!Array.isArray(list)) return { jobs: [], foreign: [], unreadable: true }
  return { jobs: list.filter(wellFormed), foreign: list.filter((j) => !wellFormed(j)), unreadable: false }
}

/** Never throws: a malformed list is empty, a malformed job is left out (but kept in storage: writeOutbox). */
export function parseOutbox(json: string | null): Job[] {
  return splitOutbox(json).jobs
}

// where a stored outbox this build cannot parse at all is copied once, before the first write replaces it
export const LOST_KEY = 'ak.outbox.lost.v1'
export type KeyStore = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void }

/** place_order elements in a stored array, the ones this build cannot read included: orders still to reach the server. */
export const pendingOrders = (stored: unknown[]) => stored.filter((j) => isObj(j) && j.fn === 'place_order').length

/** The jobs this build sends. Throws when the storage does: a blocked read must never pass for an empty outbox. */
export function readOutbox(s: KeyStore): Job[] {
  return parseOutbox(s.getItem(OUTBOX_KEY))
}

/**
 * Stores `list` followed, unchanged, by the stored elements this build cannot read, and returns the stored array.
 * Stored text that is no JSON array is first copied to LOST_KEY (when that is empty) and an `outbox_unreadable`
 * client_error is queued with the list. Throws when the storage does (full or blocked): nothing is replaced then.
 */
export function writeOutbox(s: KeyStore, list: Job[]): unknown[] {
  const raw = s.getItem(OUTBOX_KEY)
  const { foreign, unreadable } = splitOutbox(raw)
  let jobs = list
  if (unreadable) {
    let saved = false
    try {
      if (!s.getItem(LOST_KEY)) {
        s.setItem(LOST_KEY, raw ?? '')
        saved = true
      }
    } catch { /* full: the outbox is replaced all the same, or the kiosk could never queue an order again */ }
    const p_detail = { where: 'outbox', msg: `stored outbox is not a JSON array (${(raw ?? '').length} chars)`, reason: 'outbox_unreadable', saved }
    jobs = pushJob(list, { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'client_error', p_order: null, p_detail } })
  }
  const stored = [...jobs, ...foreign]
  s.setItem(OUTBOX_KEY, JSON.stringify(stored))
  return stored
}

// a send_failed holding a refused order: nothing else has it, so only the server taking it removes it
const holdsOrder = (a: EventArgs) => a.p_kind === 'send_failed' && ('order' in a.p_detail || 'order_json' in a.p_detail)
const pinned = (j: Job) => j.fn === 'place_order' || holdsOrder(j.args)

/** Appends; past `max` jobs drops the oldest events that hold no order. Orders are never dropped, whatever the count. */
export function pushJob(list: Job[], job: Job, max = OUTBOX_MAX): Job[] {
  const all = [...list, job]
  let extra = all.length - max
  return extra <= 0 ? all : all.filter((j) => pinned(j) || extra-- <= 0)
}

/**
 * A job the server answered but did not take this many times logs send_failed (an order stays; an event goes, unless it
 * holds a refused order).
 */
export const MAX_ATTEMPTS = 5

// Codes where the server never looked at the job: connection (08, PGRST000-003), rollback (40), resources (53),
// cancel or shutdown (57), system (58), JWT (PGRST30x). They neither count as attempts nor drop anything.
const TRANSIENT = /^(08|40|53|57|58)|^PGRST(00[0-3]|30\d)$/

// log_kiosk_event refuses a p_detail whose jsonb text is longer than this (22023)
export const DETAIL_MAX = 2000
const utf8 = new TextEncoder()

/** Bytes of v as Postgres prints jsonb (`, ` and `: ` separators): what log_kiosk_event measures. */
export function jsonbBytes(v: unknown): number {
  if (Array.isArray(v)) return v.reduce((n: number, e) => n + jsonbBytes(e), 2 + 2 * Math.max(0, v.length - 1))
  if (typeof v === 'object' && v !== null) {
    const kv = Object.entries(v).filter(([, e]) => e !== undefined)
    return kv.reduce((n, [k, e]) => n + jsonbBytes(k) + 2 + jsonbBytes(e), 2 + 2 * Math.max(0, kv.length - 1))
  }
  return utf8.encode(JSON.stringify(v)).length
}

/**
 * send_failed for a refused order: the only copy left of it. One event with the order when it fits DETAIL_MAX;
 * otherwise its JSON text in numbered slices (`order_json`, join them by `part`), each event under the limit.
 */
export function orderFailed(args: PlaceArgs, why: string): EventArgs[] {
  const reason = why.slice(0, 100)
  const one = { reason, order: args }
  if (jsonbBytes(one) <= DETAIL_MAX) return [{ p_kind: 'send_failed', p_order: args.p_id, p_detail: one }]
  const room = DETAIL_MAX - jsonbBytes({ reason, part: Number.MAX_SAFE_INTEGER, parts: Number.MAX_SAFE_INTEGER, order_json: '' })
  const slices: string[] = []
  let cur = '', used = 0
  for (const ch of JSON.stringify(args)) {
    const cost = jsonbBytes(ch) - 2
    if (used + cost > room) { slices.push(cur); cur = ''; used = 0 }
    cur += ch
    used += cost
  }
  slices.push(cur)
  return slices.map((order_json, i) =>
    ({ p_kind: 'send_failed', p_order: args.p_id, p_detail: { reason, part: i + 1, parts: slices.length, order_json } }))
}

/**
 * What to do with a job after its call: leave it (`keep`), log events, end this flush (`stop`). An accepted order
 * leaves only when the server stored it or refused its input (22023): any other answer keeps it without holding back
 * the jobs behind it. Only the network (no answer at all) or rate_limited ends the run.
 */
export function settle(job: Job, a: Answer): Settled {
  const stay: Settled = { keep: job, log: [], stop: true }   // unchanged and stopping, so a flush never loops
  const gone: Settled = { keep: null, log: [], stop: false }
  // a failed fetch comes back as an error with no code: no server answered
  if (a === 'no_session' || a === 'timeout' || (a.error && !a.error.code)) return stay
  if (a.error && TRANSIENT.test(a.error.code ?? '')) return { keep: job, log: [], stop: false }
  const attempts = (job.attempts ?? 0) + 1
  if (job.fn === 'log_kiosk_event') {
    if (!a.error) return gone
    if (holdsOrder(job.args)) return { keep: { ...job, attempts }, log: [], stop: false }
    if (a.error.code === '22023') return gone
    return attempts >= MAX_ATTEMPTS ? gone : { keep: { ...job, attempts }, log: [], stop: false }
  }
  const { args } = job
  const event = (p_kind: EventArgs['p_kind'], p_detail: Record<string, unknown>): EventArgs => ({ p_kind, p_order: args.p_id, p_detail })
  const retry = (reason: string): Settled =>
    ({ keep: { ...job, attempts }, log: attempts === MAX_ATTEMPTS ? [event('send_failed', { reason })] : [], stop: false })
  if (a.error) {
    const reason = `${a.error.code} ${a.error.message}`
    return a.error.code === '22023' ? { keep: null, log: orderFailed(args, reason), stop: false } : retry(reason)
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
      const moved = event('price_changed', { was: args.p_expected_total, now })
      if (!job.repriced) return { keep, log: [moved], stop: false }
      // the prices moved again, the order stays; logged like any other refusal so it cannot add a row every flush
      keep.attempts = attempts
      const log = attempts < MAX_ATTEMPTS ? [moved] : attempts === MAX_ATTEMPTS ? [event('send_failed', { reason: 'price_changed' })] : []
      return { keep, log, stop: false }
    }
    // paused and unavailable come only from a server before 20261209000000_menu_editor.sql: the order was accepted
    default: return retry(typeof d?.status === 'string' ? d.status.slice(0, 40) : 'unknown')
  }
}

/**
 * One call of a job. A place_order with p_accepted_at that the database cannot match (PGRST202: before
 * 20261209000400_pilot.sql) is sent again at once without it, so the order is stored (dated by its arrival, as before).
 */
export async function callJob(job: Job, rpc: (fn: Job['fn'], args: Record<string, unknown>) => Promise<Answer>): Promise<Answer> {
  const a = await rpc(job.fn, job.args)
  if (job.fn !== 'place_order' || job.args.p_accepted_at === undefined || typeof a !== 'object' || a.error?.code !== 'PGRST202') return a
  return rpc(job.fn, Object.fromEntries(Object.entries(job.args).filter(([k]) => k !== 'p_accepted_at')))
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
    const read = io.read()
    const place = (k: Job | null) => (k ? read.map((j) => (j.id === job.id ? k : j)) : read.filter((j) => j.id !== job.id))
    let list = place(keep)
    for (const args of log) list = pushJob(list, { id: uuid(), fn: 'log_kiosk_event', args })
    try {
      io.write(list)
    } catch (e) {
      // A full storage: written again without the new events, so sending goes on. A refused order whose only copy
      // was in them stays as it was instead (refused again, and logged, once there is room).
      if (!log.length) throw e
      io.write(place(keep ?? (log.some(holdsOrder) ? job : null)))
    }
    if (stop) return
    const repriced = keep?.fn === 'place_order' && keep.repriced && job.fn === 'place_order' && !job.repriced
    if (!repriced) done.add(job.id)
  }
}

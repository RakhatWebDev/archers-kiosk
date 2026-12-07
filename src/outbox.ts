// Accepted orders and kiosk events wait in a localStorage outbox until the server answers. Pure: sync.ts does the calls.
import { cartTotal, productById, type CartLine } from './data'

export const OUTBOX_KEY = 'ak.outbox.v1'
export const OUTBOX_MAX = 200   // shortcut: days offline evict the oldest jobs; raise if the pilot ever gets near it
export const REQUEST_MS = 10_000   // one Supabase call, auth step included (sync.ts and the session gate)

// priced_at (ISO): the moment the line's price was fixed (CartLine.at); place_order applies the discount of that moment.
// It sits inside p_lines because an old place_order ignores unknown line keys, and a job queued by an older build has none.
export type PlaceArgs = { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number; priced_at?: string }[]
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number }
export type EventArgs = { p_kind: 'send_failed' | 'price_changed' | 'unavailable' | 'not_accepted'; p_order: string | null; p_detail: Record<string, unknown> }
export type Job = { id: string; fn: 'place_order'; args: PlaceArgs; repriced?: true }
                | { id: string; fn: 'log_kiosk_event'; args: EventArgs }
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
export function rpcArgs(o: { id: string; lines: CartLine[]; name: string; here: boolean; note: string; total?: number }): PlaceArgs {
  return {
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
}

export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'timeout'>((done) => { timer = setTimeout(() => done('timeout'), ms) })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const KINDS: unknown[] = ['send_failed', 'price_changed', 'unavailable', 'not_accepted']
const ARG_KEYS = { place_order: ['p_id', 'p_lines', 'p_name', 'p_here', 'p_comment', 'p_expected_total'], log_kiosk_event: ['p_kind', 'p_order', 'p_detail'] }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isUuid = (v: unknown) => typeof v === 'string' && UUID.test(v)

// Only jobs settle() can move past: an unknown function (PGRST202) or a bad cast (22P02) would sit at the head forever.
function wellFormed(j: unknown): j is Job {
  if (!isObj(j) || !isUuid(j.id) || !isObj(j.args) || (j.fn !== 'place_order' && j.fn !== 'log_kiosk_event')) return false
  const a = j.args, keys = ARG_KEYS[j.fn]
  if (Object.keys(a).length !== keys.length || !keys.every((k) => k in a)) return false
  return j.fn === 'place_order'
    ? a.p_id === j.id && Array.isArray(a.p_lines) && typeof a.p_here === 'boolean' && Number.isInteger(a.p_expected_total)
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

/** What to do with a job after its call: leave it in place (`keep`), log an event, end this flush (`stop`). */
export function settle(job: Job, a: Answer): Settled {
  const stay: Settled = { keep: job, log: null, stop: true }   // unchanged and stopping, so a flush never loops
  const gone: Settled = { keep: null, log: null, stop: false }
  if (a === 'no_session' || a === 'timeout') return stay
  if (job.fn === 'log_kiosk_event') return !a.error || a.error.code === '22023' ? gone : stay
  const { args } = job
  const log = (p_kind: EventArgs['p_kind'], p_detail: Record<string, unknown>, keep: Job | null = null): Settled =>
    ({ keep, log: { p_kind, p_order: args.p_id, p_detail }, stop: false })
  if (a.error) return a.error.code === '22023' ? log('send_failed', { reason: `${a.error.code} ${a.error.message}` }) : stay
  const d = a.data as { status?: unknown; total?: number; product_ids?: unknown; modifier_ids?: unknown } | null
  switch (d?.status) {
    case 'ok': return gone
    case 'paused': return log('send_failed', { reason: 'paused' })
    case 'unavailable': return log('unavailable', { product_ids: d.product_ids, modifier_ids: d.modifier_ids })
    case 'price_changed': {
      const was = args.p_expected_total, now = d.total
      return job.repriced
        ? log('price_changed', { was, now, dropped: true })
        : log('price_changed', { was, now }, { ...job, repriced: true, args: { ...args, p_expected_total: now as number } })
    }
    default: return stay   // rate_limited, or a status this build does not know
  }
}

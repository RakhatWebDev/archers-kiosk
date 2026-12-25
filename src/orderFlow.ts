// The Show → «Бариста: удерживайте» → thank-you decisions, out of Kiosk.tsx so they can be tested. Pure: Kiosk.tsx wires
// them to the outbox (sync.ts), the history (orders.ts) and the screen.
import type { CartLine } from './data'
import type { Entry } from './orders'

/** «Бариста: удерживайте» accepts only after this long a hold: a guest tapping on (one finger or two) never accepts. */
export const HOLD_ACCEPT_MS = 1000

/** What a place_order job is built from (sync.ts accept). id: the Show's history entry, so «Последние заказы» and the
 *  server's p_id are the same order. */
export type AcceptInput = { id: string; lines: CartLine[]; name: string; here: boolean; note: string; total?: number; no?: number }
export type AcceptResult = { ok: true; id: string } | { ok: false }
/** Why an accept did not queue: the outbox write failed (storage full or blocked), or the job could not be built. */
export type NotQueued = 'storage_full' | 'not_queued'
export type AcceptDeps = {
  /** Writes the place_order job; its id, or null when the outbox write failed. */
  queue: (o: AcceptInput) => string | null
  /** «Последние заказы» → принят. */
  mark: (id: string) => unknown
  /** One client_error, best effort. */
  report: (reason: NotQueued, e: unknown) => void
}

/**
 * «Бариста: удерживайте» on the Show and «Принять» in «Последние заказы»: the one accept path. FIRST the job is queued;
 * only a job that was written marks the history «принят», so the guest never sees a thank-you (nor staff «принят») for
 * an order that is not in the outbox. A history write that fails after the job was queued does not fail the accept:
 * the order is on its way to the server, and orders.ts keeps this session's history in memory. Never throws.
 */
export function acceptOrder(o: AcceptInput, deps: AcceptDeps): AcceptResult {
  let id: string | null
  try {
    id = deps.queue(o)
  } catch (e) {
    deps.report('not_queued', e)
    return { ok: false }
  }
  if (id === null) {
    deps.report('storage_full', new Error('outbox write failed'))
    return { ok: false }
  }
  try {
    deps.mark(id)
  } catch { /* queued all the same: the history is only the iPad's list */ }
  return { ok: true, id }
}

/** A press on «Бариста: удерживайте» that ended after heldMs: a full hold accepts, a shorter one nudges the line above;
 *  while the thank-you plays, nothing. */
export function holdAction(s: { accepting: boolean; heldMs: number }): 'nudge' | 'accept' | 'ignore' {
  if (s.accepting) return 'ignore'
  return s.heldMs >= HOLD_ACCEPT_MS ? 'accept' : 'nudge'
}

/** The guest's number: taken when the Show first opens, kept through «Изменить заказ»; reset() clears `kept`. */
export const showNo = (kept: number | null, next: () => number): number => kept ?? next()

/** The accepted order's id: the Show's history entry (= the place_order p_id); fresh only if none could be recorded. */
export const acceptId = (entryId: string | null, fresh: () => string): string => entryId ?? fresh()

export type ExitWhy = 'timeout' | 'new_order'
/** Leaving the Show unaccepted: «Изменить заказ» (to the cart) is «изменён», any other way out «не принят». */
export const leaveShow = (to: string, why: ExitWhy): { status: 'changed' } | { status: 'missed'; why: ExitWhy } =>
  to === 'cart' ? { status: 'changed' } : { status: 'missed', why }

const ITEMS_MAX = 1400 // characters of what was in it: log_kiosk_event refuses a detail over 2000 bytes

/** The not_accepted event's detail, from the history entry (the cart may already be empty): what was in the order, by ids, so
 *  the owner sees what was lost. No name, no note. A very long order is cut, its total and cups are whole. */
export function notAccepted(e: Pick<Entry, 'total' | 'cart' | 'lines' | 'no'> | undefined, reason: ExitWhy | 'reload', shownMs?: number): Record<string, unknown> {
  const d: Record<string, unknown> = { reason, total: e?.total ?? 0, cups: e?.cart.reduce((n, l) => n + l.qty, 0) ?? 0 }
  if (shownMs !== undefined) d.shown_s = Math.round(shownMs / 1000)
  if (!e) return d
  if (e.no !== undefined) d.no = e.no
  const items = e.cart.map((l, i) => ({ id: l.pid, ml: e.lines[i]?.ml ?? null, qty: l.qty, ...(l.mods.length ? { mods: l.mods } : {}) }))
  while (JSON.stringify(items).length > ITEMS_MAX) items.pop()
  d.items = items
  return d
}

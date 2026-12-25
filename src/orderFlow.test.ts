import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOLD_ACCEPT_MS, acceptId, acceptOrder, holdAction, leaveShow, notAccepted, showNo, type AcceptDeps, type AcceptInput } from './orderFlow'
import { ORDERS_KEY, list, mark, nextKioskNo, record, snapshot } from './orders'
import { SEED, UI, addLine, setMenu, type CartLine } from './data'
import { bizDay } from './discount'
import { OUTBOX_KEY, parseOutbox, pushJob, rpcArgs, uuid } from './outbox'

// A Map behind the Storage API: vitest runs in node, which has no localStorage. full: every setItem throws.
let store: Map<string, string>
let full = false
beforeEach(() => {
  store = new Map()
  full = false
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new DOMException('quota', 'QuotaExceededError')
      store.set(k, v)
    },
    removeItem: (k: string) => store.delete(k),
  })
  // sizes with ids, as the server menu has them: rpcArgs needs one
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 1000 + i })) })) })
})
afterEach(() => {
  // a write that went through clears orders.ts's «storage broken» memory for the next test
  full = false
  shown(uuid())
  vi.unstubAllGlobals()
  setMenu(SEED)
})

const NOW = Date.parse('2026-12-08T10:00:00Z') // 15:00 in Almaty
const cart = (): CartLine[] => addLine([], 'latte', 0, ['m-oat'], 1, NOW)
const order = (id: string, over: Partial<AcceptInput> = {}): AcceptInput => ({ id, lines: cart(), name: 'Аня', here: true, note: '', no: 3, ...over })
// ids are UUIDs: parseOutbox drops any other
const A = uuid(), B = uuid()
const status = (id: string) => list(NOW).find((e) => e.id === id)?.status

// What sync.accept does, against the stubbed storage: the outbox write, null when it failed.
const queue = (o: AcceptInput): string | null => {
  const args = rpcArgs(o)
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(pushJob(parseOutbox(localStorage.getItem(OUTBOX_KEY)), { id: args.p_id, fn: 'place_order', args })))
  } catch {
    return null
  }
  return args.p_id
}
const deps = (over: Partial<AcceptDeps> = {}) => {
  const calls: string[] = []
  const d: AcceptDeps = {
    queue: (o) => (calls.push('queue'), queue(o)),
    mark: (id) => (calls.push('mark'), mark(id, 'accepted', NOW)),
    report: vi.fn(),
    ...over,
  }
  return { d, calls }
}
const shown = (id: string, no?: number) => record(snapshot({ id, name: 'Аня', here: true, note: '', lines: cart(), no }, NOW))
const queued = () => parseOutbox(store.get(OUTBOX_KEY) ?? null)

it('acceptOrder: the job is queued first, then the history says accepted', () => {
  shown(A)
  const { d, calls } = deps()
  expect(acceptOrder(order(A), d)).toEqual({ ok: true, id: A })
  expect(calls).toEqual(['queue', 'mark'])
  expect(queued()).toMatchObject([{ id: A, fn: 'place_order', args: { p_id: A, p_kiosk_no: 3 } }])
  expect(status(A)).toBe('accepted')
  expect(d.report).not.toHaveBeenCalled()
})

it('acceptOrder: a full storage queues nothing, leaves the history as it was and reports storage_full once', () => {
  shown(A)
  full = true
  const { d, calls } = deps()
  expect(acceptOrder(order(A), d)).toEqual({ ok: false })
  expect(calls).toEqual(['queue']) // never marked: «Последние заказы» must not say «принят»
  expect(queued()).toEqual([])
  expect(status(A)).toBe('shown')
  expect(d.report).toHaveBeenCalledTimes(1)
  expect(d.report).toHaveBeenCalledWith('storage_full', expect.anything())
})

it('acceptOrder: a queue that throws (an order it cannot even build) is not queued either, and not marked', () => {
  shown(A)
  const { d, calls } = deps({ queue: () => { throw new Error('no size id: latte') } })
  expect(acceptOrder(order(A), d)).toEqual({ ok: false })
  expect(calls).toEqual([])
  expect(status(A)).toBe('shown')
  expect(d.report).toHaveBeenCalledWith('not_queued', expect.any(Error))
})

it('acceptOrder: a queued order is accepted even when the history write fails afterwards', () => {
  shown(A)
  const { d } = deps({ mark: () => { throw new Error('QuotaExceededError') } })
  expect(acceptOrder(order(A), d)).toEqual({ ok: true, id: A })
  expect(queued()).toHaveLength(1)
  expect(d.report).not.toHaveBeenCalled()
})

it('acceptOrder: storage that fills between the outbox and the history still accepts (history keeps it in memory)', () => {
  shown(A)
  const { d } = deps({ queue: (o) => { const id = queue(o); full = true; return id } })
  expect(acceptOrder(order(A), d)).toEqual({ ok: true, id: A })
  expect(queued()).toHaveLength(1)
  expect(status(A)).toBe('accepted') // orders.ts keeps this session's truth in memory
})

it('acceptOrder: the queue answers with its own id (a recovered order keeps the entry id)', () => {
  const { d } = deps({ queue: () => 'from-queue', mark: vi.fn() })
  expect(acceptOrder(order(A), d)).toEqual({ ok: true, id: 'from-queue' })
  expect(d.mark).toHaveBeenCalledWith('from-queue')
})

it('holdAction: «Бариста: удерживайте» accepts after a 1 s hold, a shorter press nudges; nothing while the thank-you plays', () => {
  expect(HOLD_ACCEPT_MS).toBe(1000)
  expect(holdAction({ accepting: false, heldMs: 0 })).toBe('nudge')
  expect(holdAction({ accepting: false, heldMs: 999 })).toBe('nudge')
  expect(holdAction({ accepting: false, heldMs: 1000 })).toBe('accept')
  expect(holdAction({ accepting: false, heldMs: 5000 })).toBe('accept')
  expect(holdAction({ accepting: true, heldMs: 5000 })).toBe('ignore')
})

it('showNo: the number is taken when the Show first opens and kept through «Изменить заказ»', () => {
  const day = bizDay(NOW)
  const next = vi.fn(() => nextKioskNo(day))
  const first = showNo(null, next)
  expect(showNo(first, next)).toBe(first) // back from the cart: the same number
  expect(next).toHaveBeenCalledTimes(1)
  expect(showNo(null, next)).toBe(first + 1) // after a reset: the next one
})

it('acceptId: the accepted order goes with the Show\'s history entry; a fresh id only when none was recorded', () => {
  const fresh = vi.fn(() => 'fresh')
  expect(acceptId('entry', fresh)).toBe('entry')
  expect(fresh).not.toHaveBeenCalled()
  expect(acceptId(null, fresh)).toBe('fresh')
})

it('leaveShow: «Изменить заказ» (the cart) is changed; any other way out is missed, with why', () => {
  expect(leaveShow('cart', 'timeout')).toEqual({ status: 'changed' })
  expect(leaveShow('splash', 'timeout')).toEqual({ status: 'missed', why: 'timeout' })
  expect(leaveShow('splash', 'new_order')).toEqual({ status: 'missed', why: 'new_order' })
  expect(leaveShow('menu', 'new_order')).toEqual({ status: 'missed', why: 'new_order' })
})

it('notAccepted: the entry\'s number, total and what was in it, no name or note; how long it was shown when known', () => {
  const e = snapshot({ id: 'n', name: 'Аня', here: true, note: 'без сахара', no: 4, lines: addLine(addLine([], 'latte', 0, ['m-oat'], 2, NOW), 'espresso', 1, [], 1, NOW) }, NOW)
  const items = [{ id: 'latte', ml: 350, qty: 2, mods: ['m-oat'] }, { id: 'espresso', ml: 60, qty: 1 }]
  expect(notAccepted(e, 'reload')).toEqual({ reason: 'reload', total: e.total, cups: 3, no: 4, items })
  expect(notAccepted(e, 'timeout', 61_400)).toEqual({ reason: 'timeout', total: e.total, cups: 3, no: 4, items, shown_s: 61 })
  expect(notAccepted(undefined, 'new_order', 0)).toEqual({ reason: 'new_order', total: 0, cups: 0, shown_s: 0 })
})

it('notAccepted: the longest order still fits log_kiosk_event, which refuses a detail over 2000 bytes', () => {
  const mods = SEED.mods.filter((m) => m.group !== 'extra').map((m) => m.id)
  const lines = Array.from({ length: 30 }, (_, i) => ({ ...addLine([], 'lem-raspberry', 0, mods.slice(0, 5), 20, NOW)[0], key: String(i) }))
  const d = notAccepted(snapshot({ id: 'n', name: 'Аня', here: true, note: '', no: 4, lines }, NOW), 'timeout', 61_400)
  // Postgres prints a jsonb with a space after every colon and comma
  expect(JSON.stringify(d, null, 1).replace(/\n\s*/g, ' ').length).toBeLessThan(2000)
  expect((d.items as unknown[]).length).toBeGreaterThan(5)
  expect(d).toMatchObject({ cups: 600 })
})

it('the Show end to end: «Изменить заказ» keeps the number, a new entry is accepted under its own id', () => {
  const day = bizDay(NOW)
  let no: number | null = null
  // first Show
  no = showNo(no, () => nextKioskNo(day))
  const a = shown(A, no)!
  // «Изменить заказ»: the first entry is changed
  const leave = leaveShow('cart', 'timeout')
  expect(mark(a, leave.status, NOW)).toBe(true)
  // back to the Show: the same number, a new entry
  no = showNo(no, () => nextKioskNo(day))
  const b = shown(B, no)!
  const { d } = deps()
  expect(acceptOrder(order(acceptId(b, () => 'fresh'), { no }), d)).toEqual({ ok: true, id: B })
  expect(status(A)).toBe('changed')
  expect(status(B)).toBe('accepted')
  expect(list(NOW).map((e) => e.no)).toEqual([no, no])
  expect(queued().map((j) => j.id)).toEqual([B])
  expect(JSON.parse(store.get(ORDERS_KEY)!)).toHaveLength(2)
})

it('the failure texts exist in all three languages; Kazakh has no case suffix after a number', () => {
  for (const k of ['saveFailed', 'notSavedFull'] as const) {
    for (const l of ['ru', 'kk', 'en'] as const) expect(UI[k][l], `${k}.${l}`).toBeTruthy()
  }
  expect(UI.saveFailed.ru).toBe('Не удалось сохранить заказ. Позовите бариста')
  expect(UI.notSavedFull.ru).toBe('Не сохранено: память iPad заполнена')
  expect(UI.notSavedFull.kk).not.toMatch(/\d-/)
})

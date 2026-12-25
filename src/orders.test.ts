import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { KIOSKNO_KEY, ORDERS_KEY, ORDERS_MAX, acceptBlock, acceptCart, follow, isCartLine, isEntry, list, mark, nextKioskNo, record, settle, snapshot, type Entry } from './orders'
import { SEED, addLine, setMenu, type CartLine } from './data'
import { bizDay, discounted } from './discount'
import { ruleFromRow } from './discount'
import { rpcArgs } from './outbox'

// A Map behind the Storage API: vitest runs in node, which has no localStorage.
let store: Map<string, string>
let full = false
beforeEach(() => {
  store = new Map()
  full = false
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full && JSON.parse(v).length > 10) throw new Error('QuotaExceededError')
      store.set(k, v)
    },
    removeItem: (k: string) => store.delete(k),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setMenu(SEED)
})

const NOW = Date.parse('2026-12-08T10:00:00Z') // 15:00 in Almaty
const cart = (): CartLine[] => addLine([], 'latte', 0, ['m-oat'], 2, NOW)
const entry = (over: Partial<Entry> = {}): Entry => ({ ...snapshot({ id: 'e1', name: ' Аня ', here: true, note: '', lines: cart() }, NOW), ...over })

it('snapshot: the barista card as shown, with the raw cart and its moments', () => {
  const e = entry()
  expect(e).toMatchObject({ id: 'e1', at: NOW, day: bizDay(NOW), name: 'Аня', here: true, total: 2 * (1290 + 690), saving: 0, status: 'shown' })
  expect(e.lines).toEqual([{ qty: 2, name: 'Латте', ml: 350, mods: ['Овсяное молоко'], disc: null, sum: 2 * (1290 + 690) }])
  expect(e.cart[0]).toMatchObject({ pid: 'latte', size: 0, mods: ['m-oat'], qty: 2, at: NOW })
})

it('snapshot: a discounted line carries «1 390 → 1 180 ₸ · скидка 15%» and the saving', () => {
  const menu = structuredClone(SEED)
  menu.products.find((p) => p.id === 'raf')!.disc = ruleFromRow({ enabled: true, pct: 15, mode: 'always', days: [], from_min: 0, to_min: 60 })
  setMenu(menu)
  const e = snapshot({ id: 'r', name: '', here: false, note: '', lines: addLine([], 'raf', 0, [], 1, NOW) }, NOW)
  expect(e.lines[0].disc!.replace(/[\u202f\u00a0]/g, ' ')).toBe('1 390 → 1 180 ₸ · скидка 15%')
  expect(e.total).toBe(1180)
  expect(e.saving).toBe(210)
  expect(e.lines[0].sum).toBe(1180)
})

it('snapshot: every line carries its own sum (qty × cup, discount and add-ons in), and the sums make the total', () => {
  const menu = structuredClone(SEED)
  menu.products.find((p) => p.id === 'raf')!.disc = ruleFromRow({ enabled: true, pct: 15, mode: 'always', days: [], from_min: 0, to_min: 60 })
  setMenu(menu)
  const lines = addLine(addLine(addLine([], 'raf', 1, ['m-oat'], 3, NOW), 'latte', 0, [], 2, NOW), 'espresso', 0, [], 1, NOW)
  const e = snapshot({ id: 's', name: '', here: true, note: '', lines }, NOW)
  // Раф 450: 1 590 − 15 % = 1 352 (rounded as discounted()), the oat milk full price
  expect(e.lines.map((l) => l.sum)).toEqual([3 * (discounted(1590, 15) + 690), 2 * 1290, 650])
  expect(e.lines.reduce((s, l) => s + l.sum!, 0)).toBe(e.total)
})

it('a stored line may lack its sum (saved before it); a bad sum is refused', () => {
  const e = entry()
  const { sum: _s, ...old } = e.lines[0]
  expect(isEntry({ ...e, lines: [old] })).toBe(true)
  for (const sum of [-1, 1.5, '2780', null]) expect(isEntry({ ...e, lines: [{ ...old, sum }] }), String(sum)).toBe(false)
})

it('transitions: shown → accepted | missed | changed; missed and changed → accepted; accepted ⇄ cancelled', () => {
  record(entry({ id: 'a' }))
  expect(mark('a', 'accepted', NOW)).toBe(true)
  expect(mark('a', 'accepted', NOW)).toBe(false) // a repeat
  expect(mark('a', 'missed', NOW)).toBe(false)
  record(entry({ id: 'b', at: NOW + 1 }))
  expect(mark('b', 'shown', NOW)).toBe(false)
  expect(mark('b', 'missed', NOW)).toBe(true)
  expect(mark('b', 'changed', NOW)).toBe(false)
  expect(mark('b', 'accepted', NOW)).toBe(true)
  record(entry({ id: 'c', at: NOW + 2 }))
  expect(mark('c', 'changed', NOW)).toBe(true)
  expect(mark('c', 'accepted', NOW)).toBe(true)
  expect(mark('nope', 'accepted', NOW)).toBe(false)
  expect(mark(null, 'accepted', NOW)).toBe(false)
  expect(list(NOW).map((o) => [o.id, o.status])).toEqual([['c', 'accepted'], ['b', 'accepted'], ['a', 'accepted']])
  // staff_cancel_order: an accepted order is cancelled and put back; only an accepted one
  expect(mark('a', 'cancelled', NOW)).toBe(true)
  expect(mark('a', 'cancelled', NOW)).toBe(false)
  expect(mark('a', 'missed', NOW)).toBe(false)
  expect(isEntry(list(NOW).find((o) => o.id === 'a'))).toBe(true)   // a cancelled entry survives a reload
  expect(mark('a', 'accepted', NOW)).toBe(true)
  record(entry({ id: 'd', at: NOW + 3 }))
  expect(mark('d', 'cancelled', NOW)).toBe(false)   // still on the guest's screen
  expect(mark('d', 'missed', NOW)).toBe(true)
  expect(mark('d', 'cancelled', NOW)).toBe(false)
})

it('follows the owner: an accepted order they cancelled is cancelled here, one they put back is accepted, the rest stay as they are', () => {
  for (const [i, id] of ['lost', 'sold', 'off', 'unknown there'].entries()) {
    record(entry({ id, at: NOW - 9 + i }))
    if (id !== 'lost') mark(id, 'accepted', NOW)
  }
  mark('unknown there', 'cancelled', NOW)
  const now = () => Object.fromEntries(list(NOW).map((o) => [o.id, o.status])), were = now()
  const said = (...cancelled: boolean[]) => cancelled.map((c, i) => ({ id: ['off', 'lost', 'of another day'][i], cancelled: c }))
  expect(follow(said(true, true, true), NOW)).toBe(true)
  expect(now()).toEqual({ ...were, off: 'cancelled' })
  expect(follow(said(true), NOW)).toBe(false)
  expect(follow(said(false), NOW)).toBe(true)
  expect(now()).toEqual(were)
})

it('a new Show turns an older shown entry into missed; settle() does the same at page load', () => {
  record(entry({ id: 'a' }))
  record(entry({ id: 'b', at: NOW + 1 }))
  expect(list(NOW).find((o) => o.id === 'a')!.status).toBe('missed')
  expect(settle().map((o) => [o.id, o.total])).toEqual([['b', entry().total]])
  expect(list(NOW).every((o) => o.status === 'missed')).toBe(true)
  expect(settle()).toEqual([])
})

it('settle() also catches a Show of the business day before (shown at 04:58, the page reloaded at 05:01)', () => {
  const late = Date.parse('2026-12-07T23:58:00Z') // 04:58 in Almaty: still the 7th's business day
  record(snapshot({ id: 'n', name: '', here: true, note: '', lines: cart() }, late))
  const cut = settle()
  expect(cut.map((o) => [o.id, o.day])).toEqual([['n', '2026-12-07']])
  expect(cut[0].cart.length).toBe(1)
  expect(settle()).toEqual([])
})

it('kiosk number: 1, 2, 3 within a business day, 1 again on the next; storage trouble never repeats a number', () => {
  expect([nextKioskNo('2026-12-08'), nextKioskNo('2026-12-08'), nextKioskNo('2026-12-08')]).toEqual([1, 2, 3])
  expect(JSON.parse(store.get(KIOSKNO_KEY)!)).toEqual({ day: '2026-12-08', last: 3 })
  expect(nextKioskNo('2026-12-09')).toBe(1)
  expect(nextKioskNo('2026-12-09')).toBe(2)
  // a corrupt value starts the day over only if memory knows nothing better
  store.set(KIOSKNO_KEY, '{nope')
  expect(nextKioskNo('2026-12-09')).toBe(3)
  // a failed write: memory carries on
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('blocked') }, removeItem: () => {} })
  expect(nextKioskNo('2026-12-09')).toBe(4)
})

it('an entry may carry its kiosk number; an old entry without one stays valid', () => {
  expect(isEntry(entry())).toBe(true)
  expect(isEntry(entry({ no: 12 }))).toBe(true)
  for (const no of [0, 1.5, '12', null]) expect(isEntry({ ...entry(), no }), String(no)).toBe(false)
})

it('corrupt JSON, a foreign value and bad entries read as nothing', () => {
  for (const raw of ['{nope', '{"a":1}', '"x"', 'null', '42', '[1,{"id":3},null]']) {
    store.set(ORDERS_KEY, raw)
    expect(list(NOW), raw).toEqual([])
  }
  store.set(ORDERS_KEY, JSON.stringify([entry({ id: 'good' }), { ...entry({ id: 'proto' }), status: 'toString' }, { ...entry({ id: 'neg' }), total: -1 }]))
  expect(list(NOW).map((o) => o.id)).toEqual(['good'])
  expect(record({ id: 'x' } as unknown as Entry)).toBeNull()
})

it('cart lines are validated: whatever «Принять» sends must be a real CartLine', () => {
  const ok = cart()[0]
  expect(isCartLine(ok)).toBe(true)
  for (const bad of [{ ...ok, qty: 0 }, { ...ok, size: -1 }, { ...ok, size: 1.5 }, { ...ok, mods: [1] }, { ...ok, at: 'x' }, { ...ok, pid: 3 }, { ...ok, key: undefined }, null, []])
    expect(isCartLine(bad), JSON.stringify(bad)).toBe(false)
  store.set(ORDERS_KEY, JSON.stringify([{ ...entry(), cart: [{ ...ok, qty: -2 }] }]))
  expect(list(NOW)).toEqual([])
})

it('keeps the newest 30; yesterday\'s business day is dropped', () => {
  for (let i = 0; i < 31; i++) record(entry({ id: `n${i}`, at: NOW + i }))
  const l = list(NOW)
  expect(l).toHaveLength(ORDERS_MAX)
  expect(l[0].id).toBe('n30')
  expect(l.at(-1)!.id).toBe('n1')
  // 04:59 Almaty next day is still today's business day; 05:00 is a new one
  expect(list(Date.parse('2026-12-08T23:59:00Z'))).toHaveLength(30)
  expect(list(Date.parse('2026-12-09T00:00:00Z'))).toEqual([])
  store.set(ORDERS_KEY, JSON.stringify([entry({ id: 'old', at: NOW - 864e5, day: bizDay(NOW - 864e5) })]))
  record(entry({ id: 'new' }))
  expect(store.get(ORDERS_KEY)).not.toContain('"old"')
})

it('a full storage keeps the newest 10 and touches no other key', () => {
  store.set('ak.outbox.v1', '[]')
  for (let i = 0; i < 10; i++) record(entry({ id: `n${i}`, at: NOW + i }))
  full = true
  record(entry({ id: 'n10', at: NOW + 10 }))
  const saved = JSON.parse(store.get(ORDERS_KEY)!) as Entry[]
  expect(saved.map((o) => o.id)).toEqual(['n10', 'n9', 'n8', 'n7', 'n6', 'n5', 'n4', 'n3', 'n2', 'n1'])
  expect(store.get('ak.outbox.v1')).toBe('[]')
})

it('the card shows the line\'s own discount and price, not the menu\'s after an edit', () => {
  const menu = structuredClone(SEED)
  menu.products.find((p) => p.id === 'raf')!.disc = ruleFromRow({ enabled: true, pct: 15, mode: 'always', days: [], from_min: 0, to_min: 60 })
  setMenu(menu)
  const lines = addLine([], 'raf', 0, [], 1, NOW)
  setMenu(SEED) // the rule is switched off and the price edited meanwhile
  const e = snapshot({ id: 'r', name: '', here: false, note: '', lines }, NOW)
  expect(e.lines[0].disc!.replace(/[  ]/g, ' ')).toBe('1 390 → 1 180 ₸ · скидка 15%')
  expect(e.total).toBe(1180)
  expect(e.saving).toBe(210)
})

it('cart lines may carry the snapshot; a bad one is refused', () => {
  const ok = cart()[0]
  const { pct: _p, base: _b, ...old } = ok
  expect(isCartLine(old)).toBe(true) // saved before the snapshot
  expect(isCartLine({ ...ok, pct: 20, base: 1290, sid: 7 })).toBe(true)
  for (const bad of [{ ...ok, pct: 91 }, { ...ok, pct: -1 }, { ...ok, base: 1.5 }, { ...ok, base: 100001 }, { ...ok, base: '1290' }, { ...ok, sid: 'x' }])
    expect(isCartLine(bad), JSON.stringify(bad)).toBe(false)
})

it('«Принять» sends a stored order whose drink was stop-listed or archived since the card; only an unnamed size is refused', () => {
  // the server's menu: sizes carry their product_sizes.id
  const withIds = { ...SEED, products: SEED.products.map((p, j) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 100 * (j + 1) + i })) })) }
  setMenu(withIds)
  const c = cart()
  expect(acceptBlock(c)).toBeNull()
  const stop = structuredClone(withIds)
  stop.products.find((p) => p.id === 'latte')!.off = true
  setMenu(stop)
  expect(acceptBlock(c)).toBeNull() // «Сегодня нет» after the card: place_order keeps the line
  const gone = structuredClone(withIds)
  gone.products = gone.products.filter((p) => p.id !== 'latte')
  setMenu(gone) // archived while the kiosk runs
  expect(acceptBlock(c)).toBeNull()
  expect(() => rpcArgs({ id: 'x', lines: c, name: '', here: true, note: '' })).not.toThrow()
  // after a reload: an entry with the size's id is still sent, the server knows the drink
  expect(acceptBlock([{ ...c[0], pid: 'never-seen' }])).toBeNull()
  expect(acceptBlock([{ ...c[0], mods: ['never-seen'] }])).toBeNull() // the server decides about an add-on
  // an entry saved before sizes carried their id, of a drink nothing knows: the size cannot be named
  const { sid: _s, ...old } = c[0]
  expect(acceptBlock([{ ...old, pid: 'never-seen' }])).toBe('Не удалось: напитка нет в меню')
  expect(() => rpcArgs({ id: 'x', lines: [{ ...old, pid: 'never-seen' }], name: '', here: true, note: '' })).toThrow()
  setMenu(SEED)
})

it('snapshot keeps the kiosk number the guest was shown', () => {
  const e = snapshot({ id: 'n', name: '', here: true, note: '', lines: cart(), no: 12 }, NOW)
  expect(e.no).toBe(12)
  expect(isEntry(e)).toBe(true)
  expect(record(e)).toBe('n')
  expect(list(NOW)[0].no).toBe(12)
  expect('no' in snapshot({ id: 'm', name: '', here: true, note: '', lines: cart() }, NOW)).toBe(false)
})

it('«Принять» follows a size the editor moved since the card (by its id), as the cart does', () => {
  const ids = (m: typeof SEED) => ({ ...m, products: m.products.map((p) => ({ ...p, sizes: p.sizes.map((s, i) => ({ ...s, id: 100 * (m.products.indexOf(p) + 1) + i })) })) })
  const before = ids(SEED)
  setMenu(before)
  const c = addLine([], 'latte', 1, [], 1, NOW) // 450 ml, the second size
  const sid = c[0].sid!
  // the 350 ml size is archived: 450 ml is now the first size
  const after = structuredClone(before)
  const latte = after.products.find((p) => p.id === 'latte')!
  latte.sizes = latte.sizes.filter((s) => s.id === sid)
  setMenu(after)
  expect(acceptBlock(c)).toBeNull() // sent by its id
  const moved = acceptCart(c)
  expect(moved[0]).toMatchObject({ size: 0, sid })
  expect(acceptBlock(moved)).toBeNull()
  // nothing is dropped: a line nothing is known about stays and goes by its size id
  expect(acceptCart([{ ...c[0], pid: 'never-seen' }])).toHaveLength(1)
  expect(acceptBlock(acceptCart([{ ...c[0], pid: 'never-seen' }]))).toBeNull()
  // the size itself archived: sent by its id all the same (place_order keeps an archived size)
  latte.sizes = latte.sizes.map((s) => ({ ...s, id: s.id! + 1 }))
  setMenu(after)
  expect(acceptBlock(acceptCart(c))).toBeNull()
  // unchanged lines are the same objects
  setMenu(before)
  expect(acceptCart(c)[0]).toBe(c[0])
})

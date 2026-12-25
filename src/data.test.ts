import { afterEach, expect, it } from 'vitest'
import {
  CATS, PRODUCTS, MODS, GROUPS, SEED, fill, addLine, cheapen, editLine, endVisit, pctNow, shopPct, startVisit, MAX_QTY, cartSaving, cartSums, pctSignature, UI, cartTotal, listPrice, pctAt, serverNow, setClockOffset, sizePrice, stepLine, drinks, inventName, isQuick, lineOff, lineSize, modById, NAME_MAX, NOTE_MAX,
  productById, pruneCart, room, setMenu, ticketMod, ticketName, toggleMod, unitPrice, type CartLine,
} from './data'
import { typeChar } from './typeChar'

afterEach(() => { setMenu(SEED); setClockOffset(0); endVisit() })

it('prices a 450 ml latte with oat milk and two syrups', () => {
  expect(unitPrice({ pid: 'latte', size: 1, mods: ['m-oat', 's-vanilla', 's-caramel'] })).toBe(1390 + 690 + 150 + 150)
})

it('merges identical lines regardless of the order of options', () => {
  let c = addLine([], 'latte', 1, ['s-vanilla', 'm-oat'])
  c = addLine(c, 'latte', 1, ['m-oat', 's-vanilla'], 2)
  c = addLine(c, 'latte', 0, [])
  expect(c).toHaveLength(2)
  expect(c[0].qty).toBe(3)
  expect(cartTotal(c)).toBe(3 * (1390 + 690 + 150) + 1290)
})

it('milk is one choice, syrups stop at two', () => {
  expect(toggleMod(['m-oat'], 'm-coco')).toEqual(['m-coco'])
  expect(toggleMod(['m-oat', 's-vanilla', 's-caramel'], 's-hazel')).toEqual(['m-oat', 's-caramel', 's-hazel'])
  expect(toggleMod(['s-vanilla'], 's-vanilla')).toEqual([])
})

it('teas, lemonades and smoothies go to the cart in one tap', () => {
  for (const p of PRODUCTS.filter((p) => ['tea', 'lemonade', 'smoothie'].includes(p.cat))) expect(isQuick(p), p.id).toBe(true)
  expect(isQuick(PRODUCTS.find((p) => p.id === 'latte')!)).toBe(false)
})

it('menu data is complete in all three languages', () => {
  for (const p of PRODUCTS) {
    for (const v of [...Object.values(p.name), ...Object.values(p.desc)]) expect(v, p.id).toBeTruthy()
    expect(p.sizes.length, p.id).toBeGreaterThan(0)
    for (const g of p.mods ?? []) expect(MODS.some((m) => m.group === g), `${p.id}:${g}`).toBe(true)
  }
  expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(PRODUCTS.length)
  expect(GROUPS.syrup.max).toBe(2)
})

it('russian archer names agree in gender', () => {
  const seq = (...xs: number[]) => () => xs.shift()!
  // nouns: index 7 = «Тетива» (feminine); adjectives: index 0 = Меткий/Меткая
  expect(inventName('ru', seq(7.5 / 12, 0))).toBe('Меткая Тетива')
  expect(inventName('ru', seq(0, 0))).toBe('Меткий Лучник')
  for (let i = 0; i < 50; i++) expect(inventName('kk')).toMatch(/^\S+ \S+$/)
})

it('on-screen keyboard capitalises names, not notes, and guards spaces and length', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max = 20) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(typeAll('МЕТКАЯ ЛИСА', 'words')).toBe('Меткая Лиса')
  expect(typeAll('ӘСЕЛ', 'words')).toBe('Әсел')
  expect(typeAll('БЕЗ САХАРА', 'sentence', 80)).toBe('Без сахара')
  expect(typeAll('  А  Б', 'words')).toBe('А Б')
  expect(typeAll('АААААААААААААААААААААААА', 'words')).toHaveLength(20)
})

it('keyboard capitalises after a hyphen and skips leading punctuation', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max: number) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(typeAll('АННА-МАРИЯ', 'words', NAME_MAX)).toBe('Анна-Мария')
  expect(typeAll('-,Ё', 'words', NAME_MAX)).toBe('Ё')
  expect(typeAll('ЁЛКА, ЁЖ', 'sentence', NOTE_MAX)).toBe('Ёлка, ёж')
  expect(typeAll('А'.repeat(30), 'words', NAME_MAX)).toHaveLength(16)
})

it('keyboard: caps at the start and after a space or «-», no doubled separators, 16 and 80 limits', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max: number) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(NAME_MAX).toBe(16)
  expect(NOTE_MAX).toBe(80)
  expect(typeAll('айгерим', 'words', NAME_MAX)).toBe('Айгерим')
  expect(typeAll('ANNA  MARIA--LOU', 'words', NAME_MAX)).toBe('Anna Maria-Lou')
  expect(typeAll(' -АН', 'words', NAME_MAX)).toBe('Ан')
  expect(typeAll('А -Б', 'words', NAME_MAX)).toBe('А Б')
  expect(typeAll('Александра-Мария', 'words', NAME_MAX)).toBe('Александра-Мария') // exactly 16
  expect(typeAll('АлександраМарияАнна', 'words', NAME_MAX)).toBe('Александрамарияа') // a 19-letter name stops at 16
  // sentence mode: only the first letter is a capital; the comma stays, but not twice or first
  expect(typeAll(',БЕЗ САХАРА,, ПОЖАЛУЙСТА', 'sentence', NOTE_MAX)).toBe('Без сахара, пожалуйста')
  expect(typeAll('Я'.repeat(100), 'sentence', NOTE_MAX)).toHaveLength(80)
})

it('barista sees the drink type and the milk', () => {
  expect(ticketName(productById['tea-kazakh'])).toBe('Чай Казахский')
  expect(ticketName(productById.latte)).toBe('Латте')
  expect(ticketName(productById['shake-choc'])).toBe('Милкшейк Шоколадный')
  expect(ticketMod(modById['m-oat'])).toBe('Овсяное молоко')
  expect(ticketMod(modById['s-caramel'])).toBe('Карамель')
})

it('counts drinks in Russian', () => {
  expect([1, 2, 5, 11, 21, 22].map((n) => drinks(n, 'ru'))).toEqual(['1 напиток', '2 напитка', '5 напитков', '11 напитков', '21 напиток', '22 напитка'])
})

it('setMenu swaps the menu every price reader sees', () => {
  const m = structuredClone(SEED); m.products.find((p) => p.id === 'latte')!.sizes[1].price = 1450
  setMenu(m)
  expect(unitPrice({ pid: 'latte', size: 1, mods: ['m-oat'] })).toBe(1450 + 690)
  expect(PRODUCTS).toBe(m.products)
})

it('a cart line is off when its drink or an option is in the stop-list', () => {
  setMenu(structuredClone(SEED))
  const [line] = addLine([], 'latte', 0, ['m-oat'])
  expect(lineOff(line)).toBe(false)
  modById['m-oat'].off = true;  expect(lineOff(line)).toBe(true)
  modById['m-oat'].off = false; productById.latte.off = true; expect(lineOff(line)).toBe(true)
})

it('pruneCart drops lines nothing is known about', () => {
  const ok = addLine([], 'latte', 1, ['m-oat'])
  expect(pruneCart(ok)).toBe(ok)
  const bad = [...ok, { ...ok[0], key: 'a', pid: 'gone' }, { ...ok[0], key: 'b', size: 5 }, { ...ok[0], key: 'c', mods: ['x-gone'] },
    { ...ok[0], key: 'e', pid: 'constructor' }]
  expect(pruneCart(bad)).toEqual(ok)
  // an option the drink no longer takes (the editor changed its groups): the line stays, off
  const tea = { ...ok[0], key: 'd', pid: 'tea-kazakh', size: 0, mods: ['m-oat'] }
  expect(pruneCart([tea])).toEqual([tea])
  expect(lineOff(tea)).toBe(true)
})

it('a drink or option archived while in the cart stays there, off, until the guest removes it', () => {
  let id = 0
  const m = structuredClone(SEED)
  for (const p of m.products) for (const s of p.sizes) s.id = ++id
  setMenu(m)
  const c = addLine(addLine(addLine([], 'raf', 0, []), 'latte', 1, ['m-oat']), 'cappuccino', 0, [])
  const before = { total: cartSums(c).total, raf: unitPrice(c[0]) }
  const next = structuredClone(m)
  next.products = next.products.filter((p) => p.id !== 'raf')
  next.mods = next.mods.filter((x) => x.id !== 'm-oat')
  setMenu(next)
  expect(PRODUCTS.some((p) => p.id === 'raf')).toBe(false)
  expect(MODS.some((x) => x.id === 'm-oat')).toBe(false)
  expect(pruneCart(c)).toBe(c)
  expect(c.map(lineOff)).toEqual([true, true, false])
  expect(unitPrice(c[0])).toBe(before.raf) // still named and priced from what the guest saw
  expect(cartSums(c)).toMatchObject({ count: 1, total: before.total - unitPrice(c[0]) - unitPrice(c[1]), anyOff: true })
  // it survives further refreshes and comes back on sale when restored
  setMenu(structuredClone(next))
  expect(pruneCart(c)).toBe(c)
  expect(lineOff(c[0])).toBe(true)
  setMenu(m)
  expect(c.map(lineOff)).toEqual([false, false, false])
})

it('addLine stops at 20 cups and 30 lines', () => {
  expect(addLine(addLine([], 'latte', 1, [], 15), 'latte', 1, [], 10)[0].qty).toBe(20)
  const all = PRODUCTS.flatMap((p) => p.sizes.map((_, i) => [p.id, i] as const))
  const full = all.slice(0, 30).reduce((c, [pid, i]) => addLine(c, pid, i, []), [] as CartLine[])
  expect(addLine(full, all[30][0], all[30][1], [])).toBe(full)
})

it('room says how many cups addLine still takes for a drink', () => {
  expect(room([], 'latte', 1, [])).toBe(20)
  const c = addLine([], 'latte', 1, ['s-vanilla', 'm-oat'], 18)
  expect(room(c, 'latte', 1, ['m-oat', 's-vanilla'])).toBe(2)
  expect(room(c, 'latte', 0, [])).toBe(20)
  const all = PRODUCTS.flatMap((p) => p.sizes.map((_, i) => [p.id, i] as const))
  const full = all.slice(0, 30).reduce((x, [pid, i]) => addLine(x, pid, i, []), [] as CartLine[])
  expect(room(full, all[30][0], all[30][1], [])).toBe(0)
  expect(room(full, all[0][0], all[0][1], [])).toBe(19)
})

// ---------- discounts and the grace rule ----------
// Latte −20% every day 20:00–22:00 Almaty; Раф −15% always. Mon 2026-12-07, Almaty = UTC+5.
const almaty = (hh: number, mm: number) => Date.UTC(2026, 11, 7, hh - 5, mm)
const IN = almaty(21, 0), AFTER = almaty(22, 0), BEFORE = almaty(19, 59)
function discountMenu(off = false) {
  setMenu({ ...SEED, products: SEED.products.map((p) =>
    p.id === 'latte' ? { ...p, off, disc: { on: true, pct: 20, mode: 'schedule' as const, days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 } }
    : p.id === 'raf' ? { ...p, disc: { on: true, pct: 15, mode: 'always' as const, days: [], from: 1200, to: 1320 } } : p) })
}

it('a discounted line is priced at its own moment, not at now', () => {
  discountMenu()
  const c = addLine([], 'latte', 0, ['m-oat'], 2, IN)
  expect(c[0].at).toBe(IN)
  expect(unitPrice(c[0])).toBe(1030 + 690) // only the size price is discounted, the oat milk stays full
  expect(listPrice(c[0])).toBe(1290 + 690)
  setClockOffset(AFTER - Date.now()) // the window has closed: the line keeps its price
  expect(serverNow()).toBeGreaterThanOrEqual(AFTER)
  expect(unitPrice(c[0])).toBe(1030 + 690)
  expect(unitPrice({ pid: 'latte', size: 0, mods: [] })).toBe(1290) // no moment: now
  expect(cartTotal(c)).toBe(2 * (1030 + 690))
  expect(cartSaving(c)).toBe(2 * 260)
  expect(sizePrice(productById.latte, 1, IN)).toBe(1110)
  expect(sizePrice(productById.raf, 0, BEFORE)).toBe(1180)
})

it('a stop-listed drink shows no discount: full price and no saving', () => {
  discountMenu(true)
  expect(pctAt(productById.latte, IN)).toBe(0)
  const c = addLine([], 'latte', 0, [], 1, IN)
  expect(unitPrice(c[0])).toBe(1290)
  expect(cartSaving(c)).toBe(0)
})

// «Скидка на все напитки»: −20% every day from 20:00 till closing, beside latte's and raf's own
const SHOP = { on: true, pct: 20, mode: 'schedule' as const, days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 300 }
const at = (t: number) => setClockOffset(t - Date.now())
function shopMenu(own: Record<string, number> = {}) {
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, shop: SHOP, ...(own[p.id] ? { disc: { on: true, pct: own[p.id], mode: 'always' as const, days: [], from: 1200, to: 1320 } } : {}) })) })
}

it('the shop\'s discount is on every drink, and the larger of it and the drink\'s own holds', () => {
  shopMenu({ latte: 30, raf: 15 })
  expect(PRODUCTS.every((p) => pctAt(p, IN) >= 20)).toBe(true)
  expect(['latte', 'raf', 'americano'].map((id) => pctAt(productById[id], IN))).toEqual([30, 20, 20])
  expect(['latte', 'raf', 'americano'].map((id) => pctAt(productById[id], BEFORE))).toEqual([30, 15, 0])
  expect(pctAt({ ...productById.latte, off: true }, IN)).toBe(0)
})

it('chosen at 19:59, it gets the discount of 20:00, and never a higher price', () => {
  shopMenu({ raf: 30 })
  at(BEFORE)
  startVisit()
  const c = addLine(addLine([], 'latte', 0, ['m-oat'], 2), 'raf', 0, [])
  expect(cheapen(c)).toBe(c)   // nothing has changed yet: the same array
  expect(cartTotal(c)).toBe(2 * (1290 + 690) + 970)
  at(almaty(20, 1))
  const now = cheapen(c)
  expect(now[0]).toMatchObject({ key: c[0].key, pct: 20, base: 1290, qty: 2 })
  expect(pctAt(productById.latte, now[0].at)).toBe(20)   // the moment the server will price it by
  expect(now[1]).toBe(c[1])   // its own 30% is larger
  expect(cartTotal(now)).toBe(2 * (1030 + 690) + 970)
  expect(cheapen(now)).toBe(now)
  expect(shopPct()).toBe(20)
  at(almaty(29, 0))   // 05:00, the window is over
  expect(cheapen(now)).toBe(now)
})

it('a guest who came while the discount was on keeps it to the end of the visit, the next one does not', () => {
  setMenu({ ...SEED, products: SEED.products.map((p) => ({ ...p, shop: { ...SHOP, to: 1320 } })) })
  const came = almaty(21, 58), p = productById.latte
  at(came)
  startVisit()
  at(almaty(22, 1))
  expect([pctNow(p), sizePrice(p, 0), shopPct()]).toEqual([20, 1030, 20])
  const c = addLine([], 'latte', 0, [])
  expect(unitPrice(c[0])).toBe(1030)
  expect(pctAt(p, c[0].at)).toBe(20)   // priced_at is of the visit's beginning, so the server says the same
  expect(stepLine(c, c[0].key, 1)).toMatchObject([{ qty: 2, pct: 20 }])
  expect(editLine(c, c[0].key, 1, [])).toMatchObject([{ size: 1, pct: 20 }])
  endVisit()
  expect([pctNow(p), sizePrice(p, 0), shopPct()]).toEqual([0, 1290, 0])
  startVisit()
  expect(unitPrice(addLine([], 'latte', 0, [])[0])).toBe(1290)
})

it('merges only lines with the same discount; a merge keeps the first line\'s moment', () => {
  discountMenu()
  let c = addLine([], 'latte', 0, [], 1, IN)
  c = addLine(c, 'latte', 0, [], 2, IN + 60_000)
  expect(c).toHaveLength(1)
  expect(c[0]).toMatchObject({ qty: 3, at: IN })
  // after the window: a separate full-price line, with its own key and moment
  c = addLine(c, 'latte', 0, [], 1, AFTER)
  expect(c).toHaveLength(2)
  expect(c[1]).toMatchObject({ qty: 1, at: AFTER, key: `latte|0@${AFTER}` })
  expect(new Set(c.map((l) => l.key)).size).toBe(2)
  expect(c.map(unitPrice)).toEqual([1030, 1290])
  expect(cartTotal(c)).toBe(3 * 1030 + 1290)
  expect(cartSaving(c)).toBe(3 * 260)
  // more after the window joins the full-price line; before 20:00 is full price too
  c = addLine(c, 'latte', 0, [], 1, AFTER + 60_000)
  c = addLine(c, 'latte', 0, [], 1, BEFORE)
  expect(c.map((l) => l.qty)).toEqual([3, 3])
  // the next evening's window is the same 20%: it joins the discounted line
  c = addLine(c, 'latte', 0, [], 1, IN + 86_400_000)
  expect(c.map((l) => l.qty)).toEqual([4, 3])
  // «Раф» is −15% always: one line
  expect(addLine(addLine([], 'raf', 0, [], 1, BEFORE), 'raf', 0, [], 1, AFTER)).toHaveLength(1)
})

it('room and «+» follow the same rule', () => {
  discountMenu()
  const c = addLine([], 'latte', 0, [], 20, IN)
  expect(room(c, 'latte', 0, [], IN)).toBe(0)
  expect(room(c, 'latte', 0, [], AFTER)).toBe(20) // it would be a new line
  const key = c[0].key
  expect(stepLine(c, key, 1, IN)).toEqual(c) // already at MAX_QTY
  const one = addLine([], 'latte', 0, [], 1, IN)
  expect(stepLine(one, key, 1, IN + 1000)).toEqual([{ ...one[0], qty: 2 }])
  const split = stepLine(one, key, 1, AFTER)
  expect(split.map((l) => [l.qty, unitPrice(l)])).toEqual([[1, 1030], [1, 1290]])
  expect(stepLine(split, key, -1, AFTER)).toEqual([split[1]]) // «−» never splits; at 0 the line goes
  expect(stepLine(one, 'nope', 1)).toBe(one)
})

// ---------- editing a cart line (its drink screen's «Сохранить») ----------
it('an edited line keeps its quantity and its place, priced as a fresh add', () => {
  discountMenu()
  let c = addLine([], 'raf', 0, [], 1, BEFORE)
  c = addLine(c, 'latte', 0, [], 3, BEFORE) // full price: before the window
  c = addLine(c, 'cappuccino', 0, [], 1, BEFORE)
  const e = editLine(c, c[1].key, 1, ['m-oat'], IN)!
  expect(e.map((l) => l.pid)).toEqual(['raf', 'latte', 'cappuccino']) // in place: nothing dropped, nothing added
  expect(e[0]).toBe(c[0])
  expect(e[2]).toBe(c[2])
  expect(e[1]).toEqual({ key: 'latte|1|m-oat', pid: 'latte', size: 1, mods: ['m-oat'], qty: 3, at: IN, pct: 20, base: 1390 })
  expect(e[1]).toEqual({ ...addLine([], 'latte', 1, ['m-oat'], 3, IN)[0] }) // the same line a fresh add makes
  expect(unitPrice(e[1])).toBe(1110 + 690)
  expect(cartTotal(e)).toBe(cartTotal(c) - 3 * 1290 + 3 * (1110 + 690))
  // the window closed since: the edit is priced at the save, full price
  expect(unitPrice(editLine(addLine([], 'latte', 0, [], 1, IN), 'latte|0', 1, [], AFTER)![0])).toBe(1390)
})

it('saved unchanged, the line stays as it is, with its own price', () => {
  discountMenu()
  const c = addLine([], 'latte', 1, ['s-vanilla', 'm-oat'], 2, IN)
  expect(editLine(c, c[0].key, 1, ['m-oat', 's-vanilla'], AFTER)).toBe(c) // the order of options does not matter
  expect(unitPrice(c[0])).toBe(1110 + 690 + 150) // the discount the guest saw is kept
})

it('an edited line joins an identical line the way a fresh add would', () => {
  discountMenu()
  let c = addLine([], 'latte', 1, ['m-oat'], 2, IN)
  c = addLine(c, 'raf', 0, [], 1, IN)
  c = addLine(c, 'latte', 0, [], 3, IN)
  const e = editLine(c, c[2].key, 1, ['m-oat'], IN + 60_000)!
  expect(e).toEqual([{ ...c[0], qty: 5 }, c[1]]) // one line, at the first one's place and moment, no duplicate
  expect(cartTotal(e)).toBe(5 * (1110 + 690) + unitPrice(c[1]))
  expect(new Set(e.map((l) => l.key)).size).toBe(e.length)
  // the identical line has another price now (its window closed): no merge, a line of its own, as addLine does
  const split = editLine(c, c[2].key, 1, ['m-oat'], AFTER)!
  expect(split.map((l) => [l.key, l.qty, unitPrice(l)])).toEqual([
    ['latte|1|m-oat', 2, 1110 + 690], ['raf|0', 1, unitPrice(c[1])], [`latte|1|m-oat@${AFTER}`, 3, 1390 + 690],
  ])
  expect(addLine(c, 'latte', 1, ['m-oat'], 3, AFTER).map((l) => l.key)).toContain(`latte|1|m-oat@${AFTER}`)
})

it('an edit never passes MAX_QTY nor adds a line', () => {
  let c = addLine([], 'latte', 1, [], 15)
  c = addLine(c, 'latte', 0, [], 6)
  expect(editLine(c, c[1].key, 1, [])).toBeNull() // 15 + 6 > 20: refused, nothing is clamped away
  c = stepLine(c, c[1].key, -1)
  expect(editLine(c, c[1].key, 1, [])).toEqual([{ ...c[0], qty: MAX_QTY }])
  const all = PRODUCTS.flatMap((p) => p.sizes.map((_, i) => [p.id, i] as const))
  const full = all.slice(0, 30).reduce((x, [pid, i]) => addLine(x, pid, i, []), [] as CartLine[])
  const e = editLine(full, full[0].key, full[0].size, ['m-oat'])
  expect(full[0].pid).toBe('espresso') // espresso takes no milk: refused
  expect(e).toBeNull()
  const latte = full.findIndex((l) => l.pid === 'latte')
  const f = editLine(full, full[latte].key, full[latte].size, ['m-oat'])!
  expect(f).toHaveLength(30)
  expect(f[latte]).toMatchObject({ pid: 'latte', mods: ['m-oat'], qty: 1 })
})

it('an edit is refused for a drink, size or option that cannot be ordered now', () => {
  const c = addLine([], 'latte', 0, [])
  expect(editLine(c, 'nope', 0, [])).toBeNull()
  expect(editLine(c, c[0].key, 2, [])).toBeNull()
  expect(editLine(c, c[0].key, 0, ['gone'])).toBeNull()
  expect(editLine(c, c[0].key, 0, ['constructor'])).toBeNull()
  setMenu({ ...SEED, mods: SEED.mods.map((m) => (m.id === 'm-oat' ? { ...m, off: true } : m)) })
  expect(editLine(c, c[0].key, 0, ['m-oat'])).toBeNull()
  setMenu({ ...SEED, products: SEED.products.map((p) => (p.id === 'latte' ? { ...p, off: true } : p)) })
  expect(editLine(c, c[0].key, 1, [])).toBeNull()
  expect(editLine(c, c[0].key, 0, [])).toBeNull() // a stop-listed line can only be removed
})

it('the cart bar\'s count and total agree: both leave out a stop-listed line', () => {
  let c = addLine([], 'latte', 0, [], 2, 0)
  c = addLine(c, 'raf', 1, [], 1, 0)
  c = addLine(c, 'cappuccino', 0, ['m-oat'], 1, 0)
  expect(cartSums(c)).toEqual({ count: 4, total: 2 * 1290 + 1590 + 1290 + 690, saving: 0, anyOff: false })
  const menu = structuredClone(SEED)
  menu.products.find((p) => p.id === 'raf')!.off = true
  menu.mods.find((m) => m.id === 'm-oat')!.off = true
  setMenu(menu)
  expect(cartSums(c)).toEqual({ count: 2, total: 2 * 1290, saving: 0, anyOff: true })
})

it('the discount signature changes only when a window opens or closes', () => {
  const menu = structuredClone(SEED)
  menu.products.find((p) => p.id === 'iced-latte')!.disc = { on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 }
  setMenu(menu)
  const at = (hm: string) => Date.parse(`2026-12-08T${hm}:00Z`) // UTC; Almaty is +5
  expect(pctSignature(at('15:00'))).toBe(pctSignature(at('16:59')))
  expect(pctSignature(at('14:59'))).not.toBe(pctSignature(at('15:00')))
  expect(pctSignature(at('16:59'))).not.toBe(pctSignature(at('17:00')))
})

it('new guest strings exist in all three languages and keep their placeholders', () => {
  for (const k of ['holdToOrder', 'holdOn', 'pickWhere', 'editOrder', 'newOrder', 'restartAsk', 'baristaOnly', 'until', 'pctUntil', 'pctToday', 'youSave', 'notToday', 'justOut'] as const) {
    const v = UI[k]
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
    for (const l of ['kk', 'en'] as const) {
      expect(v[l], `${k}.${l}`).toBeTruthy()
      expect(holes(v[l]), `${k}.${l}`).toBe(holes(v.ru))
    }
  }
  expect(UI.justOut.ru).toBe('Только что закончилось')
})

// ---------- the line's price snapshot ----------
it('a line added at −20 % keeps 1 030 ₸ after the product\'s rule is switched off', () => {
  discountMenu()
  const c = addLine([], 'latte', 0, [], 2, IN)
  expect(c[0]).toMatchObject({ pct: 20, base: 1290 })
  setMenu({ ...SEED, products: PRODUCTS.map((p) => (p.id === 'latte' ? { ...p, disc: undefined } : p)) })
  expect(pctAt(productById.latte, IN)).toBe(0)
  expect(unitPrice(c[0])).toBe(1030)
  expect(listPrice(c[0])).toBe(1290)
  expect(cartSums(c)).toEqual({ count: 2, total: 2 * 1030, saving: 2 * 260, anyOff: false })
})

const repriced = (pid: string, size: number, price: number) => {
  const m = structuredClone(SEED); m.products.find((p) => p.id === pid)!.sizes[size].price = price
  setMenu(m)
}

it('a size price raised in the menu does not change an existing line', () => {
  const c = addLine([], 'latte', 1, ['m-oat'], 1, 0)
  repriced('latte', 1, 1450)
  expect(unitPrice(c[0])).toBe(1390 + 690)
  expect(listPrice(c[0])).toBe(1390 + 690)
  expect(cartTotal(c)).toBe(1390 + 690)
  expect(cartSaving(c)).toBe(0)
  expect(unitPrice({ pid: 'latte', size: 1, mods: [] })).toBe(1450) // a price shown outside the cart is the menu's
  // «−» and a «+» at the same price keep the snapshot
  const c2 = addLine([], 'latte', 0, [], 2, 0)
  expect(stepLine(c2, c2[0].key, -1, 1)).toEqual([{ ...c2[0], qty: 1 }])
})

it('an add after the change gets the new price as a separate line', () => {
  let c = addLine([], 'latte', 1, [], 1, 0)
  repriced('latte', 1, 1450)
  expect(room(c, 'latte', 1, [], 1)).toBe(20) // it would be a new line
  c = addLine(c, 'latte', 1, [], 1, 1)
  expect(c).toHaveLength(2)
  expect(new Set(c.map((l) => l.key)).size).toBe(2)
  expect(c.map(unitPrice)).toEqual([1390, 1450])
  // «+» on the old line: the cup goes to the line at today's price
  c = stepLine(c, c[0].key, 1, 2)
  expect(c.map((l) => [l.qty, unitPrice(l)])).toEqual([[1, 1390], [2, 1450]])
  // back at the old price: «+» joins its own line again
  repriced('latte', 1, 1390)
  expect(stepLine(c, c[0].key, 1, 3).map((l) => l.qty)).toEqual([2, 2])
})

it('a line follows its size when the editor archives or reorders sizes', () => {
  let id = 0
  const m = structuredClone(SEED)
  for (const p of m.products) for (const s of p.sizes) s.id = ++id
  setMenu(m)
  let c = addLine([], 'latte', 1, ['m-oat'], 1, 0)
  c = addLine(c, 'latte', 0, [], 1, 0)
  c = addLine(c, 'raf', 0, [], 1, 0)
  const [big, small] = c.map((l) => l.sid)
  expect([big, small]).toEqual([m.products.find((p) => p.id === 'latte')!.sizes[1].id, m.products.find((p) => p.id === 'latte')!.sizes[0].id])
  expect(pruneCart(c)).toBe(c)
  // the sizes swap places: each line follows its own
  const swapped = structuredClone(m); swapped.products.find((p) => p.id === 'latte')!.sizes.reverse(); setMenu(swapped)
  expect(pruneCart(c).map((l) => [l.size, l.sid])).toEqual([[0, big], [1, small], [0, c[2].sid]])
  // the 350 ml size is archived: the 450 ml line moves to index 0, the 350 ml line stays, off, with its own cup
  const next = structuredClone(m); next.products.find((p) => p.id === 'latte')!.sizes.shift(); setMenu(next)
  const p = pruneCart(c)
  expect(p.map((l) => [l.pid, l.size, l.sid])).toEqual([['latte', 0, big], ['latte', 0, small], ['raf', 0, c[2].sid]])
  expect(p.map(lineOff)).toEqual([false, true, false])
  expect(lineSize(p[1])).toEqual(m.products.find((x) => x.id === 'latte')!.sizes[0])
  expect(unitPrice(p[0])).toBe(1390 + 690)
  expect(pruneCart(p)).toBe(p)
  // a new 450 ml with oat milk joins the moved line
  expect(addLine(p, 'latte', 0, ['m-oat'], 1, 1)[0]).toMatchObject({ qty: 2, sid: big })
})

// ---------- Kazakh: no case suffix glued to a time or a number ----------
// «{t}-ге» is wrong for 10:00 (онға): the ending depends on how the number is read. A time or number stands alone.
const glued = /[}%\d]-?\p{L}/u
// a postposition that governs a case right after a time or number: «{t} дейін» lacks the «-ге» the hour would need
// («{s} секундтан кейін» is fine: the noun carries the ablative)
const bare = /[}%\d]\s+(дейін|бастап|кейін|соң)(?!\p{L})/u
const kkTexts = (): [string, string][] => [
  ...Object.entries(UI).map(([k, v]): [string, string] => [`UI.${k}`, v.kk]),
  ...CATS.map((c): [string, string] => [`cat.${c.id}`, c.name.kk]),
  ...Object.entries(GROUPS).map(([k, g]): [string, string] => [`group.${k}`, g.name.kk]),
  ...MODS.map((m): [string, string] => [`mod.${m.id}`, m.name.kk]),
  ...PRODUCTS.flatMap((p): [string, string][] => [[`product.${p.id}`, p.name.kk], [`product.${p.id}.desc`, p.desc.kk]]),
]

it('no Kazakh text glues a case suffix after a placeholder, a percent or a digit', () => {
  const texts = kkTexts()
  expect(texts.length).toBeGreaterThan(80)
  for (const [k, s] of texts) expect(s, k).not.toMatch(glued)
  for (const [k, s] of texts) expect(s, k).not.toMatch(bare)
  // filled with real times and numbers, still nothing glued
  const v = { t: '10:00', p: 20, n: 3, d: '200 ₸', ml: 450, s: 9 }
  for (const [k, s] of texts) expect(fill(s, v), k).not.toMatch(/\d-?\p{L}/u)
  expect(drinks(3, 'kk')).not.toMatch(/\d-?\p{L}/u)
})

it('the suffix check catches the old wording', () => {
  for (const bad of ['{t}-ге дейін', '{t}ге дейін', '10:00-да', '{p}%-ке']) expect(bad).toMatch(glued)
  expect('аяқталуы: {t}').not.toMatch(glued)
  for (const bad of ['{t} дейін', '10:00 бастап', '{n} кейін', '{t} соң']) expect(bad).toMatch(bare)
  for (const ok of ['{s} секундтан кейін', 'екеуге дейін', 'жеңілдік аяқталуы: {t}']) expect(ok).not.toMatch(bare)
})

it('the discount end, the splash ring and the syrup tile read in three languages, the time alone in Kazakh', () => {
  expect(fill(UI.until.kk, { t: '17:00' })).toBe('жеңілдік аяқталуы: 17:00')
  expect(fill(UI.pctUntil.kk, { p: 20, t: '17:00' })).toBe('−20%, аяқталуы: 17:00')
  expect(UI.tap).toEqual({ ru: 'Коснитесь', kk: 'Түртіңіз', en: 'Tap' })
  expect(UI.noSyrup).toEqual({ ru: 'Без сиропа', kk: 'Сиропсыз', en: 'No syrup' })
  expect(UI.noExtra).toEqual({ ru: 'Без добавок', kk: 'Қосымшасыз', en: 'No extras' })
})

it('the thank-you never inflects the name: it opens the line, a comma after it, in every language', () => {
  expect(UI.orderInName).toEqual({ ru: '{n}, заказ принят', kk: '{n}, тапсырыс қабылданды', en: '{n}, your order is in' })
  expect(UI.orderIn).toEqual({ ru: 'Заказ принят', kk: 'Тапсырыс қабылданды', en: 'Your order is in' })
  for (const s of Object.values(UI.orderInName)) expect(s).toMatch(/^\{n\}, \p{Ll}/u)
  expect(fill(UI.orderInName.kk, { n: 'Әлия' })).toBe('Әлия, тапсырыс қабылданды')
})

it('the plombir shake reads «Ice cream» in English; Russian and Kazakh keep «Пломбир»', () => {
  const p = productById['shake-plombir']
  expect(p.name).toEqual({ ru: 'Пломбир', kk: 'Пломбир', en: 'Ice cream' })
  expect(p.desc).toEqual({ ru: 'Молочный коктейль с пломбиром', kk: 'Пломбир қосылған сүт коктейлі', en: 'Milkshake with vanilla ice cream' })
})

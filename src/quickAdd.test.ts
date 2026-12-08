import { afterEach, expect, it } from 'vitest'
import { MAX_LINES, MAX_QTY, PRODUCTS, SEED, UI, tenge, addLine, cartTotal, productById, setMenu, unitPrice, type CartLine, type Product } from './data'
import { canQuickAdd, cannotAdd, chipLabel, defaultMods, quickAdd } from './quickAdd'
import { discounted } from './discount'

afterEach(() => setMenu(SEED))

const T = Date.parse('2026-12-09T06:00:00Z') // Wednesday 11:00 Almaty
const at = (hm: string) => Date.parse(`2026-12-09T${hm}:00+05:00`)
const withProduct = (id: string, f: (p: Product) => Product) => setMenu({ ...SEED, products: SEED.products.map((p) => (p.id === id ? f(p) : p)) })

it('a chip adds one cup of that size with the default options, as «Добавить» on the drink screen would', () => {
  const r = quickAdd([], 'latte', 1, T)!
  expect(r.lines).toEqual(addLine([], 'latte', 1, defaultMods(), 1, T))
  expect(r.lines[0]).toMatchObject({ pid: 'latte', size: 1, mods: [], qty: 1, at: T, base: 1390, pct: 0 })
  expect(r.key).toBe(r.lines[0].key)
  expect(cartTotal(r.lines)).toBe(1390)
})

it('a second tap merges into the same line; the undo key is that line', () => {
  const one = quickAdd([], 'latte', 0, T)!
  const two = quickAdd(one.lines, 'latte', 0, T + 1000)!
  expect(two.lines).toHaveLength(1)
  expect(two.lines[0].qty).toBe(2)
  expect(two.key).toBe(one.key)
  // a cup with options from the drink screen is another line; a plain chip cup still merges into the plain one
  const withMilk = addLine(two.lines, 'latte', 0, ['m-oat'], 1, T)
  const three = quickAdd(withMilk, 'latte', 0, T)!
  expect(three.lines).toHaveLength(2)
  expect(three.lines.find((l) => l.key === three.key)).toMatchObject({ mods: [], qty: 3 })
})

it('the price and the discount are those of the tap, and the line keeps them (grace)', () => {
  withProduct('raf', (p) => ({ ...p, disc: { on: true, pct: 15, mode: 'always', days: [], from: 0, to: 0 } }))
  const raf = quickAdd([], 'raf', 0, T)!
  expect(raf.lines[0]).toMatchObject({ pct: 15, base: 1390 })
  expect(unitPrice(raf.lines[0])).toBe(1180)
  // latte: −20% from 20:00 to 22:00; added at 21:30, it keeps −20% after the window closes
  withProduct('latte', (p) => ({ ...p, disc: { on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320 } }))
  const inWindow = quickAdd([], 'latte', 0, at('21:30'))!
  expect(inWindow.lines[0]).toMatchObject({ pct: 20, base: 1290 })
  expect(unitPrice(inWindow.lines[0])).toBe(discounted(1290, 20))
  // a cup added after the window is a line of its own at the full price; the first one stays discounted
  const after = quickAdd(inWindow.lines, 'latte', 0, at('22:30'))!
  expect(after.lines).toHaveLength(2)
  expect(after.key).not.toBe(inWindow.key)
  expect(after.lines.map(unitPrice)).toEqual([discounted(1290, 20), 1290])
  // an admin price change later does not touch the open line
  withProduct('latte', (p) => ({ ...p, sizes: p.sizes.map((s) => ({ ...s, price: s.price + 500 })) }))
  expect(unitPrice(after.lines[0])).toBe(discounted(1290, 20))
})

it('a stop-listed drink cannot be added from a chip', () => {
  withProduct('latte', (p) => ({ ...p, off: true }))
  expect(canQuickAdd('latte', 0)).toBe(false)
  expect(quickAdd([], 'latte', 0, T)).toBeNull()
  expect(cannotAdd([], 'latte', 0, T)).toBe('off') // off before full: a stop-listed chip never says «Больше нельзя»
  expect(cannotAdd(addLine([], 'latte', 0, [], MAX_QTY, T), 'latte', 0, T)).toBe('off')
})

it('an archived drink cannot be added (it stays in productById, marked off)', () => {
  setMenu({ ...SEED, products: SEED.products.filter((p) => p.id !== 'latte') })
  expect(productById.latte?.off).toBe(true)
  expect(canQuickAdd('latte', 0)).toBe(false)
  expect(quickAdd([], 'latte', 0, T)).toBeNull()
})

it('a size the drink no longer has (archived) or never had cannot be added', () => {
  withProduct('latte', (p) => ({ ...p, sizes: p.sizes.slice(0, 1) }))
  expect(canQuickAdd('latte', 0)).toBe(true)
  expect(cannotAdd([], 'latte', 0, T)).toBeNull()
  expect(canQuickAdd('latte', 1)).toBe(false)
  expect(cannotAdd([], 'latte', 1, T)).toBe('off')
  expect(quickAdd([], 'latte', 1, T)).toBeNull()
  for (const size of [-1, 0.5, NaN]) expect(canQuickAdd('latte', size), String(size)).toBe(false)
  for (const pid of ['nope', 'constructor', '__proto__']) expect(canQuickAdd(pid, 0), pid).toBe(false)
})

it('a full line or a full cart takes nothing: no cup and nothing to undo', () => {
  const full: CartLine[] = addLine([], 'latte', 0, [], MAX_QTY, T)
  expect(quickAdd(full, 'latte', 0, T)).toBeNull()
  expect(cannotAdd(full, 'latte', 0, T)).toBe('full') // the chip says «Больше нельзя»
  expect(cannotAdd(full, 'latte', 1, T)).toBeNull() // the other size is another line
  let many: CartLine[] = []
  for (let i = 0; many.length < MAX_LINES; i++) many = addLine(many, PRODUCTS[i % PRODUCTS.length].id, 0, [], 1, T + i)
  const other = PRODUCTS.find((p) => !many.some((l) => l.pid === p.id && l.size === 1 && p.sizes.length > 1))!
  expect(quickAdd(many, other.id, 1, T)).toBeNull()
  expect(cannotAdd(many, other.id, 1, T)).toBe('full')
  // but a chip whose line is in the cart and not full still merges
  const r = quickAdd(many, many[0].pid, many[0].size, many[0].at)!
  expect(r.lines).toHaveLength(MAX_LINES)
  expect(r.key).toBe(many[0].key)
})

it('a chip has a name for a screen reader in every language; an off one says so instead of «Добавить»', () => {
  const latte = productById.latte
  expect(chipLabel(latte, 0, 'ru', T)).toBe(`Добавить Латте 350 мл, ${tenge(1290)}`)
  expect(chipLabel(latte, 1, 'en', T)).toBe(`Add Latte 450 ml, ${tenge(1390)}`)
  expect(chipLabel(latte, 0, 'kk', T)).toBe(`Қосу: ${latte.name.kk} 350 мл, ${tenge(1290)}`)
  withProduct('raf', (p) => ({ ...p, disc: { on: true, pct: 15, mode: 'always', days: [], from: 0, to: 0 } }))
  expect(chipLabel(productById.raf, 0, 'ru', T)).toBe(`Добавить Раф 350 мл, ${tenge(1180)}`) // the discounted price, as the chip shows
  expect(chipLabel({ ...latte, off: true }, 0, 'ru', T)).toBe(`Латте 350 мл, ${UI.soldOut.ru}`)
  const noMl = { ...latte, sizes: [{ price: 900 }] }
  expect(chipLabel(noMl, 0, 'ru', T)).toBe(`Добавить Латте, ${tenge(900)}`)
})

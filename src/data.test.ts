import { afterEach, expect, it } from 'vitest'
import {
  PRODUCTS, MODS, GROUPS, SEED, addLine, cartTotal, drinks, inventName, isQuick, lineOff, modById, NAME_MAX, NOTE_MAX,
  productById, pruneCart, room, setMenu, ticketMod, ticketName, toggleMod, unitPrice, type CartLine,
} from './data'
import { typeChar } from './Keyboard'

afterEach(() => setMenu(SEED))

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
  expect(typeAll('А'.repeat(30), 'words', NAME_MAX)).toHaveLength(24)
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

it('pruneCart drops what the menu no longer has', () => {
  const ok = addLine([], 'latte', 1, ['m-oat'])
  expect(pruneCart(ok)).toBe(ok)
  const bad = [...ok, { ...ok[0], key: 'a', pid: 'gone' }, { ...ok[0], key: 'b', size: 5 },
    { ...ok[0], key: 'c', mods: ['x-gone'] }, { ...ok[0], key: 'd', pid: 'tea-kazakh', size: 0, mods: ['m-oat'] }]
  expect(pruneCart(bad)).toEqual(ok)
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

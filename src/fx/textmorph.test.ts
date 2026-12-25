import { expect, it } from 'vitest'
import { at, keyed, pair } from './textmorph'

const boxes = (text: string, y = 0) => keyed(text).map((l, n) => ({ ch: l.ch, key: l.key, x: n * 10, y, h: 20 }))
const drawn = (text: string) => boxes(text).map((l) => ({ ...l, o: 1, s: 1 }))

it('keys letters by character + occurrence and skips whitespace', () => {
  expect(keyed('Анна').map((l) => l.key)).toEqual(['А0', 'н0', 'н1', 'а0'])
  expect(keyed('1 напиток').map((l) => l.key)).toEqual(['10', 'н0', 'а0', 'п0', 'и0', 'т0', 'о0', 'к0'])
  // the index is the UTF-16 offset in the text node (spaces counted)
  expect(keyed('a b').map((l) => l.i)).toEqual([0, 2])
})

it('pairs shared keys, rises new ones, fades the rest («Добавить» → «Добавлено»)', () => {
  const ls = pair(drawn('Добавить'), boxes('Добавлено'))
  const by = (k: string) => ls.filter((l) => l.key === k)
  // shared: Д о б а в glide from where they were, at once
  for (const k of ['Д0', 'о0', 'б0', 'а0', 'в0']) expect(by(k)[0].t0).toBe(0)
  expect(by('в0')[0].a.x).toBe(40)
  expect(by('в0')[0].b.x).toBe(40)
  // new letters (л, е, н, о1) rise in from below, faded
  for (const k of ['л0', 'е0', 'н0', 'о1']) expect(by(k)[0].a).toMatchObject({ o: 0, s: 0.6, y: 7 })
  // old-only letters (и, т, ь) fade out upward
  for (const k of ['и0', 'т0', 'ь0']) expect(by(k)[0].b).toMatchObject({ o: 0, s: 0.6, y: -4 })
  expect(ls).toHaveLength(9 + 3)
})

it('a mid-morph retarget keeps the most visible copy and drops invisible exits', () => {
  const from = [
    { ch: 'а', key: 'а0', x: 0, y: 0, h: 20, o: 0.2, s: 0.7 },
    { ch: 'а', key: 'а0', x: 5, y: 0, h: 20, o: 0.9, s: 1 },
    { ch: 'б', key: 'б0', x: 9, y: 0, h: 20, o: 0, s: 0.6 },
  ]
  const ls = pair(from, boxes('а'))
  expect(ls).toHaveLength(1)
  expect(ls[0].a).toMatchObject({ x: 5, o: 0.9 })
})

it('draws a letter by spring progress with its own fade window', () => {
  const [l] = pair([], boxes('Я'))
  expect(at(l, 0)).toMatchObject({ o: 0, s: 0.6 })
  expect(at(l, 0.15).o).toBe(0)
  expect(at(l, 0.75)).toMatchObject({ o: 1, s: 1 })
  expect(at(l, 1)).toMatchObject({ x: 0, y: 0, o: 1, s: 1 })
})

it('glide false: no shared letter crosses the label, the new phrase rises in place and the old fades («Далее» → «Показать»)', () => {
  const ls = pair(drawn('Далее'), boxes('Показать'), false)
  expect(ls).toHaveLength(8 + 5)
  const risen = ls.slice(0, 8)
  // «а» is in both, yet it rises where it ends, like every other new letter: the word is never missing a letter mid-way
  for (const l of risen) expect(l).toMatchObject({ t0: 0.15, a: { x: l.b.x, o: 0, s: 0.6 } })
  for (const l of ls.slice(8)) expect(l.b).toMatchObject({ x: l.a.x, o: 0 })
  expect(ls.slice(8).map((l) => l.key)).toEqual(['Д0', 'а0', 'л0', 'е0', 'е1'])
  // a mid-morph retarget: an invisible old copy is still dropped
  expect(pair([{ ch: 'а', key: 'а0', x: 0, y: 0, h: 20, o: 0, s: 0.6 }], boxes('а'), false)).toHaveLength(1)
})

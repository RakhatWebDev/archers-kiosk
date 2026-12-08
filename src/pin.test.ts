import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PIN_ITERATIONS, PIN_LOCK_KEY, checkPin, clearFails, hashPin, isPinLocal, lockLeft, noteFail } from './pin'
import { DEV_PIN, createFakeDb } from './dev/fakeDb'

// A Map behind the Storage API: vitest runs in node, which has no sessionStorage.
let store: Map<string, string>
beforeEach(() => {
  store = new Map()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

const T = Date.parse('2026-12-08T10:00:00Z')

it('hashPin makes a PBKDF2-SHA256 record: 210 000 iterations, a 16-byte salt and a 32-byte hash in base64', async () => {
  const r = await hashPin('2580')
  expect(r.iterations).toBe(PIN_ITERATIONS)
  expect(atob(r.salt)).toHaveLength(16)
  expect(atob(r.hash)).toHaveLength(32)
  expect(isPinLocal(r)).toBe(true)
  // a fresh salt each time: the same PIN never gives the same record
  expect((await hashPin('2580')).salt).not.toBe(r.salt)
})

it('checkPin: true for the right PIN, false for any other', async () => {
  const r = await hashPin('2580', new Uint8Array(16).fill(7))
  expect(await checkPin('2580', r)).toBe(true)
  expect(await checkPin('2581', r)).toBe(false)
  expect(await checkPin('258', r)).toBe(false)
  expect(await checkPin('', r)).toBe(false)
})

it('checkPin answers false, never throws, for a record it cannot use', async () => {
  const r = await hashPin('2580')
  expect(await checkPin('2580', { ...r, salt: '***' })).toBe(false)
  expect(await checkPin('2580', { ...r, iterations: 5 })).toBe(false)
  expect(await checkPin('2580', null as never)).toBe(false)
})

it('the fake DB seed is PIN 4321 as the admin client would hash it', async () => {
  const local = (await createFakeDb({ delay: 0 }).rpc('staff_pin_local')).data
  expect(isPinLocal(local)).toBe(true)
  expect(await checkPin(DEV_PIN, local as never)).toBe(true)
  expect(await checkPin('1234', local as never)).toBe(false)
})

it('isPinLocal rejects what a broken cache may hold', () => {
  expect(isPinLocal(null)).toBe(false)
  expect(isPinLocal({ salt: 'AAAAAAAAAAA=', iterations: '210000', hash: 'AAAAAAAAAAA=' })).toBe(false)
  expect(isPinLocal({ salt: 'AAAAAAAAAAA=', iterations: 210000 })).toBe(false)
  expect(isPinLocal({ salt: 'AAAAAAAAAAA=', iterations: 50, hash: 'AAAAAAAAAAA=' })).toBe(false)
})

it('5 wrong PINs within a minute lock the pad for 60 s from the last one', () => {
  for (let i = 0; i < 4; i++) noteFail(T + i * 10_000)
  expect(lockLeft(T + 40_000)).toBe(0)
  noteFail(T + 40_000)
  expect(lockLeft(T + 40_000)).toBe(60_000)
  expect(lockLeft(T + 70_000)).toBe(30_000)
  expect(lockLeft(T + 100_000)).toBe(0)
  // the lock is over: the count starts again
  noteFail(T + 101_000)
  expect(lockLeft(T + 101_000)).toBe(0)
})

it('a wrong PIN more than a minute after the previous one starts the count again', () => {
  for (let i = 0; i < 4; i++) noteFail(T + i * 1000)
  noteFail(T + 3000 + 61_000)
  expect(lockLeft(T + 3000 + 61_000)).toBe(0)
})

it('the right PIN clears the count; the lock lives in sessionStorage', () => {
  for (let i = 0; i < 4; i++) noteFail(T)
  clearFails()
  noteFail(T)
  expect(lockLeft(T)).toBe(0)
  for (let i = 0; i < 4; i++) noteFail(T)
  expect(JSON.parse(store.get(PIN_LOCK_KEY)!)).toEqual({ fails: 5, last: T })
})

it('a broken sessionStorage still locks for this page', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } })
  for (let i = 0; i < 5; i++) noteFail(T)
  expect(lockLeft(T + 1000)).toBe(59_000)
})

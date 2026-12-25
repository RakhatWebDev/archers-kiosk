import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loop } from './loop'

// A hand-driven rAF, IntersectionObserver and document: step() fires the pending frames once.
let frames: Map<number, (t: number) => void>
let nextId: number
let now: number
let io: { cb: (es: { isIntersecting: boolean }[]) => void; disconnected: boolean }
let doc: { hidden: boolean; on: Set<() => void> }

beforeEach(() => {
  frames = new Map()
  nextId = 1
  now = 1000
  doc = { hidden: false, on: new Set() }
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frames.set(nextId, f); return nextId++ })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (es: { isIntersecting: boolean }[]) => void) { io = { cb, disconnected: false } }
    observe() {}
    disconnect() { io.disconnected = true }
  })
  vi.stubGlobal('document', {
    get hidden() { return doc.hidden },
    addEventListener: (_: string, f: () => void) => doc.on.add(f),
    removeEventListener: (_: string, f: () => void) => doc.on.delete(f),
  })
})
afterEach(() => vi.unstubAllGlobals())

function step(ms = 16) {
  now += ms
  const due = [...frames]
  frames.clear()
  for (const [, f] of due) f(now)
}
const el = {} as Element

it('runs one frame at a time', () => {
  const tick = vi.fn()
  loop(el, tick)
  for (let i = 0; i < 5; i++) step()
  expect(tick).toHaveBeenCalledTimes(5)
  expect(frames.size).toBe(1)
})

it('stop() inside tick ends the loop: no further tick and no pending frame', () => {
  let n = 0
  const l = loop(el, () => { if (++n === 3) l.stop() })
  for (let i = 0; i < 10; i++) step()
  expect(n).toBe(3)
  expect(frames.size).toBe(0)
  expect(io.disconnected).toBe(true)
  expect(doc.on.size).toBe(0)
  // a later visibility or intersection change cannot wake it
  io.cb([{ isIntersecting: true }])
  step()
  expect(n).toBe(3)
  expect(frames.size).toBe(0)
})

it('stop() outside tick cancels the pending frame', () => {
  const tick = vi.fn()
  const l = loop(el, tick)
  step()
  l.stop()
  expect(frames.size).toBe(0)
  step()
  expect(tick).toHaveBeenCalledTimes(1)
})

it('sleeps while hidden or off screen, then resumes', () => {
  const tick = vi.fn()
  loop(el, tick)
  step()
  doc.hidden = true
  doc.on.forEach((f) => f())
  expect(frames.size).toBe(0)
  step()
  expect(tick).toHaveBeenCalledTimes(1)
  doc.hidden = false
  doc.on.forEach((f) => f())
  step()
  expect(tick).toHaveBeenCalledTimes(2)
  io.cb([{ isIntersecting: false }])
  expect(frames.size).toBe(0)
  step()
  expect(tick).toHaveBeenCalledTimes(2)
  io.cb([{ isIntersecting: true }])
  step(1000)
  expect(tick).toHaveBeenCalledTimes(3)
  expect(tick).toHaveBeenLastCalledWith(0.05) // a wake-up never jumps
})

it('going off screen inside tick leaves no frame behind', () => {
  let n = 0
  loop(el, () => { if (++n === 2) io.cb([{ isIntersecting: false }]) })
  for (let i = 0; i < 5; i++) step()
  expect(n).toBe(2)
  expect(frames.size).toBe(0)
})

it('an fps cap skips frames that come too soon, and stop() then still ends it', () => {
  const tick = vi.fn()
  const l = loop(el, tick, 30) // ~29 ms between ticks
  for (let i = 0; i < 6; i++) step(16)
  expect(tick).toHaveBeenCalledTimes(3)
  l.stop()
  step()
  expect(frames.size).toBe(0)
})

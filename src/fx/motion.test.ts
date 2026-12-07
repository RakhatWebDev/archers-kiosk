import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SPRING, runSpring, springOf } from './motion'
import { plan } from './odometer'

it('springOf gives the three named springs', () => {
  expect(SPRING.touch.k).toBeCloseTo(631.65, 1)
  expect(SPRING.touch.c).toBeCloseTo(50.27, 1)
  expect(SPRING.settle.k).toBeCloseTo(246.74, 1)
  expect(SPRING.settle.c).toBeCloseTo(25.13, 1)
  expect(SPRING.throw.k).toBeCloseTo(322.27, 1)
  expect(SPRING.throw.c).toBeCloseTo(26.93, 1)
  expect(springOf(1, 1).k).toBeCloseTo((2 * Math.PI) ** 2)
})

let frames: Map<number, (t: number) => void>
let id: number
let now: number
let rm: boolean
beforeEach(() => {
  frames = new Map()
  id = 1
  now = 0
  rm = false
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frames.set(id, f); return id++ })
  vi.stubGlobal('cancelAnimationFrame', (i: number) => void frames.delete(i))
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('matchMedia', () => ({ matches: rm }))
})
afterEach(() => vi.unstubAllGlobals())
const tick = (ms = 16) => {
  now += ms
  const fs = [...frames.values()]
  frames.clear()
  fs.forEach((f) => f(now))
}

it('runSpring rests exactly on its target and then holds no frame', () => {
  const seen: number[] = []
  let rested = 0
  runSpring({ from: 0, to: 1, spring: SPRING.settle, onUpdate: (x) => seen.push(x), onRest: () => rested++ })
  for (let i = 0; i < 300 && frames.size; i++) tick()
  expect(frames.size).toBe(0)
  expect(rested).toBe(1)
  expect(seen[seen.length - 1]).toBe(1)
  expect(Math.max(...seen)).toBeGreaterThan(1) // «посадка» overshoots a little
})

it('runSpring retargets mid-flight from where it is', () => {
  const s = runSpring({ from: 0, to: 100, spring: SPRING.touch })
  for (let i = 0; i < 5; i++) tick()
  const mid = s.value
  expect(mid).toBeGreaterThan(0)
  s.to(0)
  tick()
  expect(Math.abs(s.value - mid)).toBeLessThan(20) // no jump
  for (let i = 0; i < 300 && frames.size; i++) tick()
  expect(s.value).toBe(0)
})

it('runSpring jumps under reduced motion and starts nothing at its target', () => {
  rm = true
  const s = runSpring({ from: 0, to: 5 })
  expect(s.value).toBe(5)
  expect(frames.size).toBe(0)
  rm = false
  runSpring({ from: 2, to: 2 })
  expect(frames.size).toBe(0)
})

it('odometer plan: up rolls forward, down backward, through the 9|0 seam', () => {
  expect(plan(3, 3, true)).toEqual({ snap: null, to: 3 })
  expect(plan(3, 7, true)).toEqual({ snap: null, to: 7 })
  expect(plan(8, 2, true)).toEqual({ snap: null, to: 12 }) // 8 → 9 → 0 → 1 → 2
  expect(plan(7, 3, false)).toEqual({ snap: null, to: 3 })
  expect(plan(12, 8, false)).toEqual({ snap: null, to: 8 }) // 2 → 1 → 0 → 9 → 8
  expect(plan(2, 8, false)).toEqual({ snap: 12, to: 8 }) // no room below: jump a decade first
  expect(plan(18, 3, true)).toEqual({ snap: 8, to: 13 }) // a second seam: step back a decade
})

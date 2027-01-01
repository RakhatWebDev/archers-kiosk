import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { atRest, isBusy, keepFree } from './busy'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('a large photo waits for the end of a run of quick swipes, and only comes once', () => {
  const fn = vi.fn()
  atRest(fn)
  for (let i = 0; i < 6; i++) { keepFree(420); vi.advanceTimersByTime(340) }   // a swipe every 340 ms, each settles in 420
  expect(fn).not.toHaveBeenCalled()
  vi.advanceTimersByTime(300)
  expect(fn).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(5000)
  expect(fn).toHaveBeenCalledTimes(1)
  expect(isBusy()).toBe(false)
})

test('a drink that has gone meanwhile asks for nothing', () => {
  const fn = vi.fn(), off = atRest(fn)
  keepFree(600)
  vi.advanceTimersByTime(550)   // it has looked once and waits on
  off()
  vi.advanceTimersByTime(5000)
  expect(fn).not.toHaveBeenCalled()
})

import { expect, it } from 'vitest'
import { project, rubberband, shouldDismiss, tooFresh } from './gesture'

const H = 1180 // the iPad's sheet height

it('projects a release velocity to where it would coast (iOS deceleration .998)', () => {
  expect(project(0)).toBe(0)
  expect(project(1000)).toBeCloseTo(499) // px/s → px
  expect(project(-1000)).toBeCloseTo(-499)
})

it('rubber-bands an overdrag: same sign, always shorter, never past the height', () => {
  expect(rubberband(0, H)).toBe(0)
  const up = rubberband(-100, H)
  expect(up).toBeLessThan(0)
  expect(up).toBeGreaterThan(-100)
  expect(rubberband(-100, H)).toBeCloseTo(-0.55 * 100, -1) // small pulls move about half as far
  expect(rubberband(-1e9, H)).toBeGreaterThan(-H)
})

it('dismisses past 30% of the sheet, counting where the flick would coast', () => {
  expect(shouldDismiss(0.31 * H, 0, H)).toBe(true) // a slow, long pull
  expect(shouldDismiss(100, 0, H)).toBe(false) // a short pull, let go
  expect(shouldDismiss(60, 1000, H)).toBe(true) // a short flick down
  expect(shouldDismiss(400, -1000, H)).toBe(false) // pulled down, flicked back up
})

it('ignores the main button for 350 ms after its screen appears (the 2nd tap of a double tap)', () => {
  expect(tooFresh(1000, 1000)).toBe(true) // the screen just appeared
  expect(tooFresh(1000, 1349)).toBe(true) // still inside a double tap
  expect(tooFresh(1000, 1350)).toBe(false) // a deliberate tap
  expect(tooFresh(0, 5000)).toBe(false) // never shown yet: no guard
})

it('bands a value outside its range and snaps to the nearest point a flick reaches', async () => {
  const { band, snap } = await import('./gesture')
  expect(band(50, 0, 100, 400)).toBe(50)
  expect(band(-40, 0, 100, 400)).toBeLessThan(0)
  expect(band(-40, 0, 100, 400)).toBeGreaterThan(-40)
  expect(band(140, 0, 100, 400)).toBeGreaterThan(100)
  expect(band(140, 0, 100, 400)).toBeLessThan(140)
  expect(snap([0, -240], -100, 0)).toBe(0)
  expect(snap([0, -240], -130, 0)).toBe(-240)
  expect(snap([0, -240], -60, -1000)).toBe(-240) // a quick flick carries it over
  expect(snap([0, -240], -200, 1000)).toBe(0)
})

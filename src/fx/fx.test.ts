import { expect, it } from 'vitest'
import { ANCHORS, anchorOf, cover } from './anchors'
import { productById } from '../data'
import { MAX_PUFFS, plume, plumeHeight, type Geom } from './steam'
import { DROPS, drops } from './cold'

// a seeded random, so a failure repeats
const seeded = (s = 1) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)

it('maps photo fractions as object-fit: cover lays the 4:5 photo, centred', () => {
  // the iPad's sheet photo: wider than 4:5, so the photo fills the width and is cropped top and bottom
  const m = cover(820, 780)
  expect(m.w).toBe(820)
  expect(m.h).toBe(1025)
  expect(m.ox).toBe(0)
  expect(m.oy + 0.5 * m.h).toBe(390) // the photo's middle is the box's middle
  // a tall box: the photo fills the height and is cropped left and right
  const t = cover(400, 1000)
  expect(t.h).toBe(1000)
  expect(t.ox + 0.5 * t.w).toBe(200)
  expect(t.ox).toBeLessThan(0)
})

it('keeps every anchor inside its photo', () => {
  for (const [id, a] of Object.entries(ANCHORS)) {
    const r = 'rim' in a ? { x: a.rim.x - a.rim.w / 2, y: a.rim.y, w: a.rim.w, h: 0 } : a.glass
    expect(r.x, id).toBeGreaterThanOrEqual(0)
    expect(r.x + r.w, id).toBeLessThanOrEqual(1)
    expect(r.y + r.h, id).toBeLessThanOrEqual(1)
  }
})

it('climbs about 1.45 rim widths, never past the top, never under 40 px', () => {
  expect(plumeHeight(600, 200)).toBeCloseTo(290)
  expect(plumeHeight(100, 200)).toBe(96)
  expect(plumeHeight(10, 200)).toBe(40)
})

it('steam stays bounded and finite after 3 minutes and a storm of taps', () => {
  const g: Geom = { cx: 400, rimY: 500, u: 220, hs: plumeHeight(500, 220) }
  const s = plume(seeded())
  s.sim(180, g)
  expect(s.P.length).toBeGreaterThan(20)
  expect(s.P.length).toBeLessThanOrEqual(MAX_PUFFS)
  for (let i = 0; i < 100; i++) s.burst(400, 450, g)
  expect(s.P.length).toBeLessThanOrEqual(MAX_PUFFS)
  s.sim(10, g)
  expect(s.P.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  expect(Math.min(...s.P.map((p) => p.y))).toBeGreaterThan(-150) // nothing drifts far above the frame
})

it('drops stay bounded, on the glass, and a tap lets one run', () => {
  const b = { W: 380, H: 330, unit: 820 }
  const d = drops(seeded(7))
  d.fill(b)
  expect(d.D.length).toBe(DROPS)
  for (let i = 0; i < 180 * 30; i++) d.step(1 / 30, b)
  expect(d.D.length).toBeLessThanOrEqual(DROPS)
  expect(d.D.every((x) => x.x >= 0 && x.x <= b.W && x.y >= 0 && x.y <= b.H)).toBe(true)
  for (const x of d.D) if (x.state === 'slide') x.state = 'rest'
  d.runNearest(190, 160)
  expect(d.D.filter((x) => x.state === 'slide').length).toBe(1)
})

it('anchorOf: steam and drops only on the bundled photo, none on an uploaded one', () => {
  const p = productById.latte
  expect(anchorOf('latte')).toBe(ANCHORS.latte)
  const was = p.photo
  p.photo = 'https://x.supabase.co/storage/v1/object/public/menu-photos/latte.webp'
  try { expect(anchorOf('latte')).toBeUndefined() } finally { p.photo = was }
  expect(anchorOf('no-such-drink')).toBeUndefined()
})

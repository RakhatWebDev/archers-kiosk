import { describe, expect, it } from 'vitest'
import { C, D, G, HOLD_DRAW_MS, MIN_PULL, PULL, STAGE, TEXTS, aimOf, arcFrom, bez, bowLabel, chipLine, drawShare, fitBox, give, holdDraw, prog, releaseKind, shotEnd, tipOf, ungive } from './aim'

const VIEWS = [
  [820, 1180], // iPad portrait
  [390, 844], // phone
  [1180, 820], // iPad landscape
  [1024, 1366], // iPad Pro
] as const

describe('geometry from the host rect', () => {
  it('fits the design box inside any viewport, centred, with the target and the bow on screen', () => {
    for (const [w, h] of VIEWS) {
      const f = fitBox(w, h)
      expect(STAGE.w * f.k).toBeLessThanOrEqual(w + 1e-9)
      expect(STAGE.h * f.k).toBeLessThanOrEqual(h + 1e-9)
      expect(f.x).toBeGreaterThanOrEqual(0)
      expect(f.y).toBeGreaterThanOrEqual(0)
      expect(f.x * 2 + STAGE.w * f.k).toBeCloseTo(w) // centred
      expect(f.y * 2 + STAGE.h * f.k).toBeCloseTo(h)
      // one side fills the host exactly
      expect(Math.min(Math.abs(STAGE.w * f.k - w), Math.abs(STAGE.h * f.k - h))).toBeLessThan(1e-9)
      for (const p of [C, G, { x: C.x - D / 2, y: C.y - D / 2 }, { x: C.x + D / 2, y: C.y + D / 2 }]) {
        const x = f.x + p.x * f.k, y = f.y + p.y * f.k
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(w)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(h)
      }
    }
  })
  it('is 1:1 on the 820×1180 iPad', () => {
    expect(fitBox(820, 1180)).toEqual({ k: 1, x: 0, y: 0 })
  })
})

describe('aim-assist', () => {
  it('every pull ends in the bullseye', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 500; i++) {
      const a = rnd() * Math.PI * 2, m = MIN_PULL + rnd() * PULL
      const end = shotEnd({ x: Math.cos(a) * m, y: Math.sin(a) * m })
      expect(end.x).toBeCloseTo(C.x, 6)
      expect(end.y).toBeCloseTo(C.y, 6)
    }
  })
  it('the flight starts at the tip and the aim stays within ±55° of the target', () => {
    const base = Math.atan2(C.y - G.y, C.x - G.x)
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const v = { x: Math.cos(a) * 120, y: Math.sin(a) * 120 }
      const { ang } = aimOf(v)
      expect(Math.abs(Math.atan2(Math.sin(ang - base), Math.cos(ang - base)))).toBeLessThanOrEqual(0.95 + 1e-9)
      const p = tipOf(ang, 120)
      const c = arcFrom(p)
      expect(bez(c.P0, c.P1, c.P2, prog(0))).toEqual(p.tip)
    }
  })
  it('the flight is monotonic and lands at t = 1', () => {
    let last = -1
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const v = prog(Math.min(1, t))
      expect(v).toBeGreaterThanOrEqual(last)
      last = v
    }
    expect(prog(1)).toBeCloseTo(1)
  })
  it('a pull toward the target keeps its side on the seam', () => {
    const toward = Math.atan2(C.y - G.y, C.x - G.x)
    const v = { x: Math.cos(toward) * 100, y: Math.sin(toward) * 100 }
    expect(aimOf(v, 1).ang).not.toBeCloseTo(aimOf(v, -1).ang)
    expect(aimOf(v, -1).side).toBe(-1)
  })
  it('the rubber band gives 1:1 to 60 %, less past it, and inverts', () => {
    expect(give(0.5)).toBe(0.5)
    expect(give(1)).toBeLessThan(1)
    expect(give(2)).toBeLessThan(1)
    for (const u of [0.2, 0.7, 0.9, 1.2]) expect(ungive(give(u))).toBeCloseTo(u, 5)
  })
})

describe('the release', () => {
  it('a short pull cancels, a long one looses; a press on the button that has not shot by the lift cancels', () => {
    expect(releaseKind({ cancelled: false, btn: false, dragged: true, d: MIN_PULL - 1 })).toBe('cancel')
    expect(releaseKind({ cancelled: false, btn: false, dragged: true, d: 20 })).toBe('cancel')
    expect(releaseKind({ cancelled: false, btn: true, dragged: true, d: 12 })).toBe('cancel') // slid off the button
    expect(releaseKind({ cancelled: false, btn: false, dragged: true, d: MIN_PULL })).toBe('loose')
    expect(releaseKind({ cancelled: false, btn: false, dragged: true, d: 50 })).toBe('loose')
    expect(releaseKind({ cancelled: false, btn: true, dragged: true, d: 120 })).toBe('loose')
    expect(releaseKind({ cancelled: false, btn: true, dragged: false, d: 0 })).toBe('cancel') // a plain tap
    expect(releaseKind({ cancelled: false, btn: true, dragged: false, d: 150 })).toBe('cancel') // drawn far, not yet shot
    expect(releaseKind({ cancelled: false, btn: true, dragged: false, d: 150, held: HOLD_DRAW_MS - 1 })).toBe('cancel')
    expect(releaseKind({ cancelled: true, btn: true, dragged: false, d: 0 })).toBe('cancel') // lostpointercapture
    expect(releaseKind({ cancelled: true, btn: false, dragged: true, d: 150 })).toBe('cancel')
  })
  it('a lift in the frame the draw reaches full still shoots; a cancel then does not', () => {
    expect(releaseKind({ cancelled: false, btn: true, dragged: false, d: 170, held: HOLD_DRAW_MS })).toBe('loose')
    expect(releaseKind({ cancelled: true, btn: true, dragged: false, d: 170, held: HOLD_DRAW_MS + 50 })).toBe('cancel')
  })
  it('the button draws the string to full over HOLD_DRAW_MS, from where it was', () => {
    expect(HOLD_DRAW_MS).toBe(1000)
    expect(holdDraw(0, 0)).toBe(0)
    expect(holdDraw(0, -16)).toBe(0) // a frame stamped before the press
    expect(holdDraw(0, HOLD_DRAW_MS / 2)).toBeCloseTo(PULL / 2)
    expect(holdDraw(80, HOLD_DRAW_MS / 2)).toBeCloseTo(80 + (PULL - 80) / 2) // a press mid-snap draws on
    expect(holdDraw(0, HOLD_DRAW_MS)).toBe(PULL)
    expect(holdDraw(0, HOLD_DRAW_MS * 30)).toBe(PULL) // a stalled frame (hidden tab) never overdraws
  })
  it('the button\'s ring follows the same clock: linear over HOLD_DRAW_MS, never full before the shot', () => {
    expect(drawShare(0)).toBe(0)
    expect(drawShare(-16)).toBe(0)
    expect(drawShare(HOLD_DRAW_MS / 4)).toBeCloseTo(0.25)
    expect(drawShare(HOLD_DRAW_MS / 2)).toBeCloseTo(0.5)
    for (const ms of [HOLD_DRAW_MS - 1, HOLD_DRAW_MS, HOLD_DRAW_MS + 250, HOLD_DRAW_MS * 30]) expect(drawShare(ms)).toBeLessThan(1) // a stalled frame waits for its lift
    expect(drawShare(HOLD_DRAW_MS)).toBeGreaterThan(0.98)
  })
  it('the chip says pull further, let go, then let go!; keep holding while the button draws', () => {
    expect(chipLine(10)).toBe(TEXTS.pull)
    expect(chipLine(100)).toBe(TEXTS.go)
    expect(chipLine(PULL)).toBe(TEXTS.full)
    for (const d of [0, 100, PULL]) expect(chipLine(d, TEXTS, true)).toBe(TEXTS.hold)
  })
})

it('the label: «name · total», or just the total', () => {
  expect(bowLabel('  Айгерим ', '4 020 ₸')).toBe('Айгерим · 4 020 ₸')
  expect(bowLabel('', '1 290 ₸')).toBe('1 290 ₸')
  expect(bowLabel('   ', '1 290 ₸')).toBe('1 290 ₸')
})

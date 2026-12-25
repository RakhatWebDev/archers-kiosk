import { afterEach, describe, expect, it, vi } from 'vitest'
import { HELD_MAX, holdBorder, ringPath, showDraw } from './holdBorder'

/** the path's points, in order: M, then each segment's end (H/V take one coordinate, A its last two) */
function points(d: string) {
  const out: { c: string; x: number; y: number }[] = []
  let x = 0, y = 0
  for (const m of d.matchAll(/([MHVAZ])([^MHVAZ]*)/g)) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    if (m[1] === 'M') [x, y] = n
    else if (m[1] === 'H') x = n[0]
    else if (m[1] === 'V') y = n[0]
    else if (m[1] === 'A') [x, y] = n.slice(5)
    out.push({ c: m[1], x, y })
  }
  return out
}

describe('ringPath', () => {
  it('starts at the top centre and runs clockwise round a rounded rect, closed', () => {
    const p = points(ringPath(700, 80, 22, 1.5))
    expect(p.map((q) => q.c).join('')).toBe('MHAVAHAVAZ')
    expect(p[0]).toMatchObject({ x: 350, y: 1.5 }) // top centre, on the stroke's centre line
    expect(p[1]).toMatchObject({ x: 700 - 1.5 - 20.5, y: 1.5 }) // right along the top
    expect(p[2]).toMatchObject({ x: 698.5, y: 1.5 + 20.5 }) // down the right corner (clockwise on screen)
    expect(p[3]).toMatchObject({ x: 698.5, y: 80 - 1.5 - 20.5 })
    expect(p[5]).toMatchObject({ x: 1.5 + 20.5, y: 78.5 }) // left along the bottom
    expect(p[8]).toMatchObject({ x: 1.5 + 20.5, y: 1.5 }) // back on the top edge, Z closes to the centre
  })
  it('the corner arcs sweep clockwise (sweep flag 1) with the inset radius', () => {
    const arcs = [...ringPath(700, 80, 22, 1.5).matchAll(/A([^A-Z]*)/g)].map((m) => m[1].trim().split(/[\s,]+/).map(Number))
    expect(arcs).toHaveLength(4)
    for (const a of arcs) expect(a.slice(0, 5)).toEqual([20.5, 20.5, 0, 0, 1])
  })
  it('a radius larger than half the height becomes a pill, never a broken path', () => {
    const p = points(ringPath(300, 40, 50, 1))
    expect(p[2].y).toBe(20) // the right corner arc ends at the middle: no straight side left
    expect(p[3].y).toBe(20)
    expect(ringPath(300, 40, 50, 1)).not.toMatch(/NaN|-/)
  })
  it('a box too small to draw gives an empty path', () => {
    expect(ringPath(0, 0, 16, 1.5)).toBe('')
  })
})

/** a stand-in svg: just the style property and attribute toggles showDraw uses */
function fakeSvg() {
  const style = new Map<string, string>()
  const attrs = new Set<string>()
  return {
    style: { setProperty: (k: string, v: string) => void style.set(k, v) },
    toggleAttribute: (a: string, on: boolean) => { if (on) attrs.add(a); else attrs.delete(a); return on },
    hasAttribute: (a: string) => attrs.has(a),
    get o() { return Number(style.get('--hb-o')) },
  }
}

describe('showDraw', () => {
  it('rest: nothing drawn, not held, not done', () => {
    const s = fakeSvg()
    showDraw(s as unknown as SVGSVGElement, 0)
    expect(s.o).toBe(1)
    expect(s.hasAttribute('data-held')).toBe(false)
    expect(s.hasAttribute('data-done')).toBe(false)
  })
  it('held: the stroke covers the share drawn, and is never complete before the action', () => {
    const s = fakeSvg()
    showDraw(s as unknown as SVGSVGElement, 0.4)
    expect(s.o).toBeCloseTo(0.6)
    expect(s.hasAttribute('data-held')).toBe(true)
    showDraw(s as unknown as SVGSVGElement, 0.999999)
    expect(s.o).toBeGreaterThanOrEqual(1 - HELD_MAX - 1e-9) // capped below full
    expect(s.hasAttribute('data-done')).toBe(false)
  })
  it('done: full only at 1, then back to rest at 0', () => {
    const s = fakeSvg()
    showDraw(s as unknown as SVGSVGElement, 1)
    expect(s.o).toBe(0)
    expect(s.hasAttribute('data-done')).toBe(true)
    expect(s.hasAttribute('data-held')).toBe(false)
    showDraw(s as unknown as SVGSVGElement, 0)
    expect(s.o).toBe(1)
    expect(s.hasAttribute('data-done')).toBe(false)
  })
})

describe('holdBorder', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('fits the paths to the box, pauses the comet off screen and lets go on stop()', () => {
    let ro: ((es: { contentRect: { width: number; height: number } }[]) => void) | null = null
    let io: ((es: { isIntersecting: boolean }[]) => void) | null = null
    const off = { ro: false, io: false }
    vi.stubGlobal('ResizeObserver', class { constructor(cb: typeof ro) { ro = cb } observe() {} disconnect() { off.ro = true } })
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof io) { io = cb } observe() {} disconnect() { off.io = true } })
    vi.stubGlobal('getComputedStyle', () => ({ borderTopLeftRadius: '16px', strokeWidth: '2.5' }))
    const ds: string[] = []
    const attrs = new Set<string>()
    const svg = {
      parentElement: { querySelector: () => ({}) },
      querySelectorAll: () => [{ setAttribute: (_: string, d: string) => ds.push(d) }, { setAttribute: (_: string, d: string) => ds.push(d) }],
      toggleAttribute: (a: string, on: boolean) => { if (on) attrs.add(a); else attrs.delete(a); return on },
    }
    const stop = holdBorder(svg as unknown as SVGSVGElement)
    ro!([{ contentRect: { width: 700, height: 80 } }])
    expect(ds).toHaveLength(2)
    expect(ds[0]).toBe(ringPath(700, 80, 16 + 6, 1.25)) // the button's radius plus the 6 px gap round it
    io!([{ isIntersecting: false }])
    expect(attrs.has('data-off')).toBe(true)
    io!([{ isIntersecting: true }])
    expect(attrs.has('data-off')).toBe(false)
    stop()
    expect(off).toEqual({ ro: true, io: true })
  })
})

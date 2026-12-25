import { expect, it } from 'vitest'
import { GRAIN_PX, grainSvg, grainUri } from './grain'

it('the grain tile is a stitched grey noise, opaque, of the tile size', () => {
  const s = grainSvg()
  expect(s).toContain(`width='${GRAIN_PX}' height='${GRAIN_PX}'`)
  expect(s).toContain("type='fractalNoise'")
  expect(s).toContain("stitchTiles='stitch'")
  expect(s).toMatch(/ 0 0 0 0 1'/) // alpha 1: the layer's opacity alone sets how strong it is
  expect(grainSvg(64, 3)).toContain("seed='3'")
})

it('the data URI is built once and is a CSS url()', () => {
  const u = grainUri()
  expect(u.startsWith('url("data:image/svg+xml,%3Csvg')).toBe(true)
  expect(u.slice(5, -2)).not.toContain('"') // nothing closes the url("…") early
  expect(decodeURIComponent(u.slice(24, -2))).toBe(grainSvg())
  expect(grainUri()).toBe(u)
})

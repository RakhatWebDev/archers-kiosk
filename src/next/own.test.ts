import { describe, expect, it } from 'vitest'
import { draft, own, ownName, smallOf, srcOf, type Own } from './own'
import { cut, pictureOf } from './pics'
import { cutOf, poseOf, standOf } from './stand'
import { SEED } from '../data'

const it1: Own = { w: 812, h: 1100, stand: ['mid', 0.92, 0.56, -0.03] }
const AT = 'https://x.supabase.co/storage/v1/object/public/menu-photos/'
const url = `${AT}latte-1798160000000-${ownName(it1)}`
const latte = SEED.products.find((p) => p.id === 'latte')!

describe('a cut-out photo of the owner', () => {
  it('its name says its size and how it stands', () => {
    expect(ownName(it1)).toBe('cut_812x1100_mid_92_56_-3.webp')
    expect(own(url)).toEqual(it1)
  })
  it('save_product takes such an address (the check of 20261209000000_menu_editor.sql)', () => {
    expect(url).toMatch(/^https?:\/\/[^\s/]+\/storage\/v1\/object\/public\/menu-photos\/[^\s/?#]+$/)
  })
  it('any other photo is not one', () => {
    for (const p of [undefined, null, '', 'latte', `${AT}latte-1798160000000.webp`, `${AT}latte-1-cut_0x10_mid_92_56_3.webp`, `${AT}latte-1-cut_10x10_top_92_56_3.webp`, `${AT}latte-1-${ownName(it1)}.jpg`]) expect(own(p)).toBeNull()
  })
  it('the small file lies beside the big one; on this device there is only one', () => {
    expect(smallOf(url)).toBe(`${AT}latte-1798160000000-cut_812x1100_mid_92_56_-3-s.webp`)
    expect(own(smallOf(url))).toBeNull()
    expect(smallOf(draft('blob:http://x/1', it1))).toBe('blob:http://x/1')
  })
  it('a draft stands as told and shows the same file', () => {
    const d = draft(url, { ...it1, stand: ['high', 0.7, 0.5, 0] })
    expect([own(d)!.stand, srcOf(d), smallOf(d)]).toEqual([['high', 0.7, 0.5, 0], url, smallOf(url)])
  })
  it('the kiosk stands it by its own numbers, and the build\'s picture of the drink by the build\'s', () => {
    const p = { ...latte, photo: url }
    expect([poseOf(p), cutOf(p)]).toEqual(['mid', { w: 812, h: 1100, stand: it1.stand }])
    expect(standOf(p).tall).toBe(0.92)
    expect(standOf(p).wide).toBeCloseTo(0.92 * 812 / 1100)
    expect(standOf(latte)).not.toEqual(standOf(p))
  })
  it('the picture to load before a swipe is the one the drink will show', () => {
    expect(pictureOf(latte)).toBe(cut('latte'))
    expect(pictureOf({ ...latte, photo: url })).toBe(url)
    expect(pictureOf({ ...latte, photo: draft('blob:http://x/1', it1) })).toBe('blob:http://x/1')
    expect(pictureOf({ ...latte, id: 'new-drink' })).toBeUndefined()
  })
  it('a photo that kept its background is a card on the podium', () => {
    const p = { ...latte, photo: `${AT}latte-1798160000000.webp` }
    expect(cutOf(p)).toBeNull()
    expect(standOf(p).wide / standOf(p).tall).toBeCloseTo(0.8)
  })
})

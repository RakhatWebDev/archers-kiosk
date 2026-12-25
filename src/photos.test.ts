import { describe, expect, it } from 'vitest'
import { photoFiles } from './photos'

describe('photoFiles', () => {
  it('an uploaded photo is one file for the card and the sheet', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/menu-photos/latte-1.webp'
    expect(photoFiles({ id: 'latte', photo: url })).toEqual([url])
    expect(photoFiles({ id: 'latte', photo: url }, true)).toEqual([url])
  })
  it('an object URL (the dev fake\'s Storage) is an uploaded photo too', () => {
    expect(photoFiles({ id: 'p-1', photo: 'blob:http://127.0.0.1/abc' }, true)).toEqual(['blob:http://127.0.0.1/abc'])
  })
  it('a bundled photo by name, or by the drink id when none is set: the card file, and the big one first for the sheet', () => {
    expect(photoFiles({ id: 'latte' })).toEqual(['/photos/latte.webp'])
    expect(photoFiles({ id: 'latte' }, true)).toEqual(['/photos/latte-big.webp', '/photos/latte.webp'])
    expect(photoFiles({ id: 'p-new', photo: 'cappuccino' }, true)).toEqual(['/photos/cappuccino-big.webp', '/photos/cappuccino.webp'])
    expect(photoFiles({ id: 'latte', photo: '' })).toEqual(['/photos/latte.webp'])
  })
})

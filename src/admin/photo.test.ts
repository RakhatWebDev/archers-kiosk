import { afterEach, describe, expect, it, vi } from 'vitest'
import { carriesFiles, droppedFile, fits, photoPath, restand, storedPhoto, toWebp, uploadCut, uploadPhoto } from './photo'
import { createFakeDb } from '../dev/fakeDb'
import { own } from '../next/own'

const file = (bytes: number, type: string, name = 'x') => new File([new Uint8Array(bytes)], name, { type })

// A canvas stand-in: records its size and what it was asked to encode; `webp` false = a browser that cannot encode
// WebP and hands back a PNG instead (Safari).
function fakeCanvas(webp = true) {
  const c = {
    width: 0, height: 0, types: [] as string[], fills: 0,
    getContext: () => ({ drawImage: () => {}, fillRect: () => { c.fills++ }, fillStyle: '' }),
    toBlob: (done: (b: Blob | null) => void, type: string) => {
      c.types.push(type)
      done(new Blob([new Uint8Array(10)], { type: type === 'image/webp' && !webp ? 'image/png' : type }))
    },
  }
  return c
}
function stubBrowser(bmp: { width: number; height: number } | Error, canvas = fakeCanvas()) {
  vi.stubGlobal('createImageBitmap', () => (bmp instanceof Error ? Promise.reject(bmp) : Promise.resolve({ ...bmp, close() {} })))
  vi.stubGlobal('document', { createElement: () => canvas })
  return canvas
}
afterEach(() => void vi.unstubAllGlobals())

describe('toWebp', () => {
  it('rejects a file over 25 MB before reading it', async () => {
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    expect(fits(file(20 * 1024 * 1024, 'image/jpeg'))).toBe(true)
    await expect(toWebp(file(26 * 1024 * 1024, 'image/jpeg'))).rejects.toThrow('photo')
    expect(decode).not.toHaveBeenCalled()
  })
  it('rejects a file that is not an image', async () => {
    await expect(toWebp(file(100, 'text/plain'))).rejects.toThrow('photo')
    await expect(toWebp(file(100, ''))).rejects.toThrow('photo')
  })
  it('rejects an image the browser cannot decode (HEIC outside Safari)', async () => {
    stubBrowser(new DOMException('The source image could not be decoded.', 'InvalidStateError'))
    await expect(toWebp(file(100, 'image/heic'))).rejects.toThrow('photo')
  })
  it('scales the long side down to max and encodes WebP at quality 0.82', async () => {
    const c = stubBrowser({ width: 3000, height: 4000 })
    const quality = vi.spyOn(c, 'toBlob')
    const b = await toWebp(file(100, 'image/jpeg'))
    expect(b.type).toBe('image/webp')
    expect([c.width, c.height]).toEqual([600, 800])
    expect(quality).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.82)
  })
  it('keeps a small photo at its own size', async () => {
    const c = stubBrowser({ width: 500, height: 300 })
    await toWebp(file(100, 'image/png'), 800)
    expect([c.width, c.height]).toEqual([500, 300])
  })
  it('falls back to JPEG, on a filled background, where WebP cannot be encoded', async () => {
    const c = stubBrowser({ width: 1000, height: 1000 }, fakeCanvas(false))
    const b = await toWebp(file(100, 'image/png'))
    expect(b.type).toBe('image/jpeg')
    expect(c.types).toEqual(['image/webp', 'image/jpeg'])
    expect(c.fills).toBe(1)   // a transparent PNG must not turn black
  })
})

describe('uploadPhoto', () => {
  it('names the file after the drink and the time, with the extension of its type', () => {
    expect(photoPath('latte', 'image/webp', 1700000000000)).toBe('latte-1700000000000.webp')
    expect(photoPath(undefined, 'image/jpeg', 5)).toBe('new-5.jpg')
  })
  it('uploads to menu-photos and returns the public URL', async () => {
    const db = createFakeDb({ delay: 0 })
    const url = await uploadPhoto(db, new Blob([new Uint8Array(10)], { type: 'image/webp' }), 'latte')
    expect(url).toMatch(/^blob:/)
  })
  it('throws upload when Storage refuses the file', async () => {
    const db = createFakeDb({ delay: 0 })
    await expect(uploadPhoto(db, new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/webp' }), 'latte')).rejects.toThrow('upload')
  })
})

describe('a drink cut out of its photo', () => {
  const blob = (n: number) => new Blob([new Uint8Array(n)], { type: 'image/webp' })
  const cut = { big: blob(20), small: blob(5), w: 812, h: 1100, stand: ['mid', 0.92, 0.56, 0.03] as ['mid', number, number, number] }
  it('goes up as two files, and how it stands is in the address', async () => {
    const db = createFakeDb({ delay: 0 }), url = await uploadCut(db, cut, 'latte')
    expect(url).toMatch(/latte-\d+-cut_812x1100_mid_92_56_3\.webp$/)
    expect(own(url)).toEqual({ w: 812, h: 1100, stand: cut.stand })
    expect((await storedPhoto(db, url)).size).toBe(20)
    expect((await storedPhoto(db, url.replace(/\.webp$/, '-s.webp'))).size).toBe(5)
  })
  it('stands otherwise without a new photo', async () => {
    const db = createFakeDb({ delay: 0 }), url = await uploadCut(db, cut, 'latte')
    const next = await restand(db, url, ['high', 0.7, 0.56, 0.03], 'latte')
    expect(own(next)!.stand).toEqual(['high', 0.7, 0.56, 0.03])
    expect((await storedPhoto(db, next)).size).toBe(20)
    expect((await storedPhoto(db, url)).size).toBe(20) // the old one stays: «Отменить» goes back to it
  })
  it('throws upload when Storage refuses either file', async () => {
    const db = createFakeDb({ delay: 0 })
    await expect(uploadCut(db, { ...cut, big: blob(3 * 1024 * 1024) }, 'latte')).rejects.toThrow('upload')
    await expect(restand(db, 'blob:x#latte-1-cut_1x1_low_90_50_0.webp', cut.stand)).rejects.toThrow('upload')
  })
})

describe('a drop on the photo area', () => {
  const png = file(100, 'image/png', 'cup.png')
  const txt = file(100, 'text/plain', 'notes.txt')
  it('counts only drags that carry files, not text or a dragged element', () => {
    expect(carriesFiles({ types: ['Files'] })).toBe(true)
    expect(carriesFiles({ types: ['text/plain', 'text/uri-list'] })).toBe(false)
    expect(carriesFiles({ types: [] })).toBe(false)
    expect(carriesFiles(null)).toBe(false)
  })
  it('hands pick() the first file, whatever it is: its own checks say what is wrong', () => {
    expect(droppedFile({ types: ['Files'], files: [png] })).toBe(png)
    expect(droppedFile({ types: ['Files'], files: [txt, png] })).toBe(txt)
    expect(droppedFile({ types: ['Files'], files: [] })).toBeUndefined()
    expect(droppedFile({ types: ['text/plain'], files: [png] })).toBeUndefined()
  })
  it('a dropped text file fails the same check as a picked one', async () => {
    await expect(toWebp(droppedFile({ types: ['Files'], files: [txt] })!)).rejects.toThrow('photo')
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import { createFakeDb, type FakeDb } from '../dev/fakeDb'
import { inside, readOwn, storeOwn, sweep, type OwnDraft } from './ownFile'

const letters = (s: string) => new TextEncoder().encode(s), zeros = (n: number) => new Uint8Array(n)
/** A box of an MP4: how long it is, its four letters, what stands in it. */
function box(type: string, ...what: Uint8Array<ArrayBuffer>[]) {
  const out = zeros(8 + what.reduce((n, x) => n + x.length, 0))
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(letters(type), 4)
  what.reduce((at, x) => { out.set(x, at); return at + x.length }, 8)
  return out
}
const track = (kind: string, codec: string) => box('trak', box('tkhd', zeros(84)), box('mdia', box('mdhd', zeros(24)), box('hdlr', zeros(8), letters(kind), zeros(12)),
  box('minf', box('vmhd', zeros(12)), box('stbl', box('stsd', zeros(8), box(codec, zeros(78)))))))
const start = (brand: string) => box('ftyp', letters(brand), zeros(4)), moov = (...tracks: Uint8Array<ArrayBuffer>[]) => box('moov', box('mvhd', zeros(100)), ...tracks)
const file = (...parts: Uint8Array<ArrayBuffer>[]) => new File(parts, 'IMG_1.MOV', { type: 'video/quicktime' })

describe('what is inside a film', () => {
  it('the codec of its picture, whatever track and wherever in the file, and whether it is a MOV', async () => {
    expect(await inside(file(start('isom'), moov(track('vide', 'avc1')), box('mdat', zeros(500))))).toEqual({ codec: 'avc1', type: 'video/mp4' })
    expect(await inside(file(start('qt  '), box('wide'), box('mdat', zeros(500)), moov(track('meta', 'mebx'), track('soun', 'mp4a'), track('vide', 'hvc1'))))).toEqual({ codec: 'hvc1', type: 'video/quicktime' })
  })
  it('a box with its length in 64 bits is stepped over too', async () => {
    const long = zeros(16 + 300), v = new DataView(long.buffer)
    v.setUint32(0, 1)
    long.set(letters('mdat'), 4)
    v.setBigUint64(8, BigInt(long.length))
    expect(await inside(file(start('mp42'), long, moov(track('vide', 'avc1'))))).toEqual({ codec: 'avc1', type: 'video/mp4' })
  })
  it('no film: null', async () => {
    for (const x of [file(), file(letters('GIF89a and so on')), file(start('isom')), file(start('isom'), moov(track('soun', 'mp4a'))), file(start('isom'), moov()), file(zeros(64))])
      expect(await inside(x)).toBeNull()
  })
})

describe('a file that cannot go to the splash is refused before anything is done with it', () => {
  const why = (f: File) => readOwn(f).then(() => 'taken', (e: Error) => e.message)
  it('over 50 MB, no film and no photo, a codec that the iPad does not play', async () => {
    expect(await why(file(start('isom'), moov(track('vide', 'avc1')), zeros(50 * 1024 * 1024)))).toBe('big')
    expect(await why(new File([letters('%PDF-1.7')], 'menu.pdf', { type: 'application/pdf' }))).toBe('kind')
    for (const codec of ['vp09', 'av01', 'apcn', 'hev1']) expect(await why(file(start('isom'), moov(track('vide', codec)))), codec).toBe('codec')
  })
  it('a photo of the wrong sort', async () => expect(await why(new File([zeros(26 * 1024 * 1024)], 'a.jpg', { type: 'image/jpeg' }))).toBe('photo'))
})

describe('its way to Storage', () => {
  const T0 = Date.parse('2026-12-08T12:00:00+05:00'), DAY = 86_400_000
  let now = T0
  let db: FakeDb
  beforeEach(() => {
    now = T0
    db = createFakeDb({ delay: 0, now: T0, clock: () => now })
  })
  const blob = (type: string) => new Blob(['x'], { type })
  const film: OwnDraft = { id: 'own-a1', kind: 'video', name: 'Новый год', src: 'blob:page/1', pic: 'blob:page/2', secs: 14, at: [50, 0], file: blob('video/quicktime'), small: blob('image/jpeg') }
  const names = async () => ((await db.storage.from('splash').list()).data ?? []).map((f) => f.name)
  const save = async (...own: OwnDraft[]) => {
    const { error } = await db.rpc('set_splash', { p_splash: { drinks: [], films: own.map((o) => o.id), off: [], every: 1, own } })
    expect(error).toBeNull()
  }

  it('two files under a new name each time, and the splash gets their addresses', async () => {
    const kept = await storeOwn(db, film, T0)
    expect(await names()).toEqual([`own-a1-${T0.toString(36)}.mov`, `own-a1-${T0.toString(36)}-s.jpg`])
    expect(kept).toEqual({ id: 'own-a1', kind: 'video', name: 'Новый год', src: expect.stringMatching(/\.mov$/), pic: expect.stringMatching(/-s\.jpg$/), secs: 14, at: [50, 0] })
    await save(kept)
    await storeOwn(db, { ...film, file: blob('video/mp4'), small: blob('image/webp') }, T0 + 1)
    expect(await names()).toHaveLength(4)
    expect(await storeOwn(db, kept)).toEqual(kept)                       // it is there already
    expect(await names()).toHaveLength(4)
  })
  it('refused: an error', async () => {
    await expect(storeOwn(createFakeDb({ delay: 0, now: T0, oldDb: true }), film)).rejects.toThrow('upload')
  })
  it('what neither the splash nor its journal names goes after a day', async () => {
    const first = await storeOwn(db, film, T0), second = await storeOwn(db, film, T0 + 1)
    await storeOwn(db, film, T0 + 2)                                     // saved never
    await save(first)
    await save(second)
    now = T0 + DAY / 2
    await sweep(db, now)
    expect(await names()).toHaveLength(6)
    now = T0 + 2 * DAY
    await storeOwn(db, film, now)                                        // another page is saving it right now
    await sweep(db, now)
    expect(await names()).toEqual([T0, T0 + 1, now].flatMap((t) => [`own-a1-${t.toString(36)}.mov`, `own-a1-${t.toString(36)}-s.jpg`]))
    for (let i = 0; i < 31; i++) await save({ ...second, secs: 20 + i }) // «Вернуть» does not reach the first one any more
    await sweep(db, now)
    expect(await names()).toEqual([T0 + 1, now].flatMap((t) => [`own-a1-${t.toString(36)}.mov`, `own-a1-${t.toString(36)}-s.jpg`]))
  })
})

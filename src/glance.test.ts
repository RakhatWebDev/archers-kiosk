import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MenuRows } from './menuRows'

// glance() against a fake client that counts the tables read: one small read while nothing has changed.
let db: MenuRows, reads: string[], down = false
vi.mock('./lib/supabase', () => {
  const from = (table: string) => {
    reads.push(table)
    const q: Record<string, unknown> = {
      select: () => q, in: () => q,
      then: (done: (r: unknown) => unknown) => Promise.resolve(down ? { data: null, error: { code: '', message: 'offline' } }
        : { data: structuredClone(table === 'products' ? db.products : table === 'product_discounts' ? [] : table === 'modifier_groups' ? db.groups : db[table as 'categories' | 'modifiers' | 'settings']), error: null }).then(done),
    }
    return q
  }
  return { supabase: { auth: { getSession: async () => ({ data: { session: {} } }) }, rpc: async () => ({ data: null, error: null }), from } }
})

beforeEach(async () => {
  vi.resetModules()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => store.delete(k) })
  vi.stubGlobal('location', { hash: '', pathname: '/' })
  vi.stubGlobal('document', { querySelector: () => null })
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('removeEventListener', () => {})
  vi.useFakeTimers({ now: Date.parse('2027-01-01T10:00:00Z') })
  const { seedRows } = await import('./dev/seedRows')
  db = seedRows()
  reads = []
  down = false
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const themes = (on: boolean) => ({ key: 'themes', value: { newyear: { on, from: '12-15', to: '01-14' } } })

it('a glance reads the settings alone, and the whole menu only when one of them is another', async () => {
  db.settings = [...db.settings.filter((s) => s.key !== 'themes'), themes(true)]
  const sync = await import('./sync')
  const settle = () => vi.advanceTimersByTimeAsync(0)
  await sync.glance()
  expect(reads).toEqual([]) // before the first whole read there is nothing to compare with
  sync.sync()
  await settle()
  expect(sync.getStatus().themes.newyear.on).toBe(true)

  reads = []
  db.settings.reverse() // the same settings in another order are the same
  await sync.glance()
  await settle()
  expect(reads).toEqual(['settings'])

  db.settings = [...db.settings.filter((s) => s.key !== 'themes'), themes(false)]
  await sync.glance()
  await settle()
  expect(reads).toContain('products')
  expect(sync.getStatus().themes.newyear.on).toBe(false)

  reads = []
  down = true // no internet: what is known stays
  await sync.glance()
  await settle()
  expect(reads).toEqual(['settings'])
  expect(sync.getStatus().themes.newyear.on).toBe(false)
})

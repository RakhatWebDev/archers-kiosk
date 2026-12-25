import { expect, it } from 'vitest'
import { deviceNow, type DeviceRow } from './device'

const T = Date.parse('2026-12-22T07:00:00Z') // 12:00 in Almaty
const ago = (min: number) => new Date(T - min * 60_000).toISOString()
const row = (min: number, o: Partial<DeviceRow> = {}): DeviceRow => ({ id: 'kiosk-1', last_seen: ago(min), pending: 0, ...o })

it('the iPad is there while it was heard of within a quarter of an hour, as the Telegram alarm counts', () => {
  expect(deviceNow(row(14), true, T)).toEqual({ state: 'on', text: 'iPad на связи', unsent: 0 })
  expect(deviceNow(row(16), true, T)).toEqual({ state: 'lost', text: 'iPad не на связи с 11:44', unsent: 0 })
})

it('a closed shop may switch it off', () => {
  expect(deviceNow(row(16), false, T)).toMatchObject({ state: 'asleep', text: 'iPad выключен или не в сети с 11:44' })
})

it('silent since another day', () => {
  expect(deviceNow(row(13 * 60), true, T)?.text).toBe('iPad не на связи со вчера, 23:00')
  expect(deviceNow(row(60 * 60), true, T)?.text).toBe('iPad не на связи с 20 декабря')
})

it('orders it has not sent yet', () => {
  expect(deviceNow(row(1, { pending: 3 }), true, T)).toMatchObject({ state: 'on', unsent: 3 })
})

it('nothing to say of a kiosk that never spoke', () => {
  expect(deviceNow(undefined, true, T)).toBeNull()
})

import { describe, expect, it } from 'vitest'
import { rollbackVerdict, type DeviceRow } from './rollback-guard.ts'

const NOW = new Date('2026-12-10T12:00:00Z')
const ago = (min: number): string => new Date(NOW.getTime() - min * 60_000).toISOString()
const kiosk = (over: Partial<DeviceRow> = {}): DeviceRow =>
  ({ id: 'kiosk-1', kind: 'kiosk', last_seen: ago(1), pending: 0, ...over })

describe('rollbackVerdict', () => {
  it('allows a rollback when the kiosk is online with an empty outbox', () => {
    expect(rollbackVerdict([kiosk()], NOW)).toEqual({ ok: true })
  })

  it('refuses while the kiosk holds unsent orders, naming the count', () => {
    const v = rollbackVerdict([kiosk({ pending: 3 })], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reasons).toEqual([expect.stringContaining('ждут отправки заказов: 3')])
  })

  it('counts a heartbeat of exactly 15 minutes as fresh and an older one as unknown state', () => {
    expect(rollbackVerdict([kiosk({ last_seen: ago(15) })], NOW)).toEqual({ ok: true })
    const v = rollbackVerdict([kiosk({ last_seen: ago(16) })], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reasons).toEqual([expect.stringContaining('не на связи (последний сигнал 16 мин назад')])
  })

  it('refuses on a stale heartbeat even when the last report said pending = 0', () => {
    expect(rollbackVerdict([kiosk({ last_seen: ago(120), pending: 0 })], NOW).ok).toBe(false)
  })

  it('refuses when no kiosk ever sent a heartbeat', () => {
    const v = rollbackVerdict([], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reasons[0]).toContain('ни разу не выходил на связь')
  })

  it('refuses when the kiosk never reported its outbox (an old client: pending null)', () => {
    const v = rollbackVerdict([kiosk({ pending: null })], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reasons[0]).toContain('не сообщает')
  })

  it('treats an unreadable last_seen as unknown state', () => {
    const v = rollbackVerdict([kiosk({ last_seen: 'garbage' })], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.reasons[0]).toContain('неизвестно когда')
  })

  it('ignores barista rows (no outbox) but checks every kiosk and lists each reason', () => {
    const bar = { id: 'bar-1', kind: 'barista', last_seen: ago(600), pending: null }
    expect(rollbackVerdict([kiosk(), bar], NOW)).toEqual({ ok: true })
    expect(rollbackVerdict([bar], NOW).ok).toBe(false)
    const v = rollbackVerdict([kiosk({ pending: 2 }), kiosk({ id: 'kiosk-2', last_seen: ago(30) })], NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) {
      expect(v.reasons).toHaveLength(2)
      expect(v.reasons[0]).toContain('kiosk-1')
      expect(v.reasons[1]).toContain('kiosk-2')
    }
  })
})

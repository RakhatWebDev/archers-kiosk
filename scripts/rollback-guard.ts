// When `npm run rollback` may put the previous Worker version back. A client rollback must not cost an order: an older
// build may not know the outbox the kiosk holds now, so it goes only while every kiosk is online (heartbeat within
// 15 minutes, the same limit ops_tick alarms on) and reports an empty outbox (pending = 0).
// Only kiosk rows count: the kiosk is the one device with an outbox and the one that sends heartbeats.

export type DeviceRow = { id: string; kind: string; last_seen: string; pending: number | null }

export type RollbackVerdict = { ok: true } | { ok: false; reasons: string[] }

export const STALE_MS = 15 * 60_000

export function rollbackVerdict(rows: DeviceRow[], now: Date): RollbackVerdict {
  const kiosks = rows.filter((r) => r.kind === 'kiosk')
  if (kiosks.length === 0) {
    return { ok: false, reasons: ['Киоск ни разу не выходил на связь (в таблице devices нет киоска): неизвестно, есть ли в нём неотправленные заказы.'] }
  }
  const reasons: string[] = []
  for (const k of kiosks) {
    const age = now.getTime() - Date.parse(k.last_seen)
    if (!(age <= STALE_MS)) {   // NaN (unreadable time) counts as unknown too
      const ago = Number.isNaN(age) ? 'неизвестно когда' : `${Math.floor(age / 60_000)} мин назад`
      reasons.push(`Киоск ${k.id} не на связи (последний сигнал ${ago}, допустимо не больше 15 мин): неизвестно, есть ли в нём неотправленные заказы.`)
    } else if (k.pending === null) {
      reasons.push(`Киоск ${k.id} не сообщает, сколько заказов ждут отправки (старая версия приложения): состояние неизвестно.`)
    } else if (k.pending > 0) {
      reasons.push(`В киоске ${k.id} ждут отправки заказов: ${k.pending}. Откат может их стереть — дождитесь, пока киоск их отправит (нужен интернет на iPad).`)
    }
  }
  return reasons.length ? { ok: false, reasons } : { ok: true }
}

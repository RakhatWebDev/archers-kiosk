// Is the shop's iPad there? Its row of public.devices, written by its heartbeat (../sync.ts beat). Pure. The Telegram alarm (ops_tick)
// counts the same quarter of an hour.
import { almaty, bizDay } from '../discount'
import { dayMonth } from '../hours'

export type DeviceRow = { id: string; last_seen: string; app_version?: string | null; pending?: number | null; pending_since?: string | null; last_error?: string | null }
const SILENT_MS = 15 * 60_000

/** «с 11:44», «со вчера, 23:00», «с 20 декабря»: by business days, so a night's silence began «вчера». */
function since(t: number, now: number) {
  const a = almaty(t), day = bizDay(t)
  return day === bizDay(now) ? `с ${a.hm}` : day === bizDay(now - 86_400_000) ? `со вчера, ${a.hm}` : `с ${dayMonth(a.day, a.m)}`
}

/** text goes on after «iPad»: «на связи». open: the kiosk takes orders now, so it has to be there. unsent: orders the iPad still keeps to itself.
 *  Null: no iPad ever spoke. */
export function deviceNow(d: DeviceRow | undefined, open: boolean, now: number): { state: 'on' | 'lost' | 'asleep'; text: string; unsent: number } | null {
  if (!d) return null
  const seen = Date.parse(d.last_seen), unsent = d.pending ?? 0
  if (now - seen <= SILENT_MS) return { state: 'on', text: 'на связи', unsent }
  return open ? { state: 'lost', text: `не на связи ${since(seen, now)}`, unsent } : { state: 'asleep', text: `выключен или не в сети ${since(seen, now)}`, unsent }
}

// What the iPad notes besides the orders (20261226000100_waiting.sql): how long a ticket stood on the screen before the barista
// took the order, which says whether there is a queue at the one iPad, and the guests who chose drinks and walked away.

/** A row of kiosk_events. */
export type Noted = { detail: unknown }
const num = (e: Noted, key: string): number | undefined => {
  const n = (e.detail as Record<string, unknown> | null)?.[key]
  return typeof n === 'number' && n >= 0 ? n : undefined
}

/** The usual wait in seconds, the middle one, so that one long wait does not move it, and the longest. Null: nobody waited. */
export function waits(accepted: Noted[]): { usual: number; most: number } | null {
  const s = accepted.flatMap((e) => num(e, 'shown_s') ?? []).sort((a, b) => a - b), mid = s.length >> 1
  return s.length ? { usual: s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2), most: s[s.length - 1] } : null
}

/** «40 с», «1 мин 20 с», «2 мин». */
export const secs = (s: number) => [s >= 60 ? `${Math.floor(s / 60)}\u00a0мин` : '', s < 60 || s % 60 ? `${s % 60}\u00a0с` : ''].filter(Boolean).join('\u00a0')

export const leftOf = (left: Noted[]) => ({ count: left.length, sum: left.reduce((n, e) => n + (num(e, 'total') ?? 0), 0) })

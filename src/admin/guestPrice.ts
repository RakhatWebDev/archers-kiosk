import type { Product } from '../data'
import { fmtTime, isActive } from '../discount'

/** The pct a drink is sold at now, and its «до 22:00» line when the discount is timed. */
export function guestPrice(p: Product, t: number): { pct: number; until?: string } {
  const r = p.disc
  if (!r || p.off || !isActive(r, t)) return { pct: 0 }
  return { pct: r.pct, until: r.mode === 'schedule' ? `до ${fmtTime(r.to)}` : undefined }
}

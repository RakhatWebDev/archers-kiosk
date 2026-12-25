// A window of the day as two lists, from and till: a time field says midnight as «00:00» or, on an iPad in English, «12:00 AM».
// The opening hours (Settings.tsx) and the discounts (DiscountPanel.tsx) are chosen by them.
import type { ReactNode } from 'react'
import { TILL_CLOSING, fmtEnd, fmtTime, parseTime } from '../discount'

const STEP = 15   // a quarter of an hour
const MIDNIGHT = 1440, DAWN = 300   // the day turns at 05:00: an end up to then is counted on, past midnight
/** The times to choose from, in minutes, and the saved one when it lies between them. */
const times = (first: number, last: number, saved: number) => {
  const all = Array.from({ length: Math.floor((last - first) / STEP) + 1 }, (_, i) => first + i * STEP)
  return all.includes(saved) ? all : [...all, saved].sort((a, b) => a - b)
}
const Time = ({ min }: { min: number }) => <option value={fmtTime(min % MIDNIGHT)}>{min < MIDNIGHT ? fmtTime(min) : fmtEnd(min)}</option>

type TimeProps = { value: string; label: string; bad: boolean; says: string; onPick: (hm: string) => void }
const TimeList = ({ value, label, bad, says, onPick, children }: TimeProps & { children: ReactNode }) => (
  <select value={value} aria-label={label} aria-invalid={bad || undefined} aria-describedby={says} onChange={(e) => onPick(e.target.value)}>{children}</select>
)

export function OpenFrom({ value, ...o }: TimeProps) {
  return <TimeList value={value} {...o}>{times(DAWN, MIDNIGHT - STEP, parseTime(value) ?? DAWN).map((m) => <Time key={m} min={m} />)}</TimeList>
}
/** closing: the turn of the day stands first in the list, as «закрытия» (discount.ts, tillClosing). */
export function OpenTill({ value, from, closing, ...o }: TimeProps & { from: string; closing?: boolean }) {
  const at = parseTime(value) ?? 0, all = times((parseTime(from) ?? DAWN) + STEP, MIDNIGHT + DAWN - (closing ? STEP : 0), at <= DAWN ? at + MIDNIGHT : at)
  return (
    <TimeList value={value} {...o}>
      {closing && <option value={fmtTime(TILL_CLOSING)}>закрытия</option>}
      {all.filter((m) => m <= MIDNIGHT).map((m) => <Time key={m} min={m} />)}
      <optgroup label="После полуночи">{all.filter((m) => m > MIDNIGHT && !(closing && m === MIDNIGHT + TILL_CLOSING)).map((m) => <Time key={m} min={m} />)}</optgroup>
    </TimeList>
  )
}

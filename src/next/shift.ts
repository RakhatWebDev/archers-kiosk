// The moment behind the cards of the day (DayCards.tsx): is the kiosk open, until when, what comes next by itself, and
// which buttons make sense now. The rules are ../hours.ts's; here they become what a person in the shop asks for: close
// earlier, close later, open again.
import { almaty, bizDay } from '../discount'
import { closesAt, dayOpen, isOpen, longerGuess, nextOpening, nextTime, overrideActive, reopensAt, type Hours, type Override } from '../hours'

const MIN = 60_000, HALF = 30 * MIN, DAY = 1440 * MIN
const SOON = 240 * MIN // an opening this close needs no time to choose: the kiosk opens now and goes on by the schedule

/** The closings to choose from, on the half hour (ms). guess: what the barista most likely wants. */
export type Later = { first: number; last: number; guess: number }
export type Shift = {
  open: boolean
  /** Open: when it closes by itself; null = never. */
  end: number | null
  /** The schedule's own closing, while the schedule is open now. */
  usual: number | null
  /** By hand past the schedule's closing: to the chosen time or, when the schedule has opened again by then, on with it. */
  longer: boolean
  /** Today's hours, to draw the day: open now, and today's opening is behind. */
  day: [number, number] | null
  /** Closed with the button, not by the schedule. */
  byHand: boolean
  /** When it opens by itself, after now or after `end`; null = it does not. */
  next: number | null
  /** Closed with the button in the open hours: taking it back opens the kiosk. */
  back: boolean
  /** Closed with the button past the schedule's own opening, as when the hours were changed since: taking it back opens nothing now, but on time. */
  held: boolean
  /** Closed, and the schedule opens soon: until then it can be opened by hand. */
  early: number | null
  later: Later | null
}

export function shiftOf(h: Hours | null, o: Override, now: number): Shift {
  const open = isOpen(h, o, now), manual = overrideActive(o, now)
  const end = closesAt(h, o, now), usual = closesAt(h, null, now)
  const longer = manual && end !== null && end !== usual && (usual !== null || end === Date.parse(o?.until ?? '')) // else opened early, and it closes as on any day
  const span = dayOpen(h, now)
  const day = span && end !== null && span[0] <= now && span[1] - span[0] < DAY && end - now <= DAY && (longer || end === span[1]) ? span : null
  const back = !open && isOpen(h, null, now)
  const soon = nextOpening(h, now)
  const early = !open && !back && soon !== null && (bizDay(soon) === bizDay(now) || soon - now <= SOON) ? soon : null
  return {
    open, end, usual, longer, day, back, early, byHand: !open && manual, held: !open && manual && !back && reopensAt(h, o, now) !== soon,
    next: !open ? reopensAt(h, o, now) : end === null ? null : nextOpening(h, end),
    later: back || early !== null ? null : laterOf(h, o, now, usual ?? (open && !longer ? end : now)),
  }
}

/** Round the clock, as a kiosk has it until its hours are set: it neither closes by itself nor, closed with the button, opens. */
export const roundClock = (s: Shift) => s.next === null && s.end === null && (s.open || s.back)

/** from: the closing being moved, or now. The last time to offer is before the schedule opens again, or the kiosk would not
 *  close at all; and within a day, as the server asks. */
function laterOf(h: Hours | null, o: Override, now: number, from: number | null): Later | null {
  if (from === null || from - now > DAY) return null
  const opens = nextOpening(h, from) ?? Infinity
  const first = Math.max(Math.floor(from / HALF) + 1, Math.ceil((now + HALF / 2) / HALF)) * HALF
  const last = Math.min(Math.ceil(opens / HALF) - 1, Math.floor((now + DAY - MIN) / HALF)) * HALF
  if (first > last) return null
  return { first, last, guess: Math.min(last, Math.max(first, nextTime(now, longerGuess(h, o, now)))) }
}

export type WeekDay = { dow: number; today: boolean; hours: [number, number] | 'all' | null }
/** Monday to Sunday, each the nearest one from today on, so a closed date shows too. null = a day off. After midnight an
 *  open kiosk is still in the day it opened (the business day turns at 05:00); a closed one waits for the new one. */
export function weekOf(h: Hours | null, now: number, open: boolean): WeekDay[] {
  const { dow: today, min } = almaty(open ? now - 300 * MIN : now)
  const noon = (open ? now - 300 * MIN : now) + (720 - min) * MIN
  return Array.from({ length: 7 }, (_, dow) => {
    const s = dayOpen(h, noon + ((dow - today + 7) % 7) * DAY)
    return { dow, today: dow === today, hours: s && (s[1] - s[0] === DAY ? 'all' : s) }
  })
}

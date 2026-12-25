// When the kiosk splash takes no order, and what it says then. Both look at the moment asked, never at a flag saved
// at the last menu read: a «Закрыть сейчас» ends at its until, and the schedule opens, offline too.
import { serverNow, UI, type Lang } from './data'
import { closedText, isOpen, type Override } from './hours'
import type { KioskStatus } from './sync'

type Seen = Pick<KioskStatus, 'ready' | 'oldPause' | 'hours' | 'override'>
const LANGS: Lang[] = ['kk', 'ru', 'en']
const FOREVER: Override = { kind: 'closed', until: null }

/** After this long closed with no touch, the splash rests: its motion stops on a static frame (a night of animation is
 *  the iPad's battery and heat for nobody). */
export const REST_MS = 10 * 60_000

/**
 * ms until the closed splash rests, counted from `since` (when it closed or was last touched): 0 = rest now; null =
 * open, it never rests. Never more than REST_MS, so a clock stepped back cannot keep it moving all night.
 */
export function restIn(closed: boolean, since: number, now: number): number | null {
  if (!closed) return null
  return Math.min(REST_MS, Math.max(0, since + REST_MS - now))
}

/** No menu read yet, the old admin «Пауза», or closed by the hours or «Закрыть сейчас». */
export const closedNow = (s: Seen, at = serverNow()) => !s.ready || s.oldPause || !isOpen(s.hours, s.override, at)

/** Per language: the menu not read yet sends the guest to the counter; closed says when it opens. The old «Пауза»
 *  has no end the kiosk knows of (only the admin lifts it), so it wins over any override: plain «Мы закрыты». */
export function closedLines(s: Seen, at = serverNow()): Record<Lang, string> {
  if (!s.ready) return UI.atCounter
  const o = s.oldPause ? FOREVER : s.override
  return Object.fromEntries(LANGS.map((l) => [l, closedText(s.hours, at, l, o)])) as Record<Lang, string>
}

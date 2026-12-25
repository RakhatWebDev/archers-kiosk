// «Режим работы» of the barista's screen (Crew.tsx): today's hours drawn as a line from the opening to the closing with
// «сейчас» on it, the week, and the two things a barista may want: to close earlier or later than usual. Each button says
// what will happen, so nothing here needs to be known beforehand. What to show at a moment is decided in shift.ts.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { serverNow } from '../data'
import { DAYS, almaty } from '../discount'
import { tooFresh } from '../gesture'
import { closeNow, closeNowUntil, closeNowWarn, closedText, dayWord, endHm, longerOvernight, type Override } from '../hours'
import type { HoursProps } from '../Staff'
import { HOLD_MS } from './Hold'
import { shiftOf, weekOf, type Later, type Shift, type WeekDay } from './shift'

const TICK_MS = 15_000 // the line of the day moves, and a closing that has come shows, without a touch
const HALF = 30 * 60_000
const RISE = 'M3 18h18M6 18a6 6 0 0 1 12 0M12 4v4M9.500 6.500L12 4l2.500 2.500M4.500 11l1.500 1M19.500 11l-1.500 1'
const CUP = 'M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10.500h1.500a2.700 2.700 0 0 1 0 5.500H16M8 3v3M12 3v3'
const MOON = 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z'
/** «3 секунды», «10 секунд»: how long the barista's button is held (Hold.tsx), with the word the number takes. */
const HELD = new Intl.NumberFormat('ru', { style: 'unit', unit: 'second', unitDisplay: 'long' }).format(HOLD_MS / 1000).replace(' ', '\u00a0')
const DOW = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const hm = (t: number) => almaty(t).hm
/** «завтра в 08:00», «в среду в 08:00»; after midnight, for whoever is still at work, «утром в 08:00» and not «сегодня». */
function when(now: number, t: number) {
  const a = almaty(now), b = almaty(t)
  return `${a.min < 300 && a.ymd === b.ymd && b.hh < 12 ? 'утром' : dayWord(now, t, 'ru')} в\u00a0${hm(t)}`
}
const until = (t: number): Override => ({ kind: 'open_until', until: new Date(t).toISOString() })

/** Saves an override and says `done`; true when it was saved. */
type Set = (what: string, o: Override, done: string) => Promise<boolean>

export function ShiftTab({ status, busy, save }: HoursProps) {
  const [, tick] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => tick((n) => n + 1), TICK_MS)
    return () => clearInterval(iv)
  }, [])
  const state = useRef<HTMLParagraphElement>(null)
  const set: Set = async (what, o, done) => {
    const ok = await save(what, 'staff_set_override', { p_override: o }, done)
    if (ok) state.current?.focus() // the button pressed may be gone: what it led to is read out
    return ok
  }
  const { hours, override } = status
  const now = serverNow(), s = shiftOf(hours, override, now), week = weekOf(hours, now, s.open)

  if (!status.ready || status.oldPause) {
    return (
      <div className="ord-list cr-list">
        <section className="sh-card sh-day">
          <p className="sh-now"><i aria-hidden="true" />Сейчас закрыто</p>
          <p className="sh-big">{status.ready ? 'Киоск закрыл владелец' : 'Меню ещё не загружено'}</p>
          <p>{status.ready ? 'В админке включена «Пауза». Снять её можно только там.' : 'Гости заказывают на кассе. Проверьте интернет: как только он появится, киоск откроется сам.'}</p>
        </section>
      </div>
    )
  }

  const usual = s.usual === null ? '' : endHm(s.usual)
  const always = s.next === null && s.end === null && (s.open || s.back) // round the clock: what a kiosk has until its hours are set
  return (
    <div className="ord-list cr-list">
      <section className={`sh-card sh-day ${s.open ? 'is-open' : ''}`} aria-label="Часы работы">
        <header>
          <p ref={state} tabIndex={-1} className="sh-now"><i aria-hidden="true" />{s.open ? 'Сейчас открыто' : 'Сейчас закрыто'}</p>
          <b>{DOW[week.findIndex((d) => d.today)]}</b>
        </header>
        {s.day && s.end !== null ? <Line day={s.day} end={s.end} now={now} longer={s.longer} /> : <p className="sh-big">{headline(s, now)}</p>}
        <p>{note(s, now, closedText(hours, now, 'ru', override))}</p>
        <ul className="sh-week" aria-label="Часы на неделю">{week.map((d) => <Tile key={d.dow} d={d} />)}</ul>
        <p className="sh-small">{always ? 'Если часы другие, их ставит владелец в админке.' : 'Часы на неделю меняет владелец в админке.'}</p>
      </section>

      {s.open ? (
        <div className="sh-two">
          <CloseNow title={s.end === null ? 'Закрыть киоск' : 'Закрыть раньше'} busy={busy}
            warn={closeNowUntil(hours, now) === null ? 'Киоск будет закрыт, пока вы сами его не откроете. Закрыть?' : closeNowWarn(hours, now)}
            onClose={() => set('close', closeNow(hours, serverNow()), 'Киоск закрыт')} />
          {s.later && s.end !== null && (
            <section className="sh-card">
              <h2>Закрыть позже</h2>
              <Until label="Закрыть в" look="is-dark" later={s.later} now={now} busy={busy} set={set}>
                {s.longer ? 'Время можно поменять ещё раз. Потом снова по графику.' : `Если сегодня работаете после ${endHm(s.end)}. Завтра снова по графику.`}
              </Until>
              {s.longer && usual && <Act id="usual" busy={busy} onClick={() => void set('usual', null, `Киоск закроется в ${usual}, как обычно`)}>Как обычно, в {usual}</Act>}
            </section>
          )}
        </div>
      ) : (
        <section className="sh-card">
          <h2>{s.back ? 'Открыть снова' : s.early !== null ? 'Открыть раньше' : 'Открыть сейчас'}</h2>
          {!s.later && <p>Гости сразу смогут заказывать.{s.back && s.usual === null ? '' : ' Закроется киоск сам, по графику.'}</p>}
          {s.back && <Act id="open" look="is-green" busy={busy} onClick={() => void set('open', null, 'Киоск открыт')}>Открыть снова</Act>}
          {s.early !== null && <Act id="open" look="is-green" busy={busy} onClick={() => void set('open', until(s.early!), 'Киоск открыт')}>Открыть сейчас</Act>}
          {s.later && <Until label="Открыть до" look="is-green" later={s.later} now={now} busy={busy} set={set}>Если вы ещё работаете. Выберите, до какого времени принимать заказы.</Until>}
        </section>
      )}

      {(always || s.next !== null || s.end !== null) && (
        <section className="sh-card">
          <h2>Как работает киоск</h2>
          <ol className="sh-how">
            {!always && <Part name="Утром" icon={RISE}>Открывается сам, по графику. Включать его не нужно.</Part>}
            <Part name={always ? 'Гость заказал' : 'Днём'} icon={CUP}>Гость покажет заказ. Удерживайте кнопку {HELD}, и он принят.</Part>
            <Part name={always ? 'Вы уходите' : 'Вечером'} icon={MOON}>{always ? 'Сам киоск не закрывается. Нажмите «Закрыть сейчас».' : 'Закрывается сам. Гость видит «Мы закрыты» и не может заказать.'}</Part>
            {always && <Part name="Вы вернулись" icon={RISE}>Сам киоск не откроется. Нажмите «Открыть снова».</Part>}
          </ol>
        </section>
      )}
    </div>
  )
}

/** Where there is no day to draw: closed, round the clock, or opened before the opening. */
function headline(s: Shift, now: number) {
  if (s.open) return s.end === null ? 'Открыт круглосуточно' : `Открыт до ${endHm(s.end)}${s.end - now > 48 * HALF ? ` ${dayWord(now, s.end - 1, 'ru')}` : ''}`
  if (s.next !== null) return `Откроется сам ${when(now, s.next)}`
  return s.byHand ? 'Закрыт, пока вы не откроете' : 'По графику все дни выходные'
}

/** One or two sentences under it: what happens next by itself, or what the guest sees meanwhile. */
function note(s: Shift, now: number, guestSees: string) {
  if (!s.open) return s.byHand ? `Закрыли кнопкой. Гость видит: «${guestSees}».` : `Гость видит на экране: «${guestSees}».`
  if (s.end === null) return 'Сам он не закрывается.'
  const next = s.next === null ? '' : ` ${cap(when(now, s.next))} киоск откроется сам.`
  if (!s.longer) return `Нажимать ничего не нужно.${next}`
  return `${s.usual === null ? 'Обычно уже закрыто, сегодня позже.' : `Обычно закрывается в ${endHm(s.usual)}.`}${next}`
}

/** The working day as a line: the opening, how much of it has passed, the closing, and what was added to it. */
function Line({ day: [from, to], end, now, longer }: { day: [number, number]; end: number; now: number; longer: boolean }) {
  const part = (t: number) => Math.min(1, Math.max(0, (t - from) / (end - from)))
  return (
    <div className={`sh-line ${longer ? 'is-longer' : ''}`} style={{ '--now': part(now), '--usual': part(to) } as CSSProperties}>
      <p><b>{hm(from)}</b><span>открылся сам</span></p>
      <div className="sh-bar"><i /><span>сейчас {hm(now)}</span></div>
      <p><b>{endHm(end)}</b><span>закроется сам</span></p>
    </div>
  )
}

const Tile = ({ d }: { d: WeekDay }) => (
  <li className={d.today ? 'is-today' : ''}>
    <b>{DAYS[d.dow]}</b>
    {d.hours === 'all' ? <span>24 часа</span> : d.hours ? <><span>{hm(d.hours[0])}</span><span>{endHm(d.hours[1])}</span></> : <span>выход&shy;ной</span>}
  </li>
)

const Part = ({ name, icon, children }: { name: string; icon: string; children: ReactNode }) => (
  <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg><b>{name}</b><span>{children}</span></li>
)

const Act = ({ id, look = '', busy, onClick, children }: { id: string; look?: string; busy: string | null; onClick: () => void; children: ReactNode }) => (
  <button type="button" className={`sh-btn ${look}`} aria-busy={busy === id || undefined} disabled={!!busy} onClick={onClick}>{children}</button>
)

/** A button that asks first: the first tap asks, a second one means yes, unless it is the end of a double tap. */
function useSure() {
  const [sure, setSure] = useState(false)
  const since = useRef(0)
  const tap = () => {
    if (!sure) since.current = performance.now()
    else if (tooFresh(since.current, performance.now())) return false
    setSure(!sure)
    return sure
  }
  return { sure, tap, drop: () => setSure(false) }
}

/** The question takes the place of the text, and «Не закрывать» the room above the button: nothing moves. */
function CloseNow({ title, warn, busy, onClose }: { title: string; warn: string; busy: string | null; onClose: () => void }) {
  const { sure, tap, drop } = useSure()
  return (
    <section className="sh-card">
      <h2>{title}</h2>
      {sure ? <p className="sh-ask" role="alert">{warn}</p> : <p>Если уходите или не можете готовить. На экране будет «Мы закрыты». Начатый заказ гость закончит.</p>}
      {sure && <Act id="" busy={busy} onClick={drop}>Не закрывать</Act>}
      <Act id="close" look="is-red" busy={busy} onClick={() => { if (tap()) onClose() }}>{sure ? 'Да, закрыть' : 'Закрыть сейчас'}</Act>
    </section>
  )
}

type UntilProps = { label: string; look: string; later: Later; now: number; busy: string | null; set: Set; children: ReactNode }
/** A closing to choose, by half hours, and the button that says it. A whole night open is asked about once more. */
function Until({ label, look, later: { first, last, guess }, now, busy, set, children }: UntilProps) {
  const [picked, setPicked] = useState<number | null>(null)
  const { sure, tap, drop } = useSure()
  const at = Math.min(last, Math.max(first, picked ?? guess)), night = longerOvernight(now, almaty(at).min)
  const said = `${endHm(at)}${night ? ` ${dayWord(now, at - 1, 'ru')}` : ''}`
  const step = (d: number) => { setPicked(at + d * HALF); drop() }
  const go = async () => {
    if (night && !tap()) return
    if (await set('later', until(at), `Киоск закроется в ${said}`)) setPicked(null)
  }
  return (
    <>
      {sure ? <p className="sh-ask" role="alert">Киоск будет открыт всю ночь, до {said}. Всё верно?</p> : <p>{children}</p>}
      <div className="sh-step" role="group" aria-label="Во сколько закрыть">
        <button type="button" aria-label="На полчаса раньше" disabled={!!busy || at <= first} onClick={() => step(-1)}>−</button>
        <output aria-live="polite">{endHm(at)}</output>
        <button type="button" aria-label="На полчаса позже" disabled={!!busy || at >= last} onClick={() => step(1)}>+</button>
      </div>
      <Act id="later" look={look} busy={busy} onClick={() => void go()}>{sure ? 'Да, на всю ночь' : `${label} ${said}`}</Act>
    </>
  )
}

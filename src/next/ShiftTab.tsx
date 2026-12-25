// «Режим работы» of the barista's screen (Crew.tsx): the cards of the day (DayCards.tsx) and, under them, how the kiosk works by itself.
import type { ReactNode } from 'react'
import { serverNow } from '../data'
import type { HoursProps } from '../Staff'
import { DayCards } from './DayCards'
import { HOLD_MS } from './Hold'
import { roundClock, shiftOf } from './shift'

const RISE = 'M3 18h18M6 18a6 6 0 0 1 12 0M12 4v4M9.500 6.500L12 4l2.500 2.500M4.500 11l1.500 1M19.500 11l-1.500 1'
const CUP = 'M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10.500h1.500a2.700 2.700 0 0 1 0 5.500H16M8 3v3M12 3v3'
const MOON = 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z'
/** «3 секунды», «10 секунд»: how long the barista's button is held (Hold.tsx), with the word the number takes. */
const HELD = new Intl.NumberFormat('ru', { style: 'unit', unit: 'second', unitDisplay: 'long' }).format(HOLD_MS / 1000).replace(' ', '\u00a0')

export function ShiftTab({ status, busy, save }: HoursProps) {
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
  const { hours, override } = status
  const s = shiftOf(hours, override, serverNow()), always = roundClock(s)
  return (
    <div className="ord-list cr-list">
      <DayCards hours={hours} override={override} busy={busy} set={(what, o, done) => save(what, 'staff_set_override', { p_override: o }, done)} />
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

const Part = ({ name, icon, children }: { name: string; icon: string; children: ReactNode }) => (
  <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg><b>{name}</b><span>{children}</span></li>
)

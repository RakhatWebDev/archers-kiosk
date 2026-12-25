// The days «Заказы» and «Отчёт» are about: today, yesterday, a date; the report also asks for the last 7 or 30.
import type { Choice } from './period'

const DAYS = [['today', 'Сегодня'], ['yesterday', 'Вчера']] as const, LONG = [[7, '7 дней'], [30, '30 дней']] as const

export function Days({ pick, onPick, today, long }: { pick: Choice; onPick: (c: Choice) => void; today: string; long?: boolean }) {
  const date = typeof pick === 'object' ? pick.from : ''
  return (
    <div className="a-chips" role="group" aria-label={long ? 'За какое время' : 'За какой день'}>
      {[...DAYS, ...(long ? LONG : [])].map(([k, t]) => <button key={k} type="button" aria-pressed={pick === k} onClick={() => onPick(k)}>{t}</button>)}
      <label className={`a-day${date ? ' is-on' : ''}`}>
        <span>{date ? '' : 'Дата'}</span>
        <input type="date" aria-label="Дата" max={today} value={date} onChange={(e) => e.target.value && onPick({ from: e.target.value, to: e.target.value })} />
      </label>
    </div>
  )
}

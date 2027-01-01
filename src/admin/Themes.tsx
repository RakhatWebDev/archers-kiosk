// «Тема киоска» at the top of «Заставка»: which look the kiosk has now, and each holiday theme's switch and days. Saved at once,
// unlike the splash under it.
import { useId, useState } from 'react'
import type { Call } from '../adminMath'
import { MONTHS, THEMES, dayName, dayOf, daysIn, daysText, inDays, themeAt, type ThemeId, type ThemeRule } from '../themes'
import plainPic from './themes/plain.webp'
import nauryzPic from './themes/nauryz.webp'
import newyearPic from './themes/newyear.webp'
import { Switch, type RunFn } from './ui'

const PICS: Record<ThemeId, string> = { newyear: newyearPic, nauryz: nauryzPic }
const setTheme = (id: ThemeId, rule: ThemeRule): Call => ({ fn: 'set_theme', args: { p_theme: id, p_rule: rule } })

/** can: the DB has the setting. */
export function Themes({ themes, can, now, busy, run }: { themes: Record<ThemeId, ThemeRule>; can: boolean; now: number; busy: boolean; run: RunFn }) {
  const id = useId(), [editing, setEditing] = useState<ThemeId | null>(null)
  const on = themeAt(themes, now), today = dayOf(now)
  const save = (t: (typeof THEMES)[number], rule: ThemeRule, text: string) => run([setTheme(t.id, rule)], text, [setTheme(t.id, themes[t.id])])
  return (
    <section className="a-card a-themes" aria-labelledby={id}>
      <div className="a-card-head"><h2 id={id}>Тема киоска</h2></div>
      <p className="a-hint">Тема меняет весь киоск сразу: заставку, меню, напиток, заказ и «Заказ принят». В свои дни она включается и выключается сама, каждый год. На заставке новый вид появится за полминуты, а если гость заказывает, то после его заказа.</p>
      {!can && <p className="a-old-db" role="note">Включать темы и менять дни можно будет после обновления базы. Пока они идут по дням, которые указаны здесь.</p>}
      <ul>
        {THEMES.map((t) => {
          const r = themes[t.id], state = !r.on ? 'off' : on === t.id ? 'now' : 'later'
          return (
            <li key={t.id}>
              <img src={PICS[t.id]} alt="" className={r.on ? undefined : 'is-off'} />
              <div>
                <h3>{t.name}</h3>
                <p><span className={`a-st a-st-${state}`}>{state === 'off' ? 'Выключена' : state === 'now' ? 'Сейчас на киоске' : inDays(r, today) ? 'Включена' : `Начнётся ${dayName(r.from)}`}</span></p>
                <p className="a-sub">{t.about}</p>
                {editing === t.id
                  ? <Days rule={r} busy={busy} onCancel={() => setEditing(null)}
                      onSave={async (days) => { const next = { ...r, ...days }; if (await save(t, next, `Тема «${t.name}»: ${daysText(next)}`)) setEditing(null) }} />
                  : <p className="a-theme-days"><b>{daysText(r)}</b>{can && <button type="button" className="a-link" disabled={busy} onClick={() => setEditing(t.id)} aria-label={`Изменить дни темы «${t.name}»`}>Изменить дни</button>}</p>}
              </div>
              {can && <Switch on={r.on} disabled={busy} label={`Тема «${t.name}»`} onToggle={() => void save(t, { ...r, on: !r.on }, `Тема «${t.name}» ${r.on ? 'выключена' : 'включена'}`)} />}
            </li>
          )
        })}
        <li>
          <img src={plainPic} alt="" />
          <div>
            <h3>Обычная</h3>
            {!on && <p><span className="a-st a-st-now">Сейчас на киоске</span></p>}
            <p className="a-sub">Идёт во все остальные дни и когда тема выключена.</p>
          </div>
        </li>
      </ul>
    </section>
  )
}

function Days({ rule, busy, onSave, onCancel }: { rule: ThemeRule; busy: boolean; onSave: (d: Pick<ThemeRule, 'from' | 'to'>) => void; onCancel: () => void }) {
  const [from, setFrom] = useState(rule.from), [to, setTo] = useState(rule.to)
  return (
    <form className="a-theme-form" onSubmit={(e) => { e.preventDefault(); onSave({ from, to }) }}>
      <Day label="с" says="Первый день" value={from} onPick={setFrom} />
      <Day label="по" says="Последний день" value={to} onPick={setTo} />
      <div>
        <button type="submit" className="a-btn a-btn-primary a-btn-sm" disabled={busy || (from === rule.from && to === rule.to)}>Сохранить</button>
        <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  )
}

const two = (n: number) => String(n).padStart(2, '0')
function Day({ label, says, value, onPick }: { label: string; says: string; value: string; onPick: (d: string) => void }) {
  const m = +value.slice(0, 2), d = +value.slice(3)
  return (
    <div role="group" aria-label={says}>
      <span aria-hidden="true">{label}</span>
      <select aria-label={`${says}, число`} value={d} onChange={(e) => onPick(`${two(m)}-${two(+e.target.value)}`)}>
        {Array.from({ length: daysIn(m) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      <select aria-label={`${says}, месяц`} value={m} onChange={(e) => onPick(`${two(+e.target.value)}-${two(Math.min(d, daysIn(+e.target.value)))}`)}>
        {MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}
      </select>
    </div>
  )
}

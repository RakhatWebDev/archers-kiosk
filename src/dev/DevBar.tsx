// DEV only: the small control strip of the offline routes. The clock (Almaty day and time) for both, and for
// #/dev-kiosk a stop-list switch per drink. The state lives in ak.dev.v1 (see seedRows.ts), so a reload keeps it.
import { useState, type CSSProperties, type ReactNode } from 'react'
import { DAYS, almaty, almatyMoment, parseTime } from '../discount'
import { readDev, writeDev } from './seedRows'

export function DevBar({ onClock, low, drinks, onStop, children }: {
  onClock: () => void
  low?: boolean   // at the bottom: the admin's logo stands at the top left
  children?: ReactNode   // more dev controls (#/dev-admin: «Старая БД»)
  /** #/dev-kiosk only: the drinks and their stop-list state. */
  drinks?: { id: string; name: string; off: boolean }[]
  onStop?: (id: string, off: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const now = readDev().now
  const [start] = useState(() => almaty(now ? Date.parse(now) : Date.now()))
  const a = now ? almaty(Date.parse(now)) : start
  const [day, setDay] = useState(start.dow)
  const [time, setTime] = useState(start.hm)
  const [pid, setPid] = useState(drinks?.[0]?.id ?? '')
  const setClock = (iso?: string) => {
    const { now: _, ...rest } = readDev()
    writeDev(iso ? { ...rest, now: iso } : rest)
    onClock()
  }
  const apply = () => {
    const min = parseTime(time)
    if (min !== null) setClock(new Date(almatyMoment(Date.now(), day, min)).toISOString())
  }
  const picked = drinks?.find((d) => d.id === pid)
  const box: CSSProperties = {
    position: 'fixed', left: 8, ...(low ? { bottom: 76 } : { top: 8 }), zIndex: 1000, font: '13px/1.3 system-ui, sans-serif', color: '#fff',
    background: 'rgb(20 20 20 / .88)', borderRadius: 10, padding: open ? 10 : 0, maxWidth: 'calc(100vw - 16px)',
  }
  const btn: CSSProperties = { padding: '4px 8px', borderRadius: 6, background: '#444', color: '#fff', minHeight: 28 }
  const field: CSSProperties = { background: '#fff', color: '#000', borderRadius: 4, padding: '2px 4px', minHeight: 28 }
  return (
    <div style={box} data-dev-bar>
      <button type="button" style={{ ...btn, background: open ? '#444' : 'rgb(20 20 20 / .88)' }} onClick={() => setOpen(!open)}
        aria-expanded={open}>DEV {now ? `· ${DAYS[a.dow].toLowerCase()} ${a.hm}` : ''}</button>
      {open && (
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span>Время Алматы:</span>
            <select aria-label="dev день" value={day} onChange={(e) => setDay(+e.target.value)} style={field}>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
            <input aria-label="dev время" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={field} />
            <button type="button" style={btn} onClick={apply}>Поставить</button>
            <button type="button" style={btn} onClick={() => setClock()}>Реальное</button>
          </div>
          {children}
          {drinks && onStop && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span>Стоп-лист:</span>
              <select aria-label="dev напиток" value={pid} onChange={(e) => setPid(e.target.value)} style={field}>
                {drinks.map((d) => <option key={d.id} value={d.id}>{d.off ? '✕ ' : ''}{d.name}</option>)}
              </select>
              {picked && (
                <button type="button" style={btn} onClick={() => onStop(picked.id, !picked.off)}>
                  {picked.off ? 'Вернуть в наличие' : 'Сегодня нет'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

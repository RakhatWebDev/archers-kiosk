// «Журнал»: the last 30 admin_events in Russian, each with a safe «Вернуть» (revertPlan in adminMath).
import { useEffect, useRef, useState } from 'react'
import type { Menu } from '../data'
import type { MenuRows } from '../menuRows'
import { almaty } from '../discount'
import { currentOf, errText, eventText, revertPlan, type AdminEvent, type Call } from '../adminMath'
import { useModalKeys, type AskFn } from './ui'
import type { Db } from './ui'

export default function Journal({ db, menu, rows, paused, rev, busy, ask, run, onClose }: {
  db: Db; menu: Menu; rows: MenuRows
  paused: boolean   // the old «Пауза» setting (kiosk_paused) itself, for its own entries
  busy: boolean   // a call is out: «Вернуть» waits (a double tap must not write the journal twice)
  rev: number   // bumps after every change, so the list re-reads
  ask: AskFn
  run: (calls: Call[], text: string) => Promise<boolean>
  onClose: () => void
}) {
  const [got, setGot] = useState<{ list?: AdminEvent[]; error?: string }>()
  const box = useRef<HTMLElement>(null)
  useModalKeys(box, onClose)
  useEffect(() => {
    let live = true
    db.from('admin_events').select('id, at, kind, ref, before, after').order('id', { ascending: false }).limit(30)
      .then(({ data, error }) => live && setGot(error ? { error: errText(error) } : { list: data as AdminEvent[] }))
    return () => void (live = false)
  }, [db, rev])

  const going = useRef(false)   // the second tap of a double tap comes before the busy re-render
  async function back(e: AdminEvent) {
    if (going.current) return
    const plan = revertPlan(e, currentOf(e, menu, paused, rows))
    if (!plan) return
    going.current = true
    try {
      if (plan.needsConfirm && !(await ask({
        title: 'После этого меняли ещё раз',
        text: `Вернётся то, что было до записи «${eventText(e, menu, rows)}». Более поздняя правка пропадёт.`,
        yes: 'Вернуть',
      }))) return
      await run([plan], `Вернули: ${eventText(e, menu, rows)}`)
    } finally {
      going.current = false
    }
  }

  const at = (iso: string) => {
    const a = almaty(Date.parse(iso))
    return `${String(a.day).padStart(2, '0')}.${String(a.m).padStart(2, '0')} ${a.hm}`
  }
  return (
    <>
      <div className="a-scrim" onClick={onClose} />
      <aside ref={box} className="a-panel" role="dialog" aria-modal="true" aria-labelledby="a-log-title">
        <div className="a-p-head">
          <div>
            <p className="a-p-kicker">Последние изменения</p>
            <h2 id="a-log-title">Журнал</h2>
          </div>
          <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </div>
        <div className="a-p-body">
          {got?.error && <p role="alert" className="a-err">Не удалось загрузить журнал: {got.error}</p>}
          {!got && <p className="a-muted a-pad">Загружаем…</p>}
          {got?.list && (got.list.length ? (
            <ul className="a-log">
              {got.list.map((e) => {
                const can = !!revertPlan(e, currentOf(e, menu, paused, rows))
                return (
                  <li key={e.id}>
                    <time dateTime={e.at}>{at(e.at)}</time>
                    <span className="a-l-text">{eventText(e, menu, rows)}</span>
                    {can && <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={busy} onClick={() => back(e)}>Вернуть</button>}
                  </li>
                )
              })}
            </ul>
          ) : <p className="a-muted a-pad">Пока ничего не меняли. Здесь появятся цены, наличие, меню, режим работы и скидки: что, когда, было → стало.</p>)}
          <p className="a-hint">Время по Алматы. «Вернуть» спросит, если после записи значение меняли ещё раз.</p>
        </div>
      </aside>
    </>
  )
}

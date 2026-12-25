import { useId, useState } from 'react'
import { num, type Call } from '../adminMath'
import type { RunFn } from './ui'

/** «Архив», closed, with «Вернуть» on each row: at the end of the drinks, and under each add-on group. */
export function Archive({ kind, items, busy, run }: { kind: 'product' | 'modifier'; items: { id: string; name: string; sub?: string }[]; busy: boolean; run: RunFn }) {
  const [open, setOpen] = useState(false), id = useId()
  return (
    <section className="a-archive">
      <button type="button" className="a-fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Архив <span className="a-count">{num(items.length)}</span></button>
      {open && (
        <ul className="a-list" id={id}>
          {items.map((r) => {
            const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: kind, p_id: r.id, p_archived: a } })
            return (
              <li key={r.id}>
                <span className="a-name">{r.name}{r.sub && <span className="a-sub"> · {r.sub}</span>}</span>
                <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={busy} aria-label={`Вернуть: ${r.name}`}
                  onClick={() => void run([call(false)], `${r.name}: вернули из архива`, [call(true)])}>Вернуть</button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

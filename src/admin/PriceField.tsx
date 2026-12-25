import { useEffect, useId, useRef, useState } from 'react'
import { bigChange, num, parsePrice } from '../adminMath'
import { tenge } from '../data'
import type { AskFn } from './ui'

/** A price field, the size and the price in one: «250 мл 1 290 ₸»; Enter or leaving it saves; >50% asks first; ✓ for 2 s when saved. */
export function PriceField({ label, owner, value, after, ask, onSave }: {
  label: string; owner: string; value: number; ask: AskFn
  after?: { price: number; live: boolean }   // the discounted price under the field
  onSave: (n: number) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  const [saved, setSaved] = useState(0)
  const draftRef = useRef<string | null>(null)
  const set = (v: string | null) => { draftRef.current = v; setDraft(v) }
  useEffect(() => {
    if (!saved) return
    const id = setTimeout(() => setSaved(0), 2000)
    return () => clearTimeout(id)
  }, [saved])

  async function commit() {
    const d = draftRef.current
    if (d === null || busy) return
    const n = parsePrice(d)
    setBad(n === null)
    if (n === null) return
    if (n === value) return set(null)
    if (bigChange(value, n) && !(await ask({
      title: 'Цена меняется больше чем на 50%',
      text: `${owner}: было ${tenge(value)}, станет ${tenge(n)}. Сохранить?`,
      yes: 'Сохранить',
    }))) return set(null)
    setBusy(true)
    const ok = await onSave(n)
    setBusy(false)
    set(null)   // after the re-read, so the field never flashes the old price
    if (ok) setSaved((s) => s + 1)
  }
  const id = useId()
  return (
    <div className="a-pf">
      <label className={`a-pf-box${saved ? ' is-saved' : ''}`}>
        {label && <span className="a-pf-lbl">{label}</span>}
        <input inputMode="numeric" enterKeyHint="done" autoComplete="off" disabled={busy}
          aria-label={`${owner}, цена в тенге`} aria-invalid={bad || undefined} aria-describedby={after || bad ? `${id}-a` : undefined}
          value={draft ?? num(value)}
          onChange={(e) => { set(e.target.value); if (bad && parsePrice(e.target.value) !== null) setBad(false) }}
          onBlur={commit}
          onKeyDown={(e) => {
            // preventDefault: otherwise this same Enter «clicks» the focused button of the >50% confirm
            if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
            if (e.key === 'Escape') { set(null); setBad(false); e.currentTarget.blur() }
          }} />
        <span aria-hidden="true">{saved ? '✓' : '₸'}</span>
      </label>
      {bad ? <p className="a-pf-err" id={`${id}-a`} role="alert">Целое число от 0 до 100 000</p>
        : after && <p className={`a-pf-after${after.live ? ' live' : ''}`} id={`${id}-a`}><span className="sr-only">{after.live ? 'сейчас со скидкой' : 'со скидкой'} </span>→ {tenge(after.price)}</p>}
    </div>
  )
}

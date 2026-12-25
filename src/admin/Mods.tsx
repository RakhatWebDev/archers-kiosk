// The add-ons, after the drinks of «Меню» (Drinks.tsx). The groups are fixed (Молоко, Сироп, Дополнительно); their add-ons are added,
// edited, archived and brought back here.
import { useId, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { errText, modChecks, modInput, num, parsePrice, type Call } from '../adminMath'
import { tenge, type GroupId, type L, type Menu } from '../data'
import type { MenuRows } from '../menuRows'
import { Archive } from './Archive'
import type { Data } from './Drinks'
import { PriceField } from './PriceField'
import { Switch, focusAgain, type AskFn, type RunFn } from './ui'

type RawMod = MenuRows['modifiers'][number]
const bySort = (a: RawMod, b: RawMod) => a.sort - b.sort

export default function Mods({ data, shown, narrowed, busy, ask, run }: {
  data: Data
  shown: Menu['mods']   // what the search and the filter of the page leave
  narrowed: boolean
  busy: boolean; ask: AskFn; run: RunFn
}) {
  const menu = data.menu
  const [open, setOpen] = useState<Set<string>>(new Set())   // open editors: an add-on's id, or `new:<group>`
  const box = useRef<HTMLDivElement>(null)
  const edit = (k: string, on: boolean) => {
    flushSync(() => setOpen((s) => {
      const n = new Set(s)
      if (on) n.add(k)
      else n.delete(k)
      return n
    }))
    if (!on) focusAgain(box.current?.querySelector(`[data-edit="${k}"]`))
  }
  const rawOf = (id: string) => data.rows.modifiers.find((r) => r.id === id)

  const archive = async (x: Menu['mods'][number]) => {
    if (!(await ask({
      title: `Убрать «${x.name.ru}» в архив?`,
      text: 'Гости перестанут видеть эту добавку во всех напитках. Вернуть можно из «Архива» этой группы, с ценой.',
      yes: 'В архив',
    }))) return
    edit(x.id, false)
    const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: 'modifier', p_id: x.id, p_archived: a } })
    void run([call(true)], `${x.name.ru}: в архиве`, [call(false)])
  }
  const setMax = (g: GroupId, n: number) => {
    const was = menu.groups[g].max
    const call = (v: number): Call => ({ fn: 'set_group_max', args: { p_group: g, p_max: v } })
    void run([call(n)], `${menu.groups[g].name.ru}: можно выбрать ${n}`, [call(was)])
  }

  return (
    <div ref={box} className="a-mods">
      {(Object.keys(menu.groups) as GroupId[]).map((g) => {
        const group = menu.groups[g]
        const mods = shown.filter((x) => x.group === g)
        const archived = narrowed ? [] : data.rows.modifiers.filter((r) => r.group_id === g && r.archived).sort(bySort)
        const adding = open.has(`new:${g}`)
        if (narrowed && !mods.length) return null
        return (
          <section key={g} aria-labelledby={`a-grp-${g}`}>
            <div className="a-cat-head">
              <h2 id={`a-grp-${g}`}>Добавки · {group.name.ru}</h2>
              <span className="a-cat-tools">
                <label className="a-max">
                  <span>Гость выбирает до</span>
                  <select value={group.max} disabled={busy} onChange={(e) => setMax(g, +e.target.value)}
                    aria-label={`${group.name.ru}: сколько добавок гость может выбрать`}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={adding} data-edit={`new:${g}`} aria-label={`Добавить: ${group.name.ru}`} onClick={() => edit(`new:${g}`, true)}>+ Добавка</button>
              </span>
            </div>
            {mods.length || adding ? (
              <ul className="cr-goods">
                {mods.map((x) => {
                  const raw = rawOf(x.id)
                  return open.has(x.id) && raw
                    ? <ModForm key={x.id} raw={raw} group={g} run={run} ask={ask} onArchive={() => void archive(x)} onClose={() => edit(x.id, false)} />
                    : (
                      <li key={x.id} className={`a-mrow cr-good is-mod${x.off ? ' is-off' : ''}`}>
                        <button type="button" className="a-row-open" data-edit={x.id} onClick={() => edit(x.id, true)} disabled={!raw} aria-label={`Изменить: ${x.name.ru}`}>
                          <span className="cr-who"><b className="a-name">{x.name.ru}</b>{x.off && <span>Сегодня нет</span>}</span>
                        </button>
                        <PriceField label="" owner={x.name.ru} value={x.price} ask={ask}
                          onSave={(n) => run([{ fn: 'set_price', args: { p_kind: 'modifier', p_id: x.id, p_price: n } }],
                            `${x.name.ru}: ${tenge(x.price)} → ${tenge(n)}`,
                            [{ fn: 'set_price', args: { p_kind: 'modifier', p_id: x.id, p_price: x.price } }])} />
                        <Switch on={!x.off} disabled={busy} label={`${x.name.ru}: ${x.off ? 'сегодня нет' : 'в наличии'}`}
                          onToggle={() => void run([{ fn: 'set_available', args: { p_kind: 'modifier', p_id: x.id, p_available: !!x.off } }],
                            x.off ? `${x.name.ru}: снова в наличии` : `${x.name.ru}: сегодня нет`,
                            [{ fn: 'set_available', args: { p_kind: 'modifier', p_id: x.id, p_available: !x.off } }])} />
                      </li>
                    )
                })}
                {adding && <ModForm group={g} groupName={group.name.ru} run={run} ask={ask} onClose={() => edit(`new:${g}`, false)} />}
              </ul>
            ) : <p className="a-cat-empty">Здесь пока нет добавок.</p>}
            {archived.length > 0 && <Archive kind="modifier" busy={busy} run={run} items={archived.map((r) => ({ id: r.id, name: r.name.ru }))} />}
          </section>
        )
      })}
      {!narrowed && <p className="cr-hint">Новая добавка сразу появится у всех напитков, где отмечена её группа.</p>}
    </div>
  )
}

// save_modifier's `invalid_input: <field>` → the form field it belongs to; anything else goes under the form
const MOD_SERVER: Record<string, [string, string]> = {
  name: ['name', 'Русское название обязательно, до 30 знаков'],
  price: ['price', 'Цена — целое число от 1 до 100 000'],
}
const MOD_LANGS = [['ru', 'По-русски'], ['kk', 'Қазақша'], ['en', 'English']] as const

/** An add-on's row editor, in place of its row (or at the end of the group for a new one): names, price. */
function ModForm({ raw, group, groupName, run, ask, onArchive, onClose }: {
  raw?: RawMod   // undefined: a new add-on in `group`
  group: GroupId; groupName?: string; run: RunFn; ask: AskFn; onArchive?: () => void; onClose: () => void
}) {
  const [name, setName] = useState<L>(() => (raw ? modInput(raw).name : { ru: '', kk: '', en: '' }))
  const [price, setPrice] = useState(() => (raw ? num(raw.price) : ''))
  const [tried, setTried] = useState(false)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLFormElement>(null)
  const id = useId()
  const [start] = useState(() => JSON.stringify([name, price]))
  const dirty = JSON.stringify([name, price]) !== start

  const check: Record<string, string | undefined> = modChecks({ name, price })
  const shown = (k: string) => (tried ? check[k] : '') || errs[k] || ''
  const inv = (k: string) => (shown(k) ? true : undefined)

  async function cancel() {
    if (busy) return
    if (dirty && !(await ask({ title: 'Закрыть без сохранения?', text: 'Изменения в добавке пропадут.', yes: 'Закрыть', no: 'Остаться' }))) return
    onClose()
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setTried(true)
    setErrs({})
    if (Object.values(check).some(Boolean)) {
      requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setBusy(true)
    const input = {
      ...(raw ? { id: raw.id } : {}),
      group_id: raw?.group_id ?? group,
      name: { ru: name.ru.trim(), kk: name.kk.trim(), en: name.en.trim() },
      price: parsePrice(price)!,
    }
    const ok = await run([{ fn: 'save_modifier', args: { m: input } }],
      raw ? `${input.name.ru}: сохранено` : `Новая добавка: ${input.name.ru}`,
      raw ? [{ fn: 'save_modifier', args: { m: modInput(raw) } }] : undefined,
      (er) => {
        const f = /^invalid_input: (\w+)$/.exec(er.message ?? '')?.[1]
        const [field, text] = (er.code === '22023' && f && MOD_SERVER[f]) || ['form', `Не сохранилось: ${errText(er)}`]
        setErrs({ [field]: text })
        return true
      })
    setBusy(false)
    if (ok) onClose()
  }

  const err = (k: string) => <p className="a-err" id={`${id}-${k}`} role="alert">{shown(k)}</p>
  return (
    <li className="a-mform">
      <form ref={box} onSubmit={save} noValidate aria-label={raw ? `Изменить добавку: ${raw.name.ru}` : `Новая добавка: ${groupName}`}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); void cancel() } }}>
        <div className="a-langs a-mform-names">
          {MOD_LANGS.map(([k, t]) => (
            <label key={k} className="a-field">
              <span>{t}{k === 'ru' ? ' *' : ''}</span>
              <input aria-label={`Название добавки, ${t}`} value={name[k]} maxLength={30} autoComplete="off" autoFocus={k === 'ru'}
                placeholder={k === 'ru' ? '' : name.ru || 'Как по-русски'}
                aria-invalid={k === 'ru' ? inv('name') : undefined} aria-describedby={`${id}-name`}
                onChange={(e) => setName((l) => ({ ...l, [k]: e.target.value }))} />
            </label>
          ))}
          {err('name')}
        </div>
        <div className="a-mform-price">
          <label className="a-field">
            <span>Цена</span>
            <span className="a-unit">
              <input inputMode="numeric" autoComplete="off" value={price} aria-label="Цена добавки в тенге"
                aria-invalid={inv('price')} aria-describedby={`${id}-price`} onChange={(e) => setPrice(e.target.value)} />
              <span aria-hidden="true">₸</span>
            </span>
          </label>
          {err('price')}
        </div>
        <div className="a-mform-acts">
          {onArchive && <button type="button" className="a-btn a-btn-ghost a-btn-sm a-quiet" disabled={busy} onClick={onArchive}>Убрать в архив</button>}
          <p className="a-err" role="alert">{errs.form ?? ''}</p>
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={busy} onClick={() => void cancel()}>Отмена</button>
          <button type="submit" className="a-btn a-btn-primary a-btn-sm" disabled={busy}>{busy ? 'Сохраняем…' : raw ? 'Сохранить' : 'Добавить'}</button>
        </div>
      </form>
    </li>
  )
}

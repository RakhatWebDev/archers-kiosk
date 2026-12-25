// «Напитки»: the menu in short rows. A tap on a drink opens it, the switch takes it off the kiosk for today, and where there is room
// the prices and the discount stand in the row. «Выбрать» marks several for one action, «Порядок» puts them in order by hand.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { num, type Call } from '../adminMath'
import { tenge, type CatId, type Product } from '../data'
import { describeRule, discounted, isActive, type Rule } from '../discount'
import type { MenuRows, rowsToMenu } from '../menuRows'
import { Face } from '../next/Podium'
import { moved } from '../splash'
import { StatusChip } from './DiscountPanel'
import type { RawProduct } from './DrinkPanel'
import { PriceField } from './PriceField'
import { Sortable } from './Sortable'
import { Icon, Switch, nDrinks, type AskFn, type RunFn } from './ui'

// rows: the editor needs what the menu leaves out (archived drinks, empty kk/en, the barista's name as stored)
export type Data = ReturnType<typeof rowsToMenu> & { rows: MenuRows }
export type Panel = { ids: string[]; kicker?: string }
export type Edit = { raw?: RawProduct; cat: CatId }   // raw undefined: a new drink in cat
type Filter = 'all' | 'now' | 'disc' | 'off'

const ruleText = (r: Rule) => `${describeRule(r)}${r.on ? '' : ' (выключена)'}`
const sizeName = (p: Product, i: number) => (p.sizes[i].ml ? `${p.name.ru} ${p.sizes[i].ml} мл` : p.name.ru)

export default function Drinks({ data, now, busy, ask, run, onPanel, onEdit, onGuest }: {
  data: Data; now: number; busy: boolean; ask: AskFn; run: RunFn; onPanel: (p: Panel) => void; onEdit: (e: Edit) => void; onGuest: () => void
}) {
  const m = data.menu, can = data.canDiscount
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [mode, setMode] = useState<'view' | 'pick' | 'order'>('view')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [more, setMore] = useState(false) // a phone keeps the rare actions behind «⋯»
  const [order, setOrder] = useState<Partial<Record<CatId, string[]>>>({}) // the drinks just put in their new places, till the server has them
  const moves = useRef({ left: 0, last: Promise.resolve(true) })
  const live = (p: Product) => !p.off && isActive(p.disc, now)   // a stop-listed drink shows the guest no discount

  const test: Record<Filter, (p: Product) => boolean> = { all: () => true, now: live, disc: (p) => !!p.disc, off: (p) => !!p.off }
  const f = can ? filter : filter === 'off' ? 'off' : 'all', needle = q.trim().toLowerCase(), narrowed = f !== 'all' || !!needle
  const shown = m.products.filter((p) => test[f](p) && (!needle || p.name.ru.toLowerCase().includes(needle) || p.desc.ru.toLowerCase().includes(needle)))
  const cats = m.cats.filter((c) => !narrowed || shown.some((p) => p.cat === c.id)), [at, jump] = useWhere(cats.map((c) => c.id))
  const picked = m.products.filter((p) => sel.has(p.id))
  const filters: [Filter, string][] = [['all', 'Все'], ['off', 'Сегодня нет'], ...(can ? [['disc', 'Со скидкой'], ['now', 'Скидка идёт сейчас']] as [Filter, string][] : [])]

  const pick = (ids: string[], on: boolean) => setSel((s) => {
    const n = new Set(s)
    ids.forEach((id) => (on ? n.add(id) : n.delete(id)))
    return n
  })
  const turn = (to: typeof mode) => { setMode(mode === to ? 'view' : to); setSel(new Set()); setMore(false); if (to === 'order') { setFilter('all'); setQ('') } }
  const available = (p: Product, a: boolean): Call => ({ fn: 'set_available', args: { p_kind: 'product', p_id: p.id, p_available: a } })
  const avail = (p: Product) => void run([available(p, !!p.off)], p.off ? `${p.name.ru}: снова в наличии` : `${p.name.ru}: сегодня нет`, [available(p, !p.off)])
  const availMany = (makeOff: boolean) => {
    const ch = picked.filter((p) => !!p.off !== makeOff)
    if (ch.length) void run(ch.map((p) => available(p, !makeOff)), makeOff ? `Сегодня нет: ${nDrinks(ch.length)}` : `Снова в наличии: ${nDrinks(ch.length)}`, ch.map((p) => available(p, makeOff)))
  }
  const toggleDisc = (p: Product) => {
    const r = p.disc!, next = { ...r, on: !r.on }
    const call = (rule: Rule): Call => ({ fn: 'set_discount', args: { p_product_ids: [p.id], p_rule: rule } })
    void run([call(next)], `${p.name.ru}: скидка ${next.on ? 'включена' : 'выключена'} (${describeRule(next)})`, [call(r)])
  }
  /** The server moves a drink one place at a time, from where it stands there. So the owner's next move is seen at once, but goes
   *  after the one before it; when that is refused, those made on top of it go with it. */
  function move(cat: CatId, items: Product[], from: number, to: number) {
    const p = items[from], dir = to > from ? 1 : -1, n = Math.abs(to - from), m = moves.current
    const calls = (d: number): Call[] => Array.from({ length: n }, () => ({ fn: 'move_product', args: { p_id: p.id, p_dir: d } }))
    setOrder((o) => ({ ...o, [cat]: moved(items, from, to).map((x) => x.id) }))
    m.left++
    m.last = m.last.then(async (ok) => {
      const saved = ok && await run(calls(dir), `${p.name.ru}: ${to + 1}-е место`, calls(-dir)), all = !--m.left
      if (all) setOrder({})
      return saved || all
    })
  }
  const inOrder = (cat: CatId, items: Product[]) => order[cat]?.flatMap((id) => items.filter((p) => p.id === id)) ?? items
  const archived = data.rows.products.filter((r) => r.archived)

  return (
    <main className={`a-drinks is-${mode}`}>
      {!can && <p className="a-old-db" role="note">Скидки появятся после обновления базы.</p>}
      <div className="a-find" role="search">
        <label className="a-search">
          <span className="sr-only">Найти напиток</span><Icon name="search" />
          <input type="search" placeholder="Найти напиток" autoComplete="off" enterKeyHint="search" value={q} disabled={mode === 'order'} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="button" className="a-round a-find-more" aria-expanded={more} aria-label="Ещё действия" onClick={() => setMore(!more)}><Icon name="more" /></button>
        <div className={`a-find-acts${more || mode !== 'view' ? ' is-on' : ''}`}>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" aria-pressed={mode === 'pick'} onClick={() => turn('pick')}>{mode === 'pick' ? 'Готово' : 'Выбрать'}</button>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" aria-pressed={mode === 'order'} onClick={() => turn('order')}>{mode === 'order' ? 'Готово' : 'Порядок'}</button>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => { setMore(false); onGuest() }}>Как видит гость</button>
        </div>
      </div>
      {mode !== 'order' ? (
        <div className="a-chips a-filters" role="group" aria-label="Показать">
          {filters.map(([k, t]) => <button key={k} type="button" aria-pressed={f === k} onClick={() => setFilter(k)}>{t} <span className="a-n">{m.products.filter(test[k]).length}</span></button>)}
        </div>
      ) : <p className="a-hint">Потяните за ≡: в таком порядке напитки стоят в меню киоска. Каждая перестановка сохраняется сразу.</p>}
      {cats.length > 1 && (
        <nav className="a-chips a-jump" aria-label="Категории">
          {cats.map((c) => <button key={c.id} type="button" aria-current={at === c.id || undefined} onClick={() => jump(c.id)}>{c.name.ru}</button>)}
        </nav>
      )}

      {!shown.length && narrowed ? (
        <div className="a-empty">
          <p>{f === 'disc' ? 'Скидок пока нет.' : f === 'now' ? 'Сейчас скидка не идёт ни на один напиток.' : f === 'off' && !needle ? 'Сегодня всё в наличии.' : 'Ничего не нашлось.'}</p>
          <button type="button" className="a-btn a-btn-outline" onClick={() => { setFilter('all'); setQ('') }}>Показать все напитки</button>
        </div>
      ) : cats.map((c) => {
        const items = shown.filter((p) => p.cat === c.id), nSel = items.filter((p) => sel.has(p.id)).length
        return (
          <section key={c.id} id={`a-cat-${c.id}`} className="a-cat" aria-labelledby={`a-cat-${c.id}-t`}>
            <div className="a-cat-head">
              {mode === 'pick' && (
                <label className="a-check">
                  <input type="checkbox" checked={!!items.length && nSel === items.length} disabled={!items.length} aria-label={`Выбрать все: ${c.name.ru}`}
                    ref={(el) => { if (el) el.indeterminate = nSel > 0 && nSel < items.length }}
                    onChange={(e) => pick(items.map((p) => p.id), e.target.checked)} />
                </label>
              )}
              <h2 id={`a-cat-${c.id}-t`}>{c.name.ru}</h2>
              <span className="a-count">{items.length}</span>
              {mode === 'view' && (
                <span className="a-cat-tools">
                  {can && items.length > 0 && (
                    <button type="button" className="a-btn a-btn-ghost a-btn-sm a-wide-only"
                      onClick={() => onPanel({ ids: items.map((p) => p.id), kicker: `${c.name.ru}${narrowed ? ' · только показанные' : ''}` })}>Скидка на категорию</button>
                  )}
                  <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => onEdit({ cat: c.id })} aria-label={`Добавить напиток: ${c.name.ru}`}>+ Напиток</button>
                </span>
              )}
            </div>
            {!items.length ? <p className="a-cat-empty">Здесь пока нет напитков.</p> : mode === 'order' ? (
              <div className="a-card a-card-list">
                <Sortable items={inOrder(c.id, items)} keyOf={(p) => p.id} nameOf={(p) => p.name.ru} onMove={(from, to) => move(c.id, inOrder(c.id, items), from, to)}>
                  {(p) => <><Face p={p} /><p className="a-name">{p.name.ru}</p></>}
                </Sortable>
              </div>
            ) : (
              <ul className="a-card a-card-list">
                {items.map((p) => (
                  <DrinkRow key={p.id} p={p} can={can} now={now} busy={busy} ask={ask} run={run} selected={mode === 'pick' ? sel.has(p.id) : undefined}
                    onSel={(on) => pick([p.id], on)} onAvail={() => avail(p)} onDisc={() => onPanel({ ids: [p.id] })} onDiscToggle={() => toggleDisc(p)}
                    onEdit={() => onEdit({ raw: data.rows.products.find((r) => r.id === p.id), cat: p.cat })} />
                ))}
              </ul>
            )}
          </section>
        )
      })}

      {archived.length > 0 && mode === 'view' && !narrowed && (
        <Archive kind="product" busy={busy} run={run} items={archived.map((r) => {
          const cat = m.cats.find((c) => c.id === r.category_id)?.name.ru ?? r.category_id
          return { id: r.id, name: r.name.ru, sub: cat }
        })} />
      )}

      {sel.size > 0 && (
        <div className="a-dock" role="region" aria-label="Действия с выбранными">
          <span aria-live="polite">Выбрано: {nDrinks(sel.size)}</span>
          {can && <button type="button" className="a-btn a-btn-primary a-btn-sm" onClick={() => onPanel({ ids: picked.map((p) => p.id) })}>Скидка</button>}
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => availMany(true)}>Сегодня нет</button>
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => availMany(false)}>В наличии</button>
        </div>
      )}
    </main>
  )
}

/** Which category is under the sticky row now, and the way to another. */
function useWhere(ids: string[]): [string, (id: string) => void] {
  const [at, setAt] = useState(ids[0] ?? ''), all = ids.join()
  useEffect(() => {
    const seen = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setAt(e.target.id.slice(6))), { rootMargin: '-150px 0px -75% 0px' })
    for (const id of all.split(',')) { const el = document.getElementById(`a-cat-${id}`); if (el) seen.observe(el) }
    return () => seen.disconnect()
  }, [all])
  useEffect(() => {
    const chip = document.querySelector<HTMLElement>('.a-jump [aria-current]'), row = chip?.parentElement
    if (chip && row) row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' })
  }, [at])
  return [ids.includes(at) ? at : ids[0] ?? '', (id) => document.getElementById(`a-cat-${id}`)?.scrollIntoView({ behavior: 'smooth' })]
}

function DrinkRow({ p, can, now, busy, selected, ask, run, onSel, onAvail, onDisc, onDiscToggle, onEdit }: {
  p: Product; can: boolean; now: number; busy: boolean; ask: AskFn; run: RunFn
  selected?: boolean   // undefined: nothing is being picked
  onSel: (on: boolean) => void; onAvail: () => void; onDisc: () => void; onDiscToggle: () => void; onEdit: () => void
}) {
  const r = can ? p.disc : undefined, on = !!r?.on, liveNow = !!r && isActive(r, now), picking = selected !== undefined
  const what: ReactNode = (
    <>
      <Face p={p} />
      <span className="a-row-what">
        <span className="a-name">{p.name.ru}{!picking && <Icon name="edit" />}</span>
        <span className="a-sub a-wide-only">{p.off ? <b>Гости видят «Сегодня нет»</b> : p.desc.ru}</span>
        <span className="a-sub a-slim-only">{p.off && <b>Сегодня нет · </b>}{p.sizes.map((s) => `${s.ml ? `${s.ml}\u00a0мл\u00a0` : ''}${tenge(s.price)}`).join(' · ')}</span>
      </span>
    </>
  )
  return (
    <li className={`a-row${p.off ? ' is-off' : ''}${selected ? ' is-sel' : ''}`}>
      {picking
        ? <label className="a-row-open"><span className="a-check"><input type="checkbox" checked={selected} onChange={(e) => onSel(e.target.checked)} aria-label={`Выбрать: ${p.name.ru}`} /></span>{what}</label>
        : <button type="button" className="a-row-open" onClick={onEdit} aria-label={`Изменить: ${p.name.ru}`}>{what}</button>}
      {!picking && (
        <div className="a-row-prices a-wide-only">
          {p.sizes.map((s, i) => (
            <PriceField key={i} label={s.ml ? `${s.ml} мл` : ''} owner={sizeName(p, i)} value={s.price} ask={ask}
              after={on ? { price: discounted(s.price, r!.pct), live: liveNow } : undefined}
              onSave={(n) => run([{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: n } }], `${sizeName(p, i)}: ${tenge(s.price)} → ${tenge(n)}`,
                [{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: s.price } }])} />
          ))}
        </div>
      )}
      {can && !picking && (
        <div className={`a-row-disc${r ? '' : ' a-wide-only'}`}>
          {r ? (
            <>
              <Switch small on={on} disabled={busy} onToggle={onDiscToggle} label={`Скидка на ${p.name.ru} ${on ? 'включена' : 'выключена'}`} />
              <button type="button" className="a-disc-btn" onClick={onDisc} aria-label={`Изменить скидку: ${p.name.ru}, ${ruleText(r)}`}>
                <StatusChip rule={r} now={now} /><span className="a-disc-desc">{ruleText(r)}</span>
              </button>
            </>
          ) : <button type="button" className="a-btn a-btn-ghost a-btn-sm a-quiet" onClick={onDisc} aria-label={`Добавить скидку: ${p.name.ru}`}>+ Скидка</button>}
        </div>
      )}
      {!picking && <Switch on={!p.off} disabled={busy} onToggle={onAvail} label={`${p.name.ru}: ${p.off ? 'сегодня нет' : 'в наличии'}`} text={p.off ? 'Сегодня нет' : 'В наличии'} />}
    </li>
  )
}

/** «Архив», closed, with «Вернуть» on each row: at the end of the drinks, and under each add-on group. */
export function Archive({ kind, items, busy, run }: { kind: 'product' | 'modifier'; items: { id: string; name: string; sub?: string }[]; busy: boolean; run: RunFn }) {
  const [open, setOpen] = useState(false), id = useId()
  return (
    <section className="a-archive">
      <button type="button" className="a-fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Архив <span className="a-count">{num(items.length)}</span></button>
      {open && (
        <ul className="a-card a-card-list" id={id}>
          {items.map((r) => {
            const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: kind, p_id: r.id, p_archived: a } })
            return (
              <li key={r.id} className="a-mrow">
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

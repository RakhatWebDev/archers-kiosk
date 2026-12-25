// «Меню»: the barista's «Позиции» (next/Crew.tsx) with what only the owner may do. A tap on a drink opens it, the switch says that it has
// run out, and where there is room the prices and the discount stand on the card. After the drinks come the add-ons (Mods.tsx).
// «Выбрать» marks several drinks for one action, «Порядок» puts them in order by hand.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Call } from '../adminMath'
import { pctAt, tenge, type CatId, type Product } from '../data'
import { describeRule, discounted, pctOf, type Rule } from '../discount'
import type { MenuRows, rowsToMenu } from '../menuRows'
import { Thumb } from '../next/OrderRow'
import { moved } from '../splash'
import { Archive } from './Archive'
import { StatusChip } from './DiscountPanel'
import type { RawProduct } from './DrinkPanel'
import Mods from './Mods'
import { PriceField } from './PriceField'
import { ShopDiscount } from './ShopDiscount'
import { Sortable } from './Sortable'
import { Icon, Switch, nDrinks, type AskFn, type RunFn } from './ui'

// rows: the editor needs what the menu leaves out (archived drinks, empty kk/en, the barista's name as stored)
export type Data = ReturnType<typeof rowsToMenu> & { rows: MenuRows }
export type Panel = { ids: string[]; kicker?: string } | 'shop'   // shop: «Скидка на все напитки»
export type Edit = { raw?: RawProduct; cat: CatId }   // raw undefined: a new drink in cat
type Filter = 'all' | 'now' | 'disc' | 'off'

const ruleText = (r: Rule) => `${describeRule(r)}${r.on ? '' : ' (выключена)'}`
const sizeName = (p: Product, i: number) => (p.sizes[i].ml ? `${p.name.ru} ${p.sizes[i].ml} мл` : p.name.ru)
const ADDONS = 'addons' // their place in the page, beside those of the categories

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
  const live = (p: Product) => pctAt(p, now) > 0   // its own or the shop's; a stop-listed drink shows the guest none

  const test: Record<Filter, (p: Product) => boolean> = { all: () => true, now: live, disc: (p) => !!p.disc, off: (p) => !!p.off }
  const f = can ? filter : filter === 'off' ? 'off' : 'all', needle = q.trim().toLowerCase(), narrowed = f !== 'all' || !!needle
  const has = (...texts: string[]) => !needle || texts.some((t) => t.toLowerCase().includes(needle))
  const shown = m.products.filter((p) => test[f](p) && has(p.name.ru, p.desc.ru))
  const mods = mode !== 'view' || f === 'disc' || f === 'now' ? [] : m.mods.filter((x) => (f === 'all' || x.off) && has(x.name.ru))   // an add-on has no discounts
  const cats = m.cats.filter((c) => !narrowed || shown.some((p) => p.cat === c.id)), addons = mods.length > 0 || (mode === 'view' && !narrowed)
  const [at, jump] = useWhere([...cats.map((c) => c.id), ...(addons ? [ADDONS] : [])])
  const places = [...cats.map((c) => ({ id: c.id as string, name: c.name.ru })), ...(addons ? [{ id: ADDONS, name: 'Добавки' }] : [])]
  const picked = m.products.filter((p) => sel.has(p.id))
  const count = (k: Filter) => m.products.filter(test[k]).length + (k === 'off' ? m.mods.filter((x) => x.off).length : 0)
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
    <main className={`a-menu cr-list is-${mode}`}>
      {!can && <p className="a-old-db" role="note">Скидки появятся после обновления базы.</p>}
      <p className="cr-hint">{mode === 'order' ? 'Потяните за ≡: в таком порядке напитки стоят в меню киоска. Каждая перестановка сохраняется сразу.'
        : mode === 'pick' ? 'Отметьте напитки, внизу появится, что с ними сделать: скидка, «Сегодня нет» или снова в наличии.'
          : 'Нажмите на напиток, чтобы изменить название, цену или фото. Если что-то закончилось, выключите: гости не смогут это заказать.'}</p>
      {can && mode === 'view' && <ShopDiscount rule={data.shop} can={data.canShop} now={now} busy={busy} run={run} onOpen={() => onPanel('shop')} />}
      <div className="a-find" role="search">
        <label className="a-search">
          <span className="sr-only">Найти напиток или добавку</span><Icon name="search" />
          <input type="search" placeholder="Найти" autoComplete="off" enterKeyHint="search" value={q} disabled={mode === 'order'} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="button" className="a-round a-find-more" aria-expanded={more} aria-label="Ещё действия" onClick={() => setMore(!more)}><Icon name="more" /></button>
        <div className={`a-find-acts${more || mode !== 'view' ? ' is-on' : ''}`}>
          <button type="button" className="a-btn a-btn-outline" aria-pressed={mode === 'pick'} onClick={() => turn('pick')}>{mode === 'pick' ? 'Готово' : 'Выбрать'}</button>
          <button type="button" className="a-btn a-btn-outline" aria-pressed={mode === 'order'} onClick={() => turn('order')}>{mode === 'order' ? 'Готово' : 'Порядок'}</button>
          <button type="button" className="a-btn a-btn-outline" onClick={() => { setMore(false); onGuest() }}>Как видит гость</button>
        </div>
      </div>
      {mode !== 'order' && (
        <div className="a-chips a-filters" role="group" aria-label="Показать">
          {filters.map(([k, t]) => <button key={k} type="button" aria-pressed={f === k} onClick={() => setFilter(k)}>{t}{k !== 'all' && <> <span className="a-n">{count(k)}</span></>}</button>)}
        </div>
      )}
      {places.length > 1 && (
        <nav className="a-chips a-jump" aria-label="Категории">
          {places.map((c) => <button key={c.id} type="button" aria-current={at === c.id || undefined} onClick={() => jump(c.id)}>{c.name}</button>)}
        </nav>
      )}

      {!shown.length && !mods.length && narrowed ? (
        <div className="a-empty">
          <p>{f === 'disc' ? 'Скидок пока нет.' : f === 'now' ? 'Сейчас скидка не идёт ни на один напиток.' : f === 'off' && !needle ? 'Сегодня всё в наличии.' : 'Ничего не нашлось.'}</p>
          <button type="button" className="a-btn a-btn-outline" onClick={() => { setFilter('all'); setQ('') }}>Показать всё меню</button>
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
              {mode === 'view' && (
                <span className="a-cat-tools">
                  {can && items.length > 0 && (
                    <button type="button" className="a-btn a-btn-outline a-btn-sm a-wide-only"
                      onClick={() => onPanel({ ids: items.map((p) => p.id), kicker: `${c.name.ru}${narrowed ? ' · только показанные' : ''}` })}>Скидка на категорию</button>
                  )}
                  <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => onEdit({ cat: c.id })} aria-label={`Добавить напиток: ${c.name.ru}`}>+ Напиток</button>
                </span>
              )}
            </div>
            {!items.length ? <p className="a-cat-empty">Здесь пока нет напитков.</p> : mode === 'order' ? (
              <div className="a-list">
                <Sortable items={inOrder(c.id, items)} keyOf={(p) => p.id} nameOf={(p) => p.name.ru} onMove={(from, to) => move(c.id, inOrder(c.id, items), from, to)}>
                  {(p) => <><Thumb p={p} /><p className="a-name">{p.name.ru}</p></>}
                </Sortable>
              </div>
            ) : (
              <ul className="cr-goods">
                {items.map((p) => (
                  <DrinkCard key={p.id} p={p} can={can} now={now} busy={busy} ask={ask} run={run} selected={mode === 'pick' ? sel.has(p.id) : undefined}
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
      {addons && <div id={`a-cat-${ADDONS}`} className="a-cat"><Mods data={data} shown={mods} narrowed={narrowed} busy={busy} ask={ask} run={run} /></div>}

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

/** Which part of the menu is under the sticky row now, and the way to another. The last ones are too short to reach the row: at the end of the page it is the last. */
function useWhere(ids: string[]): [string, (id: string) => void] {
  const [at, setAt] = useState(ids[0] ?? ''), all = ids.join()
  useEffect(() => {
    const parts = all.split(',')
    const look = () => setAt(scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 8 ? parts[parts.length - 1]
      : parts.filter((id) => (document.getElementById(`a-cat-${id}`)?.getBoundingClientRect().top ?? Infinity) < 200).pop() ?? parts[0])
    addEventListener('scroll', look, { passive: true })
    return () => removeEventListener('scroll', look)
  }, [all])
  useEffect(() => {
    const chip = document.querySelector<HTMLElement>('.a-jump [aria-current]'), row = chip?.parentElement
    if (chip && row) row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' })
  }, [at])
  return [ids.includes(at) ? at : ids[0] ?? '', (id) => document.getElementById(`a-cat-${id}`)?.scrollIntoView({ behavior: 'smooth' })]
}

function DrinkCard({ p, can, now, busy, selected, ask, run, onSel, onAvail, onDisc, onDiscToggle, onEdit }: {
  p: Product; can: boolean; now: number; busy: boolean; ask: AskFn; run: RunFn
  selected?: boolean   // undefined: nothing is being picked
  onSel: (on: boolean) => void; onAvail: () => void; onDisc: () => void; onDiscToggle: () => void; onEdit: () => void
}) {
  const r = can ? p.disc : undefined, on = !!r?.on, nowPct = pctAt(p, now), picking = selected !== undefined
  const prices = p.sizes.map((s) => tenge(s.price)).join(' · ')
  const what: ReactNode = (
    <>
      <Thumb p={p} />
      <span className="cr-who">
        <b className="a-name">{p.name.ru}</b>
        {p.off ? <span>Сегодня нет</span> : picking ? <span>{prices}</span> : <><span className="a-slim-only">{prices}</span><span className="a-wide-only">{p.desc.ru}</span></>}
      </span>
    </>
  )
  return (
    <li className={`a-row cr-good${p.off ? ' is-off' : ''}${selected ? ' is-sel' : ''}`}>
      {picking
        ? <label className="a-row-open"><span className="a-check"><input type="checkbox" checked={selected} onChange={(e) => onSel(e.target.checked)} aria-label={`Выбрать: ${p.name.ru}`} /></span>{what}</label>
        : <button type="button" className="a-row-open" onClick={onEdit} aria-label={`Изменить: ${p.name.ru}`}>{what}</button>}
      {!picking && <Switch on={!p.off} disabled={busy} onToggle={onAvail} label={`${p.name.ru}: ${p.off ? 'сегодня нет' : 'в наличии'}`} />}
      {!picking && (
        <div className={`a-row-more${r ? '' : ' a-wide-only'}`}>
          <div className="a-row-prices a-wide-only">
            {p.sizes.map((s, i) => (
              <PriceField key={i} label={s.ml ? `${s.ml} мл` : ''} owner={sizeName(p, i)} value={s.price} ask={ask}
                after={nowPct ? { price: discounted(s.price, nowPct), live: true } : on ? { price: discounted(s.price, r!.pct), live: false } : undefined}
                onSave={(n) => run([{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: n } }], `${sizeName(p, i)}: ${tenge(s.price)} → ${tenge(n)}`,
                  [{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: s.price } }])} />
            ))}
          </div>
          {r ? (
            <div className="a-row-disc">
              <Switch small on={on} disabled={busy} onToggle={onDiscToggle} label={`Скидка на ${p.name.ru} ${on ? 'включена' : 'выключена'}`} />
              <button type="button" className="a-disc-btn" onClick={onDisc} aria-label={`Изменить скидку: ${p.name.ru}, ${ruleText(r)}`}>
                <StatusChip rule={r} now={now} /><span className="a-disc-desc">{ruleText(r)}{nowPct > pctOf(r, now) && `. Сейчас общая −${nowPct}%`}</span>
              </button>
            </div>
          ) : can && <button type="button" className="a-btn a-btn-ghost a-btn-sm a-quiet" onClick={onDisc} aria-label={`Добавить скидку: ${p.name.ru}`}>+ Скидка</button>}
        </div>
      )}
    </li>
  )
}

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from './lib/supabase'
import { serverNow, tenge, type CatId, type GroupId, type L, type Menu, type Product } from './data'
import { fetchMenuRows } from './sync'
import { rowsToMenu, type MenuRows } from './menuRows'
import { almaty, describeRule, discounted, isActive, type Rule } from './discount'
import { CANCEL_REASONS, type CancelReason } from './orders'
import { bigChange, bizDay, dayRange, errText, modChecks, modInput, num, openStatus, parsePrice, refusedToCheck, report, type Call, type NotAccepted, type ReportRow, type SendFailed } from './adminMath'
import { closeNow as closeNowOverride, closeNowForeverWhy, closeNowUntil, overrideActive } from './hours'
import { Mark } from './Drink'
import DiscountPanel, { StatusChip } from './admin/DiscountPanel'
import DrinkPanel, { type RawProduct } from './admin/DrinkPanel'
import GuestView from './admin/GuestView'
import Journal from './admin/Journal'
import Settings, { type HoursActions } from './admin/Settings'
import { nDrinks, photoUrl, useConfirm, useToast, type AskFn, type Db } from './admin/ui'
import './admin/admin.css'

// rows: the editor needs what the menu leaves out (archived drinks, empty kk/en, the barista's name as stored)
type Data = ReturnType<typeof rowsToMenu> & { rows: MenuRows }
type Filter = 'all' | 'now' | 'disc' | 'off'
type Panel = { ids: string[]; kicker?: string }
type Edit = { raw?: RawProduct; cat: CatId }   // raw undefined: a new drink in cat
type Err = { code?: string; message?: string }
type RawMod = MenuRows['modifiers'][number]

const ruleText = (r: Rule) => `${describeRule(r)}${r.on ? '' : ' (выключена)'}`
const sizeName = (p: Product, i: number) => (p.sizes[i].ml ? `${p.name.ru} ${p.sizes[i].ml} мл` : p.name.ru)

// Report, menu, stop-list, prices, discounts, opening hours and settings on the server. Its own copy of the menu: the admin never touches the
// kiosk's live menu. db: the Supabase client, or the in-memory fake of the offline #/dev-admin.
export default function Admin({ db = supabase }: { db?: Db }) {
  const [data, setData] = useState<Data>()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<'report' | 'drinks' | 'mods' | 'settings'>('report')
  const [now, setNow] = useState(serverNow)
  const [rev, setRev] = useState(0)
  const [saving, setSaving] = useState(0)   // switches stay disabled while a call is out
  const [panel, setPanel] = useState<Panel | null>(null)
  const [edit, setEdit] = useState<Edit | null>(null)
  const [journal, setJournal] = useState(false)
  const [guest, setGuest] = useState(false)
  const [toast, toastEl] = useToast()
  const [ask, askEl] = useConfirm()

  // the discount statuses change with the clock alone: re-read it every 15 s and on coming back to the tab
  useEffect(() => {
    const t = () => setNow(serverNow())
    const id = setInterval(t, 15_000)
    const vis = () => document.visibilityState === 'visible' && t()
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [])

  const loads = useRef(0)
  const load = useCallback(async () => {
    const n = ++loads.current   // two quick saves: only the last re-read may set the screen
    try {
      const rows = await fetchMenuRows(db)
      const next = { ...rowsToMenu(rows), rows }
      if (n !== loads.current) return
      setData(next)
      setLoadError(null)
    } catch (e) {
      if (n === loads.current) setLoadError(errText({ code: (e as { code?: string }).code, message: e instanceof Error ? e.message : String(e) }))
    }
  }, [db])
  // oxlint-disable-next-line react/set-state-in-effect -- the first read: load() sets state only after its await
  useEffect(() => void load(), [load])

  /**
   * The calls one by one; then a re-read either way, so the screen shows what the server has. undo: the inverse calls.
   * onError: a form that shows the error itself returns true, and the page's error line stays empty.
   */
  async function run(calls: Call[], text: string, undo?: Call[], onError?: (e: Err) => boolean): Promise<boolean> {
    setMsg(null)
    setSaving((n) => n + 1)
    let error: Err | null = null
    let done = 0   // calls the server took before an error (they stay applied)
    for (const c of calls) {
      try {
        error = (await db.rpc(c.fn, c.args)).error
      } catch (e) {
        error = { message: e instanceof Error ? e.message : String(e) }
      }
      if (error) break
      done++
    }
    await load()
    setSaving((n) => n - 1)
    setNow(serverNow())
    setRev((r) => r + 1)
    if (error) {
      if (onError?.(error)) return false
      setMsg(done ? `Сохранено ${done} из ${calls.length}, остальное не сохранилось: ${errText(error)}` : `Не сохранилось: ${errText(error)}`)
      return false
    }
    toast(text, undo && (() => void run(undo, `Отменено: ${text}`)))
    return true
  }

  const show = (t: typeof tab) => { setTab(t); setMsg(null) }   // an old error must not read as one on the new tab

  // The old «Пауза» switch is now «Закрыть сейчас»: an override that ends by itself at the next opening. The old
  // kiosk_paused (a cached old admin can still set it) has no end, so only «Снять паузу» here lifts it.
  const status = data && openStatus(data.hours, data.override, data.oldPause, now)
  const inForce = () => (data?.override && overrideActive(data.override, serverNow()) ? data.override : null)   // what «Отменить» puts back
  const actions: HoursActions = {
    async closeNow() {
      if (!data) return
      const t = serverNow()
      const o = closeNowOverride(data.hours, t)
      const until = closeNowUntil(data.hours, t)
      if (!(await ask({
        title: 'Закрыть киоск сейчас?',
        text: `Гости увидят «Мы закрыты»; кто уже выбирает, закончит заказ. ${until
          ? `Новые заказы не принимаются до ${until}, потом киоск откроется сам по графику.`
          : `${closeNowForeverWhy(data.hours, t)}, поэтому он откроется, только когда вы нажмёте «Отменить закрытие».`}`,
        yes: 'Закрыть',
      }))) return
      const was = inForce()
      await run([{ fn: 'set_override', args: { p_override: o } }], 'Киоск закрыт', [{ fn: 'set_override', args: { p_override: was } }])
    },
    async cancel() {
      const was = inForce()
      await run([{ fn: 'set_override', args: { p_override: null } }], was?.kind === 'closed' ? 'Закрытие отменено' : 'Продление отменено',
        [{ fn: 'set_override', args: { p_override: was } }])
    },
    async liftPause() {
      await run([{ fn: 'set_paused', args: { p_paused: false } }], 'Пауза снята', [{ fn: 'set_paused', args: { p_paused: true } }])
    },
  }

  const m = data?.menu
  return (
    <div className="adm min-h-dvh bg-bg text-ink font-ui">
      <header className="a-top">
        <div className="a-top-row">
          <div className="a-brand">
            <Mark className="w-9 text-primary" />
            <h1 className="a-brand-title">Админка</h1>
            <a href="#/login" className="a-link a-small">Аккаунт</a>
          </div>
          <div className="a-top-tools">
            {status && (
              <>
                <button type="button" className={`a-pill${status.open ? ' is-open' : ''}`} title={status.text} onClick={() => show('settings')}
                  aria-label={`${status.text}. Режим работы`}>
                  <span className="a-dot" aria-hidden="true" />{status.open ? 'Открыто' : 'Закрыто'}
                </button>
                {status.manual === 'pause'
                  ? <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={saving > 0} onClick={() => void actions.liftPause()}>Снять паузу</button>
                  : status.manual === 'closed'
                    ? <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={saving > 0} onClick={() => void actions.cancel()}>Отменить закрытие</button>
                    : status.open && <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={saving > 0} onClick={() => void actions.closeNow()}>Закрыть сейчас</button>}
              </>
            )}
            {data && <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setJournal(true)}>Журнал</button>}
          </div>
        </div>
        <nav className="a-tabs" aria-label="Разделы">
          {([['report', 'Отчёт'], ['drinks', 'Напитки'], ['mods', 'Добавки'], ['settings', 'Настройки']] as const).map(([k, t]) => (
            <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => show(k)}>{t}</button>
          ))}
        </nav>
      </header>
      <p className="a-note">Планшет увидит изменения при возврате на заставку или в течение 5 минут.</p>
      {loadError && (
        <div role="alert" className="a-load-err">
          <p>Не удалось загрузить меню: {loadError}</p>
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={load}>Повторить</button>
        </div>
      )}
      {/* sticky: the admin edits far down the list, an error at the top of the page would go unseen */}
      {msg && <p role="alert" className="a-msg">{msg}</p>}

      {tab === 'report' ? <Report db={db} canDiscount={data?.canDiscount} /> : m && data && (
        tab === 'drinks'
          ? <Drinks data={data} now={now} busy={saving > 0} ask={ask} run={run}
              onPanel={setPanel} onEdit={setEdit} onGuest={() => setGuest(true)} />
          : tab === 'mods'
            ? <Mods data={data} busy={saving > 0} ask={ask} run={run} />
            : <Settings db={db} rows={data.rows} hours={data.hours} override={data.override} oldPause={data.oldPause} now={now}
                busy={saving > 0} rev={rev} ask={ask} run={run} actions={actions} />
      )}

      {panel && m && (
        <DiscountPanel key={panel.ids.join()} products={panel.ids.map((id) => m.products.find((p) => p.id === id)!).filter(Boolean)}
          kicker={panel.kicker} now={now} ask={ask} onClose={() => setPanel(null)}
          onSave={(ids, rule, text) => {
            // the inverse: every drink back to its own rule before, one call per distinct rule
            const groups = new Map<string, { rule: Rule | null; ids: string[] }>()
            for (const id of ids) {
              const before = m.products.find((p) => p.id === id)?.disc ?? null
              const k = JSON.stringify(before)
              const g = groups.get(k) ?? { rule: before, ids: [] }
              g.ids.push(id)
              groups.set(k, g)
            }
            const undo = [...groups.values()].map((g): Call => ({ fn: 'set_discount', args: { p_product_ids: g.ids, p_rule: g.rule } }))
            return run([{ fn: 'set_discount', args: { p_product_ids: ids, p_rule: rule } }], text, undo)
          }} />
      )}
      {edit && m && (
        <DrinkPanel key={edit.raw?.id ?? `new-${edit.cat}`} raw={edit.raw} cat={edit.cat} catName={m.cats.find((c) => c.id === edit.cat)?.name.ru ?? ''}
          groups={m.groups} db={db} ask={ask} run={run} onClose={() => setEdit(null)} />
      )}
      {journal && m && data && (
        <Journal db={db} menu={m} rows={data.rows} paused={data.oldPause} rev={rev} busy={saving > 0} ask={ask} onClose={() => setJournal(false)}
          run={(calls, text) => run(calls, text)} />
      )}
      {guest && m && <GuestView menu={data!.canDiscount ? m : { ...m, products: m.products.map((p) => ({ ...p, disc: undefined })) }} now={now} onClose={() => setGuest(false)} />}
      {toastEl}
      {askEl}
    </div>
  )
}

type RunFn = (calls: Call[], text: string, undo?: Call[], onError?: (e: Err) => boolean) => Promise<boolean>

function Drinks({ data, now, busy, ask, run, onPanel, onEdit, onGuest }: {
  data: Data; now: number; busy: boolean; ask: AskFn; run: RunFn; onPanel: (p: Panel) => void; onEdit: (e: Edit) => void; onGuest: () => void
}) {
  const m = data.menu
  const can = data.canDiscount
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const live = (p: Product) => !p.off && isActive(p.disc, now)   // a stop-listed drink shows the guest no discount

  const test: Record<Filter, (p: Product) => boolean> = { all: () => true, now: live, disc: (p) => !!p.disc, off: (p) => !!p.off }
  const counts = Object.fromEntries((Object.keys(test) as Filter[]).map((k) => [k, m.products.filter(test[k]).length])) as Record<Filter, number>
  const f = can ? filter : filter === 'off' ? 'off' : 'all'
  const needle = q.trim().toLowerCase()
  const shown = m.products.filter((p) => test[f](p) && (!needle || p.name.ru.toLowerCase().includes(needle) || p.desc.ru.toLowerCase().includes(needle)))
  const picked = m.products.filter((p) => sel.has(p.id))

  const pick = (ids: string[], on: boolean) => setSel((s) => {
    const n = new Set(s)
    ids.forEach((id) => (on ? n.add(id) : n.delete(id)))
    return n
  })
  const avail = (p: Product) => {
    const off = !p.off   // the new state
    void run([{ fn: 'set_available', args: { p_kind: 'product', p_id: p.id, p_available: !off } }],
      off ? `${p.name.ru}: сегодня нет` : `${p.name.ru}: снова в наличии`,
      [{ fn: 'set_available', args: { p_kind: 'product', p_id: p.id, p_available: off } }])
  }
  const availMany = (makeOff: boolean) => {
    const ch = picked.filter((p) => !!p.off !== makeOff)
    if (!ch.length) return
    const call = (p: Product, a: boolean): Call => ({ fn: 'set_available', args: { p_kind: 'product', p_id: p.id, p_available: a } })
    void run(ch.map((p) => call(p, !makeOff)), makeOff ? `Сегодня нет: ${nDrinks(ch.length)}` : `Снова в наличии: ${nDrinks(ch.length)}`,
      ch.map((p) => call(p, makeOff)))
  }
  const toggleDisc = (p: Product) => {
    const r = p.disc!
    const next = { ...r, on: !r.on }
    void run([{ fn: 'set_discount', args: { p_product_ids: [p.id], p_rule: next } }],
      `${p.name.ru}: скидка ${next.on ? 'включена' : 'выключена'} (${describeRule(next)})`,
      [{ fn: 'set_discount', args: { p_product_ids: [p.id], p_rule: r } }])
  }
  const rawOf = (id: string) => data.rows.products.find((r) => r.id === id)
  const archive = async (p: Product) => {
    if (!(await ask({
      title: `Убрать «${p.name.ru}» в архив?`,
      text: 'Гости перестанут его видеть. Вернуть можно из «Архива» в конце списка: с ценами, фото и добавками.',
      yes: 'В архив',
    }))) return
    pick([p.id], false)
    const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: 'product', p_id: p.id, p_archived: a } })
    void run([call(true)], `${p.name.ru}: в архиве`, [call(false)])
  }
  const move = (p: Product, dir: -1 | 1) => {
    const call = (d: number): Call => ({ fn: 'move_product', args: { p_id: p.id, p_dir: d } })
    void run([call(dir)], `${p.name.ru}: ${dir < 0 ? 'выше' : 'ниже'}`, [call(-dir)])
  }
  const archived = data.rows.products.filter((r) => r.archived)
  const filters: [Filter, string][] = can
    ? [['all', 'Все'], ['now', 'Скидка идёт сейчас'], ['disc', 'Со скидкой'], ['off', 'Сегодня нет']]
    : [['all', 'Все'], ['off', 'Сегодня нет']]

  return (
    <main className="a-drinks">
      {!can && <p className="a-old-db" role="note">Скидки появятся после обновления базы.</p>}
      <div className="a-toolbar" role="search">
        <div className="a-filters" role="group" aria-label="Показать">
          {filters.map(([k, t]) => (
            <button key={k} type="button" aria-pressed={f === k} onClick={() => setFilter(k)}>{t} <span className="a-n">{counts[k]}</span></button>
          ))}
        </div>
        <label className="a-search">
          <span className="sr-only">Найти напиток</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M13 13l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          <input type="search" placeholder="Найти напиток" autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="a-toolbar-actions">
          <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={onGuest}>Как видит гость</button>
        </div>
      </div>

      {!shown.length ? (
        <div className="a-empty">
          <p>{f === 'disc' ? 'Скидок пока нет.' : f === 'now' ? 'Сейчас скидка не идёт ни на один напиток.' : f === 'off' ? 'Сегодня всё в наличии.' : 'Ничего не нашлось.'}</p>
          <button type="button" className="a-btn a-btn-outline" onClick={() => { setFilter('all'); setQ('') }}>Показать все напитки</button>
        </div>
      ) : m.cats.map((c) => {
        const items = shown.filter((p) => p.cat === c.id)
        const narrowed = f !== 'all' || !!needle
        if (!items.length && narrowed) return null
        const nSel = items.filter((p) => sel.has(p.id)).length
        const add = () => onEdit({ cat: c.id })
        return (
          <section key={c.id} className="a-cat" aria-labelledby={`a-cat-${c.id}`}>
            <div className="a-cat-head">
              <label className="a-check">
                <input type="checkbox" checked={!!items.length && nSel === items.length} disabled={!items.length} aria-label={`Выбрать все: ${c.name.ru}`}
                  ref={(el) => { if (el) el.indeterminate = nSel > 0 && nSel < items.length }}
                  onChange={(e) => pick(items.map((p) => p.id), e.target.checked)} />
              </label>
              <h2 id={`a-cat-${c.id}`}>{c.name.ru}</h2>
              <span className="a-count">{items.length}</span>
              <span className="a-cat-tools">
                {can && items.length > 0 && (
                  <button type="button" className="a-btn a-btn-ghost a-btn-sm"
                    onClick={() => onPanel({ ids: items.map((p) => p.id), kicker: `${c.name.ru}${narrowed ? ' · только показанные' : ''}` })}>
                    Скидка на категорию
                  </button>
                )}
                <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={add}>+ Добавить напиток</button>
              </span>
            </div>
            {items.length ? (
              <ul className="a-cat-list">
                {items.map((p, i) => (
                  // ↑ / ↓ only on the whole list: with a filter the neighbour the server swaps with may be hidden
                  <DrinkRow key={p.id} p={p} can={can} now={now} busy={busy} selected={sel.has(p.id)} ask={ask} run={run}
                    order={narrowed ? undefined : { first: i === 0, last: i === items.length - 1 }}
                    onSel={(on) => pick([p.id], on)} onAvail={() => avail(p)} onDisc={() => onPanel({ ids: [p.id] })} onDiscToggle={() => toggleDisc(p)}
                    onEdit={() => onEdit({ raw: rawOf(p.id), cat: p.cat })} onMove={(d) => move(p, d)} onArchive={() => void archive(p)} />
                ))}
              </ul>
            ) : <p className="a-cat-empty">Здесь пока нет напитков.</p>}
          </section>
        )
      })}

      {archived.length > 0 && (
        <section className="a-cat a-archive">
          <Archive kind="product" busy={busy} run={run} items={archived.map((r) => ({
            id: r.id, name: r.name.ru, thumb: photoUrl(r), sub: m.cats.find((c) => c.id === r.category_id)?.name.ru ?? r.category_id,
          }))} />
        </section>
      )}

      {sel.size > 0 && (
        <div className="a-bulkbar" role="region" aria-label="Действия с выбранными">
          <span className="a-bb-count" aria-live="polite">Выбрано: {nDrinks(sel.size)}</span>
          {can && <button type="button" className="a-btn a-btn-primary a-btn-sm" onClick={() => onPanel({ ids: picked.map((p) => p.id) })}>Скидка для выбранных</button>}
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => availMany(true)}>Сегодня нет</button>
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => availMany(false)}>В наличии</button>
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => setSel(new Set())}>Снять выбор</button>
        </div>
      )}
    </main>
  )
}

function DrinkRow({ p, can, now, busy, selected, ask, run, order, onSel, onAvail, onDisc, onDiscToggle, onEdit, onMove, onArchive }: {
  p: Product; can: boolean; now: number; busy: boolean; selected: boolean; ask: AskFn; run: RunFn
  order?: { first: boolean; last: boolean }   // undefined: no ↑ / ↓
  onSel: (on: boolean) => void; onAvail: () => void; onDisc: () => void; onDiscToggle: () => void
  onEdit: () => void; onMove: (dir: -1 | 1) => void; onArchive: () => void
}) {
  const r = can ? p.disc : undefined
  const on = !!r?.on
  const liveNow = !!r && isActive(r, now)
  return (
    <li className={`a-row${p.off ? ' is-off' : ''}${selected ? ' is-sel' : ''}`}>
      <label className="a-check"><input type="checkbox" checked={selected} onChange={(e) => onSel(e.target.checked)} aria-label={`Выбрать: ${p.name.ru}`} /></label>
      <img className="a-thumb" src={photoUrl(p)} alt="" width={48} height={60} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
      <div className="a-cell-name">
        <p className="a-name">{p.name.ru}</p>
        <p className="a-sub">{p.off ? 'В стоп-листе: гости видят «Сегодня нет»' : p.desc.ru}</p>
      </div>
      <div className="a-row-acts">
        <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={onEdit} aria-label={`Изменить: ${p.name.ru}`}>Изменить</button>
        {order && (
          <>
            <button type="button" className="a-btn a-btn-ghost a-btn-sm a-icon" disabled={busy || order.first} onClick={() => onMove(-1)}
              aria-label={`Выше: ${p.name.ru}`}>↑</button>
            <button type="button" className="a-btn a-btn-ghost a-btn-sm a-icon" disabled={busy || order.last} onClick={() => onMove(1)}
              aria-label={`Ниже: ${p.name.ru}`}>↓</button>
          </>
        )}
        <button type="button" className="a-btn a-btn-ghost a-btn-sm a-muted-btn" disabled={busy} onClick={onArchive}
          aria-label={`В архив: ${p.name.ru}`}>В архив</button>
      </div>
      <div className="a-cell-prices">
        {p.sizes.map((s, i) => (
          <PriceField key={i} label={s.ml ? `${s.ml} мл` : 'Цена'} owner={sizeName(p, i)} value={s.price} ask={ask}
            after={on ? { price: discounted(s.price, r!.pct), live: liveNow } : undefined}
            onSave={(n) => run([{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: n } }],
              `${sizeName(p, i)}: ${tenge(s.price)} → ${tenge(n)}`,
              [{ fn: 'set_price', args: { p_kind: 'size', p_id: String(s.id), p_price: s.price } }])} />
        ))}
      </div>
      {can && (
        <div className="a-cell-disc">
          {r ? (
            <div className="a-disc">
              <Switch small on={on} disabled={busy} onToggle={onDiscToggle} label={`Скидка на ${p.name.ru} ${on ? 'включена' : 'выключена'}`} text="Скидка" />
              <button type="button" className="a-disc-btn" onClick={onDisc} aria-label={`Изменить скидку: ${p.name.ru}, ${ruleText(r)}`}>
                <StatusChip rule={r} now={now} />
                <span className="a-disc-desc">{ruleText(r)}</span>
              </button>
            </div>
          ) : (
            <button type="button" className="a-add-disc" onClick={onDisc} aria-label={`Добавить скидку: ${p.name.ru}`}>+ Скидка</button>
          )}
        </div>
      )}
      <div className="a-cell-avail">
        <Switch on={!p.off} disabled={busy} onToggle={onAvail} label={`${p.name.ru}: ${p.off ? 'сегодня нет' : 'в наличии'}`} text={p.off ? 'Сегодня нет' : 'В наличии'} />
      </div>
    </li>
  )
}

/**
 * «Архив (N)», collapsed, with «Вернуть» on each row: at the end of the drinks list (h2), and under each add-on group
 * (h3, inside the group's section).
 */
function Archive({ kind, items, busy, run, level = 2 }: {
  kind: 'product' | 'modifier'; items: { id: string; name: string; sub?: string; thumb?: string }[]; busy: boolean; run: RunFn; level?: 2 | 3
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <>
      <div className="a-cat-head">
        <button type="button" className="a-arch-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span aria-hidden="true" className="a-chev">›</span>
          <H>Архив</H>
          <span className="a-count">{items.length}</span>
        </button>
      </div>
      {open && (
        <ul className="a-cat-list" id={id}>
          {items.map((r) => {
            const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: kind, p_id: r.id, p_archived: a } })
            return (
              <li key={r.id} className="a-mrow">
                {r.thumb && <img className="a-thumb" src={r.thumb} alt="" width={48} height={60} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}
                <span className="a-name">{r.name}{r.sub && <span className="a-sub"> · {r.sub}</span>}</span>
                <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={busy} aria-label={`Вернуть: ${r.name}`}
                  onClick={() => void run([call(false)], `${r.name}: вернули из архива`, [call(true)])}>Вернуть</button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

/** A price field: «1 290» with spaces; Enter or leaving it saves; >50% asks first; «Сохранено ✓» for 2 s. */
function PriceField({ label, owner, value, after, ask, onSave }: {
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
      <label className="a-pf-lbl" htmlFor={id}>{label}</label>
      <div className="a-pf-box">
        <input id={id} inputMode="numeric" enterKeyHint="done" autoComplete="off" disabled={busy}
          aria-label={`${owner}, цена в тенге`} aria-invalid={bad || undefined} aria-describedby={`${id}-a`}
          value={draft ?? num(value)}
          onChange={(e) => { set(e.target.value); if (bad && parsePrice(e.target.value) !== null) setBad(false) }}
          onBlur={commit}
          onKeyDown={(e) => {
            // preventDefault: otherwise this same Enter «clicks» the focused button of the >50% confirm
            if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
            if (e.key === 'Escape') { set(null); setBad(false); e.currentTarget.blur() }
          }} />
        <span aria-hidden="true">₸</span>
      </div>
      <p className={`a-pf-after${after?.live ? ' live' : ''}`} id={`${id}-a`}>
        {after && <><span className="sr-only">{after.live ? 'сейчас со скидкой' : 'со скидкой'} </span>→ {tenge(after.price)}</>}
      </p>
      {bad && <p className="a-pf-err" role="alert">Целое число от 0 до 100 000</p>}
      <span className={`a-pf-saved${saved ? ' show' : ''}`} aria-hidden={!saved}>Сохранено ✓</span>
    </div>
  )
}

const bySort = (a: RawMod, b: RawMod) => a.sort - b.sort

// Groups are fixed (Молоко, Сироп, Дополнительно); their add-ons are added, edited, archived and brought back here.
function Mods({ data, busy, ask, run }: { data: Data; busy: boolean; ask: AskFn; run: RunFn }) {
  const menu = data.menu
  const [open, setOpen] = useState<Set<string>>(new Set())   // open editors: an add-on's id, or `new:<group>`
  const edit = (k: string, on: boolean) => setOpen((s) => {
    const n = new Set(s)
    if (on) n.add(k)
    else n.delete(k)
    return n
  })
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
    <main className="a-mods">
      {(Object.keys(menu.groups) as GroupId[]).map((g) => {
        const group = menu.groups[g]
        const mods = menu.mods.filter((x) => x.group === g)
        const archived = data.rows.modifiers.filter((r) => r.group_id === g && r.archived).sort(bySort)
        const adding = open.has(`new:${g}`)
        return (
          <section key={g} className="a-cat" aria-labelledby={`a-grp-${g}`}>
            <div className="a-cat-head">
              <h2 id={`a-grp-${g}`}>{group.name.ru}</h2>
              <span className="a-count">{mods.length}</span>
              <span className="a-cat-tools">
                <label className="a-max">
                  <span>Можно выбрать:</span>
                  <select value={group.max} disabled={busy} onChange={(e) => setMax(g, +e.target.value)}
                    aria-label={`${group.name.ru}: сколько добавок гость может выбрать`}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={adding} onClick={() => edit(`new:${g}`, true)}>+ Добавить</button>
              </span>
            </div>
            {mods.length || adding ? (
              <ul className="a-cat-list">
                {mods.map((x) => {
                  const raw = rawOf(x.id)
                  return open.has(x.id) && raw
                    ? <ModForm key={x.id} raw={raw} group={g} run={run} ask={ask} onClose={() => edit(x.id, false)} />
                    : (
                      <li key={x.id} className={`a-mrow${x.off ? ' is-off' : ''}`}>
                        <span className="a-name">{x.name.ru}</span>
                        <span className="a-mrow-acts">
                          <button type="button" className="a-btn a-btn-ghost a-btn-sm" onClick={() => edit(x.id, true)} disabled={!raw}
                            aria-label={`Изменить: ${x.name.ru}`}>Изменить</button>
                          <button type="button" className="a-btn a-btn-ghost a-btn-sm a-muted-btn" disabled={busy} onClick={() => void archive(x)}
                            aria-label={`В архив: ${x.name.ru}`}>В архив</button>
                        </span>
                        <PriceField label="Цена" owner={x.name.ru} value={x.price} ask={ask}
                          onSave={(n) => run([{ fn: 'set_price', args: { p_kind: 'modifier', p_id: x.id, p_price: n } }],
                            `${x.name.ru}: ${tenge(x.price)} → ${tenge(n)}`,
                            [{ fn: 'set_price', args: { p_kind: 'modifier', p_id: x.id, p_price: x.price } }])} />
                        <Switch on={!x.off} disabled={busy} label={`${x.name.ru}: ${x.off ? 'сегодня нет' : 'в наличии'}`} text={x.off ? 'Сегодня нет' : 'В наличии'}
                          onToggle={() => void run([{ fn: 'set_available', args: { p_kind: 'modifier', p_id: x.id, p_available: !!x.off } }],
                            x.off ? `${x.name.ru}: снова в наличии` : `${x.name.ru}: сегодня нет`,
                            [{ fn: 'set_available', args: { p_kind: 'modifier', p_id: x.id, p_available: !x.off } }])} />
                      </li>
                    )
                })}
                {adding && <ModForm group={g} groupName={group.name.ru} run={run} ask={ask} onClose={() => edit(`new:${g}`, false)} />}
              </ul>
            ) : <p className="a-cat-empty">Здесь пока нет добавок.</p>}
            {archived.length > 0 && (
              <div className="a-archive a-archive-sub">
                <Archive kind="modifier" level={3} busy={busy} run={run} items={archived.map((r) => ({ id: r.id, name: r.name.ru }))} />
              </div>
            )}
          </section>
        )
      })}
      <p className="a-muted a-small">Новая добавка сразу появится у всех напитков, где отмечена её группа.</p>
    </main>
  )
}

// save_modifier's `invalid_input: <field>` → the form field it belongs to; anything else goes under the form
const MOD_SERVER: Record<string, [string, string]> = {
  name: ['name', 'Русское название обязательно, до 30 знаков'],
  price: ['price', 'Цена — целое число от 1 до 100 000'],
}
const MOD_LANGS = [['ru', 'RU'], ['kk', 'KK'], ['en', 'EN']] as const

/** An add-on's row editor, in place of its row (or at the end of the group for a new one): names, price. */
function ModForm({ raw, group, groupName, run, ask, onClose }: {
  raw?: RawMod   // undefined: a new add-on in `group`
  group: GroupId; groupName?: string; run: RunFn; ask: AskFn; onClose: () => void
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
    <li className="a-mrow a-mform">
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
          <p className="a-err" role="alert">{errs.form ?? ''}</p>
          <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={busy} onClick={() => void cancel()}>Отмена</button>
          <button type="submit" className="a-btn a-btn-primary a-btn-sm" disabled={busy}>{busy ? 'Сохраняем…' : raw ? 'Сохранить' : 'Добавить'}</button>
        </div>
      </form>
    </li>
  )
}

/** An orders row as the report reads it ('*': kiosk_no, cancel_reason and accepted_at are absent on an old DB). */
type OrderRow = ReportRow & {
  id: string; number: number; kiosk_no?: number | null; name: string | null; cancel_reason?: string | null
  created_at: string; accepted_at?: string | null
}
const reasonText = (r: string | null | undefined) => (r && Object.hasOwn(CANCEL_REASONS, r) ? CANCEL_REASONS[r as CancelReason].short : '')
const whenOf = (o: OrderRow) => Date.parse(o.accepted_at ?? o.created_at)

// Orders accepted at the tablet for one business day, and the list of them: a cancelled one (cancel_order here,
// staff_cancel_order on the kiosk) counts only in «Отменено» and the list, where «Вернуть» puts it back.
function Report({ db, canDiscount }: { db: Db; canDiscount?: boolean }) {
  const [picked, setPicked] = useState<string | null>(null)   // null: today's business day, which rolls over at 05:00
  const day = picked ?? bizDay(serverNow())
  // unsaved: false when the refused orders could not be read (the tile shows «—»); rows: the day's orders, newest first
  const [got, setGot] = useState<{ day: string; r?: ReturnType<typeof report>; rows?: OrderRow[]; unsaved?: boolean; error?: string }>()
  const [tick, setTick] = useState(0)
  const [asking, setAsking] = useState<string | null>(null)   // the order whose «Отменить» shows its reasons
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** cancel_order: true cancels with a reason, false puts the order back; the report is read again after. */
  async function cancel(o: OrderRow, yes: boolean, reason?: CancelReason) {
    setBusy(true)
    const { error: er } = await db.rpc('cancel_order', { p_id: o.id, p_cancel: yes, p_reason: reason ?? null })
    setBusy(false)
    setSaveError(er ? `Не сохранилось: ${errText(er)}` : null)
    if (er) return
    setAsking(null)
    setTick((n) => n + 1)
  }
  // The owner leaves the tab open on the phone: coming back to it re-reads the numbers.
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && setTick((n) => n + 1)
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  useEffect(() => {
    let live = true   // a slower answer for an earlier date must not overwrite this one
    const [from, to] = dayRange(day)
    // shortcut: PostgREST returns at most 1000 orders; page with .range() if a day ever has more.
    // '*' works before and after the discounts migration: the new columns are simply absent on an old DB.
    Promise.all([
      db.from('orders').select('*, order_items(*)').eq('biz_day', day),
      db.from('kiosk_events').select('order_id, at').eq('kind', 'not_accepted').gte('at', from).lt('at', to),
      db.from('kiosk_events').select('order_id').eq('kind', 'send_failed').gte('at', from).lt('at', to),
    ]).then(async ([o, ev, sf]) => {
      if (o.error) return live && setGot({ day, error: errText(o.error) })
      const rows = (o.data as OrderRow[]).sort((a, b) => whenOf(b) - whenOf(a) || b.number - a.number)
      const failed = sf.error ? [] : sf.data as SendFailed[]
      // a refused order the server stored after all, on another day, is not «не сохранён»
      const check = refusedToCheck(rows, failed)
      const st = check.length ? await db.from('orders').select('id').in('id', check) : { data: [], error: null }
      if (!live) return
      // a failed event read only loses its count, never the report
      setGot({ day, rows, unsaved: !sf.error && !st.error, r: report(rows, ev.error ? [] : ev.data as NotAccepted[], failed,
        st.error ? [] : (st.data as { id: string }[]).map((x) => x.id)) })
    }).catch((e) => live && setGot({ day, error: errText({ message: String(e) }) }))
    return () => void (live = false)
  }, [db, day, tick])
  const { r, rows, unsaved, error } = got?.day === day ? got : {}   // nothing from the previous date while this one loads

  const tile = (label: string, value: string, sub?: string) => (
    <div className="a-tile">
      <p className="a-tile-lbl">{label}</p>
      <p className="a-tile-val">{value}</p>
      {sub && <p className="a-tile-sub">{sub}</p>}
    </div>
  )
  return (
    <main className="a-report">
      <div className="a-report-bar">
        <label className="a-date">
          <span>День</span>
          {/* a cleared field keeps the day: an empty date is no query */}
          <input type="date" value={day}
            onChange={(e) => e.target.value && setPicked(e.target.value === bizDay(serverNow()) ? null : e.target.value)} />
        </label>
        <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setTick((n) => n + 1)}>Обновить</button>
      </div>
      {error && <p role="alert" className="a-err">Не удалось загрузить отчёт: {error}</p>}
      {r && (
        <>
          <div className="a-tiles">
            {tile('Принято заказов', String(r.count))}
            {tile('Сумма', tenge(r.sum))}
            {tile('Средний чек', r.avg === null ? '—' : tenge(r.avg))}
            {canDiscount && tile('Скидки', r.discount ? `−${tenge(r.discount)}` : '0 ₸', `чашек со скидкой: ${r.discountCups}`)}
            {canDiscount && tile('Расхождения цены', String(r.mismatch), 'сумма киоска ≠ сумма сервера')}
            {canDiscount && tile('Не приняты на экране', String(r.notAccepted), 'бариста не принял заказ')}
            {tile('Не сохранены сервером', unsaved ? String(r.notSaved) : '—', 'сервер не принял заказ')}
            {r.cancelled > 0 && tile('Отменено', String(r.cancelled), 'не входят в суммы')}
          </div>
          {r.top.length > 0 && (
            <>
              <h2 className="a-h2">Топ-5 напитков</h2>
              <ol className="a-top5">
                {r.top.map((t, i) => <li key={i}>{t.title} — {t.qty}</li>)}
              </ol>
            </>
          )}
          {rows?.length ? (
            <>
              <h2 className="a-h2">Заказы</h2>
              {saveError && <p role="alert" className="a-err">{saveError}</p>}
              <ul className="a-top5 a-log a-orders">
                {rows.map((o) => {
                  const off = o.status === 'cancelled'
                  return (
                    <li key={o.id} className={off ? 'is-off' : undefined}>
                      <time dateTime={o.accepted_at ?? o.created_at}>{almaty(whenOf(o)).hm}</time>
                      <span className="a-l-text">
                        <b>№ {o.kiosk_no ?? o.number}</b>{o.name ? ` · ${o.name}` : ''} · <span className={off ? 'a-was' : undefined}>{tenge(o.total)}</span>
                        <span className="a-sub">{o.order_items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.title}`).join(', ')}</span>
                        {off && <span className="a-sub a-why">отменён{reasonText(o.cancel_reason) && ` · ${reasonText(o.cancel_reason)}`}</span>}
                      </span>
                      <span className="a-row-acts">
                        {off
                          ? <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={busy} onClick={() => void cancel(o, false)}>Вернуть</button>
                          : asking === o.id
                            ? <>
                                {(Object.keys(CANCEL_REASONS) as CancelReason[]).map((k) => (
                                  <button key={k} type="button" className="a-btn a-btn-outline a-btn-sm a-btn-danger" disabled={busy}
                                    onClick={() => void cancel(o, true, k)}>{CANCEL_REASONS[k].label}</button>
                                ))}
                                <button type="button" className="a-btn a-btn-ghost a-btn-sm" disabled={busy} onClick={() => setAsking(null)}>Назад</button>
                              </>
                            : <button type="button" className="a-btn a-btn-ghost a-btn-sm a-btn-danger" disabled={busy}
                                onClick={() => { setAsking(o.id); setSaveError(null) }}>Отменить</button>}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </>
          ) : <p className="a-empty">{day < bizDay(serverNow()) ? 'Заказов не было' : 'Заказов пока нет'}</p>}
        </>
      )}
      <p className="a-muted a-small">Это заказы, собранные на планшете; «Сумма» — по ценам киоска. Точные продажи — в Quick Resto.</p>
    </main>
  )
}

function Switch({ on, onToggle, label, text, disabled, small }: {
  on: boolean; onToggle: () => void; label: string; text?: ReactNode; disabled?: boolean; small?: boolean
}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} disabled={disabled}
      className={small ? 'a-mini' : 'a-switch'}>
      <span className="a-track"><span className="a-knob" /></span>
      {text !== undefined && <span className="a-lbl" aria-hidden={small ? true : undefined}>{text}</span>}
    </button>
  )
}

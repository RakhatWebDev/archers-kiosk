import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { tenge, type Product } from './data'
import { fetchMenuRows } from './sync'
import { rowsToMenu } from './menuRows'
import { bigChange, bizDay, parsePrice, report, type ReportRow } from './adminMath'
import { Mark } from './Drink'

type Rpc = 'set_price' | 'set_available' | 'set_paused'

// Report, stop-list, prices and pause on the server. Its own copy of the menu: the admin never touches the kiosk's live menu.
export default function Admin() {
  const [data, setData] = useState<ReturnType<typeof rowsToMenu>>()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<'report' | 'drinks' | 'mods'>('report')

  const loads = useRef(0)
  async function load() {
    const n = ++loads.current   // two quick saves: only the last re-read may set the screen
    try {
      const next = rowsToMenu(await fetchMenuRows())
      if (n !== loads.current) return
      setData(next)
      setLoadError(null)
    } catch (e) {
      if (n === loads.current) setLoadError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => void load(), [])

  async function save(fn: Rpc, args: Record<string, unknown>) {
    setMsg(null)
    const { error } = await supabase.rpc(fn, args)
    if (error) setMsg(`Не сохранилось: ${error.message}`)
    await load()   // either way: the screen shows what the server has
  }
  const price = (p_kind: 'size' | 'modifier', p_id: string) => (p_price: number) => save('set_price', { p_kind, p_id, p_price })
  const avail = (p_kind: 'product' | 'modifier', p_id: string, p_available: boolean) => () => save('set_available', { p_kind, p_id, p_available })
  const priceCheck = (ok: boolean) => setMsg(ok ? null : 'Цена — целое число от 0 до 100 000 ₸')   // a good entry clears an old error
  const show = (t: typeof tab) => { setTab(t); setMsg(null) }   // an old error must not read as one on the new tab

  const m = data?.menu
  return (
    <div className="min-h-dvh bg-bg text-ink font-ui">
      <header className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-line bg-sheet">
        <div className="flex items-center gap-3">
          <Mark className="w-10 text-primary" />
          <h1 className="font-display font-semibold text-3xl text-primary">Админка</h1>
          <a href="#/login" className="btn-ghost text-sm text-muted underline">Аккаунт</a>
        </div>
        {data && (
          <Switch on={!data.paused} onToggle={() => save('set_paused', { p_paused: !data.paused })}
            label="Планшет принимает заказы" text="Планшет принимает заказы" />
        )}
        <div className="seg seg-sm">
          <button aria-pressed={tab === 'report'} onClick={() => show('report')}>Отчёт</button>
          <button aria-pressed={tab === 'drinks'} onClick={() => show('drinks')}>Напитки</button>
          <button aria-pressed={tab === 'mods'} onClick={() => show('mods')}>Добавки</button>
        </div>
      </header>
      <p className="px-6 pt-4 text-sm text-muted">Планшет увидит изменения при возврате на заставку или в течение 5 минут.</p>
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-6 pt-4">
          <p className="font-semibold text-primary">Не удалось загрузить меню: {loadError}</p>
          <button className="btn-outline" onClick={load}>Повторить</button>
        </div>
      )}
      {/* sticky: the admin edits far down the list, an error at the top of the page would go unseen */}
      {msg && <p role="alert" className="sticky top-0 z-10 mx-6 mt-4 rounded-2xl bg-ink text-bg px-5 py-3 font-semibold">{msg}</p>}

      {tab === 'report' ? <Report /> : m && (
        <main className="px-6 py-5 pb-12">
          {tab === 'drinks'
            ? m.cats.map((c) => (
                <section key={c.id} className="mb-6">
                  <h2 className="font-display font-semibold text-2xl text-primary mb-2">{c.name.ru}</h2>
                  <ul className="rounded-2xl bg-sheet border border-line divide-y divide-line">
                    {m.products.filter((p) => p.cat === c.id).map((p) => (
                      <DrinkRow key={p.id} p={p} onToggle={avail('product', p.id, !!p.off)} price={(id) => price('size', id)} onCheck={priceCheck} />
                    ))}
                  </ul>
                </section>
              ))
            : (Object.keys(m.groups) as (keyof typeof m.groups)[]).map((g) => (
                <section key={g} className="mb-6">
                  <h2 className="font-display font-semibold text-2xl text-primary mb-2">{m.groups[g].name.ru}</h2>
                  <ul className="rounded-2xl bg-sheet border border-line divide-y divide-line">
                    {m.mods.filter((x) => x.group === g).map((x) => (
                      <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                        <span className={`flex-1 min-w-32 text-lg ${x.off ? 'text-muted line-through' : ''}`}>{x.name.ru}</span>
                        <PriceInput label="Цена" owner={x.name.ru} value={x.price} onSave={price('modifier', x.id)} onCheck={priceCheck} />
                        <Switch on={!x.off} onToggle={avail('modifier', x.id, !!x.off)} label={x.name.ru} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
        </main>
      )}
    </div>
  )
}

// Orders accepted at the tablet for one business day; all statuses count (nothing changes status any more).
function Report() {
  const [picked, setPicked] = useState<string | null>(null)   // null: today's business day, which rolls over at 05:00
  const day = picked ?? bizDay(new Date())
  const [got, setGot] = useState<{ day: string; r?: ReturnType<typeof report>; error?: string }>()
  const [tick, setTick] = useState(0)
  // The owner leaves the tab open on the phone: coming back to it re-reads the numbers.
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && setTick((n) => n + 1)
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  useEffect(() => {
    let live = true   // a slower answer for an earlier date must not overwrite this one
    // shortcut: PostgREST returns at most 1000 orders; page with .range() if a day ever has more
    supabase.from('orders').select('total, order_items(product_id, title, qty)').eq('biz_day', day).then(({ data, error }) => {
      if (live) setGot(error ? { day, error: error.message } : { day, r: report(data as ReportRow[]) })
    })
    return () => void (live = false)
  }, [day, tick])
  const { r, error } = got?.day === day ? got : {}   // nothing from the previous date while this one loads

  const tile = (label: string, value: string) => (
    <div className="rounded-2xl bg-sheet border border-line px-5 py-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display font-semibold text-3xl text-primary tabular-nums">{value}</p>
    </div>
  )
  return (
    <main className="px-6 py-5 pb-12">
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="flex flex-col text-sm text-muted">
          <span>День</span>
          {/* a cleared field keeps the day: an empty date is no query */}
          <input type="date" value={day}
            onChange={(e) => e.target.value && setPicked(e.target.value === bizDay(new Date()) ? null : e.target.value)}
            className="field mt-1 w-48" />
        </label>
        <button className="btn-outline" onClick={() => setTick((n) => n + 1)}>Обновить</button>
      </div>
      {error && <p role="alert" className="font-semibold text-primary mb-4">Не удалось загрузить отчёт: {error}</p>}
      {r && (
        <>
          <div className="grid gap-3 sm:grid-cols-3 mb-6">
            {tile('Принято заказов', String(r.count))}
            {tile('Сумма', tenge(r.sum))}
            {tile('Средний чек', r.avg === null ? '—' : tenge(r.avg))}
          </div>
          <h2 className="font-display font-semibold text-2xl text-primary mb-2">Топ-5 напитков</h2>
          {r.top.length > 0 && (
            <ol className="rounded-2xl bg-sheet border border-line divide-y divide-line mb-6">
              {r.top.map((t, i) => <li key={i} className="px-4 py-3 text-lg">{t.title} — {t.qty}</li>)}
            </ol>
          )}
        </>
      )}
      <p className="text-sm text-muted">Это заказы, собранные на планшете. Точные продажи — в Quick Resto.</p>
    </main>
  )
}

function DrinkRow({ p, onToggle, price, onCheck }: {
  p: Product; onToggle: () => void; price: (sizeId: string) => (n: number) => Promise<void>; onCheck: (ok: boolean) => void
}) {
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${p.off ? 'bg-[#F0E4D4]' : ''}`}>
      <img
        src={`${import.meta.env.BASE_URL}photos/${p.id}.webp`}
        alt=""
        className={`w-14 h-16 rounded-xl object-cover bg-[#E6D8C4] ${p.off ? 'grayscale opacity-60' : ''}`}
        onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
      />
      <div className="flex-1 min-w-48">
        <p className={`text-lg font-medium ${p.off ? 'text-muted' : ''}`}>{p.name.ru}</p>
        <p className="text-sm text-muted">{p.off ? 'В стоп-листе: гости видят «Сегодня нет»' : p.desc.ru}</p>
      </div>
      <div className="flex gap-2">
        {p.sizes.map((s) => (
          <PriceInput key={s.id} label={s.ml ? `${s.ml} мл` : 'Цена'} owner={p.name.ru} value={s.price} onSave={price(String(s.id))} onCheck={onCheck} />
        ))}
      </div>
      <Switch on={!p.off} onToggle={onToggle} label={p.name.ru} />
    </li>
  )
}

function PriceInput({ label, owner, value, onSave, onCheck }: { label: string; owner: string; value: number; onSave: (n: number) => Promise<void>; onCheck: (ok: boolean) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  async function commit() {
    if (draft === null) return
    const n = parsePrice(draft)
    onCheck(n !== null)
    if (n !== null && n !== value && (!bigChange(value, n) || confirm(`Цена меняется больше чем на 50%: было ${tenge(value)}, станет ${tenge(n)}. Сохранить?`))) await onSave(n)
    setDraft(null)   // after the re-read, so the field never flashes the old price
  }
  return (
    <label className="flex flex-col text-xs text-muted">
      <span>{label}</span>
      <span className="relative mt-1">
        <input
          aria-label={`${owner}, ${label}`}
          inputMode="numeric"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          className="field w-32 pr-8 text-base tabular-nums"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink">₸</span>
      </span>
    </label>
  )
}

function Switch({ on, onToggle, label, text = on ? 'В наличии' : 'Нет' }: { on: boolean; onToggle: () => void; label: string; text?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onToggle} className="switch">
      <span className="switch-track"><span className="switch-thumb" /></span>
      <span className="min-w-24 text-left text-sm font-medium">{text}</span>
    </button>
  )
}

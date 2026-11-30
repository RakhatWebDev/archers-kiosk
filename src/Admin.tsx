import { useState } from 'react'
import { CATS, PRODUCTS, MODS, GROUPS, tenge, type Product } from './data'
import { menu, orders, toggleOff, setPrice, resetDemo, BASE_PRICE } from './store'
import { Mark } from './Drink'

// Prototype admin: stop-list and prices. Changes reach the kiosk instantly in the same browser (localStorage).
export default function Admin() {
  const m = menu.use()
  const all = orders.use()
  const [tab, setTab] = useState<'drinks' | 'mods'>('drinks')
  const [armed, setArmed] = useState(false)

  const today = new Date().toLocaleDateString('sv')
  const day = all.filter((o) => o.status !== 'cancelled' && new Date(o.at).toLocaleDateString('sv') === today)
  const sum = day.reduce((s, o) => s + o.total, 0)
  const stats: [string, string][] = [
    ['Заказов сегодня', String(day.length)],
    ['Сумма заказов', tenge(sum)],
    ['Средний чек', day.length ? tenge(Math.round(sum / day.length)) : '—'],
    ['В стоп-листе', String(m.off.length)],
  ]

  return (
    <div className="min-h-dvh bg-bg text-ink font-ui">
      <header className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-line bg-sheet">
        <div className="flex items-center gap-3">
          <Mark className="w-10 text-primary" />
          <h1 className="font-display font-semibold text-3xl text-primary">Админка</h1>
          <span className="text-muted">{new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</span>
        </div>
        <div className="seg seg-sm">
          <button aria-pressed={tab === 'drinks'} onClick={() => setTab('drinks')}>Напитки и цены</button>
          <button aria-pressed={tab === 'mods'} onClick={() => setTab('mods')}>Добавки</button>
        </div>
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-6 pt-5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-sheet border border-line px-5 py-4">
            <p className="text-sm text-muted">{label}</p>
            <p className="text-3xl font-semibold tabular-nums mt-1">{value}</p>
          </div>
        ))}
      </section>

      <main className="px-6 py-5 pb-12">
        {tab === 'drinks'
          ? CATS.map((c) => (
              <section key={c.id} className="mb-6">
                <h2 className="font-display font-semibold text-2xl text-primary mb-2">{c.name.ru}</h2>
                <ul className="rounded-2xl bg-sheet border border-line divide-y divide-line">
                  {PRODUCTS.filter((p) => p.cat === c.id).map((p) => (
                    <DrinkRow key={p.id} p={p} off={m.off.includes(p.id)} overrides={m.price} />
                  ))}
                </ul>
              </section>
            ))
          : (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => (
              <section key={g} className="mb-6">
                <h2 className="font-display font-semibold text-2xl text-primary mb-2">{GROUPS[g].name.ru}</h2>
                <ul className="rounded-2xl bg-sheet border border-line divide-y divide-line">
                  {MODS.filter((x) => x.group === g).map((x) => (
                    <li key={x.id} className="flex items-center gap-4 px-4 py-3">
                      <span className={`flex-1 text-lg ${m.off.includes(x.id) ? 'text-muted line-through' : ''}`}>{x.name.ru}</span>
                      <span className="tabular-nums text-muted w-24 text-right">+{tenge(x.price)}</span>
                      <Switch on={!m.off.includes(x.id)} onToggle={() => toggleOff(x.id)} label={x.name.ru} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        <div className="flex flex-wrap items-center gap-4">
          <p className="text-sm text-muted flex-1">Изменения сразу видны на киоске. В прототипе всё хранится в этом браузере.</p>
          {/* Two taps: a stray tap must not wipe the demo in front of the owner. */}
          <button
            className={`btn-outline ${armed ? '' : 'opacity-80'}`}
            onClick={() => (armed ? (resetDemo(), setArmed(false)) : setArmed(true))}
            onBlur={() => setArmed(false)}
          >
            {armed ? 'Точно сбросить? Нажмите ещё раз' : 'Сбросить демо: заказы, стоп-лист, цены'}
          </button>
        </div>
      </main>
    </div>
  )
}

function DrinkRow({ p, off, overrides }: { p: Product; off: boolean; overrides: Record<string, number> }) {
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${off ? 'bg-[#F0E4D4]' : ''}`}>
      <img
        src={`${import.meta.env.BASE_URL}photos/${p.id}.jpg`}
        alt=""
        className={`w-14 h-16 rounded-xl object-cover bg-[#E6D8C4] ${off ? 'grayscale opacity-60' : ''}`}
        onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
      />
      <div className="flex-1 min-w-48">
        <p className={`text-lg font-medium ${off ? 'text-muted' : ''}`}>{p.name.ru}</p>
        <p className="text-sm text-muted">{off ? 'В стоп-листе: гости видят «Сегодня нет»' : p.desc.ru}</p>
      </div>
      <div className="flex gap-2">
        {p.sizes.map((s, i) => {
          const key = `${p.id}:${i}`
          return <PriceInput key={key} k={key} label={s.ml ? `${s.ml} мл` : 'Цена'} value={s.price} changed={key in overrides} />
        })}
      </div>
      <Switch on={!off} onToggle={() => toggleOff(p.id)} label={p.name.ru} />
    </li>
  )
}

function PriceInput({ k, label, value, changed }: { k: string; label: string; value: number; changed: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  function commit() {
    if (draft === null) return
    const n = Number(draft.replace(/\D/g, ''))
    // Empty or out-of-range input returns to the menu price instead of saving garbage.
    setPrice(k, draft.trim() === '' || !Number.isFinite(n) || n < 50 || n > 100_000 ? null : n)
    setDraft(null)
  }
  return (
    <label className="flex flex-col text-xs text-muted">
      <span>
        {label}
        {changed && <span className="text-primary font-semibold"> · было {tenge(BASE_PRICE[k])}</span>}
      </span>
      <span className="relative mt-1">
        <input
          inputMode="numeric"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          className={`field w-32 pr-8 text-base tabular-nums ${changed ? 'border-primary' : ''}`}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink">₸</span>
      </span>
    </label>
  )
}

function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={`${label}: ${on ? 'в наличии' : 'нет в наличии'}`} onClick={onToggle} className="switch">
      <span className="switch-track"><span className="switch-thumb" /></span>
      <span className="w-24 text-left text-sm font-medium">{on ? 'В наличии' : 'Нет'}</span>
    </button>
  )
}

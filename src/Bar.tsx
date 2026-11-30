import { useEffect, useRef, useState } from 'react'
import { orders as ordersStore, setStatus, type Order, type OrderStatus } from './store'
import { tenge, orderNo } from './data'
import { Mark } from './Drink'

// Payment flow default (owner undecided): guest pays at the counter first, the barista starts after "Оплачен".
const COLS: { st: OrderStatus; title: string; action: string; next: OrderStatus }[] = [
  { st: 'unpaid', title: 'Ждут оплаты', action: 'Оплачен', next: 'preparing' },
  { st: 'preparing', title: 'Готовятся', action: 'Готов', next: 'ready' },
  { st: 'ready', title: 'Готово, ждут гостя', action: 'Выдан', next: 'done' },
]
const RECALL_MS = 30 * 60_000
const WARN_MIN = 3
const LATE_MIN = 6

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })

function ping(ctx: AudioContext) {
  ;[880, 1320].forEach((f, i) => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = f
    o.connect(g)
    g.connect(ctx.destination)
    const t0 = ctx.currentTime + i * 0.18
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35)
    o.start(t0)
    o.stop(t0 + 0.4)
  })
}

export default function Bar() {
  const all = ordersStore.use()
  const [now, setNow] = useState(Date.now())
  const [tab, setTab] = useState<OrderStatus>('unpaid')
  const [sound, setSound] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef(new Set(all.map((o) => o.id)))

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [])

  useEffect(() => {
    const fresh = all.filter((o) => !seen.current.has(o.id))
    fresh.forEach((o) => seen.current.add(o.id))
    if (fresh.length && sound && audio.current) ping(audio.current)
  }, [all, sound])

  // Browsers only allow sound after a tap, so the shift starts with this button.
  function toggleSound() {
    if (!audio.current) audio.current = new AudioContext()
    void audio.current.resume()
    if (!sound) ping(audio.current)
    setSound(!sound)
  }

  // Numbers restart daily, so only today's orders are shown; yesterday's leftovers would duplicate numbers.
  const today = new Date(now).toLocaleDateString('sv')
  const day = all.filter((o) => new Date(o.at).toLocaleDateString('sv') === today)
  const closed = day
    .filter((o) => (o.status === 'done' || o.status === 'cancelled') && now - o.statusAt < RECALL_MS)
    .sort((a, b) => b.statusAt - a.statusAt)

  return (
    <div className="min-h-dvh flex flex-col bg-bg text-ink font-ui">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3 border-b border-line bg-sheet">
        <div className="flex items-center gap-3">
          <Mark className="w-10 text-primary" />
          <h1 className="font-display text-3xl text-primary">Заказы</h1>
          <span className="text-muted">{new Date(now).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted hidden lg:inline">Прототип: заказы приходят с киоска в этом же браузере</span>
          <button onClick={toggleSound} aria-pressed={sound} className="btn-outline">
            {sound ? 'Звук включён' : 'Включить звук'}
          </button>
        </div>
      </header>

      <div className="md:hidden px-4 pt-3">
        <div className="seg w-full [&>button]:px-2">
          {COLS.map((c) => (
            <button key={c.st} aria-pressed={tab === c.st} onClick={() => setTab(c.st)}>
              {c.title.split(',')[0]} <span className="tabular-nums opacity-70">{day.filter((o) => o.status === c.st).length}</span>
            </button>
          ))}
        </div>
      </div>

      <main className="flex-1 grid md:grid-cols-3 gap-4 p-4 md:p-6 items-start">
        {COLS.map((c) => {
          const list = day.filter((o) => o.status === c.st).sort((a, b) => a.at - b.at)
          return (
            <section key={c.st} className={`${tab === c.st ? 'flex' : 'hidden'} md:flex flex-col gap-3`}>
              <h2 className="flex items-baseline justify-between text-lg font-semibold">
                <span>{c.title}</span>
                <span className="text-muted tabular-nums">{list.length}</span>
              </h2>
              {list.length === 0 && <p className="text-muted rounded-2xl border border-dashed border-line p-6 text-center">Пусто</p>}
              {list.map((o) => (
                <Ticket key={o.id} o={o} now={now} action={c.action} onNext={() => setStatus(o.id, c.next)} />
              ))}
            </section>
          )
        })}
      </main>

      {closed.length > 0 && (
        <details className="mx-4 md:mx-6 mb-6 rounded-2xl border border-line bg-sheet">
          <summary className="px-4 py-3 cursor-pointer font-medium">Выданные и отменённые за 30 минут ({closed.length})</summary>
          <ul className="divide-y divide-line">
            {closed.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span>
                  <b className="tabular-nums">{orderNo(o.n)}</b> {o.name ?? ''}{' '}
                  <span className="text-muted">
                    {o.status === 'done' ? 'выдан' : 'отменён'} в {hhmm(o.statusAt)}
                  </span>
                </span>
                <button className="btn-ghost" onClick={() => setStatus(o.id, o.status === 'done' ? 'ready' : 'unpaid')}>Вернуть</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** Two taps to cancel: the first arms the button for 3 s, so a stray tap next to «Оплачен» does nothing. */
function CancelButton({ onCancel }: { onCancel: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const tm = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(tm)
  }, [armed])
  return (
    <button className={`btn-ghost ${armed ? 'text-primary font-semibold' : 'text-muted'}`} onClick={() => (armed ? onCancel() : setArmed(true))}>
      {armed ? 'Точно отменить?' : 'Отменить'}
    </button>
  )
}

function Ticket({ o, now, action, onNext }: { o: Order; now: number; action: string; onNext: () => void }) {
  const mins = (now - o.at) / 60_000
  const tone = mins >= LATE_MIN ? 'late' : mins >= WARN_MIN ? 'warn' : ''
  const fresh = now - o.at < 8000
  return (
    <article className={`ticket ${fresh ? 'ticket-new' : ''}`}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-4xl font-semibold tabular-nums leading-none">{orderNo(o.n)}</p>
          {o.name && <p className="mt-1 text-lg break-words">{o.name}</p>}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className={`pill ${o.here ? '' : 'pill-togo'}`}>{o.here ? 'Здесь' : 'С собой'}</span>
          <span className={`timer ${tone}`} title="С момента заказа">{mmss(now - o.at)}</span>
        </div>
      </header>
      <ul className="space-y-2">
        {o.lines.map((l, i) => (
          <li key={i}>
            <p className="text-lg font-semibold leading-snug">
              <span className={l.qty > 1 ? 'text-primary' : 'text-muted'}>{l.qty}×</span> {l.title}
              {l.size && <span className="font-normal text-muted"> {l.size}</span>}
            </p>
            {l.mods.map((m) => (
              <p key={m} className="ml-7 font-semibold text-primary">+ {m}</p>
            ))}
          </li>
        ))}
      </ul>
      {o.comment && <p className="note">{o.comment}</p>}
      <footer className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3 border-t border-line">
        <span className="text-2xl font-semibold tabular-nums">{tenge(o.total)}</span>
        <div className="flex flex-wrap justify-end gap-2 ml-auto">
          {o.status === 'unpaid' && <CancelButton onCancel={() => setStatus(o.id, 'cancelled')} />}
          <button className="btn-primary min-h-12" onClick={onNext}>{action}</button>
        </div>
      </footer>
    </article>
  )
}

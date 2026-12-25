// «Отчёт»: a day, or the last 7 or 30: the money first, then when and what people buy, then the day's orders. A cancelled order
// (cancel_order here, staff_cancel_order on the kiosk) counts only in «Отменено» and in the list, where «Вернуть» puts it back.
import { useEffect, useState } from 'react'
import { dayRange, errText, refusedToCheck, report, bizDay, type NotAccepted, type ReportRow, type SendFailed } from '../adminMath'
import { serverNow, tenge, type Product } from '../data'
import { almaty } from '../discount'
import { Face } from '../next/Podium'
import { CANCEL_REASONS, type CancelReason } from '../orders'
import { Bars } from './Bars'
import { addDays, allRows, byDay, byHour, daysOf, earlier, growth, soldAt, type Period, type Sold } from './period'
import { nCups, type Db } from './ui'

/** An orders row as the report reads it (kiosk_no, cancel_reason and accepted_at are absent on an old DB). */
type OrderRow = ReportRow & Sold & { id: string; number: number; kiosk_no?: number | null; name?: string | null; cancel_reason?: string | null }
type Got = { p: Period; rows: OrderRow[]; r: ReturnType<typeof report>; then: Sold[]; errors: number; unsaved: boolean; at: number }
type Pick = 'today' | 'yesterday' | 7 | 30 | Period

const PICKS = [['today', 'Сегодня'], ['yesterday', 'Вчера'], [7, '7 дней'], [30, '30 дней']] as const
const SOME = 'id, number, kiosk_no, status, total, price_mismatch, created_at, accepted_at, biz_day, order_items(product_id, title, qty, base_price, discount_pct)'
const reasonText = (r: string | null | undefined) => (r && Object.hasOwn(CANCEL_REASONS, r) ? CANCEL_REASONS[r as CancelReason].short : '')

function periodOf(pick: Pick, today: string): Period {
  if (typeof pick === 'object') return pick
  if (typeof pick === 'number') return { from: addDays(today, 1 - pick), to: today }
  const day = pick === 'today' ? today : addDays(today, -1)
  return { from: day, to: day }
}

async function read(db: Db, p: Period, canDiscount?: boolean): Promise<Got> {
  const [from, to] = dayRange(p.from, p.to), was = earlier(p), one = p.from === p.to
  const events = <T,>(kind: string, cols: string) =>
    allRows<T>((a, b) => db.from('kiosk_events').select(cols).eq('kind', kind).gte('at', from).lt('at', to).order('id').range(a, b))
  // a failed read of the trouble loses its lines, never the report
  const quiet = <T,>(q: Promise<T[]>): Promise<T[] | null> => q.catch(() => null)
  const [rows, then, missed, failed, errors] = await Promise.all([
    allRows<OrderRow>((a, b) => db.from('orders').select(one || !canDiscount ? '*, order_items(*)' : SOME).gte('biz_day', p.from).lte('biz_day', p.to).order('id').range(a, b)),
    quiet(allRows<Sold>((a, b) => db.from('orders').select(canDiscount ? 'total, status, created_at, accepted_at' : '*').gte('biz_day', was.from).lte('biz_day', was.to).order('id').range(a, b))),
    quiet(events<NotAccepted>('not_accepted', 'order_id, detail')),
    quiet(events<SendFailed>('send_failed', 'order_id')),
    quiet(events('client_error', 'id')),
  ])
  rows.sort((a, b) => soldAt(b) - soldAt(a) || b.number - a.number)
  // a refused order the server stored after all, on another day, is not «не сохранён»
  const check = refusedToCheck(rows, failed ?? [])
  const stored = check.length ? await quiet(allRows<{ id: string }>((a, b) => db.from('orders').select('id').in('id', check).order('id').range(a, b))) : []
  return { p, rows, then: then ?? [], errors: errors?.length ?? 0, unsaved: !!failed && !!stored, at: serverNow(),
    r: report(rows, missed ?? [], failed ?? [], (stored ?? []).map((x) => x.id)) }
}

export default function Report({ db, products, canDiscount }: { db: Db; products: Product[]; canDiscount?: boolean }) {
  const [pick, setPick] = useState<Pick>('today')
  const today = bizDay(serverNow()), p = periodOf(pick, today), one = p.from === p.to
  const [got, setGot] = useState<Got>()
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  // The owner leaves the page open: today's numbers are read again every minute, any on coming back to it.
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && setTick((n) => n + 1)
    const id = pick === 'today' ? setInterval(again, 60_000) : undefined
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', again) }
  }, [pick])
  useEffect(() => {
    let live = true   // a slower answer for an earlier choice must not overwrite this one
    read(db, { from: p.from, to: p.to }, canDiscount).then((g) => { if (live) { setGot(g); setError(null) } }, (e) => live && setError(errText(e as { code?: string; message?: string })))
    return () => void (live = false)
  }, [db, p.from, p.to, tick, canDiscount])

  const old = !got || got.p.from !== p.from || got.p.to !== p.to   // the numbers of another choice stay, faded, till these come
  return (
    <main className="a-report">
      <div className="a-chips" role="group" aria-label="За какое время">
        {PICKS.map(([k, t]) => <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)}>{t}</button>)}
        <label className={`a-day${typeof pick === 'object' ? ' is-on' : ''}`}>
          <span>{typeof pick === 'object' ? '' : 'Дата'}</span>
          <input type="date" aria-label="Дата" max={today} value={typeof pick === 'object' ? pick.from : ''}
            onChange={(e) => e.target.value && setPick({ from: e.target.value, to: e.target.value })} />
        </label>
      </div>
      {error && <p role="alert" className="a-err">Не удалось загрузить отчёт: {error} <button type="button" className="a-link" onClick={() => setTick((n) => n + 1)}>Повторить</button></p>}
      {got && (
        <div className="a-report-body" aria-busy={old || undefined}>
          <Numbers got={got} canDiscount={canDiscount} today={today} />
          <div className="a-two">
            <Trouble got={got} canDiscount={canDiscount} />
            {got.r.top.length > 0 && (
              <section className="a-card" aria-labelledby="a-top-title">
                <h2 id="a-top-title">Чаще всего берут</h2>
                <ol className="a-top5">
                  {got.r.top.map((t) => {
                    const d = products.find((x) => x.id === t.id)
                    return (
                      <li key={t.id}>
                        {d ? <Face p={d} /> : <span />}
                        <span className="a-top5-name">{t.title}<i style={{ width: `${(t.qty / got.r.top[0].qty) * 100}%` }} /></span>
                        <b>{nCups(t.qty)}</b>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}
          </div>
          {got.p.from === got.p.to
            ? <Orders db={db} rows={got.rows} past={got.p.to < today} onDone={() => setTick((n) => n + 1)} />
            : <p className="a-hint">Список заказов виден, когда выбран один день.</p>}
        </div>
      )}
      <p className="a-hint">{one && got ? `Обновлено в ${almaty(got.at).hm}. ` : ''}Здесь заказы с планшета по ценам киоска. Точные продажи смотрите в Quick Resto.</p>
    </main>
  )
}

function Numbers({ got: { r, p, then, rows }, canDiscount, today }: { got: Got; canDiscount?: boolean; today: string }) {
  const g = growth(r.sum, p, then, today, serverNow()), one = p.from === p.to
  const tile = (label: string, value: string, sub?: string) => (
    <div className="a-tile"><p className="a-tile-lbl">{label}</p><p className="a-tile-val">{value}</p>{sub && <p className="a-tile-sub">{sub}</p>}</div>
  )
  return (
    <div className="a-numbers">
      <section className="a-tile a-hero" aria-label="Сумма">
        <p className="a-tile-lbl">Сумма</p>
        <p className="a-tile-val">{tenge(r.sum)}</p>
        {g && <p className={`a-grow-by${g.pct > 0 ? ' is-up' : g.pct < 0 ? ' is-down' : ''}`}>{g.pct !== 0 && <i aria-hidden="true">{g.pct > 0 ? '▲' : '▼'}</i>}{g.text}</p>}
        {r.count > 0 ? (one ? <Bars bars={byHour(rows)} title="По часам" /> : <Bars bars={byDay(rows, p)} title="По дням" />)
          : <p className="a-hero-none">{p.to < today ? 'Заказов не было' : 'Заказов пока нет'}</p>}
        {!one && r.count > 0 && <Bars bars={byHour(rows)} title={`По часам, за все ${daysOf(p).length} дней`} />}
      </section>
      <div className="a-tiles">
        {tile('Заказов', String(r.count))}
        {tile('Средний чек', r.avg === null ? '—' : tenge(r.avg))}
        {canDiscount && tile('Скидки', r.discount ? `−${tenge(r.discount)}` : '0 ₸', r.discountCups ? `чашек со скидкой: ${r.discountCups}` : undefined)}
        {r.cancelled > 0 && tile('Отменено', String(r.cancelled), 'не входят в сумму')}
      </div>
    </div>
  )
}

/** Only what went wrong, in the words of the evening's Telegram message; nothing went wrong, nothing is shown. */
function Trouble({ got: { r, errors, unsaved }, canDiscount }: { got: Got; canDiscount?: boolean }) {
  const lines: [boolean, string, string][] = [
    [!!canDiscount && r.notAccepted > 0, `Не приняты на экране: ${r.notAccepted}${r.notAcceptedSum ? ` на ${tenge(r.notAcceptedSum)}` : ''}`, 'Гость собрал заказ, но бариста его не принял.'],
    [r.notSaved > 0, `Не сохранены сервером: ${r.notSaved}`, 'Заказ приняли на киоске, но в отчёт он не попал.'],
    [!unsaved, 'Не сохранены сервером: не удалось проверить', 'Обновите страницу.'],
    [!!canDiscount && r.mismatch > 0, `Расхождения цены: ${r.mismatch}`, 'Цену меняли, пока гость выбирал: сумма на киоске и на сервере разная.'],
    [errors > 0, `Ошибки киоска: ${errors}`, 'Сбои самой программы. Если их много, сообщите разработчику.'],
  ]
  const on = lines.filter(([yes]) => yes)
  return on.length > 0 && (
    <section className="a-card a-trouble" aria-labelledby="a-trouble-title">
      <h2 id="a-trouble-title">На что обратить внимание</h2>
      <ul>{on.map(([, t, why]) => <li key={t}><b>{t}</b><span>{why}</span></li>)}</ul>
    </section>
  )
}

function Orders({ db, rows, past, onDone }: { db: Db; rows: OrderRow[]; past: boolean; onDone: () => void }) {
  const [asking, setAsking] = useState<string | null>(null)   // the order whose «Отменить» shows its reasons
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** cancel_order: true cancels with a reason, false puts the order back; the report is read again after. */
  async function cancel(o: OrderRow, yes: boolean, reason?: CancelReason) {
    setBusy(true)
    const { error: er } = await db.rpc('cancel_order', { p_id: o.id, p_cancel: yes, p_reason: reason ?? null })
    setBusy(false)
    setError(er ? `Не сохранилось: ${errText(er)}` : null)
    if (er) return
    setAsking(null)
    onDone()
  }
  if (!rows.length) return past ? null : <p className="a-hint">Заказы появятся здесь сразу, как бариста примет их на киоске.</p>
  return (
    <section className="a-card" aria-labelledby="a-orders-title">
      <h2 id="a-orders-title">Заказы</h2>
      {error && <p role="alert" className="a-err">{error}</p>}
      <ul className="a-orders">
        {rows.map((o) => {
          const off = o.status === 'cancelled'
          return (
            <li key={o.id} className={off ? 'is-off' : undefined}>
              <time dateTime={o.accepted_at ?? o.created_at}>{almaty(soldAt(o)).hm}</time>
              <span className="a-l-text">
                <b>№ {o.kiosk_no ?? o.number}</b>{o.name ? ` · ${o.name}` : ''} · <span className={off ? 'a-was' : undefined}>{tenge(o.total)}</span>
                <span className="a-sub">{o.order_items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.title}`).join(', ')}</span>
                {off && <span className="a-sub a-why">отменён{reasonText(o.cancel_reason) && ` · ${reasonText(o.cancel_reason)}`}</span>}
              </span>
              <span className="a-orders-acts">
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
                    : <button type="button" className="a-btn a-btn-ghost a-btn-sm a-quiet" disabled={busy}
                        onClick={() => { setAsking(o.id); setError(null) }}>Отменить</button>}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

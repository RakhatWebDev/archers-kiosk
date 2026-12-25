// «Отчёт»: a day, or the last 7 or 30: the money first and how long the barista is waited for, then what went wrong, then what people
// buy, every drink of the menu if asked, and with which add-ons.
// A cancelled order counts only in «Отменено»; the orders themselves are in «Заказы».
import { useCallback, useState, type ReactNode } from 'react'
import { everyDrink, everyMod } from '../adminMath'
import { serverNow, tenge, type Mod, type Product } from '../data'
import { almaty, bizDay } from '../discount'
import { Thumb } from '../next/OrderRow'
import { Bars } from './Bars'
import { Days } from './Days'
import { byDay, byHour, daysOf, growth, periodOf, type Choice, type Sold } from './period'
import { readEarlier, readErrors, readGuests, readSales, useReading, type Guests, type Sales } from './sales'
import { cupsOf } from './ticket'
import { nCups, nDrinks, type Db } from './ui'
import { secs } from './wait'

const FIRST = 5

export default function Report({ db, products, mods, canDiscount }: { db: Db; products: Product[]; mods: Mod[]; canDiscount?: boolean }) {
  const [pick, setPick] = useState<Choice>('today')
  const today = bizDay(serverNow()), { from, to } = periodOf(pick, today)
  const read = useCallback(async () => {
    const p = { from, to }
    const [sales, then, errors, guests] = await Promise.all([readSales(db, p, canDiscount), readEarlier(db, p, canDiscount), readErrors(db, p), readGuests(db, p)])
    return { ...sales, then, errors, ...guests }
  }, [db, from, to, canDiscount])
  const { got, error, again } = useReading(read, pick === 'today' ? 60_000 : undefined)
  return (
    <main className="cr-list a-day-page">
      <Days pick={pick} onPick={setPick} today={today} long />
      {error && <p role="alert" className="a-err">Не удалось загрузить отчёт: {error} <button type="button" className="a-link" onClick={() => void again()}>Повторить</button></p>}
      {got && (
        // the numbers of another choice stay, faded, till these come
        <div className="a-fresh" aria-busy={got.p.from !== from || got.p.to !== to || undefined}>
          <Numbers got={got} then={got.then} wait={got.wait} canDiscount={canDiscount} today={today} />
          <Trouble got={got} errors={got.errors} left={got.left} canDiscount={canDiscount} />
          {got.rows.length > 0 && <Drinks rows={got.rows} products={products} />}
          <Mods rows={got.rows} mods={mods} />
        </div>
      )}
      <p className="cr-hint">{got && got.p.from === got.p.to ? `Обновлено в ${almaty(got.at).hm}. ` : ''}Здесь заказы с iPad по ценам киоска. Точные продажи смотрите в Quick Resto.</p>
    </main>
  )
}

function Numbers({ got: { r, p, rows }, then, wait, canDiscount, today }: { got: Sales; then: Sold[]; wait: Guests['wait']; canDiscount?: boolean; today: string }) {
  const g = growth(r.sum, p, then, today, serverNow()), one = p.from === p.to, away = rows.filter((o) => o.here === false && o.status !== 'cancelled').length
  const tile = (label: string, value: string, sub?: ReactNode) => (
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
        {tile('Заказов', String(r.count), <>{nDrinks(cupsOf(rows))}{away > 0 && <><br />с собой: {away}</>}</>)}
        {tile('Средний чек', r.avg === null ? '—' : tenge(r.avg))}
        {wait && tile('Ждут бариста', secs(wait.usual), `дольше всего ${secs(wait.most)}`)}
        {canDiscount && tile('Скидки', r.discount ? `−${tenge(r.discount)}` : '0 ₸', r.discountCups ? `чашек со скидкой: ${r.discountCups}` : undefined)}
        {r.cancelled > 0 && tile('Отменено', String(r.cancelled), 'не входят в сумму')}
      </div>
    </div>
  )
}

/** Only what went wrong, in the words of the evening's Telegram message; nothing went wrong, nothing is shown. */
function Trouble({ got: { r, unsaved }, errors, left, canDiscount }: { got: Sales; errors: number; left: Guests['left']; canDiscount?: boolean }) {
  const lines: [boolean, string, string][] = [
    [!!canDiscount && r.notAccepted > 0, `Не приняты на экране: ${r.notAccepted}${r.notAcceptedSum ? ` на ${tenge(r.notAcceptedSum)}` : ''}`, 'Гость собрал заказ, но бариста его не принял. Какие именно, видно в «Заказах».'],
    [left.count > 0, `Собрали заказ и ушли: ${left.count}${left.sum ? ` на ${tenge(left.sum)}` : ''}`, 'Гость выбрал напитки и ушёл, не нажав «Заказать».'],
    [r.notSaved > 0, `Не сохранены сервером: ${r.notSaved}`, 'Заказ приняли на киоске, но в отчёт он не попал.'],
    [!unsaved, 'Не сохранены сервером: не удалось проверить', 'Обновите страницу.'],
    [!!canDiscount && r.mismatch > 0, `Расхождения цены: ${r.mismatch}`, 'Цену меняли, пока гость выбирал: сумма на киоске и на сервере разная.'],
    [errors > 0, `Ошибки киоска: ${errors}`, 'Сбои самой программы. Если их много, сообщите разработчику.'],
  ]
  const on = lines.filter(([yes]) => yes)
  return on.length > 0 && (
    <section className="cr-wait a-trouble" aria-labelledby="a-trouble-title">
      <h2 id="a-trouble-title">На что обратить внимание</h2>
      <ul>{on.map(([, t, why]) => <li key={t}><b>{t}</b><span>{why}</span></li>)}</ul>
    </section>
  )
}

function Drinks({ rows, products }: { rows: Sales['rows']; products: Product[] }) {
  const [all, setAll] = useState(false)
  const every = everyDrink(rows, products), most = every[0]?.qty || 1
  return (
    <section aria-label="Что берут">
      <h2>Что берут</h2>
      <ol className="a-sales">
        {(all ? every : every.filter((d) => d.qty > 0).slice(0, FIRST)).map((d) => {
          const p = products.find((x) => x.id === d.id)
          return (
            <li key={d.id} className={d.qty ? undefined : 'is-none'}>
              {p ? <Thumb p={p} /> : <span className="nx-dot" />}
              <span className="a-sales-name"><b>{d.title}</b>{d.qty > 0 && <i style={{ width: `${(d.qty / most) * 100}%` }} />}</span>
              <span className="a-sales-end">{d.qty ? <><b>{nCups(d.qty)}</b><span>{tenge(d.sum)}</span></> : <span>ни разу</span>}</span>
            </li>
          )
        })}
      </ol>
      {every.length > FIRST && <button type="button" className="a-btn a-btn-outline a-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Только первые ${FIRST}` : 'Все напитки'}</button>}
    </section>
  )
}

function Mods({ rows, mods }: { rows: Sales['rows']; mods: Mod[] }) {
  const every = everyMod(rows, mods)
  return every.length > 0 && (
    <section aria-label="Добавки">
      <h2>Добавки</h2>
      <ol className="a-sales is-mods">
        {every.map((m) => (
          <li key={m.id}>
            <span className="a-sales-name"><b>{m.title}</b><i style={{ width: `${(m.qty / every[0].qty) * 100}%` }} /></span>
            <span className="a-sales-end"><b>{nCups(m.qty)}</b><span>{tenge(m.sum)}</span></span>
          </li>
        ))}
      </ol>
    </section>
  )
}

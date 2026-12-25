// «Заказы», where the admin opens, laid out as the barista's window (../next/Crew.tsx): the day's numbers, the orders nobody took,
// then every accepted one, which opens as the barista's own ticket. There the owner cancels it (cancel_order) or puts it back.
import { useCallback, useRef, useState } from 'react'
import { errText, type Lost } from '../adminMath'
import { serverNow, tenge, type Menu } from '../data'
import { almaty, bizDay } from '../discount'
import { contents } from '../next/day'
import { OrderRow, Sums } from '../next/OrderRow'
import { CANCEL_REASONS, type CancelReason } from '../orders'
import { Chip, Receipt } from '../StaffOrders'
import { Days } from './Days'
import { deviceNow } from './device'
import { dayTitle, periodOf, soldAt, type Choice } from './period'
import { readDevice, readSales, useReading } from './sales'
import { cupsOf, lostItems, lostLines, ticketOf, type DbOrder } from './ticket'
import { nDrinks, useModalKeys, type Db } from './ui'

/** What the page needs of the menu: the pictures, and today's names for an order nobody took. */
type Names = Pick<Menu, 'products' | 'mods'>
const hm = (t: number) => almaty(t).hm
const whoOf = (no: number | null, name: string) => [no === null ? 'Без номера' : `№ ${no}`, name].filter(Boolean).join(' · ')
const drinksOf = (ids: string[], menu: Names) => [...new Set(ids)].flatMap((id) => menu.products.find((p) => p.id === id) ?? [])
const reasonOf = (r: string | null | undefined) => (r && Object.hasOwn(CANCEL_REASONS, r) ? CANCEL_REASONS[r as CancelReason].short : undefined)

export default function Orders({ db, menu, open, canDiscount }: { db: Db; menu: Names; open: boolean; canDiscount?: boolean }) {
  const [pick, setPick] = useState<Choice>('today')
  const [openId, setOpenId] = useState<string | null>(null)
  const today = bizDay(serverNow()), { from, to } = periodOf(pick, today)
  const read = useCallback(async () => {
    const [sales, device] = await Promise.all([readSales(db, { from, to }, canDiscount), readDevice(db)])
    return { ...sales, device }
  }, [db, from, to, canDiscount])
  const { got, error, again } = useReading(read, pick === 'today' ? 30_000 : undefined)
  const shown = got?.rows.find((o) => o.id === openId)
  return (
    <main className="cr-list a-day-page">
      <Days pick={pick} onPick={setPick} today={today} />
      {error && <p role="alert" className="a-err">Не удалось загрузить заказы: {error} <button type="button" className="a-link" onClick={() => void again()}>Повторить</button></p>}
      {got && (
        // the orders of another day stay, faded, till these come
        <div className="a-fresh" aria-busy={got.p.from !== from || undefined}>
          <Sums orders={got.r.count} cups={cupsOf(got.rows)} total={got.r.sum} />
          {got.p.from === today && <Ipad d={deviceNow(got.device, open, got.at)} at={got.at} />}
          {got.r.notSaved > 0 && <p className="cr-hint">Не сохранены сервером: {got.r.notSaved}. Заказ приняли на киоске, но здесь его нет.</p>}
          {got.lost.length > 0 && (
            <section className="cr-wait" aria-label="Не приняты">
              <h2>Не приняты: {got.lost.length}{got.r.notAcceptedSum > 0 && ` на ${tenge(got.r.notAcceptedSum)}`}</h2>
              <p>Гость собрал заказ, но бариста его не принял. В сумму он не входит.</p>
              <ul>{got.lost.map((o) => <LostRow key={o.key} o={o} menu={menu} />)}</ul>
            </section>
          )}
          {got.rows.length > 0 ? (
            <section aria-label="Принятые заказы">
              <h2>{dayTitle(got.p.from, today)}</h2>
              <ul>
                {got.rows.map((o) => {
                  const t = ticketOf(o, menu)
                  return <OrderRow key={o.id} drinks={drinksOf(o.order_items.map((i) => i.product_id), menu)} who={whoOf(t.no, t.name)} what={contents(t)} sum={t.total}
                    when={`${hm(soldAt(o))} · ${t.here ? 'здесь' : 'с собой'}`} status={t.status} why={t.status === 'cancelled' ? reasonOf(o.cancel_reason) : undefined} onOpen={() => setOpenId(o.id)} />
                })}
              </ul>
            </section>
          ) : <p className="cr-none">{got.p.from === today ? 'Сегодня заказов ещё не было' : 'Заказов не было'}</p>}
        </div>
      )}
      {got && shown && <Ticket key={shown.id} o={shown} day={dayTitle(got.p.from, today)} db={db} menu={menu} again={again} onClose={() => setOpenId(null)} />}
    </main>
  )
}

/** Whether new orders can get here at all, said before the orders themselves. */
function Ipad({ d, at }: { d: ReturnType<typeof deviceNow>; at: number }) {
  const unsent = d && d.unsent > 0 ? `Не отправлено с iPad: ${d.unsent}. Здесь их пока нет, придут сами, когда будет связь.` : ''
  if (d?.state === 'lost') {
    return (
      <div className="a-shut" role="note">
        <p><b>iPad {d.text}.</b> Новые заказы сюда не приходят. Проверьте, включён ли iPad и есть ли на нём интернет. {unsent}</p>
      </div>
    )
  }
  return <p className="cr-hint">{d && `iPad ${d.text}. `}Обновлено в {hm(at)}. {unsent}</p>
}

function LostRow({ o, menu }: { o: Lost; menu: Names }) {
  const what = menu.products.length ? contents({ lines: lostLines(o.items, menu), note: '' }) : ''
  // an iPad whose build is older does not say what was in it
  return <OrderRow drinks={drinksOf(lostItems(o.items).map((i) => i.id), menu)} who={whoOf(o.no, '')} what={what || nDrinks(o.cups)} sum={o.total} when={o.at ? hm(o.at) : ''} status="missed" />
}

function Ticket({ o, day, db, menu, again, onClose }: { o: DbOrder; day: string; db: Db; menu: Names; again: () => Promise<void>; onClose: () => void }) {
  const box = useRef<HTMLElement>(null)
  const [asking, setAsking] = useState(false)   // «Отменить заказ» opened its reasons
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useModalKeys(box, onClose)
  const t = ticketOf(o, menu), off = t.status === 'cancelled', why = reasonOf(o.cancel_reason)
  /** cancel_order: true cancels with a reason, false puts the order back. The buttons wait until the page has read it again. */
  async function cancel(yes: boolean, reason?: CancelReason) {
    setBusy(true)
    const { error: er } = await db.rpc('cancel_order', { p_id: o.id, p_cancel: yes, p_reason: reason ?? null })
    if (!er) await again()
    setBusy(false)
    setError(er ? `Не сохранилось: ${errText(er)}` : null)
    if (!er) setAsking(false)
  }
  return (
    <>
      <div className="a-scrim" onClick={onClose} />
      <aside ref={box} className="a-panel a-ticket" role="dialog" aria-modal="true" aria-label={`Заказ ${whoOf(t.no, t.name)}`}>
        <div className="a-p-head">
          <div><p className="a-p-kicker">{day}</p><h2>{hm(soldAt(o))}</h2></div>
          <Chip s={t.status} />
          <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </div>
        <div className="a-p-body">
          <Receipt e={t}>
            {off && <p className="barista-only">Заказ отменён{why && `: ${why}`}. В сумму и в отчёт он не входит.</p>}
            {o.price_mismatch && <p className="barista-only">Цену меняли, пока гость выбирал: сумма на киоске и на сервере разная.</p>}
            {error && <p role="alert" className="a-err">{error}</p>}
            <div className="a-ticket-acts" role={asking && !off ? 'group' : undefined} aria-label={asking && !off ? 'Причина отмены' : undefined}>
              {off ? <button type="button" className="btn-primary" disabled={busy} onClick={() => void cancel(false)}>Вернуть заказ</button>
                : asking ? <>
                  {(Object.keys(CANCEL_REASONS) as CancelReason[]).map((k) => <button key={k} type="button" className="btn-outline" disabled={busy} onClick={() => void cancel(true, k)}>{CANCEL_REASONS[k].label}</button>)}
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => { setAsking(false); setError(null) }}>Не отменять</button>
                </> : <button type="button" className="btn-outline" disabled={busy} onClick={() => { setAsking(true); setError(null) }}>Отменить заказ</button>}
            </div>
          </Receipt>
        </div>
      </aside>
    </>
  )
}

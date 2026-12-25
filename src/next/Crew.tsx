// The barista's screen of the new kiosk, behind the held logo (Logo.tsx) and the PIN: the day's orders, the drinks (how
// many were sold, and a switch for what has run out) and the opening hours (ShiftTab.tsx). The PIN, the tabs and the writes
// are the working kiosk's (../Staff.tsx); what the tabs show is laid out anew. Always Russian.
import './crew.css'
import { useState, type CSSProperties } from 'react'
import { CATS, GROUPS, MODS, PRODUCTS, UI, productById, serverNow, tenge, type GroupId, type Product } from '../data'
import { almaty } from '../discount'
import { acceptOrder, type AcceptDeps } from '../orderFlow'
import { acceptBlock, acceptCart, list, whoOf, type Entry } from '../orders'
import { rpcArgs } from '../outbox'
import { Staff, type StaffSkin } from '../Staff'
import { Chip, OrderDetail, type OrdersProps } from '../StaffOrders'
import { getStatus, type KioskStatus } from '../sync'
import { useStop } from '../useStop'
import { Cut } from './Cut'
import { contents, dayOf, waiting } from './day'
import { useLook } from './looks'
import { dye } from './palette'
import { ShiftTab } from './ShiftTab'
import { standing } from './stand'

const THUMBS = 3

const Thumb = ({ p }: { p: Product }) => {
  const look = useLook().id
  return <span className="nx-dot" style={{ ...dye(look, p), ...standing(p) }} aria-hidden="true"><Cut p={p} small /></span>
}

/** «Принять» on an order nobody accepted: the same path as the barista's hold, at the total the guest was shown. */
function acceptLate(e: Entry, deps: AcceptDeps): string | null {
  const now = list().find((x) => x.id === e.id)?.status
  if (now === 'accepted') return null // a double tap
  if (now === 'cancelled') return 'Заказ отменён. Сначала верните его'
  const o = { id: e.id, lines: acceptCart(e.cart), name: e.name, here: e.here, note: e.note, total: e.total, no: e.no }
  const block = acceptBlock(o.lines)
  if (block) return block
  try {
    rpcArgs(o)
  } catch {
    return 'Не удалось: напитка нет в меню'
  }
  return acceptOrder(o, deps).ok ? null : UI.notSavedFull.ru
}

const Row = ({ o, onOpen }: { o: Entry; onOpen: () => void }) => {
  const w = whoOf(o), drinks = [...new Set(o.cart.map((l) => l.pid))].flatMap((id) => productById[id] ?? [])
  return (
    <li>
      <button type="button" className={`cr-row is-${o.status}`} onClick={onOpen}>
        <span className="cr-thumbs">{drinks.slice(0, THUMBS).map((p) => <Thumb key={p.id} p={p} />)}</span>
        <span className="cr-who">
          <b>{[w.no, w.name].filter(Boolean).join(' · ')}</b>
          <span>{contents(o)}</span>
        </span>
        <span className="cr-end"><b>{tenge(o.total)}</b><span>{almaty(o.at).hm} · {o.here ? 'здесь' : 'с собой'}</span></span>
        <Chip s={o.status} />
      </button>
    </li>
  )
}

function DayOrders(on: OrdersProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const all = list(), day = dayOf(all), wait = waiting(all, serverNow()), rest = all.filter((o) => !wait.includes(o))
  const { pending } = getStatus() // ../Staff.tsx draws the tab again when it changes
  const open = all.find((x) => x.id === openId)
  return (
    <>
      <div className="ord-list cr-list">
        <dl className="cr-sums">
          <div><dt>Заказы</dt><dd>{day.orders}</dd></div>
          <div><dt>Напитки</dt><dd>{day.cups}</dd></div>
          <div><dt>Сумма</dt><dd>{tenge(day.total)}</dd></div>
        </dl>
        {/* the kiosk may not read orders back, so it never hears of a cancellation made in the admin */}
        {day.orders > 0 && <p className="cr-hint">Принято на этом iPad. Если заказ отменил владелец, здесь он ещё считается.</p>}
        {pending > 0 && <p className="cr-hint">Не отправлено в отчёт: {pending}. Киоск отправит сам, когда будет связь.</p>}
        {wait.length > 0 && (
          <section className="cr-wait" aria-label="Не приняты">
            <h2>Не приняты: {wait.length}</h2>
            <p>Гость ушёл с экрана раньше, чем заказ приняли. Если гость ждёт, откройте заказ и нажмите «Принять».</p>
            <ul>{wait.map((o) => <Row key={o.id} o={o} onOpen={() => setOpenId(o.id)} />)}</ul>
          </section>
        )}
        {rest.length > 0 && (
          <section aria-label="Заказы за сегодня">
            <h2>Сегодня</h2>
            <ul>{rest.map((o) => <Row key={o.id} o={o} onOpen={() => setOpenId(o.id)} />)}</ul>
          </section>
        )}
        {!all.length && <p className="cr-none">Сегодня заказов ещё не было</p>}
      </div>
      {open && <OrderDetail key={open.id} o={open} {...on} onBack={() => setOpenId(null)} />}
    </>
  )
}

const Goods: StaffSkin['Stop'] = ({ busy, save }) => {
  const { isOff, flip } = useStop(save)
  const [day] = useState(() => dayOf(list())) // no order comes in while this screen is open
  const row = (kind: 'product' | 'modifier', id: string, name: string, menuOff: boolean, sold: number, note: string, p?: Product) => {
    const key = `${kind}:${id}`, off = isOff(key, menuOff)
    return (
      <li key={key}>
        <button type="button" role="switch" aria-checked={!off} aria-busy={busy === key || undefined} disabled={!!busy && busy !== key}
          className={`cr-good ${off ? 'is-off' : ''} ${p ? '' : 'is-mod'}`} onClick={() => void flip(kind, id, name, off)}>
          {p && <Thumb p={p} />}
          <span className="cr-who"><b>{name}</b><span>{off ? 'Сегодня нет' : note}</span></span>
          {sold > 0 && <span className="cr-sold">{sold}</span>}
          <i className="cr-switch" aria-hidden="true" />
        </button>
      </li>
    )
  }
  const sizes = (id: string) => (day.drinks.get(id)?.sizes ?? []).flatMap(([ml, n]) => (ml ? `${ml}\u00a0мл\u00a0×\u00a0${n}` : [])).join(', ')
  return (
    <div className="ord-list cr-list">
      <p className="cr-hint">Число показывает, сколько продано сегодня. Если что-то закончилось, выключите. Гости не смогут это заказать, пока вы не включите снова.</p>
      {CATS.map((c) => {
        const ps = PRODUCTS.filter((p) => p.cat === c.id)
        return ps.length > 0 && (
          <section key={c.id} aria-label={c.name.ru}>
            <h2>{c.name.ru}</h2>
            <ul className="cr-goods">{ps.map((p) => row('product', p.id, p.name.ru, !!p.off, day.drinks.get(p.id)?.qty ?? 0, sizes(p.id) || 'Есть', p))}</ul>
          </section>
        )
      })}
      {(Object.keys(GROUPS) as GroupId[]).map((g) => {
        const ms = MODS.filter((m) => m.group === g)
        return ms.length > 0 && (
          <section key={g} aria-label={`Добавки: ${GROUPS[g].name.ru}`}>
            <h2>Добавки · {GROUPS[g].name.ru}</h2>
            <ul className="cr-goods">{ms.map((m) => row('modifier', m.id, m.name.ru, !!m.off, day.mods.get(m.id) ?? 0, 'Есть'))}</ul>
          </section>
        )
      })}
    </div>
  )
}

const SKIN: StaffSkin = {
  title: 'Бариста', tabs: [['orders', 'Заказы'], ['stop', 'Позиции'], ['hours', 'Режим работы']], hint: 'Экран бариста',
  saving: 'Сохраняю…', Orders: DayOrders, Stop: Goods, Hours: ShiftTab,
}
const DEMO: StaffSkin = __FAKE__ ? { ...SKIN, hint: 'Это превью, PIN 4321' } : SKIN // DEV_PIN of src/dev/fakeDb.ts

export function Crew({ tint, status, signedOut, demo, deps, inert, onClose }: { tint: CSSProperties; status: KioskStatus; signedOut: boolean; demo: boolean; deps: AcceptDeps; inert: boolean; onClose: () => void }) {
  return (
    <div className="nx-crew" style={tint} inert={inert || undefined}>
      <Staff status={status} signedOut={signedOut} onClose={onClose} onAccept={(e) => acceptLate(e, deps)} skin={demo ? DEMO : SKIN} />
    </div>
  )
}

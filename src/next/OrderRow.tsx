// What the barista's screen (Crew.tsx) and the owner's admin (../admin/Orders.tsx) both show of a day: its three numbers and an
// order in a line. The look of both is crew.css.
import './crew.css'
import { tenge, type Product } from '../data'
import type { Status } from '../orders'
import { Chip } from '../StaffOrders'
import { Cut } from './Cut'
import { useLook } from './looks'
import { dye } from './palette'
import { standing } from './stand'

const THUMBS = 3

/** A drink in a round picture. */
export const Thumb = ({ p }: { p: Product }) => {
  const look = useLook().id
  return <span className="nx-dot" style={{ ...dye(look, p), ...standing(p) }} aria-hidden="true"><Cut p={p} small /></span>
}

export const Sums = ({ orders, cups, total }: { orders: number; cups: number; total: number }) => (
  <dl className="cr-sums">
    <div><dt>Заказы</dt><dd>{orders}</dd></div>
    <div><dt>Напитки</dt><dd>{cups}</dd></div>
    <div><dt>Сумма</dt><dd>{tenge(total)}</dd></div>
  </dl>
)

/** WHO: its number and the name given. WHAT: what to make. WHEN: the time, and whether it is drunk here. */
export const OrderRow = ({ drinks, who, what, sum, when, status, onOpen }: {
  drinks: Product[]; who: string; what: string; sum: number; when: string; status: Status; onOpen: () => void
}) => (
  <li>
    <button type="button" className={`cr-row is-${status}`} onClick={onOpen}>
      <span className="cr-thumbs">{drinks.slice(0, THUMBS).map((p) => <Thumb key={p.id} p={p} />)}</span>
      <span className="cr-who"><b>{who}</b><span>{what}</span></span>
      <span className="cr-end"><b>{tenge(sum)}</b><span>{when}</span></span>
      <Chip s={status} />
    </button>
  </li>
)

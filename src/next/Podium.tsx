// A drink as the guest sees it, inside another page: on its podium, and on its tile of the menu. The kiosk's own parts, so
// what the admin shows before saving is what the iPad will show.
import './next.css'
import './sloi.css' // its letters
import './steklo.css'
import './podium.css'
import { useRef, type CSSProperties } from 'react'
import { UI, tenge, type Product } from '../data'
import { discounted } from '../discount'
import { Cut } from './Cut'
import { dye } from './palette'
import { set } from './pics'
import { hasSet } from './sets'
import { poseOf, standing } from './stand'
import { Studio } from './Studio'

export function Podium({ p, className = '' }: { p: Product; className?: string }) {
  const cup = useRef<HTMLDivElement>(null)
  return (
    <div className={`nx look-steklo nx-podium ${className}`} style={dye('steklo', p)} aria-hidden="true">
      <Studio on shelf={[{ p, at: 0, kind: 'now' }]} cupRef={cup} onCamera={() => {}}>
        <div className="nx-cup now" data-pose={hasSet(p) ? 'own' : poseOf(p)} style={{ '--dir': 1, '--at': 0, ...standing(p), ...(hasSet(p) && { '--shade': `url(${set(`${p.id}-cast`)})` }) } as CSSProperties}>
          <div className="nx-shadow" />
          <div className="nx-size"><Cut p={p} /></div>
        </div>
      </Studio>
    </div>
  )
}

/** Its small picture, as on its tile. */
export const Face = ({ p }: { p: Product }) => <span className="look-steklo nx-face" style={dye('steklo', p)} aria-hidden="true"><Cut p={p} small /></span>

/** pct: the discount now. */
export function Tile({ p, pct = 0 }: { p: Product; pct?: number }) {
  const price = p.sizes[0]?.price ?? 0, sign = p.off ? null : pct > 0 ? `−${pct}%` : p.badge ? UI[p.badge].ru : null
  return (
    <div className={`nx-tile ${p.off ? 'off' : ''}`} style={dye('steklo', p)}>
      <div className="nx-pick">
        <span className="nx-pic"><Cut p={p} small /></span>
        <span className="nx-tname">{p.name.ru}</span>
        <span className="nx-tprice">{p.off ? UI.soldOut.ru : <>{tenge(discounted(price, pct))}{pct > 0 && <s>{tenge(price)}</s>}</>}</span>
      </div>
      {sign && <span className="nx-badge">{sign}</span>}
      {!p.off && <span className="nx-plus" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg></span>}
    </div>
  )
}

// The things of the New Year look (season.ts) that stand on the guest's screens: fir branches in the corners, frost, lights,
// the snow under a drink. They are only looked at: nothing here takes a finger.
import './newyear.css'
import { useEffect, useState, type CSSProperties } from 'react'
import { ny } from './nypics'
import { poseOf, type Pose } from './stand'
import type { Product } from '../data'

type At = readonly (readonly [number, number])[]
// where the lamps are in the pictures, % of their width and height, from the render
const LAMPS: Record<'l' | 'r', At> = { l: [[51.7, 17.2], [12.1, 39.6], [0.5, 30.1], [34.7, 46.0], [20.6, 13.8], [24.9, 33.0], [-0.4, 11.6], [32.6, 23.8]], r: [[88.9, 0.1], [48.6, 20.7], [95.9, 8.9], [58.9, 0.2], [35.1, 28.5], [86.8, 21.1]] }
const ON_MANTEL: At = [[-0.2, 50.1], [4.1, 46.1], [8.5, 51.0], [12.9, 47.9], [17.2, 44.4], [21.6, 56.8], [26.0, 39.7], [30.3, 51.5], [34.7, 51.6], [39.1, 53.7], [43.5, 42.8], [47.8, 42.6], [52.2, 40.5], [56.5, 35.7], [60.9, 41.6], [65.3, 44.9], [69.7, 52.1], [74.0, 35.1], [78.4, 40.4], [82.8, 47.0], [87.1, 48.1], [91.5, 34.5], [95.9, 38.0], [100.2, 34.1]]
const Glows = ({ at }: { at: At }) => <>{at.map(([x, y], i) => <i key={i} className="ny-glow" style={{ left: `${x}%`, top: `${y}%`, '--n': i % 4 } as CSSProperties} />)}</>

/** Branches that hang from the two upper corners. */
export const Branches = ({ className = '' }: { className?: string }) => (
  <div className={`ny-branches ${className}`} aria-hidden="true">
    {(['l', 'r'] as const).map((s) => <div key={s} className={s}><img src={ny(`corner-${s}`)} alt="" draggable={false} /><Glows at={LAMPS[s]} /></div>)}
  </div>
)

const DROPS = 13
/** A string of lamps from edge to edge, hanging in three bows. late: lit when the screen it hangs on has come. */
export function Lights({ className = '', late = false }: { className?: string; late?: boolean }) {
  const come = useLanded()
  if (late && !come) return null
  const y = (t: number) => 16 + 62 * Math.sin(Math.PI * ((t * 3) % 1 || (t === 1 ? 1 : 0))) ** 0.85
  return (
    <div className={`ny-lights ${className}`} aria-hidden="true">
      <svg viewBox="0 0 300 100" preserveAspectRatio="none"><path d="M0 14Q50 112 100 14T200 14" /><path d="M200 14Q250 112 300 14" /><path d="M100 14Q150 112 200 14" /></svg>
      {Array.from({ length: DROPS }, (_, i) => { const t = (i + 0.5) / DROPS; return <span key={i} style={{ left: `${t * 100}%`, top: `${y(t)}%`, '--n': i % 4 } as CSSProperties}><i className="ny-glow" /><img src={ny('lamp')} alt="" draggable={false} /></span> })}
    </div>
  )
}

/** A fir garland with snow on it along the edge of the menu. */
export const Mantel = () => <div className="ny-mantel" aria-hidden="true"><img src={ny('mantel')} alt="" draggable={false} /><Glows at={ON_MANTEL} /></div>

const LANDED_MS = 700
/** Everything that glows is a layer of its own for Safari. Two dozen of them made at the very tap held up the picture the guest had tapped for. */
function useLanded() {
  const [come, setCome] = useState(false)
  useEffect(() => { const t = setTimeout(() => setCome(true), LANDED_MS); return () => clearTimeout(t) }, [])
  return come
}

const RING = 11, TURN_S = 26
/** What lies around the podium of a drink's set: snow, gifts, and a string of lamps that goes round and round it (now: this
 *  drink is on the stage). In the world's px (Studio.tsx), its middle at the middle of the podium's top. */
export function Around({ p, now }: { p: Product; now: boolean }) {
  const pose = poseOf(p)
  return (
    <>
      <img src={ny(`floor-${pose}`)} alt="" draggable={false} className={`ny-floor ${pose}`} />
      {now && <Ring pose={pose} />}
    </>
  )
}
function Ring({ pose }: { pose: Pose }) {
  return useLanded() && <div className={`ny-ring ${pose}`} style={{ '--turn': `${TURN_S}s` } as CSSProperties}>
    <svg viewBox="-360 -20 720 320"><path d={arc(pose)} /></svg>
    {Array.from({ length: RING }, (_, i) => <span key={i} style={{ '--n': i % 4, animationDelay: `${(-TURN_S * i) / RING}s` } as CSSProperties}><i className="ny-glow" /><img src={ny('lamp')} alt="" draggable={false} /></span>)}
  </div>
}
const arc = (pose: string) => { const [ry, y] = pose === 'low' ? [59, 46] : pose === 'mid' ? [165, 41] : [245, 33]; return `M-338 ${y}A338 ${ry} 0 0 0 338 ${y}` }

/** The tree far behind the drinks, out of focus. Its lamps take turns. */
export const Tree = () => <div className="ny-tree" aria-hidden="true"><img src={ny('tree')} alt="" draggable={false} /><img src={ny('bokeh-a')} alt="" draggable={false} /><img src={ny('bokeh-b')} alt="" draggable={false} /></div>

/** Snow under a drink on a small picture of it. */
export const Drift = () => <i className="ny-drift" aria-hidden="true" />

/** The gold cap of a glass ball: a drink in the tray hangs there like one. */
export const BallCap = () => <svg className="ny-ballcap" viewBox="0 0 24 18" aria-hidden="true"><circle cx="12" cy="4.6" r="3.4" /><path d="M6 8.500h12l1.400 8.500a14 6 0 0 0-14.800 0z" /></svg>

/** A closed gift, and its parts once it is opened (Shot.tsx). name: whose it is, on the tag. */
export const Gift = ({ name }: { name: string }) => (
  <div className="ny-gift" aria-hidden="true">
    <i className="back" /><i className="front" /><i className="lid" />
    {name && <b className="ny-tag">{name}</b>}
  </div>
)

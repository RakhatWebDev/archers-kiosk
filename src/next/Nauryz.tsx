// The things of the Nauryz look (season.ts): the kiosk stands inside a yurt. They are only looked at: nothing here takes a finger.
// The words: шаңырақ the round top that lets the sun in, кереге the lattice of the wall, уық the poles of the roof, басқұр the woven
// band between them, желбау the bands with tassels that hang from the top, сандық the painted chest.
import './nauryz.css'
import { nz } from './nzpics'
import { POSES, type Pose } from './stand'

/** The yurt around the podium, from each of the three heights (stand.ts), with the sun through its top lying as a round on the wall. It is
 *  one for all the drinks and lets nothing through, so there is no other picture under it and nothing to mix: that is what the iPad
 *  is slow at. Which of the three is seen, and how large, goes with the shelf (Stage.tsx). */
export const Yurt = ({ pose }: { pose: Pose }) => <>
  {POSES.map((p) => <img key={p} src={nz(`yurt-${p}`)} alt="" draggable={false} data-pose={p} className="nx-ground nz-yurt" />)}
  {pose === 'low' && <i className="nz-sun" />}
</>

/** Woven bands that hang in the two upper corners. */
export const Hangings = ({ className = '' }: { className?: string }) => (
  <div className={`nz-hangings ${className}`} aria-hidden="true">
    {(['l', 'r'] as const).map((s) => <div key={s} className={s}><img src={nz(`corner-${s}`)} alt="" draggable={false} /></div>)}
  </div>
)

/** The woven band along the edge of the menu. */
export const Baskur = () => <div className="nx-edge nz-edge" aria-hidden="true"><img src={nz('edge')} alt="" draggable={false} /></div>

/** A strip of it under a drink on a small picture. */
export const Hem = () => <i className="nz-hem" aria-hidden="true" />

/** A closed chest, and its parts once it is opened (Shot.tsx). name: whose it is, on the tag. */
export const Chest = ({ name }: { name: string }) => (
  <div className="nx-box nz-chest" aria-hidden="true">
    <i className="back" /><i className="front" /><i className="lid" />
    {name && <b className="nx-tag">{name}</b>}
  </div>
)

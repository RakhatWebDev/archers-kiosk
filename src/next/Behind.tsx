// What stands behind a drink outside the canvas (looks.ts): a block of the quilt, the layers in the glass, the shop's lit
// ring and its sticker, or nothing where the tile's own CSS does it.
import { memo, useEffect, useRef, type CSSProperties } from 'react'
import { PRODUCTS, serverNow, type CatId, type Product } from '../data'
import { reduced } from '../fx/loop'
import { Cut, SignArt } from './Cut'
import { useLook } from './looks'
import { dye, dyeAt } from './palette'
import { Block, Band as QuiltBand } from './Quilt'
import { SIGNS, signById, visits } from './signs'
import { SLOGAN } from './texts'

/** Three waves, one over another: the drink in the glass. The ground is the foam, the last wave the bottom. */
const Layers = () => (
  <svg className="nx-layers" viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
    <path className="nl1" d="M0 34C14 29 26 29 42 34S74 40 90 34S112 30 120 33V101H0z" />
    <path className="nl2" d="M0 60C10 65 24 66 38 60S66 52 82 58S108 66 120 60V101H0z" />
    <path className="nl3" d="M0 82C16 77 30 78 46 83S78 88 94 82S114 78 120 81V101H0z" />
  </svg>
)

/** The sun of the rock: a pale pecked disc with dots and rays, every edge a little off, as a stone leaves it. A cup of any
 *  colour stands out against it («Тамғалы»). */
const wob = (i: number, k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1) // the same crooked line every time
const ring = (n: number, r: number, off: number, k: number) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, q = r + wob(i, k) * off
  return [Math.cos(a) * q, Math.sin(a) * q].map((v) => v.toFixed(1)).join(' ')
})
const DISC = `M${ring(72, 73, 1.1, 1).join('L')}z`
const DOTS = ring(30, 80.5, 0.7, 2).map((c) => `M${c}h.01`).join('')
const RAYS = Array.from({ length: 30 }, (_, i) => {
  const a = ((i + 0.5) / 30) * Math.PI * 2, from = 80, to = (i % 2 ? 91 : 97) + wob(i, 3) * 2
  return `M${(Math.cos(a) * from).toFixed(1)} ${(Math.sin(a) * from).toFixed(1)}L${(Math.cos(a) * to).toFixed(1)} ${(Math.sin(a) * to).toFixed(1)}`
}).join('')
export const Sun = () => (
  <svg className="nx-sun" viewBox="-100 -100 200 200" aria-hidden="true"><path className="disc" d={DISC} /><g><path className="dots" d={DOTS} /><path className="rays" d={RAYS} /></g></svg>
)

export function Behind({ cat }: { cat: CatId }) {
  const look = useLook().id
  return look === 'kurak' ? <Block cat={cat} /> : look === 'sloi' ? <Layers /> : look === 'tamgaly' ? <Sun /> : null
}

/** The shop's round sign, with the cup where the drawing is: a ring of dark lacquer with the light behind it («Свет»), or
 *  the white sticker of the paper cup («Стакан»). The words are the sign's own. */
export const Ring = ({ sticker = false }: { sticker?: boolean }) => (
  <svg className="nx-ring" viewBox="-100 -100 200 200" aria-hidden="true">
    <path id="nx-arc-top" d="M-82.5 0A82.5 82.5 0 0 1 82.5 0" fill="none" /><path id="nx-arc-low" d="M-92 0A92 92 0 0 0 92 0" fill="none" />
    {sticker ? <><circle r="99" /><circle r="75.5" className="thin" /></> : <circle r="88" className="band" />}
    <text className="big"><textPath href="#nx-arc-top" startOffset="50%">ARCHER’S COFFEE</textPath></text>
    <text className="low"><textPath href="#nx-arc-low" startOffset="50%">{SLOGAN}</textPath></text>
    <circle cx="-87.5" cy="6" r="2.4" className="dot" /><circle cx="87.5" cy="6" r="2.4" className="dot" />
  </svg>
)

/** For the gift of the fifth visit: paper in the kiosk's own colours, once. */
export const Confetti = () => (
  <span className="nx-confetti" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ '--a': `${(i * 137) % 360}deg`, '--d': `${90 + ((i * 53) % 110)}px`, '--w': `${(i * 29) % 160}ms`, background: ['#E4492F', '#F2B24A', '#fff', '#8FB65A', '#F1C3CE'][i % 5] } as CSSProperties} />)}</span>
)

/** The hearts and sparks of the shop's stories, around the sticker. */
export const Sparks = () => (
  <div className="nx-sparks" aria-hidden="true">
    {['h', 's', 's', 'h', 's'].map((k, i) => (
      <svg key={i} viewBox="0 0 24 24" className={k}>{k === 'h' ? <path d="M12 20.5C5 15.4 2.6 12 2.6 8.500A4.9 4.9 0 0 1 12 6.700A4.9 4.9 0 0 1 21.4 8.500C21.4 12 19 15.4 12 20.500z" /> : <path d="M12 1C12.8 8.6 15.4 11.2 23 12C15.4 12.8 12.8 15.4 12 23C11.2 15.4 8.6 12.8 1 12C8.6 11.2 11.2 8.6 12 1z" />}</svg>
    ))}
  </div>
)

/** The beasts of the rock, always on their way. The guests' signs of the week walk first, so a guest meets the own one.
 *  gait: changes with the drink, and the herd breaks into a gallop. */
export const Herd = memo(function Herd({ gait = '' }: { gait?: string }) {
  const row = useRef<HTMLDivElement>(null)
  const first = useRef(gait)
  useEffect(() => {
    if (first.current === gait || reduced()) return
    first.current = gait
    const all = row.current?.getAnimations({ subtree: true }) ?? []
    all.forEach((a) => a.updatePlaybackRate(a.effect?.getComputedTiming().duration === 640 ? 2.4 : 9))
    const tm = setTimeout(() => all.forEach((a) => a.updatePlaybackRate(1)), 950)
    return () => { clearTimeout(tm); all.forEach((a) => a.updatePlaybackRate(1)) }
  }, [gait])
  const seen = [...new Set(visits(serverNow()).map((v) => v.sign))].slice(0, 6).map(signById)
  const beasts = [...new Set([...seen, ...['deer', 'horse', 'argali', 'camel', 'leopard', 'bull', 'wolf'].map(signById)])].slice(0, 9)
  return (
    <div className="nx-herd" aria-hidden="true">
      <div ref={row}>{[0, 1].map((k) => beasts.map((s, i) => <span key={`${k}${s.id}`} style={{ '--i': i } as CSSProperties}><SignArt sign={s} /></span>))}</div>
    </div>
  )
})

/** The head of a step of the order. of: the drinks in it. */
export function Band({ of }: { of?: readonly Product[] }) {
  const look = useLook().id
  if (look === 'kurak') return <QuiltBand of={of} />
  const some = of?.length ? of : ['cappuccino', 'lem-raspberry', 'matchalatte', 'raf', 'tropic-archer', 'mocha'].flatMap((id) => PRODUCTS.filter((p) => p.id === id))
  if (look !== 'sloi' && look !== 'tamgaly') return <div className="nx-band" aria-hidden="true">{some.slice(0, 7).map((p, i) => <span key={i} style={{ ...dye(look, p), '--k': i } as CSSProperties}><Cut p={p} small /></span>)}</div>
  return <div className="nx-band" style={of?.[0] ? dye(look, of[0]) : dyeAt(look, look === 'sloi' ? 0 : 3)} aria-hidden="true">{look === 'sloi' ? <Layers /> : <Herd />}</div>
}

export const Present = () => (
  <svg className="nx-present" viewBox="0 0 48 48" aria-hidden="true">
    <path className="box" d="M8 22h32v18a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z" /><path className="tie" d="M21 22h6v21h-6z" />
    <g><path className="box" d="M7 13h34a2 2 0 0 1 2 2v7H5v-7a2 2 0 0 1 2-2z" /><path className="tie" d="M21 13h6v9h-6z" /><path className="bow" d="M24 12c-3-7-11-9-12-5s6 5 12 5c6 0 13-1 12-5s-9-2-12 5z" /></g>
  </svg>
)

/** The guest's visits in a row, today's one last: patches, layers in a glass, signs on the rock, or the cups themselves:
 *  on the guest's own shelf, in a lamp, on a sticker, in a window. */
export function Trail({ of, all, gift }: { of: readonly { pid: string; sign: string }[]; all: number; gift: boolean }) {
  const look = useLook().id
  return Array.from({ length: all }, (_, i) => {
    const v = of[i], p = v && PRODUCTS.find((q) => q.id === v.pid)
    return (
      <i key={i} className={v ? 'on' : ''} style={dyeAt(look, i)}>
        {!v && gift && i === all - 1 && <Present />}
        {v && (look === 'kurak' ? <Block cat={PRODUCTS[(i * 7) % PRODUCTS.length].cat} /> : look === 'tamgaly' ? <SignArt sign={SIGNS.find((s) => s.id === v.sign) ?? signById(v.sign)} /> : look === 'sloi' ? null : p && <Cut p={p} small />)}
      </i>
    )
  })
}

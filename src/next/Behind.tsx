// What stands behind a drink outside the canvas, one for every look (looks.ts): a block of the quilt, the layers in the
// glass, or nothing where the wall and the rock are the tile's own (vitrina.css, tamgaly.css).
import { memo, useEffect, useRef, type CSSProperties } from 'react'
import { PRODUCTS, serverNow, type CatId, type Product } from '../data'
import { reduced } from '../fx/loop'
import { Cut, SignArt } from './Cut'
import { useLook } from './looks'
import { dye, dyeAt } from './palette'
import { Block, Band as QuiltBand } from './Quilt'
import { SIGNS, signById, visits } from './signs'

/** Three waves, one over another: the drink in the glass. The ground is the foam, the last wave the bottom. */
const Layers = () => (
  <svg className="nx-layers" viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
    <path className="nl1" d="M0 34C14 29 26 29 42 34S74 40 90 34S112 30 120 33V101H0z" />
    <path className="nl2" d="M0 60C10 65 24 66 38 60S66 52 82 58S108 66 120 60V101H0z" />
    <path className="nl3" d="M0 82C16 77 30 78 46 83S78 88 94 82S114 78 120 81V101H0z" />
  </svg>
)

export function Behind({ cat }: { cat: CatId }) {
  const look = useLook().id
  return look === 'kurak' ? <Block cat={cat} /> : look === 'sloi' ? <Layers /> : null
}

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
  if (look === 'vitrina') return <div className="nx-band" aria-hidden="true">{some.slice(0, 7).map((p, i) => <span key={i} style={{ '--k': i } as CSSProperties}><Cut p={p} small /></span>)}</div>
  return <div className="nx-band" style={of?.[0] ? dye(look, of[0]) : dyeAt(look, look === 'sloi' ? 0 : 3)} aria-hidden="true">{look === 'sloi' ? <Layers /> : <Herd />}</div>
}

/** The guest's visits in a row, today's one last: patches, layers in a glass, cups on the guest's own shelf, or signs on
 *  the rock. */
export function Trail({ of, all }: { of: readonly { pid: string; sign: string }[]; all: number }) {
  const look = useLook().id
  return Array.from({ length: all }, (_, i) => {
    const v = of[i], p = v && PRODUCTS.find((q) => q.id === v.pid)
    return (
      <i key={i} className={v ? 'on' : ''} style={dyeAt(look, i)}>
        {v && (look === 'kurak' ? <Block cat={PRODUCTS[(i * 7) % PRODUCTS.length].cat} /> : look === 'vitrina' ? p && <Cut p={p} small /> : look === 'tamgaly' ? <SignArt sign={SIGNS.find((s) => s.id === v.sign) ?? signById(v.sign)} /> : null)}
      </i>
    )
  })
}

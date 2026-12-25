// The patchwork outside the canvas (liquid.ts): one block a category, dyed in the drink's own four cloths. A block is six
// patches by four, sewn from one quarter mirrored both ways, so it is the same on every side of the cup in its middle.
import { memo, type CSSProperties } from 'react'
import { CATS, type CatId, type Product } from '../data'
import { dye, dyeAt } from './palette'

/** A quarter, from the block's corner to its middle. A patch is a shape and its cloths (0 the ground, 1..3 the partners):
 *  f plain; n, z two triangles, the first cloth in the corner nearest to the block's own (n) or the one beside it (z);
 *  d a diamond on a cloth. */
const QUARTER: Record<CatId, string> = {
  coffee: 'n31 z13 n12 z31 n12 f2',
  hot: 'd23 n13 n32 f1 n32 f2',
  tea: 'n13 n31 z23 n31 z32 f2',
  lemonade: 'z13 n13 n12 n31 n32 f2',
  cold: 'f3 d13 n32 d13 n12 f2',
  smoothie: 'n13 z31 z12 z13 n12 f2',
  shake: 'd31 z13 n12 d13 n32 f2',
}
const SHAPE: Record<string, string> = { n: 'M0 0H1L0 1z', z: 'M0 0H1V1z', d: 'M.5 0L1 .5L.5 1L0 .5z' }
const MIRROR = ['', 'translate(6) scale(-1 1)', 'translate(0 4) scale(1 -1)', 'translate(6 4) scale(-1)']

/** The blocks, once a page: <Block> points at them. A cloth is a variable of the element that uses the block. */
export const Motifs = memo(function Motifs() {
  return (
    <svg className="nx-motifs" aria-hidden="true">
      {CATS.map(({ id }) => (
        <symbol key={id} id={`nq-${id}`} viewBox="0 0 6 4" preserveAspectRatio="xMidYMid slice">
          {MIRROR.map((m) => (
            <g key={m} transform={m || undefined}>
              {QUARTER[id].split(' ').map(([shape, a, b], i) => (
                <g key={i} transform={`translate(${i % 3} ${Math.floor(i / 3)})`}>
                  <path d="M0 0H1V1H0z" className={`nq${b ?? a}`} />
                  {b && <path d={SHAPE[shape]} className={`nq${a}`} />}
                </g>
              ))}
            </g>
          ))}
        </symbol>
      ))}
    </svg>
  )
})

export const Block = ({ cat }: { cat: CatId }) => <svg className="nx-block" aria-hidden="true"><use href={`#nq-${cat}`} width="100%" height="100%" /></svg>

/** A strip of blocks along the top of a step: the order's own drinks, or cloths by turns when there are none. */
export function Band({ of }: { of?: readonly Product[] }) {
  return (
    <div className="nx-band" aria-hidden="true">
      {Array.from({ length: 11 }, (_, i) => {
        const p = of?.length ? of[i % of.length] : undefined
        return <span key={i} style={{ ...(p ? dye('kurak', p) : dyeAt('kurak', i)), '--k': i } as CSSProperties}><Block cat={p?.cat ?? CATS[i % CATS.length].id} /></span>
      })}
    </div>
  )
}

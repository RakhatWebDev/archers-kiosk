// The traditional bow of the steppe, lying across the screen and aimed up: the limbs bend, the horn tips lean back, and
// the string keeps its length, so the draw looks like a real one. Geometry only; Bow.tsx draws it.

export type P = [number, number]
/** Half a bow, from the grip to the tip, is LIMB units long. */
export const LIMB = 440
export const ARROW = 420
const STEPS = 44
const TIP = 0.74 // where the bending limb ends and the stiff tip (қас) starts
const rad = Math.PI / 180

const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Which way the limb runs at s (0 the grip, 1 the tip): 0° to the side, + up. */
const heading = (s: number, draw: number) =>
  16 * ease(0.03, 0.16, s) - (64 + 30 * draw) * ease(0.12, TIP, s) + 66 * ease(TIP - 0.05, TIP + 0.09, s)
const width = (s: number) => (s < 0.09 ? 17 - 2 * ease(0, 0.09, s) : s < TIP ? 15 + 4 * Math.sin(((s - 0.09) / (TIP - 0.09)) * Math.PI) - 5 * ease(0.4, TIP, s) : 10 - 4 * ease(TIP, 1, s))

function limb(draw: number): { at: P[]; n: P[] } {
  const at: P[] = [[0, 0]], n: P[] = [[0, -1]]
  let x = 0, y = 0
  for (let i = 1; i <= STEPS; i++) {
    const a = heading((i - 0.5) / STEPS, draw) * rad
    x += (Math.cos(a) * LIMB) / STEPS
    y -= (Math.sin(a) * LIMB) / STEPS
    at.push([x, y])
    n.push([-Math.sin(a), -Math.cos(a)])
  }
  return { at, n }
}

const NOCK = STEPS - 2
const HALF = limb(0).at[NOCK][0] // half the string: it is straight when the bow rests

export type Shape = { limbs: string; inlay: string; bands: string; string: string; nock: P; tip: P }
const f = (v: number) => v.toFixed(1)
const line = (a: P[]) => a.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')
const flip = (a: P[]): P[] => a.map(([x, y]) => [-x, y])

/** The bow at a draw from 0 (strung, at rest) to 1 (full). pluck: how far the loosed string still swings. */
export function bow(draw: number, pluck = 0): Shape {
  const { at, n } = limb(Math.max(0, draw))
  const side = (k: number) => at.map(([x, y], i): P => [x + n[i][0] * k * width(i / STEPS), y + n[i][1] * k * width(i / STEPS)])
  const up = side(1), down = side(-1)
  const right = [...up, ...down.toReversed()]
  const tip = at[NOCK]
  const nock: P = [0, tip[1] + Math.sqrt(Math.max(0, HALF ** 2 - tip[0] ** 2)) + pluck]
  const cut = (s: number) => { const i = Math.round(s * STEPS); return [up[i], down[i]] }
  const bands = [0.09, 0.125, TIP - 0.02, TIP + 0.02, 0.94].map(cut)
  const inlay = at.slice(Math.round(0.17 * STEPS), Math.round((TIP - 0.07) * STEPS) + 1)
  return {
    limbs: `M${line(right)}ZM${line(flip(right))}Z`,
    inlay: `M${line(inlay)}M${line(flip(inlay))}`,
    bands: bands.map((b) => `M${line(b)}M${line(flip(b))}`).join(''),
    string: `M${f(-tip[0])} ${f(tip[1])}Q${f(-tip[0] / 2)} ${f((tip[1] + nock[1]) / 2)} 0 ${f(nock[1])}Q${f(tip[0] / 2)} ${f((tip[1] + nock[1]) / 2)} ${f(tip[0])} ${f(tip[1])}`,
    nock, tip,
  }
}
export const stringLength = (s: Shape) => 2 * Math.hypot(s.tip[0], s.nock[1] - s.tip[1])

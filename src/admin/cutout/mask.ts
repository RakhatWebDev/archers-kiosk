// The picture side of the cut-out: from the network's soft 320 px mask to a clean edge at the photo's own size, and then
// where the drink's foot is. Plain arrays, no DOM (cutout.worker.ts looks and draws), so it is tested as it is.
import type { Stand } from '../../next/stand'

/** 0 is the background, 1 the drink. */
export type Mask = { w: number; h: number; d: Float32Array }
export type Rect = { x: number; y: number; w: number; h: number }

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** A part of a mask, drawn w × h. */
export function stretch(m: Mask, w: number, h: number, part: Rect = { x: 0, y: 0, w: m.w, h: m.h }): Mask {
  const d = new Float32Array(w * h), edge = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
  for (let y = 0; y < h; y++) {
    const fy = edge(((y + 0.5) * part.h) / h + part.y - 0.5, m.h), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, m.h - 1), v = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = edge(((x + 0.5) * part.w) / w + part.x - 0.5, m.w), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, m.w - 1), u = fx - x0
      d[y * w + x] = (m.d[y0 * m.w + x0] * (1 - u) + m.d[y0 * m.w + x1] * u) * (1 - v) + (m.d[y1 * m.w + x0] * (1 - u) + m.d[y1 * m.w + x1] * u) * v
    }
  }
  return { w, h, d }
}

/** The largest piece of what is over t, as 0 / 1: the drink without the other things the network liked. */
export function biggest({ w, h, d }: Mask, t: number): Uint8Array {
  const mark = new Int32Array(w * h), stack = new Int32Array(w * h)
  let best = 0, size = 0, n = 0
  for (let s = 0; s < d.length; s++) {
    if (mark[s] || d[s] <= t) continue
    let top = 0, count = 0
    n++
    mark[s] = n
    stack[top++] = s
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w
      count++
      for (let q = Math.max(0, y - 1); q <= Math.min(h - 1, y + 1); q++) {
        for (let p = Math.max(0, x - 1); p <= Math.min(w - 1, x + 1); p++) {
          const j = q * w + p
          if (!mark[j] && d[j] > t) { mark[j] = n; stack[top++] = j }
        }
      }
    }
    if (count > size) { size = count; best = n }
  }
  return Uint8Array.from(mark, (v) => (n && v === best ? 1 : 0))
}

/** The box around what is over t, or null when nothing is. */
export function bounds({ w, h, d }: { w: number; h: number; d: ArrayLike<number> }, t = 0.5): Rect | null {
  let l = w, r = -1, u = h, b = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[y * w + x] <= t) continue
      if (x < l) l = x
      if (x > r) r = x
      if (y < u) u = y
      b = y
    }
  }
  return r < 0 ? null : { x: l, y: u, w: r - l + 1, h: b - u + 1 }
}

/** The mean of the (2r + 1)² square around every pixel; past the edge the edge repeats. */
function mean(s: Float32Array, w: number, h: number, r: number, tmp: Float32Array, out: Float32Array) {
  const k = 1 / (2 * r + 1)
  for (let y = 0; y < h; y++) {
    const i = y * w, z = i + w - 1
    let a = s[i] * (r + 1)
    for (let x = 0; x < r; x++) a += s[Math.min(i + x, z)]
    for (let x = 0; x < w; x++) {
      a += s[Math.min(i + x + r, z)] - s[Math.max(i + x - r - 1, i)]
      tmp[i + x] = a * k
    }
  }
  const col = new Float64Array(w)
  for (let x = 0; x < w; x++) {
    col[x] = tmp[x] * (r + 1)
    for (let y = 0; y < r; y++) col[x] += tmp[Math.min(y, h - 1) * w + x]
  }
  for (let y = 0; y < h; y++) {
    const add = Math.min(y + r, h - 1) * w, sub = Math.max(y - r - 1, 0) * w, i = y * w
    for (let x = 0; x < w; x++) {
      col[x] += tmp[add + x] - tmp[sub + x]
      out[i + x] = col[x] * k
    }
  }
}

/** The guided filter (He, Sun, Tang, 2010): the mask bends to the edges the photo has there. */
function guided(px: Uint8ClampedArray, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h, make = () => new Float32Array(n), s = make(), tmp = make()
  const over = (f: (i: number) => number, out = make()) => {
    for (let i = 0; i < n; i++) s[i] = f(i)
    mean(s, w, h, r, tmp, out)
    return out
  }
  const at = (c: number) => (i: number) => px[i * 4 + c] / 255, R = at(0), G = at(1), B = at(2)
  const mr = over(R), mg = over(G), mb = over(B), mp = over((i) => p[i])
  const a0 = over((i) => R(i) * p[i]), a1 = over((i) => G(i) * p[i]), a2 = over((i) => B(i) * p[i])
  const rr = over((i) => R(i) * R(i)), rg = over((i) => R(i) * G(i)), rb = over((i) => R(i) * B(i))
  const gg = over((i) => G(i) * G(i)), gb = over((i) => G(i) * B(i)), bb = over((i) => B(i) * B(i))
  for (let i = 0; i < n; i++) {
    // how the mask goes with the colour, over how much the colour changes: a 3 × 3 system
    const x = mr[i], y = mg[i], z = mb[i], q = mp[i]
    const c0 = a0[i] - x * q, c1 = a1[i] - y * q, c2 = a2[i] - z * q
    const a = rr[i] - x * x + eps, b = rg[i] - x * y, c = rb[i] - x * z, d = gg[i] - y * y + eps, e = gb[i] - y * z, f = bb[i] - z * z + eps
    const A = d * f - e * e, D = c * e - b * f, E = b * e - c * d, k = 1 / (a * A + b * D + c * E)
    a0[i] = k * (A * c0 + D * c1 + E * c2)
    a1[i] = k * (D * c0 + (a * f - c * c) * c1 + (b * c - a * e) * c2)
    a2[i] = k * (E * c0 + (b * c - a * e) * c1 + (a * d - b * b) * c2)
    mp[i] = q - a0[i] * x - a1[i] * y - a2[i] * z
  }
  over((i) => a0[i], mr)
  over((i) => a1[i], mg)
  over((i) => a2[i], mb)
  over((i) => mp[i], rr)
  for (let i = 0; i < n; i++) s[i] = clamp(mr[i] * R(i) + mg[i] * G(i) + mb[i] * B(i) + rr[i])
  return s
}

/** The drink's edge at the photo's own size. px: RGBA of w × h, rough: the network's mask drawn to the same size. */
export function refine(px: Uint8ClampedArray, { w, h, d: rough }: Mask): Mask {
  const r = Math.max(2, Math.round((Math.max(w, h) / 320) * 1.6)), n = w * h
  let a = guided(px, rough, w, h, r, 1e-4)
  a = guided(px, a, w, h, Math.max(2, r >> 1), 1e-5)
  // away from the edge the network is right, whatever the colours there do
  const tmp = new Float32Array(n), sure = new Float32Array(n), maybe = new Float32Array(n)
  mean(Float32Array.from(rough, (v) => (v > 0.9 ? 1 : 0)), w, h, r, tmp, sure)
  mean(Float32Array.from(rough, (v) => (v > 0.1 ? 1 : 0)), w, h, r, tmp, maybe)
  for (let i = 0; i < n; i++) {
    const v = sure[i] > 0.9999 ? 1 : maybe[i] < 1e-5 ? 0 : clamp((a[i] - 0.12) / 0.76)
    a[i] = v * v * (3 - 2 * v)
  }
  const one = Float32Array.from(biggest({ w, h, d: a }, 0.35))
  mean(one, w, h, 2, tmp, maybe) // with its own soft edge
  for (let i = 0; i < n; i++) if (maybe[i] < 1e-5) a[i] = 0
  return { w, h, d: a }
}

/** Writes the alpha into the picture. A half-transparent pixel still has the old background in it: it takes the colour of the drink next to it. */
export function unmix(px: Uint8ClampedArray, { w, h, d }: Mask) {
  const n = w * h, tmp = new Float32Array(n), s = new Float32Array(n)
  const solid = (i: number) => d[i] > 0.97
  const spread = (r: number) => [0, 1, 2, 3].map((c) => {
    for (let i = 0; i < n; i++) s[i] = solid(i) ? (c < 3 ? px[i * 4 + c] : 1) : 0
    const out = new Float32Array(n)
    mean(s, w, h, r, tmp, out)
    return out
  })
  const near = spread(3), far = spread(12)
  for (let i = 0; i < n; i++) {
    if (d[i] > 0 && !solid(i)) {
      const f = near[3][i] > 0.02 ? near : far
      if (f[3][i] > 1e-3) for (let c = 0; c < 3; c++) px[i * 4 + c] = f[c][i] / f[3][i]
    }
    px[i * 4 + 3] = Math.round(d[i] * 255)
  }
}

/** The upper or the lower end of a shape as half an ellipse, the round of a rim or of a foot seen from above. err: how badly it fits. */
function arc({ w, h, d }: Mask, top: boolean) {
  const n = Math.floor(0.45 * Math.min(w, h)), wide = new Float32Array(n), mid = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const y = top ? k : h - 1 - k
    let l = -1, r = -1
    for (let x = 0; x < w; x++) if (d[y * w + x] > 0.5) { if (l < 0) l = x; r = x }
    if (l < 0) continue
    wide[k] = r - l + 1
    mid[k] = (l + r + 1) / 2
  }
  let best = { err: Infinity, high: 0, wide: 0 }
  for (let b = 2; b < n * 0.9; b += Math.max(1, h / 200)) {
    const m = Math.floor(Math.min(n, b * 1.1 + 2)), round = (k: number) => Math.sqrt(1 - (1 - Math.min(k + 0.5, b) / b) ** 2)
    let ws = 0, ss = 0
    for (let k = 0; k < m; k++) { ws += wide[k] * round(k); ss += round(k) ** 2 }
    const full = ws / ss
    if (full < 0.3 * w) continue
    let e = 0
    for (let k = 0; k < m; k++) e += (wide[k] - full * round(k)) ** 2
    const err = Math.sqrt(e / m) / full
    if (err < best.err) best = { err, high: b, wide: full }
  }
  return { ...best, sin: best.wide ? (2 * best.high) / best.wide : 0, widths: wide, mid }
}

/** How the drink stands (stand.ts), read off its outline: from how high it was taken, how tall it is beside the others, where
 *  its foot is. The owner corrects it by eye; on the drinks of the first menu it is right for six of seven. a: trimmed to the drink. */
export function guess(a: Mask): Stand {
  const { w, h } = a, r = h / w, rim = arc(a, true), foot = arc(a, false)
  const pose = rim.err < 0.06 && rim.wide > 0.69 * w ? (rim.sin < 0.335 || (r > 1.9 && rim.sin < 0.5) ? 'low' : rim.sin < 0.68 ? 'mid' : 'high')
    : foot.err < 0.06 && r < 1.5 ? (foot.sin < 0.5 ? 'low' : foot.sin < 0.8 ? 'mid' : 'high')
      : 'low'
  // a foot that is not round (a square glass, a tray): its width a little over the ground
  const k = foot.err < 0.08 ? Math.min(foot.mid.length - 1, Math.round(foot.high)) : Math.round(0.05 * h), wide = foot.err < 0.08 ? foot.wide : foot.widths[k]
  const two = (v: number) => Math.round(v * 100) / 100
  return [pose, two(Math.min(1, 0.42 + 0.4 * r)), two(Math.min(1, Math.max(0.2, wide / w))), two(Math.max(-0.5, Math.min(0.5, foot.mid[k] / w - 0.5)))]
}

export type Flaw = 'edge' | 'small' | 'rough' | 'wide'
/** What is wrong with the photo, for the owner. box: the drink in the photo, photo: the photo's own size, rough: the network's mask. A
 *  picture the owner cut out before has neither: it is trimmed to the drink, and its edge is theirs. */
export function flaws(box: Rect, photo: { w: number; h: number } | null, rough: Mask | null): Flaw[] {
  const out: Flaw[] = []
  if (photo) {
    const m = Math.max(2, photo.w * 0.004)
    if (box.x < m || box.x + box.w > photo.w - m || box.y + box.h > photo.h - m) out.push('edge') // the top may touch: a straw, a sprig
  }
  if (box.h < 560) out.push('small')
  let sure = 0, maybe = 0
  for (const v of rough?.d ?? []) { if (v > 0.8) sure++; else if (v > 0.2) maybe++ }
  if (maybe > sure * 0.22) out.push('rough')
  if (box.w > box.h * 1.45) out.push('wide')
  return out
}

// The giant name behind the cup: one or two lines, as large as its box allows.
import type { Look } from './styles'

let ctx: CanvasRenderingContext2D | null = null
const em = (s: string, l: Look) => {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return s.length * 0.5
  ctx.font = `${l.weight} 100px "${l.face}", sans-serif`
  return ctx.measureText(s).width / 100 + s.length * l.track
}
export const LINE = 1.04

/** The split of a name into at most two lines and its font size in px for a w×h box. */
export function fit(name: string, w: number, h: number, l: Look): { lines: string[]; size: number } {
  const words = (l.upper ? name.toUpperCase() : name).split(' ')
  const splits = [[words.join(' ')], ...words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])]
  return splits
    .map((lines) => ({ lines, size: Math.min(w / Math.max(...lines.map((s) => em(s, l))), h / (lines.length * LINE)) }))
    .reduce((a, b) => (b.size > a.size * 1.05 ? b : a))
}

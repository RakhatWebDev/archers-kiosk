// Where the drink sheet's effects sit on each photo: design data, not server data (the menu rows never carry it).
// All in fractions of the product's -big photo (1600×2000), so a new shoot changes only these numbers.
//   rim   { x, y, w }     hot: centre of the cup's opening and its width — the steam leaves from here
//   glass { x, y, w, h }  cold: the glass face below the rim (top-left corner and size) — drops form and slide on it
//   tone 'light'          hot, on a bright background: warm white steam vanishes there, so it is drawn cooler and denser
import { productById } from '../data'

export type Rim = { x: number; y: number; w: number }
export type Glass = { x: number; y: number; w: number; h: number }
export type Anchor = { rim: Rim; tone?: 'light' } | { glass: Glass }

/** The drink's anchor, only on its bundled photo: an uploaded photo (products.photo set) has its cup elsewhere, so no steam or drops. */
export const anchorOf = (pid: string): Anchor | undefined => (productById[pid]?.photo ? undefined : ANCHORS[pid])

export const ANCHORS: Record<string, Anchor> = {
  espresso: { rim: { x: 0.51, y: 0.45, w: 0.27 }, tone: 'light' },
  americano: { rim: { x: 0.535, y: 0.42, w: 0.48 } },
  cappuccino: { rim: { x: 0.505, y: 0.42, w: 0.28 } },
  latte: { rim: { x: 0.52, y: 0.4, w: 0.42 } },
  raf: { rim: { x: 0.545, y: 0.28, w: 0.4 } },
  // mocha: no steam: its rim is under a cap of whipped cream before a white window: a pale veil vanishes there, a dark one reads as smoke
  flatwhite: { rim: { x: 0.5, y: 0.44, w: 0.5 } },
  hotchoc: { rim: { x: 0.52, y: 0.33, w: 0.4 } },
  // cocoa: no steam: its rim sits ~100 px under the frame's top, too little sky for a plume to show; the next shoot needs headroom
  matchalatte: { rim: { x: 0.47, y: 0.3, w: 0.4 } },
  'iced-latte': { glass: { x: 0.34, y: 0.52, w: 0.45, h: 0.3 } },
  'iced-americano': { glass: { x: 0.29, y: 0.68, w: 0.46, h: 0.19 } },
  'iced-matcha': { glass: { x: 0.35, y: 0.33, w: 0.27, h: 0.4 } },
  frappe: { glass: { x: 0.44, y: 0.36, w: 0.24, h: 0.48 } },
  glace: { glass: { x: 0.3, y: 0.36, w: 0.42, h: 0.22 } },
}

const ASPECT = 0.8 // width / height of every product photo (1600×2000 and the 480×600 card file it falls back to)

/** The photo as `object-fit: cover` lays it in a W×H box, centred: its displayed size and offset in px.
 *  A photo fraction f maps to ox + f·w across and oy + f·h down. */
export function cover(W: number, H: number, aspect = ASPECT) {
  const w = Math.max(W, H * aspect)
  const h = w / aspect
  return { w, h, ox: (W - w) / 2, oy: (H - h) / 2 }
}

/** The drink's own colour, for colour fields (m3) — from the prototype; others fall back to their art. */
export const TINT: Record<string, string> = {
  espresso: '#3B2416', americano: '#4A2A18', cappuccino: '#E3CCAE', latte: '#D2AE85', raf: '#EEDDC3', mocha: '#7A4A2E',
  flatwhite: '#B9875A', hotchoc: '#5A2E1C', matchalatte: '#A9C77D', 'tea-orange': '#D9642B', 'tea-tashkent': '#C9B44E',
  'tea-kazakh': '#B07A4E', 'red-arrow': '#C8283C', 'lem-kiwi': '#9CC94C', 'iced-latte': '#8A5A3B', 'iced-americano': '#3B2416',
  'iced-matcha': '#8DB360',
}
export const tintOf = (p: { id: string; art?: { foam?: string; c?: string[] } }) => TINT[p.id] ?? p.art?.foam ?? p.art?.c?.[p.art.c.length - 1] ?? '#650103'

/** The milk or syrup in the cup, for m5's drop. */
export const MOD_COLOR: Record<string, string> = {
  regular: '#F1E4CF', 'm-oat': '#E2CBA0', 'm-coco': '#FBF7EE', 'm-almond': '#EAD2B4', 'm-lf': '#F4EAD8',
  's-vanilla': '#EBCF7E', 's-caramel': '#CB832C', 's-salted': '#A9622A', 's-hazel': '#8B5630', 's-coco': '#F4EEDC',
  'e-milk': '#F1E4CF', 'e-lemon': '#F2D64B',
}

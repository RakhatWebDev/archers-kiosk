// Ported from the kiosk's src/fx/anchors.ts: where the drink sheet's effects sit on each -big photo (fractions of 1600x2000).
//   rim { x, y, w } hot: the cup's opening; glass { x, y, w, h } cold: the glass face; tone 'light': steam over a bright ground
export const ANCHORS = {
  espresso: { rim: { x: 0.51, y: 0.45, w: 0.27 }, tone: 'light' },
  americano: { rim: { x: 0.535, y: 0.42, w: 0.48 } },
  cappuccino: { rim: { x: 0.505, y: 0.42, w: 0.28 } },
  latte: { rim: { x: 0.52, y: 0.4, w: 0.42 } },
  raf: { rim: { x: 0.545, y: 0.28, w: 0.4 } },
  flatwhite: { rim: { x: 0.5, y: 0.44, w: 0.5 } },
  hotchoc: { rim: { x: 0.52, y: 0.33, w: 0.4 } },
  matchalatte: { rim: { x: 0.47, y: 0.3, w: 0.4 } },
  'iced-latte': { glass: { x: 0.34, y: 0.52, w: 0.45, h: 0.3 } },
  'iced-americano': { glass: { x: 0.29, y: 0.68, w: 0.46, h: 0.19 } },
  'iced-matcha': { glass: { x: 0.35, y: 0.33, w: 0.27, h: 0.4 } },
  frappe: { glass: { x: 0.44, y: 0.36, w: 0.24, h: 0.48 } },
  glace: { glass: { x: 0.3, y: 0.36, w: 0.42, h: 0.22 } },
};

const ASPECT = 0.8;

/** The photo as object-fit: cover lays it in a W x H box, centred: its displayed size and offset in px. */
export function cover(W, H, aspect = ASPECT) {
  const w = Math.max(W, H * aspect);
  const h = w / aspect;
  return { w, h, ox: (W - w) / 2, oy: (H - h) / 2 };
}

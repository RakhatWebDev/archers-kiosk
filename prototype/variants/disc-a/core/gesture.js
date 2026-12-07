// Drags that track the finger 1:1 (PLAN principle 3): 10 px hysteresis, then the element moves exactly with the finger
// from where tracking started (no jump of the 10 px), with velocity, Apple's momentum projection and rubber-banding.
// All coordinates are STAGE px (the 820 x 1180 kiosk), whatever the window scale.
// Moves and lifts are read on window, so it works with pointer capture, without it, and with the tour's scripted events.
//
//   const off = drag(photo, {
//     axis: 'x',                                   // 'x' | 'y' | 'both'; a drag along the other axis is let go (scroll)
//     start(g) { },                                // after the hysteresis; g = { x, y, dx, dy, vx, vy, e }
//     move(g) { el.style.translate = `${g.dx}px` },
//     end(g) { if (g.cancelled) …; const to = g.dx + project(g.vx) },
//     down(g) { }, tap(g) { },                     // optional: a press, and a press that never became a drag
//   })
//   off()                                          // remove the listeners
import { toStage } from './motion.js';

/** Where a release at v px/s would coast to, with the iOS deceleration rate (UIScrollView .normal). Same as src/gesture.ts. */
export const project = (v, d = 0.998) => ((v / 1000) * d) / (1 - d);

/** An overdrag of o px moves about c·o at first, harder the further it goes, never past dim. Same as src/gesture.ts. */
export const rubberband = (o, dim, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o));

/** Rubber-band a value outside [min, max]; inside it passes through. */
export const band = (v, min, max, dim) => (v < min ? min + rubberband(v - min, dim) : v > max ? max + rubberband(v - max, dim) : v);

/** The snap point nearest to where a release at pos with velocity v would coast. */
export const snap = (points, pos, v = 0) => {
  const aim = pos + project(v);
  return points.reduce((a, b) => (Math.abs(b - aim) < Math.abs(a - aim) ? b : a));
};

export const SLOP = 10;

export function drag(el, { axis = 'both', threshold = SLOP, down, start, move, end, tap } = {}) {
  let g = null;

  function sample(e) {
    const p = toStage(e.clientX, e.clientY);
    const t = e.timeStamp || performance.now();
    g.samples.push({ x: p.x, y: p.y, t });
    while (g.samples.length > 2 && t - g.samples[0].t > 100) g.samples.shift(); // the last 100 ms decide the speed
    const a = g.samples[0], z = g.samples[g.samples.length - 1], dt = Math.max(1, z.t - a.t);
    g.vx = ((z.x - a.x) / dt) * 1000;
    g.vy = ((z.y - a.y) / dt) * 1000;
    g.x = p.x;
    g.y = p.y;
    return p;
  }
  const view = (e, extra) => ({ x: g.x, y: g.y, dx: g.x - g.x0, dy: g.y - g.y0, vx: g.vx, vy: g.vy, e, ...extra });

  function onDown(e) {
    if (g || (e.button ?? 0) > 0 || e.isPrimary === false) return;
    const p = toStage(e.clientX, e.clientY);
    g = { id: e.pointerId, sx: p.x, sy: p.y, x0: p.x, y0: p.y, x: p.x, y: p.y, vx: 0, vy: 0, on: false, samples: [{ x: p.x, y: p.y, t: e.timeStamp || performance.now() }] };
    down?.(view(e));
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
  }
  function onMove(e) {
    if (!g || e.pointerId !== g.id) return;
    const p = sample(e);
    if (!g.on) {
      const ax = Math.abs(p.x - g.sx), ay = Math.abs(p.y - g.sy);
      if (Math.max(ax, ay) < threshold) return;
      if ((axis === 'x' && ay > ax) || (axis === 'y' && ax > ay)) return finish(e, true, false); // the other axis: a scroll, not ours
      g.on = true;
      g.x0 = p.x; // tracking starts here: the element does not jump the 10 px
      g.y0 = p.y;
      try { el.setPointerCapture(e.pointerId); } catch { /* a scripted pointer has nothing to capture */ }
      start?.(view(e));
    }
    move?.(view(e));
    if (e.cancelable && e.pointerType === 'touch') e.preventDefault();
  }
  function onUp(e) {
    if (!g || e.pointerId !== g.id) return;
    sample(e);
    finish(e, e.type === 'pointercancel', true);
  }
  function finish(e, cancelled, lifted) {
    const was = g;
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    if (was.on) end?.(view(e, { cancelled }));
    else if (lifted && !cancelled) tap?.(view(e));
    g = null;
  }

  el.addEventListener('pointerdown', onDown);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    if (g) finish({}, true, false);
  };
}

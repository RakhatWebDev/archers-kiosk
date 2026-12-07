// dust · a removed cart line crumbles into ground coffee (Telegram's delete «Thanos snap», in the kiosk's palette).
//
//   import { crumble, clearDust } from '../lab/dust/dust.js'
//   const job = crumble(row, { done: () => ctx.commit({ roll: true }), layer: app.fx })
//   job.finish()     // jump to the end: the row goes (done), its dust is dropped
//   clearDust()      // a screen change: every running crumble finishes, the canvas goes
//
// done() must take the row out of the layout synchronously (default: row.remove()); the rows below then rise into the
// gap on «посадка». layer = a positioned ancestor that does not scroll with the list (default: #kiosk, else <body>);
// the canvas goes into it.
//
// How (one read pass at call time, then writes only):
//   read     the row's box, a 16 px thumbnail of each <img> (getImageData), the rects of each text run (Range), opaque
//            fills that differ from the row's own ground → ~360 particles, each in one of ten coffee/wine/cream tones
//            picked by the source pixel's lightness (reds read as wine), so it is always "ground coffee", never a rainbow.
//   0-220    the row is eaten left → right by a clip-path sweep (WAAPI); each particle is let go as the front passes it
//            and drifts left and up with turbulence, shrinking and fading (280-440 ms of life). Last grain ≈ 690 ms.
//            The clip is the one non-transform animation, on purpose: a canvas «eraser» would come loose from a row
//            that is still rising from an earlier removal; the clip rides with it. One row, 220 ms (Safari repaints it).
//   220     done(): the row leaves the layout; the rows below play translateY(h) → 0 as an additive (composite: add)
//            WAAPI animation whose easing is the «посадка» spring baked into linear(): no JS per frame, and rapid
//            removals stack (each adds its own h) without a jump.
//   canvas   one shared canvas sized to the union of the live bursts (+ room for the drift), DPR × stage scale ≤ 2, one
//            fx/loop.js loop; when the last grain dies the loop stops and the canvas is removed (0 rAF when idle).
//   reduced  the row fades 200 ms, then done(); the gap closes at once.
import { SPRING, spring, ease, reduced } from '../../motion/core/motion.js';
import { loop } from '../../motion/fx/loop.js';

const N = 360; // grains per row
const SWEEP = 220; // ms, the clip front crossing the row
const BELOW = 8; // rows below that rise; further ones are off screen in a 1180 px kiosk (≤10 moving layers)
const PAD = { l: 120, t: 80, r: 12, b: 20 }; // the canvas reaches this far past the row: the drift's room

// dark → light coffee ramp, then two wines (principle: wine + cream only, drink colours read through coffee)
const TONES = ['#1E1214', '#2B1B1E', '#3B2418', '#5A3A28', '#7A4E33', '#A88452', '#C9A97E', '#E7D9C4', '#650103', '#8A1A1C'];
const toneOf = (r, g, b) => {
  if (r > 70 && r > g * 1.6 && r > b * 1.4) return r > 150 ? 9 : 8;
  return Math.min(6, Math.floor(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * 8)); // the lightest cream would vanish on the cream page
};
/** A computed colour → [r, g, b, a]. shortcut: lab()/oklab() computed values read as ink; fine for grains. */
function rgba(s) {
  const n = (s.match(/-?[\d.]+/g) || []).map(Number);
  if (s.startsWith('rgb')) return [n[0], n[1], n[2], n[3] ?? 1];
  if (s.startsWith('color(srgb')) return [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1];
  return [43, 27, 30, 1];
}

// «посадка» baked into a CSS linear() easing (Safari 17.2+, Chrome 113+), sampled at 60 Hz with the shell's own stepper
const GAP = (() => {
  const s = { x: 0, v: 0 }, pts = [0];
  let t = 0;
  while (t < 1.5) {
    for (let i = 0; i < 4; i++) spring(s, 1, SPRING.settle.k, SPRING.settle.c, 1 / 240);
    t += 1 / 60;
    pts.push(+s.x.toFixed(4));
    if (Math.abs(1 - s.x) < 0.002 && Math.abs(s.v) < 0.05) break;
  }
  pts[pts.length - 1] = 1;
  return CSS.supports('animation-timing-function', 'linear(0, 1)')
    ? { easing: `linear(${pts.join(',')})`, duration: Math.round(t * 1000) }
    : { easing: ease.out, duration: 400 };
})();

// ---- the shared canvas ------------------------------------------------------------------------------------------
let E = null; // { layer, canvas, ctx, run, box, s, buckets: grains per tone, alive, jobs: Set }

function engine(layer) {
  if (E && E.layer !== layer) clearDust();
  if (E) return E;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;pointer-events:none;z-index:70;';
  layer.append(canvas);
  E = { layer, canvas, ctx: canvas.getContext('2d'), run: null, box: null, s: 1, buckets: TONES.map(() => []), alive: 0, jobs: new Set() };
  E.run = loop(canvas, tick);
  return E;
}

function fit(box, k) {
  const b = E.box && E.alive ? union(E.box, box) : box;
  E.box = b;
  E.s = Math.min(2, k * (devicePixelRatio || 1)); // backing px per layer px, capped at 2
  const c = E.canvas;
  Object.assign(c.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  c.width = Math.ceil(b.w * E.s);
  c.height = Math.ceil(b.h * E.s);
  E.ctx.setTransform(E.s, 0, 0, E.s, -b.x * E.s, -b.y * E.s);
}
const union = (a, b) => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

function tick(dt) {
  const { ctx, box, buckets } = E;
  ctx.clearRect(box.x, box.y, box.w, box.h);
  for (let t = 0; t < buckets.length; t++) {
    const list = buckets[t];
    if (!list.length) continue;
    ctx.fillStyle = TONES[t];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.dead) continue;
      p.t += dt;
      const age = p.t - p.delay;
      if (age < 0) continue; // the row still shows it
      const a = age / p.life;
      if (a >= 1) { p.dead = true; E.alive--; continue; }
      // wind left and up, a wobble so the grains do not fly in straight lines, a little air drag
      p.vx += (p.ax + Math.sin(p.t * 9 + p.ph) * 240) * dt;
      p.vy += (p.ay + Math.cos(p.t * 7 + p.ph) * 180) * dt;
      p.vx *= 1 - 1.2 * dt;
      p.vy *= 1 - 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const z = p.size * (1 - 0.45 * a);
      ctx.globalAlpha = 1 - a * a;
      ctx.fillRect(p.x - z / 2, p.y - z / 2, z, z);
    }
  }
  ctx.globalAlpha = 1;
  if (E.alive <= 0) teardown();
}

function teardown() {
  if (!E) return;
  E.run.stop();
  E.canvas.remove();
  E = null;
}

/** Finishes every running crumble (their rows go) and drops the dust. For a screen change. */
export function clearDust() {
  if (!E) return;
  for (const j of [...E.jobs]) j.finish();
  teardown();
}

// ---- reading the row (once, before any write) ---------------------------------------------------------------------
function sources(row, R) {
  const out = []; // { r: DOMRect, w: weight, tone(u, v) }
  const ground = (() => {
    for (let n = row; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0.5) return c;
    }
    return [255, 255, 255, 1];
  })();
  const seen = (el) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  for (const el of row.querySelectorAll('*')) {
    if (!seen(el)) continue;
    if (el instanceof HTMLImageElement) {
      const r = el.getBoundingClientRect();
      let px = null, tw = 16, th = Math.max(1, Math.round((16 * r.height) / Math.max(1, r.width)));
      try { // object-fit: cover, as the kiosk draws its photos
        const c = document.createElement('canvas');
        c.width = tw; c.height = th;
        const g = c.getContext('2d', { willReadFrequently: true });
        const sc = Math.max(tw / el.naturalWidth, th / el.naturalHeight);
        g.drawImage(el, (tw - el.naturalWidth * sc) / 2, (th - el.naturalHeight * sc) / 2, el.naturalWidth * sc, el.naturalHeight * sc);
        px = g.getImageData(0, 0, tw, th).data;
      } catch { /* not decoded or cross-origin: coffee tones */ }
      out.push({ r, w: 1.4, tone: (u, v) => {
        if (!px) return 2 + ((Math.random() * 4) | 0);
        const i = (Math.min(th - 1, (v * th) | 0) * tw + Math.min(tw - 1, (u * tw) | 0)) * 4;
        return toneOf(px[i], px[i + 1], px[i + 2]);
      } });
      continue;
    }
    const bg = rgba(getComputedStyle(el).backgroundColor);
    if (bg[3] > 0.5 && Math.abs(bg[0] - ground[0]) + Math.abs(bg[1] - ground[1]) + Math.abs(bg[2] - ground[2]) > 18) {
      const t = toneOf(bg[0], bg[1], bg[2]);
      out.push({ r: el.getBoundingClientRect(), w: 0.7, tone: () => t });
    }
  }
  // text runs: ink grains over each line box (≈ half of a line box is ink)
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n; (n = walk.nextNode());) {
    if (!n.data.trim() || !seen(n.parentElement)) continue;
    const c = rgba(getComputedStyle(n.parentElement).color);
    const t = toneOf(c[0], c[1], c[2]);
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) out.push({ r, w: 0.45, tone: () => t });
  }
  // keep what is inside the row's box
  return out.filter((s) => {
    const x = Math.max(s.r.left, R.left), y = Math.max(s.r.top, R.top);
    const w = Math.min(s.r.right, R.right) - x, h = Math.min(s.r.bottom, R.bottom) - y;
    s.box = { x, y, w, h };
    return w > 1 && h > 1;
  });
}

function grains(row, layer) {
  const L = layer.getBoundingClientRect();
  const k = L.width / (layer.offsetWidth || L.width || 1); // the stage scale (#kiosk is the only transform)
  const R = row.getBoundingClientRect();
  const src = sources(row, R);
  const area = src.reduce((a, s) => a + s.box.w * s.box.h * s.w, 0) || 1;
  const toLayer = (cx, cy) => [(cx - L.left) / k + layer.scrollLeft, (cy - L.top) / k + layer.scrollTop];
  const parts = [];
  for (const s of src) {
    const n = Math.max(1, Math.round((N * s.box.w * s.box.h * s.w) / area));
    for (let i = 0; i < n; i++) {
      const cx = s.box.x + Math.random() * s.box.w, cy = s.box.y + Math.random() * s.box.h;
      const [x, y] = toLayer(cx, cy);
      const u = (cx - s.r.left) / s.r.width, v = (cy - s.r.top) / s.r.height;
      parts.push({
        x, y, t: 0,
        delay: (((cx - R.left) / R.width) * SWEEP + Math.random() * 25) / 1000,
        life: (280 + Math.random() * 160) / 1000,
        vx: -(30 + Math.random() * 90), vy: -70 + Math.random() * 80,
        ax: -(150 + Math.random() * 200), ay: -(50 + Math.random() * 100),
        ph: Math.random() * 6.283, size: 1.8 + Math.random() * 1.6,
        tone: s.tone(u, v), dead: false,
      });
    }
  }
  const [x0, y0] = toLayer(R.left, R.top);
  const box = { x: x0 - PAD.l, y: y0 - PAD.t, w: R.width / k + PAD.l + PAD.r, h: R.height / k + PAD.t + PAD.b };
  return { parts, box, k };
}

// ---- the public call ----------------------------------------------------------------------------------------------
const live = new WeakMap(); // row → its job: a second call returns the running one

export function crumble(row, { done = () => row.remove(), layer = row.closest('#kiosk') ?? document.body } = {}) {
  if (live.has(row)) return live.get(row);
  // reads
  const next = row.nextElementSibling;
  const h = next ? next.offsetTop - row.offsetTop : row.offsetHeight;
  const below = [];
  for (let n = next; n && below.length < BELOW; n = n.nextElementSibling) below.push(n);
  const rm = reduced();
  const g = rm ? null : grains(row, layer);

  let fired = false, anim = null, mine = null;
  const job = {
    finish() {
      if (mine) for (const p of mine) if (!p.dead) { p.dead = true; E && E.alive--; }
      anim?.cancel();
      out(false);
    },
  };
  function out(rise) {
    if (fired) return;
    fired = true;
    live.delete(row);
    E?.jobs.delete(job);
    if (E && E.alive <= 0) teardown();
    done();
    if (!rise) return;
    for (const n of below) if (n.isConnected) n.animate([{ transform: `translateY(${h}px)` }, { transform: 'translateY(0)' }], { ...GAP, composite: 'add' });
  }
  live.set(row, job);
  row.style.pointerEvents = 'none'; // a leaving row takes no second tap

  // writes
  if (rm) {
    anim = row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: ease.out, fill: 'forwards' });
    anim.finished.then(() => out(false), () => {});
    return job;
  }
  const e = engine(layer);
  for (let t = 0; t < e.buckets.length; t++) e.buckets[t] = e.buckets[t].filter((p) => !p.dead); // drop the last burst's dead grains
  fit(g.box, g.k);
  mine = g.parts;
  for (const p of mine) e.buckets[p.tone].push(p);
  e.alive += mine.length;
  e.jobs.add(job);
  anim = row.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: SWEEP, easing: 'linear', fill: 'forwards' });
  anim.finished.then(() => out(true), () => {});
  return job;
}

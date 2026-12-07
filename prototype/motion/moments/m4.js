// m4 · «Размер, который видно» — size 350 / 450 мл on the drink sheet. OWNER: builder B (m4, m5, m6).
// PLAN: PLAN.json → moments[3] (m4-size). STATUS: built.
//
// HOOKS:
//   sizeChange({ from, to, tile, sheet, photo, cup, commit })   a size tile or the upsell row was pressed (pointerdown).
//       S.open.size is already `to`. commit({ roll: true }) updates the tiles, the upsell and the «Добавить» price
//       (roll: the price odometer rolls; commit() swaps it instantly).
//   cup = .sheet-cup (the photo AND its steam/drops canvas: scale this, they scale together), photo = .sheet-photo.
// GESTURE: a horizontal drag on .sheet-photo is yours (core/gesture.js drag(), axis 'x'). When it settles on a size,
//   call app.setSize(i, { roll: true }) (no hook) — app comes as the hook's 2nd argument and to init(app).
// MAY TOUCH: .sheet-cup transform, .size tiles, .add-price (app.nums.price is its odometer), a glass silhouette / big ml
//   figure you add inside .sheet-hero.
// MUST NOT: touch .sheet-photo's transform or clip (m3's morph), .panel (m5), .add's shape (m6).
//
// What it does. One number drives everything: p, the size as a continuous position (0 = 350 мл, 1 = 450 мл).
//   p → the cup's scale (about the foot of the cup, so it grows up off the table), the liquid level in the glass
//   silhouette (+ the surface wave while it moves), and the cream pill behind the size tiles.
//   A tap springs p with «посадка»; a drag on the photo sets p 1:1 (STEP px per size, rubber band past the ends), and
//   the release throws it with «бросок» seeded with the finger's speed onto the size the momentum projects to.
//   The «мл» figure and the price roll (core/odometer.js). Reduced motion: no scale, the pill and level jump, a 150 ms fade.
// Exports cupPoint() for m5 (where the drop lands) and m6 (where the token is cut).
import { toSheet } from './setup.js';
import { SPRING, runSpring, reduced, play, stageRect, clamp, lerp } from '../core/motion.js';
import { drag, band, snap } from '../core/gesture.js';
import { odometer } from '../core/odometer.js';
import { ANCHORS, cover } from '../fx/anchors.js';

const STEP = 240; // px of drag per size
const SCALE0 = 1.025; // the smallest size is already a touch in, so a rubber band below it never shows the photo's edge
const GROW = 0.085; // the next size up is this much bigger (350 → 450 мл: 1.025 → 1.11)
const PERIOD = 20; // the surface wave, in glass units
const NS = 'http://www.w3.org/2000/svg';

let app = null;
let rig = null; // the open sheet's: { sheet, cup, n, p, v, sp, pill, tiles, pitch, gauge, ml, lv, crest, levels, t0 }

/**
 * A point of the drink in the photo, from fx/anchors.js. kind: 'base' (the cup's foot: the scale origin), 'surface'
 * (the top of the drink: m5's drop lands there), 'center' (the middle of the cup: m6's token). Returns the point in the
 * cup's own unscaled px (`local`, for things placed inside .sheet-cup) and in stage px (`stage`, through m4's scale),
 * and the cup's width in local px (`w`).
 */
export function cupPoint(sheet, kind = 'center') {
  const cup = sheet.querySelector('.sheet-cup');
  const W = cup.offsetWidth, H = cup.offsetHeight;
  const c = cover(W, H);
  const a = ANCHORS[sheet.dataset.pid] ?? {};
  let fx = 0.5, fy = 0.45, fw = 0.4; // no anchor: the middle of the photo
  if (a.rim) {
    const { x, y, w } = a.rim;
    const dy = { base: 0.62, surface: 0.03, center: 0.3 }[kind]; // in rim widths below the rim (a mug is ~.75 rim tall)
    fx = x; fw = w; fy = y + (dy * w * c.w) / c.h;
  } else if (a.glass) {
    const { x, y, w, h } = a.glass;
    fx = x + w / 2; fw = w; fy = y + h * { base: 1, surface: 0.1, center: 0.5 }[kind];
  }
  const local = { x: c.ox + fx * c.w, y: c.oy + fy * c.h };
  const r = stageRect(cup);
  return { local, stage: { x: r.x + (local.x / W) * r.w, y: r.y + (local.y / H) * r.h }, w: fw * c.w, W, H, scale: r.w / W };
}

// ---- the glass silhouette with the «мл» figure ---------------------------------------------------------------------
// viewBox 0 0 40 56: a tapered glass, inner floor at y 51, inner top at y 5
const FLOOR = 51, TOPY = 5;
const svg = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.append(e);
  return e;
};
let uid = 0;
function gauge(hero, sizes, size) {
  const max = Math.max(...sizes.map((s) => s.ml));
  const levels = sizes.map((s) => FLOOR - 0.9 * (s.ml / max) * (FLOOR - TOPY)); // y of each size's mark
  const box = document.createElement('div');
  box.className = 'm4-gauge';
  box.setAttribute('aria-hidden', 'true');
  const s = svg('svg', { viewBox: '-2 0 46 56' }, box);
  const id = `m4clip${++uid}`;
  svg('path', { d: 'M6.6 5 L10.7 48.4 Q11 51 13.6 51 L26.4 51 Q29 51 29.3 48.4 L33.4 5 Z' }, svg('clipPath', { id }, svg('defs', {}, s)));
  const liq = svg('g', { 'clip-path': `url(#${id})` }, s);
  const lv = svg('g', {}, liq);
  svg('rect', { x: 0, y: 0, width: 40, height: 60, class: 'm4-liq' }, lv);
  const crest = svg('path', { class: 'm4-liq', d: wave() }, lv);
  svg('path', { class: 'm4-glass', d: 'M3.6 3 L8.2 48.6 Q8.7 54 14 54 L26 54 Q31.3 54 31.8 48.6 L36.4 3' }, s);
  levels.forEach((y) => svg('path', { class: 'm4-tick', d: `M38.6 ${y.toFixed(2)} H43` }, s));
  const fig = document.createElement('span');
  fig.className = 'm4-fig';
  fig.innerHTML = '<span class="m4-ml"></span><span class="m4-unit">' + app.data.UI.ml + '</span>';
  box.append(fig);
  hero.append(box);
  return { box, svg: s, lv, crest, levels, ml: odometer(fig.firstChild, { value: sizes[size].ml }) };
}
/** One crest: a sine band (amplitude 1, scaled per frame) from x -40 to 80, filled down to y 3 (the body rect covers below). */
function wave() {
  let d = 'M-40 3 L-40 0';
  for (let x = -40; x <= 80; x += PERIOD / 2) d += ` Q${x + PERIOD / 4} ${(x / (PERIOD / 2)) % 2 ? 1.6 : -1.6} ${x + PERIOD / 2} 0`;
  return d + ' L80 3 Z';
}

// ---- the rig: built when a sheet with sizes is mounted -------------------------------------------------------------
function mount(sheet) {
  const p = app.data.productById[sheet.dataset.pid];
  const cup = sheet.querySelector('.sheet-cup');
  const sizesEl = sheet.querySelector('.sizes');
  if (!cup) return;
  const o = app.state.open;
  const n = p.sizes.length;
  const r = { sheet, cup, n, p: o?.size ?? 0, v: 0, sp: null, t0: performance.now(), dragging: false };
  r.target = r.p;
  rig = r;
  const base = cupPoint(sheet, 'base');
  cup.style.transformOrigin = `${base.local.x.toFixed(1)}px ${base.local.y.toFixed(1)}px`;
  if (n > 1 && sizesEl) {
    sizesEl.classList.add('m4');
    r.tiles = [...sizesEl.querySelectorAll('.size')];
    // the pill rides over the tiles and carries dark copies of their labels, shifted back by its own offset: where the
    // pill is, the label reads dark on cream, everywhere else cream on night, even halfway (a segmented control's trick)
    r.pill = document.createElement('span');
    r.pill.className = 'm4-pill';
    r.pill.setAttribute('aria-hidden', 'true');
    r.track = document.createElement('span');
    r.track.className = 'm4-track';
    r.copies = r.tiles.map((t) => {
      const c = document.createElement('span');
      c.className = 'm4-copy';
      c.innerHTML = t.innerHTML;
      r.track.append(c);
      return c;
    });
    r.pill.append(r.track);
    sizesEl.append(r.pill);
    Object.assign(r, gauge(sheet.querySelector('.sheet-hero'), p.sizes, r.p));
    // the figure joins a beat after the sheet (as the steam does): it must not pop before the photo has arrived
    play(r.box, reduced() ? { opacity: [0, 1] } : { opacity: [0, 1], transform: ['translateY(-8px)', 'none'] }, { duration: 360, delay: 300, fill: 'backwards' });
    drag(sheet.querySelector('.sheet-photo'), { axis: 'x', start: dragStart, move: dragMove, end: dragEnd });
    // a size set from anywhere else (app.setSize by a tour or another moment) springs there too
    new MutationObserver(() => {
      const i = r.tiles.findIndex((t) => t.getAttribute('aria-pressed') === 'true');
      if (r.dragging || i < 0 || i === r.target || rig !== r) return;
      showSize(r, i);
      springTo(r, i, r.v, SPRING.settle);
    }).observe(sizesEl, { subtree: true, attributeFilter: ['aria-pressed'] });
  }
  measure(r);
  render(r, r.p);
}
function measure(r) {
  if (!r.pill || !r.tiles[0].offsetWidth) return;
  const t = r.tiles[0];
  r.pitch = r.tiles[1].offsetLeft - t.offsetLeft;
  Object.assign(r.pill.style, { left: `${t.offsetLeft}px`, top: `${t.offsetTop}px`, width: `${t.offsetWidth}px`, height: `${t.offsetHeight}px` });
  r.tiles.forEach((tile, i) => Object.assign(r.copies[i].style, { left: `${tile.offsetLeft - t.offsetLeft}px`, width: `${tile.offsetWidth}px`, height: `${tile.offsetHeight}px` }));
}

/** Draw size position p (may run past the ends while rubber-banding). */
function render(r, p) {
  r.p = p;
  const calm = reduced();
  const span = Math.max(1, r.n - 1);
  const s = calm ? 1 : SCALE0 + GROW * (clamp(p, -0.3, span + 0.3) / span) * (r.n > 1 ? 1 : 0);
  r.cup.style.transform = `scale(${s.toFixed(4)})`;
  if (!r.pill) return;
  if (!r.pitch) measure(r);
  const pc = clamp(p, 0, r.n - 1);
  const x = (pc * (r.pitch || 0) + (p - pc) * 90).toFixed(2); // past the ends the pill only leans: it must stay in its row
  r.pill.style.transform = `translateX(${x}px)`;
  r.track.style.transform = `translateX(${-x}px)`;
  // level: between the marks, and on past them while banding
  const i = clamp(Math.floor(p), 0, r.n - 2);
  const y = lerp(r.levels[i], r.levels[i + 1], p - i);
  const amp = calm ? 0.35 : 0.35 + Math.min(2.4, Math.abs(r.v) * 0.55);
  const phase = (((performance.now() - r.t0) / 1600) * PERIOD) % PERIOD; // the surface travels at one period per 1.6 s
  r.lv.setAttribute('transform', `translate(0 ${y.toFixed(2)})`);
  r.crest.setAttribute('transform', `translate(${(-phase).toFixed(2)} 0) scale(1 ${amp.toFixed(3)})`);
}

/** Spring p to size `to` (seeded with velocity v, in sizes per second). */
function springTo(r, to, v, sp) {
  r.sp?.stop();
  r.target = to;
  if (reduced()) { r.v = 0; render(r, to); return; }
  r.sp = runSpring({
    from: r.p, to, v, spring: sp,
    onUpdate: (x) => { r.v = r.sp ? r.sp.velocity : v; if (rig === r) render(r, x); },
    onRest: () => { r.v = 0; if (rig === r) render(r, to); },
  });
}
/** The figure and (when asked) the price follow the size the guest is on. */
function showSize(r, i) {
  if (!r.ml) return;
  const ml = app.data.productById[r.sheet.dataset.pid].sizes[i].ml;
  r.ml.set(ml);
  if (reduced()) play(r.svg, { opacity: [0.25, 1] }, { duration: 150 });
}

// ---- the drag on the photo ----------------------------------------------------------------------------------------
let from = 0; // p * STEP where tracking began
function dragStart() {
  const r = rig;
  if (!r || !app.state.open) return;
  r.sp?.stop();
  r.sp = null;
  r.dragging = true;
  from = r.p * STEP;
}
function dragMove(g) {
  const r = rig;
  if (!r || !app.state.open || reduced()) return; // reduced motion: no preview, the release decides
  const pos = band(from - g.dx, 0, (r.n - 1) * STEP, 520);
  r.v = -g.vx / STEP;
  render(r, pos / STEP);
  const i = clamp(Math.round(r.p), 0, r.n - 1);
  if (i !== app.state.open.size) { app.setSize(i, { roll: true }); showSize(r, i); } // the size switches under the finger
}
function dragEnd(g) {
  const r = rig;
  if (!r) return;
  r.dragging = false;
  if (!app.state.open) return;
  let i;
  if (reduced()) i = Math.abs(g.dx) < 40 ? app.state.open.size : clamp(app.state.open.size + (g.dx < 0 ? 1 : -1), 0, r.n - 1);
  else if (g.cancelled) i = clamp(Math.round(r.p), 0, r.n - 1);
  else i = Math.round(snap(r.tiles.map((_, k) => k * STEP), from - g.dx, -g.vx) / STEP);
  if (i !== app.state.open.size) { app.setSize(i, { roll: true }); showSize(r, i); }
  springTo(r, i, g.cancelled ? 0 : clamp(-g.vx / STEP, -12, 12), SPRING.throw);
}

export const hooks = {
  sizeChange({ to, sheet, commit }) {
    commit({ roll: true });
    const r = rig;
    if (!r || r.sheet !== sheet) return;
    showSize(r, to);
    springTo(r, to, r.v, SPRING.settle); // a second tap mid-flight retargets with the speed it has
  },
};

export function init(a) {
  app = a;
  // the sheet is mounted by the shell (or m3's commit): build the rig as it lands, before it paints
  new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.removedNodes) if (rig && n === rig.sheet) { rig.sp?.stop(); rig = null; }
      for (const n of m.addedNodes) if (n.classList?.contains('sheet')) mount(n);
    }
  }).observe(a.sec.menu, { childList: true });
  addEventListener('reducedchange', () => { if (rig) { rig.sp?.stop(); rig.v = 0; render(rig, app.state.open?.size ?? rig.p); } });
}

export const tour = {
  screen: 'menu',
  cap: 'Размер: чашка растёт, стакан доливается, цифры крутятся',
  setup(t, { fresh }) {
    toSheet(t.app, fresh, 'latte');
    if (t.app.state.open.size !== 0) t.app.setSize(0);
    if (rig) { rig.sp?.stop(); rig.v = 0; rig.target = 0; render(rig, 0); rig.ml?.set(t.app.data.productById.latte.sizes[0].ml, { instant: true }); }
  },
  async play(t) {
    await t.wait(700);
    await t.finger.tap('.sheet .size[data-size="1"]');
    await t.wait(1300);
    await t.finger.tap('.sheet .size[data-size="0"]');
    await t.wait(1200);
    await t.finger.drag({ x: 560, y: 470 }, { dx: -300, ms: 700 });
    await t.wait(1100);
    await t.finger.drag({ x: 260, y: 470 }, { dx: 230, ms: 380 }); // a flick back to 350
    await t.wait(900);
  },
  dwell: 8200,
};

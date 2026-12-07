// m5 · «Добавки в чашку» — milk and syrups on the drink sheet. OWNER: builder B (m4, m5, m6).
// PLAN: PLAN.json → moments[4] (m5-extras). STATUS: built.
//
// HOOKS:
//   extraToggle({ opt, mod, on, x, y, sheet, photo, cup, commit })   an option in the open panel was pressed (pointerdown).
//       mod = { id, group, name, price, color } (the milk «Обычное» is { id: 'regular', … }), on: now chosen.
//       x, y: the touch in stage px. S.open.mods is already updated. commit({ roll: true }) sets every .opt's
//       aria-pressed, the group tiles' text and the price.
//   The panel itself (div.panel with .opt buttons) is rendered by the shell when a .group tile is pressed; its CSS
//   entrance (panel-in .28s) stays.
// GESTURE: dragging an .opt onto the cup is yours (core/gesture.js). On a drop over the cup call app.toggleMod(id,
//   { roll: true }) (no hook) — app comes as the hook's 2nd argument and to init(app).
// MAY TOUCH: .opt (fill, ghost), .panel-opts (a moving selection pill), elements you add to app.fx (the flying drop) or
//   inside .sheet-cup (the ripple on the surface).
// MUST NOT: transform .sheet-cup (m4), .sheet-photo (m3).
//
// What it does.
//   Fill: every option carries a wine layer (span.m5-fill) clipped to a circle. Chosen: the circle opens from the touch
//   point, 260 ms --ease-out. Unchosen by this tap (the other milk, the oldest of two syrups, «Обычное»): its circle
//   closes while sliding toward the option just pressed, so the selection visibly flows from one to the other (the
//   options are a 3-column grid, not a row, so the plan's m2-style stretched pill would cut diagonally across rows).
//   Drop: a syrup or milk turned on sends a 12 px drop of its colour from the finger into the cup on an arc (x
//   ease-in-out, y ease-out up / gravity down, 520 ms); it lands as a ripple on the drink's surface, inside .sheet-cup
//   so it scales with m4's cup.
//   Drag: an option can be carried onto the cup (ghost 1:1 with the grab offset, a lagging tilt from the finger's speed,
//   it shrinks a little over the cup); dropped there it pours in, elsewhere it springs home with «касание».
//   The press answers on pointerdown (the fill starts); the state is committed on the lift or after 180 ms, so a press
//   that turns into a drag is undone without the price ever rolling.
//   Reduced motion: the fill crossfades 200 ms, no flight, no ripple, no drag preview.
import { toSheet } from './setup.js';
import { SPRING, runSpring, reduced, tween, freeze, play, stageRect, clamp, ease } from '../core/motion.js';
import { drag } from '../core/gesture.js';
import { cupPoint } from './m4.js';

const FALL = 'cubic-bezier(.55,.055,.675,.19)'; // the drop falling into the cup: gravity, not UI
const COMMIT_MS = 180;

let app = null;
let before = null; // S.open.mods as the finger found them (read in the capture phase, before the shell acts)
let press = null; // the last press: { opt, id, before, done, go, flight }
const bound = new WeakSet();

const mk = (tag, cls, parent) => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.append(e);
  return e;
};
const isOn = (id) => {
  const mods = app.state.open?.mods ?? [];
  return id === 'regular' ? !mods.some((m) => app.data.modById[m].group === 'milk') : mods.includes(id);
};
const radius = (w, h, x, y) => Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 2;

// ---- the fill --------------------------------------------------------------------------------------------------------
/** The option's wine layer, created to match what the option shows now. */
function fillOf(opt) {
  let f = opt.querySelector(':scope > .m5-fill');
  if (f) return f;
  f = mk('span', 'm5-fill');
  f.setAttribute('aria-hidden', 'true');
  const on = opt.getAttribute('aria-pressed') === 'true';
  const w = opt.offsetWidth, h = opt.offsetHeight;
  f.dataset.on = on ? '1' : '0';
  f.style.clipPath = `circle(${on ? radius(w, h, w / 2, h / 2) : 0}px at ${w / 2}px ${h / 2}px)`;
  opt.prepend(f);
  opt.classList.add('m5');
  return f;
}
/** Fill (on) from point pt, or drain toward pt, in the option's own px. */
function setFill(opt, on, pt) {
  const f = fillOf(opt);
  if ((f.dataset.on === '1') === on) return;
  f.dataset.on = on ? '1' : '0';
  const w = opt.offsetWidth, h = opt.offsetHeight;
  if (reduced()) {
    freeze(f);
    f.style.clipPath = `circle(${radius(w, h, w / 2, h / 2)}px at ${w / 2}px ${h / 2}px)`;
    f.style.opacity = on ? '0' : '1';
    tween(f, { opacity: on ? '1' : '0' }, { duration: 200 });
    return;
  }
  if (getComputedStyle(f).opacity !== '1') { // it was left faded by a reduced-motion pass: start from an empty circle
    freeze(f);
    f.style.opacity = '1';
    f.style.clipPath = `circle(0px at ${pt.x}px ${pt.y}px)`;
  }
  tween(f, { clipPath: `circle(${on ? radius(w, h, pt.x, pt.y) : 0}px at ${pt.x.toFixed(1)}px ${pt.y.toFixed(1)}px)` }, { duration: 260, easing: ease.out });
}
/** Every option in the panel to the state; `src` and its point pt: the new one fills from pt, the others drain toward src. */
function sync(panel, src, pt) {
  const sx = src.offsetLeft + pt.x, sy = src.offsetTop + pt.y;
  for (const o of panel.querySelectorAll('.opt')) {
    const p = o === src ? pt : { x: clamp(sx - o.offsetLeft, 0, o.offsetWidth), y: clamp(sy - o.offsetTop, 0, o.offsetHeight) };
    setFill(o, isOn(o.dataset.mod), p);
  }
}
/** A stage point → the option's own px (the panel may still be finishing its panel-in scale). */
function local(opt, x, y) {
  const r = stageRect(opt);
  return { x: clamp(((x - r.x) * opt.offsetWidth) / r.w, 0, opt.offsetWidth), y: clamp(((y - r.y) * opt.offsetHeight) / r.h, 0, opt.offsetHeight) };
}
const centre = (opt) => ({ x: opt.offsetWidth / 2, y: opt.offsetHeight / 2 });

// ---- the drop and the ripple ---------------------------------------------------------------------------------------
/** A drop of `color` from stage (x, y) into the cup on an arc; lands as a ripple. Returns { cancel }. */
function pour(sheet, color, x, y) {
  const s = cupPoint(sheet, 'surface').stage;
  const ox = mk('div', 'm5-drop-x', app.fx);
  ox.style.left = `${x}px`;
  ox.style.top = `${y}px`;
  const d = mk('div', 'm5-drop', ox);
  d.style.background = color;
  const dx = s.x - x, dy = s.y - y;
  const peak = Math.min(0, dy) - 70; // the arc tops out 70 px above the higher end
  const up = Math.sqrt(-peak), down = Math.sqrt(dy - peak);
  const o = up / (up + down); // time to the apex, as a thrown thing: √height
  const a1 = ox.animate({ transform: ['translateX(0)', `translateX(${dx.toFixed(1)}px)`] }, { duration: 520, easing: ease.inOut, fill: 'forwards' });
  const a2 = d.animate([
    { transform: 'translateY(0) scale(.3)', easing: ease.out },
    { transform: `translateY(${peak.toFixed(1)}px) scale(1)`, offset: o, easing: FALL },
    { transform: `translateY(${dy.toFixed(1)}px) scale(.8, 1.3)` },
  ], { duration: 520, fill: 'forwards' });
  a2.finished.then(() => { ox.remove(); if (sheet.isConnected) ripple(sheet, color); }, () => ox.remove());
  return { cancel() { a1.cancel(); a2.cancel(); ox.remove(); } };
}
/** Two rings and a bloom of the colour spread on the drink's surface, 400 ms, inside .sheet-cup (under the steam). */
function ripple(sheet, color) {
  const cup = sheet.querySelector('.sheet-cup');
  const s = cupPoint(sheet, 'surface');
  const box = mk('div', 'm5-ripple');
  box.style.left = `${s.local.x}px`;
  box.style.top = `${s.local.y}px`;
  const w = s.w * 0.55, h = w * 0.3;
  const part = (cls, k) => {
    const e = mk('i', cls, box);
    Object.assign(e.style, { width: `${w * k}px`, height: `${h * k}px`, left: `${(-w * k) / 2}px`, top: `${(-h * k) / 2}px` });
    return e;
  };
  const bloom = part('m5-bloom', 0.7);
  bloom.style.background = `radial-gradient(closest-side, color-mix(in oklab, ${color} 40%, #650103) 45%, transparent)`; // soft-edged: syrup spreading, not a sticker
  const rings = [part('m5-ring', 1), part('m5-ring', 1)];
  cup.insertBefore(box, cup.querySelector('canvas'));
  // the spread eases out; the opacity holds through most of it and goes at the end (ease-out on opacity would fade it before it is seen)
  play(bloom, { transform: ['scale(.2)', 'scale(1)'] }, { duration: 400 });
  play(bloom, { opacity: [0.7, 0.5, 0], offset: [0, 0.5, 1] }, { duration: 400, easing: 'linear' });
  rings.forEach((r, k) => {
    play(r, { transform: ['scale(.15)', 'scale(1)'] }, { duration: 400, delay: k * 90, fill: 'backwards' });
    play(r, { opacity: [1, 0.85, 0], offset: [0, 0.55, 1] }, { duration: 400, delay: k * 90, easing: 'linear', fill: 'backwards' });
  });
  setTimeout(() => box.remove(), 560);
}

// ---- a press that became a drag is not a choice -------------------------------------------------------------------
function undo(p) {
  p.flight?.cancel();
  const roll = p.done; // already shown: roll the price back; not yet: it never moved
  const b = p.before ?? [];
  if (b.join() !== app.state.open.mods.join()) { // all out, then back in their order: «the oldest syrup» stays the same one
    for (const id of [...app.state.open.mods]) app.toggleMod(id, { roll });
    for (const id of b) app.toggleMod(id, { roll });
  }
  p.go();
  const panel = p.opt.closest('.panel');
  if (panel) sync(panel, p.opt, centre(p.opt));
}

// ---- carrying an option onto the cup ------------------------------------------------------------------------------
function bind(opt) {
  bound.add(opt);
  let ghost = null, base = null, dx = 0, dy = 0, rot = 0, aim = 0, sc = 1, over = false, raf = 0, target = null, sheet = null;
  const apply = () => { ghost.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`; };
  // the tilt lags the finger and comes back upright when it stops
  const tick = () => {
    aim *= 0.86;
    rot += (aim - rot) * 0.22;
    sc += ((over ? 0.86 : 1.06) - sc) * 0.25;
    apply();
    raf = requestAnimationFrame(tick);
  };
  const inZone = (x, y) => {
    const hero = stageRect(sheet.querySelector('.sheet-hero'));
    const panel = stageRect(opt.closest('.panel'));
    return x > hero.x && x < hero.x + hero.w && y > hero.y + 70 && y < panel.y - 6;
  };
  const showTarget = (on) => {
    if (!target) return;
    tween(target, { opacity: on ? '1' : '0' }, { duration: 150 });
  };
  drag(opt, {
    start() {
      if (reduced() || !app.state.open) return;
      sheet = opt.closest('.sheet');
      if (press && press.opt === opt) undo(press);
      base = stageRect(opt);
      ghost = mk('div', 'm5-ghost', app.fx);
      ghost.dataset.theme = 'c'; // the night theme's option colours outside the sheet
      Object.assign(ghost.style, { left: `${base.x}px`, top: `${base.y}px`, width: `${base.w}px`, height: `${base.h}px` });
      const c = opt.cloneNode(true);
      c.classList.remove('is-pressed');
      c.removeAttribute('data-act');
      ghost.append(c);
      dx = dy = rot = aim = 0;
      sc = 1;
      over = false;
      apply();
      tween(opt, { opacity: '0.35' }, { duration: 120 });
      // where it would go in: a quiet ring on the drink's surface
      const s = cupPoint(sheet, 'surface');
      const cup = sheet.querySelector('.sheet-cup');
      target = mk('div', 'm5-target');
      const w = s.w * 0.5, h = w * 0.3;
      Object.assign(target.style, { left: `${s.local.x - w / 2}px`, top: `${s.local.y - h / 2}px`, width: `${w}px`, height: `${h}px`, opacity: '0' });
      cup.insertBefore(target, cup.querySelector('canvas'));
      raf = requestAnimationFrame(tick);
    },
    move(g) {
      if (!ghost) return;
      dx = g.dx;
      dy = g.dy;
      aim = clamp(g.vx * 0.02, -12, 12);
      const now = inZone(g.x, g.y);
      if (now !== over) { over = now; showTarget(over); }
    },
    end(g) {
      if (!ghost) return;
      cancelAnimationFrame(raf);
      const gh = ghost, tg = target;
      ghost = target = null;
      tween(opt, { opacity: '1' }, { duration: 180 });
      if (over && !g.cancelled && app.state.open && sheet.isConnected) {
        // pours in: the ghost shrinks into the surface, then the drink takes it
        const s = cupPoint(sheet, 'surface').stage;
        const tx = s.x - (base.x + base.w / 2), ty = s.y - (base.y + base.h / 2);
        gh.animate([{ transform: gh.style.transform, opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) rotate(0deg) scale(.1)`, opacity: 0.2 }], { duration: 300, easing: ease.inOut, fill: 'forwards' })
          .finished.then(() => {
            gh.remove();
            tg?.remove();
            const mod = app.data.modById[opt.dataset.mod];
            if (!app.state.open || !sheet.isConnected) return;
            ripple(sheet, mod.color);
            if (!isOn(mod.id)) app.toggleMod(mod.id, { roll: true });
            const panel = opt.closest('.panel');
            if (panel) sync(panel, opt, centre(opt));
          }, () => gh.remove());
        return;
      }
      // anywhere else: home, with «касание» (critically damped, quick: the UI is not arguing with the finger)
      showTarget(false);
      setTimeout(() => tg?.remove(), 200);
      const x0 = dx, y0 = dy, r0 = rot, s0 = sc;
      runSpring({
        from: 1, to: 0, spring: SPRING.touch,
        onUpdate: (k) => { gh.style.transform = `translate(${x0 * k}px, ${y0 * k}px) rotate(${r0 * k}deg) scale(${1 + (s0 - 1) * k})`; },
        onRest: () => gh.remove(),
      });
    },
  });
}

export const hooks = {
  extraToggle({ opt, mod, on, x, y, sheet, commit }) {
    const panel = opt.closest('.panel');
    panel.querySelectorAll('.opt').forEach(fillOf); // as the options show now, before commit
    if (press && !press.done) press.go(); // an earlier quick press lands first
    sync(panel, opt, local(opt, x, y));
    const p = { opt, id: mod.id, before, done: false, flight: null };
    before = null;
    p.go = () => {
      if (p.done) return;
      p.done = true;
      clearTimeout(p.timer);
      removeEventListener('pointerup', p.go);
      commit({ roll: true });
    };
    p.timer = setTimeout(p.go, COMMIT_MS);
    addEventListener('pointerup', p.go);
    press = p;
    if (on && mod.id !== 'regular' && !reduced()) p.flight = pour(sheet, mod.color, x, y);
  },
};

export function init(a) {
  app = a;
  // capture phase: runs before the option's own listeners and before the shell's act on the way up
  a.root.addEventListener('pointerdown', (e) => {
    const opt = e.target.closest?.('.panel .opt');
    if (!opt || !a.state.open) return;
    before = [...a.state.open.mods];
    if (!bound.has(opt) && opt.dataset.mod !== 'regular') bind(opt); // listeners added now still get this event
  }, true);
}

export const tour = {
  screen: 'menu',
  cap: 'Добавка: кнопка заливается вином, капля летит в чашку',
  setup(t, { fresh }) {
    toSheet(t.app, fresh, 'latte');
    for (const id of [...t.app.state.open.mods]) t.app.toggleMod(id);
    if (t.app.state.open.panel) t.app.openPanel(null);
  },
  async play(t) {
    await t.wait(500);
    await t.finger.tap('.sheet .group[data-group="syrup"]');
    await t.wait(700);
    await t.finger.tap('.panel .opt[data-mod="s-caramel"]');
    await t.wait(1100);
    await t.finger.tap('.panel .opt[data-mod="s-vanilla"]');
    await t.wait(1100);
    // carry «Лесной орех» onto the cup (two syrups at most: the oldest, caramel, makes room)
    const opt = t.app.root.querySelector('.panel .opt[data-mod="s-hazel"]');
    const o = stageRect(opt);
    const s = cupPoint(t.app.root.querySelector('.sheet'), 'surface').stage;
    await t.finger.drag(opt, { dx: s.x - o.cx, dy: s.y - o.cy, ms: 900 });
    await t.wait(1300);
    await t.finger.tap('.panel .btn-outline');
    await t.wait(500);
  },
  dwell: 8000,
};

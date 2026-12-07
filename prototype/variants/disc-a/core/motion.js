// Motion core: the plan's easing tokens, its three named springs, a spring runner, an interruptible tween and the
// reduced-motion switch. Every moment file imports from here; nothing in here knows about screens.

/** Easing tokens (PLAN principle 1). `linear` only for loops. No ease-in on UI. */
export const ease = {
  out: 'cubic-bezier(.23,1,.32,1)', // appears, answers a touch
  inOut: 'cubic-bezier(.77,0,.175,1)', // travels across the screen
  drawer: 'cubic-bezier(.32,.72,0,1)', // sheets
  linear: 'linear',
};

/** Apple's damping/response → stiffness k and damping c for a unit mass. */
export const springOf = (damping, response) => ({
  k: (2 * Math.PI / response) ** 2,
  c: (4 * Math.PI * damping) / response,
});

/** The plan's spring set (PLAN principle 2). The arrow keeps its own springs in fx/arrow.js. */
export const SPRING = {
  touch: { ...springOf(1, 0.25), ru: 'касание' }, // k≈632 c≈50: snap-backs
  settle: { ...springOf(0.8, 0.4), ru: 'посадка' }, // k≈247 c≈25: settles, size changes
  throw: { ...springOf(0.75, 0.35), ru: 'бросок' }, // k≈322 c≈27: after a drag, seeded with the release velocity
};

/** One semi-implicit Euler step of a damped spring, as in the kiosk's src/fx/arrow.ts. s = { x, v }. */
export function spring(s, target, k, c, h) {
  s.v += (-k * (s.x - target) - c * s.v) * h;
  s.x += s.v * h;
}

const H = 1 / 240; // fixed step, as arrow.ts

/**
 * Runs a spring in rAF from `from` (velocity `v`, units per second) to `to` and calls onUpdate(x) each frame.
 * Retarget mid-flight with .to(newTarget[, newVelocity]): it keeps its current value and speed. Reduced motion: jumps.
 * rAF sleeps while the page is hidden; the dt clamp swallows the gap when it comes back.
 *   const s = runSpring({ from: 1, to: 1.06, spring: SPRING.settle, onUpdate: (x) => el.style.scale = x })
 */
export function runSpring({ from = 0, to = 1, v = 0, spring: sp = SPRING.settle, onUpdate, onRest, rest = 0.0005 }) {
  const s = { x: from, v };
  let target = to, raf = 0, last = 0, acc = 0;
  const api = {
    get value() { return s.x; },
    get velocity() { return s.v; },
    to(t, nv) {
      target = t;
      if (nv !== undefined) s.v = nv;
      if (reduced()) { s.x = target; s.v = 0; onUpdate?.(s.x); stop(); onRest?.(s.x); return api; }
      if (!raf) { last = performance.now(); acc = 0; raf = requestAnimationFrame(frame); }
      return api;
    },
    stop,
  };
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  function frame(now) {
    acc += Math.min(0.05, (now - last) / 1000);
    last = now;
    while (acc >= H) { spring(s, target, sp.k, sp.c, H); acc -= H; }
    const done = Math.abs(s.x - target) < rest && Math.abs(s.v) < rest * 20;
    if (done) { s.x = target; s.v = 0; }
    onUpdate?.(s.x);
    if (done) { raf = 0; onRest?.(s.x); } else raf = requestAnimationFrame(frame);
  }
  return api.to(to);
}

/** True when the element has WAAPI animations of its own (not CSS transitions/animations). */
const own = (a) => !(typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) && !(typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation);

/** Stops el's running WAAPI animations where they are: the presented value is written to the inline style. */
export function freeze(el) {
  for (const a of el.getAnimations()) {
    if (!own(a)) continue;
    try { a.commitStyles(); } catch { /* not rendered: nothing to keep */ }
    a.cancel();
  }
}

/**
 * Animate from wherever el is now (mid-flight included) to `to` (a keyframe object of end values).
 * Interruptible: a second call retargets from the presented value (commitStyles + cancel). The end values are written
 * to the inline style at once, so nothing depends on fill: forwards.
 *   tween(pill, { transform: 'translateX(120px) scaleX(1)' }, { duration: 300 })
 */
export function tween(el, to, { duration = 300, easing = ease.out, delay = 0 } = {}) {
  freeze(el);
  const cs = getComputedStyle(el);
  const from = {};
  for (const p in to) from[p] = el.style[p] || cs[p];
  Object.assign(el.style, to);
  if (reduced() && !('opacity' in to && Object.keys(to).length === 1)) return null; // reduced: the end state, at once
  return el.animate([from, to], { duration, easing, delay, fill: 'backwards' });
}

/** Plain WAAPI one-off that does not hold its end state (fill none); for flourishes on top of a resting layout. */
export const play = (el, keyframes, opts) => el.animate(keyframes, { easing: ease.out, ...opts });

// ---- reduced motion: the OS setting, overridden by the toolbar's «Меньше движения» ---------------------------------
const mq = matchMedia('(prefers-reduced-motion: reduce)');
let override = null; // null: follow the OS; true/false: the toolbar's choice
export const reduced = () => (override ?? mq.matches);
export function setReduced(v) {
  override = v;
  sync();
}
function sync() {
  document.documentElement.classList.toggle('rm', reduced());
  dispatchEvent(new CustomEvent('reducedchange', { detail: reduced() }));
}
mq.addEventListener('change', sync);
document.documentElement.classList.toggle('rm', reduced());

// ---- the stage: 820 x 1180 drawn scaled; pointer coordinates come in window px ------------------------------------
export const STAGE = { w: 820, h: 1180 };
const stageEl = () => document.getElementById('kiosk');
/** The stage's current scale (window px per stage px). */
export const stageScale = () => stageEl().getBoundingClientRect().width / STAGE.w;
/** Window (client) coordinates → stage coordinates. */
export function toStage(clientX, clientY) {
  const r = stageEl().getBoundingClientRect();
  const k = r.width / STAGE.w;
  return { x: (clientX - r.left) / k, y: (clientY - r.top) / k };
}
/** An element's box in stage coordinates (getBoundingClientRect is in window px). */
export function stageRect(el) {
  const r = stageEl().getBoundingClientRect();
  const b = el.getBoundingClientRect();
  const k = r.width / STAGE.w;
  const x = (b.left - r.left) / k, y = (b.top - r.top) / k, w = b.width / k, h = b.height / k;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

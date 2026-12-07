// m9 · «Принято» — the barista taps «Бариста: принято», back to the splash. OWNER: builder C (m7, m8, m9).
// PLAN: PLAN.json → moments[8] (m9-accepted). STATUS: built.
//
// HOOKS:
//   accepted({ button, x, y, commit })   «Бариста: принято» was tapped once unlocked (the shell locks it T.arm = 15 s after
//       the card appears; a locked tap only pulses the line above it) and the order is recorded «принят» in «Последние
//       заказы». It records once. x, y: the touch in stage px (a keyboard / VoiceOver activation: the button's centre).
//       commit() resets everything (it clears every .is-held) and shows the splash (splashEnter fires: m1's chapter 1
//       starts). section.show keeps its DOM: to close it as a circle over the splash, AFTER commit() add .is-held and
//       style.zIndex = '3' to section.show, animate, then remove both.
// MAY TOUCH: .accept (the cream dot → wine disc, the check), section.show (clip-path close), a canvas you add to app.fx
//   for the beans (only while they fly).
// MUST NOT: record twice (the shell already guards), leave a loop running after commit.
//
// WHAT IT DOES (ms after the tap)
//   0      a cream dot grows from the finger across the button (260 ms --ease-out): the touch is answered.
//   140    the guest's ending steps back (the emblem, the words, the card: opacity, −10 px, 260 ms): the barista has it.
//   300    the wine disc: scale .6 → 1 + opacity, 300 ms --ease-out; 520 the cream check draws (400 ms); 920 the disc pops
//          1 → 1.08 → 1 on «посадка» (not the reference's 1.3).
//   420    «Заказ Айгерим принят» (no name: «Заказ принят»; Russian, the barista reads it) rises in Prata under it.
//   700    ~40 beans fly in from every edge onto two rings round the disc: the disc is the eye, the beans the rings of the
//          Archer's target. 1.4 s each, 0–300 ms apart, --ease-out per bean, a quarter-turn tumble; one 2D canvas whose
//          loop stops when the last bean lands (and sleeps while the tab is hidden). It lives in section.show, not app.fx:
//          reset() empties app.fx at commit, and the target has to stay on the Show while it closes.
//   3300   the Show closes as a circle into the point the barista touched (520 ms --ease-in-out) over the splash, whose
//          chapter 1 has begun under it.
//   reduced: no dot, no beans; the order fades, the disc and check fade in, the Show cross-fades to the splash.
//   The thank-you layer swallows taps, so nothing on the Show can be pressed while it plays.
import { toShow } from './setup.js';
import { ease, SPRING, reduced, stageRect } from '../core/motion.js';
import { loop } from '../fx/loop.js';
import { springFrames } from './m8.js';

const C = { x: 410, y: 520 }; // the bean target's centre on the stage
const DISC = 132;
const RINGS = [{ r: 112, n: 16, s: 0.86, d0: 0, d1: 150 }, { r: 170, n: 24, s: 1, d0: 110, d1: 300 }]; // 40 beans
const BEANS_AT = 700;
const BEAN_MS = 1400;
const CLOSE_AT = 3300;
const CLOSE_MS = 520;

let A = null;

export const hooks = {
  accepted(ctx, app) { thanks(ctx, app); },
};

export function init(app) { A = app; }

function thanks({ button, x, y, commit }, app) {
  const show = app.sec.show;
  const calm = reduced();
  const name = app.state.name.trim();
  const timers = [];
  const later = (ms, f) => timers.push(setTimeout(f, ms));

  // 1 · the touch: a cream dot from the finger fills the button, its word turns wine
  if (!calm) {
    const b = stageRect(button);
    const lx = x - b.x, ly = y - b.y;
    const r = Math.hypot(Math.max(lx, b.w - lx), Math.max(ly, b.h - ly));
    const dot = document.createElement('span');
    dot.className = 'm9-dot';
    Object.assign(dot.style, { left: `${lx - r}px`, top: `${ly - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
    button.append(dot);
    dot.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 260, easing: ease.out, fill: 'forwards' });
    button.animate([{ color: getComputedStyle(button).color }, { color: '#650103' }], { duration: 200, easing: ease.out, fill: 'forwards' });
  }

  // 2 · the order steps back
  for (const p of show.querySelectorAll('.m8-emblem, .show-top, .show-main')) {
    const t0 = p.style.transform || 'none'; // the emblem keeps the place m8 gave it (translate + scale), it only steps back
    p.animate([{ opacity: 1, transform: t0 }, { opacity: 0, transform: calm ? t0 : `translateY(-10px) ${t0 === 'none' ? '' : t0}` }], { duration: 260, delay: 140, easing: ease.out, fill: 'forwards' });
  }

  // 3 · the thank-you layer: the disc with its check, the words, the beans
  const layer = document.createElement('div');
  layer.className = 'm9';
  layer.innerHTML = `<canvas class="m9-beans" aria-hidden="true"></canvas>
    <div class="m9-disc" style="left:${C.x - DISC / 2}px;top:${C.y - DISC / 2}px;width:${DISC}px;height:${DISC}px">
      <svg viewBox="0 0 132 132" aria-hidden="true"><path class="m9-check" d="M41 68.5L58.5 86L92 50.5"/></svg></div>
    <p class="m9-thanks t-display" role="status" style="top:${C.y + 170 + 64}px"></p>`;
  layer.querySelector('.m9-thanks').textContent = name ? `Заказ ${name} принят` : 'Заказ принят';
  show.append(layer);
  const disc = layer.querySelector('.m9-disc');
  const check = layer.querySelector('.m9-check');
  const words = layer.querySelector('.m9-thanks');
  const L = check.getTotalLength();
  check.style.strokeDasharray = `${L.toFixed(2)} ${(L + 40).toFixed(2)}`; // a gap longer than the path: no round-cap dot before it draws

  if (calm) {
    disc.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 300, easing: ease.out, fill: 'backwards' });
    words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 420, easing: ease.out, fill: 'backwards' });
  } else {
    disc.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, delay: 300, easing: ease.out, fill: 'backwards' });
    check.animate([{ strokeDashoffset: L + 20 }, { strokeDashoffset: 0 }], { duration: 400, delay: 520, easing: ease.out, fill: 'backwards' });
    const pop = springFrames(SPRING.settle, { from: 1, to: 1, v: kick(0.08) }, (s) => ({ transform: `scale(${s.toFixed(4)})` }));
    disc.animate(pop.keyframes, { duration: pop.duration, delay: 920, easing: 'linear' });
    words.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 420, easing: ease.out, fill: 'backwards' });
    later(BEANS_AT, () => beans(layer.querySelector('canvas')));
  }

  // 4 · back to the splash: the Show closes into the point it was touched at
  later(CLOSE_AT, () => {
    // a reset from elsewhere mid-way (the toolbar's «Сначала», the 120 s timeout): just tidy up, record nothing twice
    if (app.state.screen !== 'show' || !layer.isConnected) return clean();
    commit();
    show.classList.add('is-held');
    show.style.zIndex = '3';
    const at = `at ${x.toFixed(1)}px ${y.toFixed(1)}px`;
    const R = Math.hypot(Math.max(x, app.STAGE.w - x), Math.max(y, app.STAGE.h - y)) + 4;
    const a = calm
      ? show.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' })
      : show.animate([{ clipPath: `circle(${R.toFixed(1)}px ${at})` }, { clipPath: `circle(0px ${at})` }], { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' });
    a.finished.then(clean, clean);
  });

  function clean() {
    timers.forEach(clearTimeout);
    stopBeans?.();
    layer.remove();
    show.classList.remove('is-held');
    show.style.zIndex = '';
    for (const an of show.getAnimations({ subtree: true })) an.cancel();
  }
}

let stopBeans = null;

/** The velocity that kicks a spring at rest at 1 up to 1 + peak (searched on the same Euler step). */
function kick(peak) {
  let lo = 0, hi = 20;
  for (let i = 0; i < 30; i++) {
    const v = (lo + hi) / 2;
    const top = Math.max(...springFrames(SPRING.settle, { from: 1, to: 1, v }).keyframes);
    if (top - 1 < peak) lo = v; else hi = v;
  }
  return lo;
}

// ---- the beans: one canvas, only while they fly ----------------------------------------------------------------
/** cubic-bezier(.23,1,.32,1), the system's --ease-out, as a function of time. */
function easeOut(t) {
  const [x1, y1, x2, y2] = [0.23, 1, 0.32, 1];
  const bx = (u) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 22; i++) { u = (lo + hi) / 2; if (bx(u) < t) lo = u; else hi = u; }
  return by(u);
}

/** One roasted bean, drawn once (brown mixed with the wine, a cream catch-light, the crease). */
function beanSprite(dpr) {
  const w = 22, h = 30;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  g.translate(w / 2, h / 2);
  const grad = g.createRadialGradient(-3, -5, 1, 0, 0, 14);
  grad.addColorStop(0, '#7a3222');
  grad.addColorStop(0.55, '#4f170f');
  grad.addColorStop(1, '#2e0a07');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(0, 0, 9.2, 13.4, 0, 0, Math.PI * 2);
  g.fill();
  g.lineCap = 'round';
  g.strokeStyle = 'rgb(251 246 236 / .22)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(0.9, -11);
  g.bezierCurveTo(-3.1, -4, 4.9, 4, 0.9, 11);
  g.stroke();
  g.strokeStyle = '#1f0605';
  g.lineWidth = 1.9;
  g.beginPath();
  g.moveTo(0, -11.2);
  g.bezierCurveTo(-4, -4, 4, 4, 0, 11.2);
  g.stroke();
  return { c, w, h };
}

function beans(canvas) {
  if (!canvas?.isConnected) return;
  const W = A.STAGE.w, H = A.STAGE.h;
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  const sprite = beanSprite(dpr);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const list = [];
  // precomputed points on the target's rings (the circles' own maths: getPointAtLength of a circle, once)
  for (const ring of RINGS) {
    const off = rnd(0, Math.PI * 2);
    for (let i = 0; i < ring.n; i++) {
      const th = off + (i / ring.n) * Math.PI * 2;
      const ex = C.x + Math.cos(th) * (ring.r + rnd(-2.5, 2.5));
      const ey = C.y + Math.sin(th) * (ring.r + rnd(-2.5, 2.5));
      const from = th + rnd(-0.55, 0.55);
      const far = rnd(880, 1000);
      const sx = C.x + Math.cos(from) * far, sy = C.y + Math.sin(from) * far;
      const bend = rnd(-140, 140); // a little sideways swing, so they swirl in rather than converge on rails
      const mx = (sx + ex) / 2 - Math.sin(from) * bend, my = (sy + ey) / 2 + Math.cos(from) * bend;
      const end = th + rnd(-0.22, 0.22); // the long axis along the ring (the sprite is tall), a hand-laid wobble
      list.push({ sx, sy, mx, my, ex, ey, end, start: end + rnd(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1), delay: rnd(ring.d0, ring.d1), s: ring.s * rnd(0.92, 1.06) });
    }
  }
  const last = Math.max(...list.map((b) => b.delay)) + BEAN_MS;
  let t = 0;
  function draw() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of list) {
      const u = Math.min(1, Math.max(0, (t - b.delay) / BEAN_MS));
      if (u <= 0) continue;
      const e = easeOut(u), m = 1 - e;
      const x = m * m * b.sx + 2 * m * e * b.mx + e * e * b.ex;
      const y = m * m * b.sy + 2 * m * e * b.my + e * e * b.ey;
      const a = b.start + (b.end - b.start) * e;
      const k = dpr * b.s;
      g.setTransform(k * Math.cos(a), k * Math.sin(a), -k * Math.sin(a), k * Math.cos(a), x * dpr, y * dpr);
      g.drawImage(sprite.c, -sprite.w / 2, -sprite.h / 2, sprite.w, sprite.h);
    }
  }
  const lp = loop(canvas, (dt) => {
    t += dt * 1000;
    draw();
    if (t >= last) stop(); // landed: the last frame stays, the loop is gone
  });
  function stop() { lp.stop(); stopBeans = null; }
  stopBeans = stop;
}

export const tour = {
  screen: 'show',
  cap: "«Бариста: принято» (у гостя открывается через 15 с, в показе через 1,5 с): галочка, «Заказ Айгерим принят», зёрна в мишень",
  dwell: 7500,
  setup(t, { fresh }) { toShow(t.app, fresh); },
  async play(t) {
    await t.until(() => t.app.state.armed, 4000); // the tour's own lock is 1.5 s (a guest's is 15 s)
    await t.wait(500);
    await t.finger.tap('.receipt .accept');
    t.finger.hide();
    await t.wait(4400);
  },
};

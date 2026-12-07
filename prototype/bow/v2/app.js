// bow v2 «Прицел»: the sketch page. The bow itself is aim.js (the module the prototype's m8 takes); this file is the
// stage around it: fit, the guest ending, the barista's «Принято», the beans, the prototype's toolbar.
//   ending (ms after aim's onDone)  0 the roundel flies to the emblem while the paper opens from it (a circle scaled by
//   transform, 520) · 280 words rise · 520 «Принято» starts its 15 s lock (a slow fill; a tap only points at the line
//   «Эту кнопку нажимает бариста»). Then «Принято» (click: a slid-off press records nothing) records once.
// Reduced motion: the arrow is shown in the target, the screens cross-fade.
import { createAim, C } from './aim.js';

const $ = (s) => document.getElementById(s);
const kiosk = $('kiosk'), ending = $('ending'), paper = $('paper'), endIn = $('endIn'), accept = $('accept'), forBarista = $('forBarista'), ok = $('ok');
const E = { x: 410, y: 210 }, DE = 170, D = 300; // the emblem on the thank-you
const EMB = `translate(${E.x - C.x}px,${E.y - C.y}px) scale(${DE / D})`;
const ARM = 15000; // «Принято» unlocks this long after the order card is up: a guest's stray tap must not lose the order
const OUT = 'cubic-bezier(.23,1,.32,1)', INOUT = 'cubic-bezier(.77,0,.175,1)';
accept.style.setProperty('--arm', `${ARM}ms`);

// ---- reduced motion: the OS setting, or the toolbar's override (aim.js listens to the same 'reducedchange') ----
const mq = matchMedia('(prefers-reduced-motion: reduce)');
let rmUser = null;
const reduced = () => (rmUser ?? mq.matches);
const rmBtn = $('rm');
function syncRm() { const r = reduced(); document.documentElement.classList.toggle('rm', r); rmBtn.setAttribute('aria-pressed', String(r)); }
mq.addEventListener?.('change', syncRm);
rmBtn.addEventListener('click', () => { rmUser = !reduced(); syncRm(); dispatchEvent(new CustomEvent('reducedchange', { detail: reduced() })); });
syncRm();

// ---- the ending's own clock ----
let endState = null; // null (the bow has it) · ending · accepted · leaving
let armed = false, acceptedOnce = false;
const anims = [], timers = [];
const T = (el, k, o) => { const a = el.animate(k, { fill: 'both', ...o }); anims.push(a); return a; };
const later = (ms, f) => timers.push(setTimeout(f, ms));
const stats = { accepted: 0, lockedTaps: 0 };

const aim = createAim({
  stage: kiosk,
  surface: $('details'),
  confirm: $('confirm'),
  dim: [$('form'), $('foot')],
  hint: $('hint'),
  label: 'Айгерим · 4 020 ₸',
  reduced,
  onDone: ({ world, calm }) => toEnding(world, calm),
});
const world = aim.world;
window.__v2 = { get state() { return endState ?? aim.state; }, stats, get pull() { return aim.pull; }, aim };
Object.defineProperties(stats, { shots: { get: () => aim.stats.shots }, cancels: { get: () => aim.stats.cancels }, taps: { get: () => aim.stats.taps } });

// ---- fit the stage ----
let K = 1, dpr = 1, size = '';
function fit() {
  if (size === `${innerWidth}x${innerHeight}`) return; // iOS fires several resizes a rotation
  size = `${innerWidth}x${innerHeight}`;
  K = Math.min(innerWidth / 820, innerHeight / 1180);
  kiosk.style.transform = `translate(${(innerWidth - 820 * K) / 2}px,${(innerHeight - 1180 * K) / 2}px) scale(${K})`;
  dpr = Math.min(2, (devicePixelRatio || 1) * K);
  aim.fit();
}
addEventListener('resize', fit);
addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---- GUEST ending: the roundel becomes the emblem, the paper opens from it, the thank-you rises ----
function toEnding(w, calm) {
  endState = 'ending';
  ending.style.visibility = 'visible';
  if (calm) {
    T(w, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'none', offset: 0.4 }, { opacity: 0, transform: EMB, offset: 0.41 }, { opacity: 1, transform: EMB }], { duration: 420 });
    T(ending, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 100 });
  } else {
    T(w, [{ transform: 'scale(1.6)' }, { transform: EMB }], { duration: 520, easing: INOUT });
    T(paper, [{ transform: 'scale(.001)' }, { transform: 'scale(1)' }], { duration: 520, easing: INOUT });
    [...endIn.children].forEach((n, i) => T(n, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { delay: 280 + i * 70, duration: 440, easing: OUT }));
  }
  later(calm ? 420 : 520, () => { accept.classList.add('is-arming'); later(ARM, () => { armed = true; accept.setAttribute('aria-disabled', 'false'); }); });
}

// ---- BARISTA: «Принято» records once; a check and «Заказ Айгерим принят»; beans settle into the rings; back ----
accept.addEventListener('click', (e) => {
  if (endState !== 'ending') return;
  if (!armed) { // locked: a guest's tap records nothing; the line says whose button it is
    stats.lockedTaps++;
    forBarista.animate(reduced()
      ? [{ color: 'var(--color-muted)' }, { color: 'var(--color-primary)', offset: 0.3 }, { color: 'var(--color-muted)' }]
      : [{ transform: 'none', color: 'var(--color-muted)' }, { transform: 'scale(1.08)', color: 'var(--color-primary)', offset: 0.3 }, { transform: 'none', color: 'var(--color-muted)' }],
    { duration: 600, easing: 'ease-out' });
    return;
  }
  if (acceptedOnce) return;
  acceptedOnce = true; stats.accepted++; endState = 'accepted';
  accept.setAttribute('aria-disabled', 'true');
  const calm = reduced();
  if (!calm) {
    const b = accept.getBoundingClientRect(), w = b.width / K, h = b.height / K;
    const lx = e.detail ? (e.clientX - b.left) / K : w / 2, ly = e.detail ? (e.clientY - b.top) / K : h / 2; // keyboard: from the centre
    const r = Math.hypot(Math.max(lx, w - lx), Math.max(ly, h - ly));
    const dot = document.createElement('span');
    dot.className = 'dot';
    Object.assign(dot.style, { left: `${lx - r}px`, top: `${ly - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
    accept.append(dot);
    T(dot, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 260, easing: OUT });
    T(accept, [{ color: '#FBF6EC' }, { color: '#650103' }], { duration: 200, easing: OUT });
  }
  ok.style.visibility = 'visible';
  T(endIn, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: calm ? 'none' : 'translateY(-10px)' }], { delay: 140, duration: 260, easing: OUT });
  T(world, [{ opacity: 1 }, { opacity: 0 }], { delay: 140, duration: 220, easing: OUT });
  const disc = $('okDisc'), check = $('check'), words = $('okT');
  const Lc = check.getTotalLength();
  check.style.strokeDasharray = `${Lc.toFixed(2)} ${(Lc + 40).toFixed(2)}`;
  if (calm) {
    T(disc, [{ opacity: 0 }, { opacity: 1 }], { delay: 160, duration: 260 });
    T(words, [{ opacity: 0 }, { opacity: 1 }], { delay: 160, duration: 260 });
  } else {
    T(disc, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { delay: 220, duration: 300, easing: OUT });
    T(check, [{ strokeDashoffset: Lc }, { strokeDashoffset: 0 }], { delay: 420, duration: 340, easing: OUT });
    T(words, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { delay: 380, duration: 380, easing: OUT });
    later(260, beans);
  }
  later(1750, back);
});
function back() {
  // the barista is done: the ending and the confirmation fade off a fresh details screen. #ok still covers it and takes
  // every touch until hideEnd(): the bow listens on #details only, so no shot can start under the fade.
  endState = 'leaving';
  endIn.style.opacity = '0'; $('okDisc').style.opacity = '1'; $('okT').style.opacity = '1';
  clean();
  aim.reset();
  world.style.opacity = '0';
  const f = [{ opacity: 1 }, { opacity: 0 }];
  T(ending, f, { duration: 320, easing: 'ease' });
  T(ok, f, { duration: 320, easing: 'ease' }).finished.then(hideEnd, () => {});
  T(world, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease' });
}
/** the ending's own animations and timers only: the bow's are aim.reset()'s */
function clean() {
  timers.splice(0).forEach(clearTimeout);
  for (const a of anims.splice(0)) a.cancel();
  stopBeans?.();
  armed = acceptedOnce = false;
  accept.setAttribute('aria-disabled', 'true'); accept.classList.remove('is-arming'); accept.querySelectorAll('.dot').forEach((n) => n.remove());
}
function hideEnd() {
  clean();
  endState = null;
  ending.style.visibility = ok.style.visibility = '';
  endIn.style.opacity = world.style.opacity = $('okDisc').style.opacity = $('okT').style.opacity = '';
  beansCv.width = beansCv.height = 0; // the beans' backing store goes with them
}
$('again').addEventListener('click', () => { hideEnd(); aim.reset(); });

// ---- the beans: a canvas only while they fly (m9's beans, faster) ----
const beansCv = $('beans');
let stopBeans = null, sprite = null;
const easeOut = (t) => 1 - (1 - t) ** 4;
const clamp = (v) => Math.max(0, Math.min(1, v));
function beanSprite(r) {
  const w = 22, h = 30, c = document.createElement('canvas');
  c.width = Math.ceil(w * r); c.height = Math.ceil(h * r);
  const g = c.getContext('2d');
  g.scale(r, r); g.translate(w / 2, h / 2);
  const grad = g.createRadialGradient(-3, -5, 1, 0, 0, 14);
  grad.addColorStop(0, '#7a3222'); grad.addColorStop(0.55, '#4f170f'); grad.addColorStop(1, '#2e0a07');
  g.fillStyle = grad; g.beginPath(); g.ellipse(0, 0, 9.2, 13.4, 0, 0, Math.PI * 2); g.fill();
  g.lineCap = 'round'; g.strokeStyle = '#1f0605'; g.lineWidth = 1.9;
  g.beginPath(); g.moveTo(0, -11.2); g.bezierCurveTo(-4, -4, 4, 4, 0, 11.2); g.stroke();
  return { c, w, h, r };
}
function beans() {
  const r = dpr, B = { x: 410, y: 470 }, MS = 820;
  beansCv.width = Math.round(820 * r); beansCv.height = Math.round(1180 * r);
  const bctx = beansCv.getContext('2d');
  if (sprite?.r !== r) sprite = beanSprite(r);
  const sp = sprite, rnd = (a, b) => a + Math.random() * (b - a), list = [];
  for (const ring of [{ rad: 104, n: 14, s: 0.86, d1: 120 }, { rad: 152, n: 20, s: 1, d1: 240 }]) {
    const off = rnd(0, 6.28);
    for (let i = 0; i < ring.n; i++) {
      const th = off + (i / ring.n) * Math.PI * 2, from = th + rnd(-0.5, 0.5), far = rnd(860, 980);
      list.push({ sx: B.x + Math.cos(from) * far, sy: B.y + Math.sin(from) * far, ex: B.x + Math.cos(th) * ring.rad, ey: B.y + Math.sin(th) * ring.rad,
        end: th + rnd(-0.2, 0.2), spin: rnd(1.2, 2.4) * (Math.random() < 0.5 ? -1 : 1), delay: rnd(0, ring.d1), s: ring.s * rnd(0.92, 1.06) });
    }
  }
  const lastT = Math.max(...list.map((b) => b.delay)) + MS, t0 = performance.now();
  let id = 0;
  const tick = (now) => {
    const t = now - t0;
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, beansCv.width, beansCv.height);
    for (const b of list) {
      const u = clamp((t - b.delay) / MS);
      if (u <= 0) continue;
      const e = easeOut(u), x = b.sx + (b.ex - b.sx) * e, y = b.sy + (b.ey - b.sy) * e, a = b.end + b.spin * (1 - e), k = r * b.s;
      bctx.setTransform(k * Math.cos(a), k * Math.sin(a), -k * Math.sin(a), k * Math.cos(a), x * r, y * r);
      bctx.drawImage(sp.c, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    }
    id = t < lastT ? requestAnimationFrame(tick) : 0; // landed: the last frame stays, the loop is gone
    if (!id) stopBeans = null;
  };
  stopBeans = () => { cancelAnimationFrame(id); stopBeans = null; };
  id = requestAnimationFrame(tick);
}

fit();

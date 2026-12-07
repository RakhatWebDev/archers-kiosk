// m6 · «В корзину» — «Добавить» → the cart bar. OWNER: builder B (m4, m5, m6).
// PLAN: PLAN.json → moments[5] (m6-add-to-cart). STATUS: built.
//
// HOOKS:
//   addToCart({ fromEl, photo, button, sheet, product, commit })   «Добавить» was tapped. The line is already in
//       S.cart, S.open is null and the sheet has .leaving (no more taps). commit({ roll: true }) removes the sheet and
//       shows/updates the cart bar (count + total odometers roll). The sheet's DOM is gone after commit: clone
//       fromEl (.sheet-cup) or read its rect BEFORE. The first add creates the bar's visibility: measure it AFTER commit.
// MAY TOUCH: .add (the CTA morph, a pseudo-element via m6.css), .cart-bar (squash, burst you add inside it or in app.fx),
//   app.nums.count / app.nums.total, flying clones in app.fx.
// MUST NOT: touch .sheet-cup / .sheet-photo transforms before commit (m3, m4 may still be animating them: clone instead).
//
// Timeline (ms from the tap)
//   0     «Добавить» says «Добавлено» first: on its copy in app.fx (the real button hides) the word morphs letter by letter
//         (core/textmorph.js, «посадка»; shared letters glide, the rest fade) while the price fades; from 260 ms on (the
//         times below shift by that) the copy becomes a cup holder: it loses its label (120) and is
//         clipped from the full button to a U-shaped holder (200, --ease-out; clip-path inset instead of the plan's
//         scaleX + border-radius, which would squash the corners); the holder's mouth (a darker cream ellipse) shows.
//         A copy of the photo is cut down to a round token around the cup (clip-path circle, 280, --ease-out) and drops
//         into the holder (440, --ease-in-out), sinking behind its front. The sheet fades and slides 24 px (60 → 380):
//         the kiosk's own fadeSheet on «Добавить».
//   (timings below were shortened in the fix pass: holder 300, sheet fade 160, commit at 300, arc from ~300, landing ~920)
//   380   commit: the sheet is removed, the bar shows the line (numbers held at their old values until the landing).
//         First drink: the bar rises from the edge (420, drawer curve) and is home before the token lands.
//   460   the holder squashes as it takes the weight and dissolves; the token leaves it on an arc to the bar's count
//         (x --ease-in-out, y ease-out up / gravity down, scale → .2, 620)
//   1080  landing: the bar squats (scaleY ≈ .96) and springs back on «посадка»; 8 thin wine rays and 3 rings flash
//         above it (380, --ease-out, the arrow's ripple language); count and total roll; the label bumps 1.03.
//   Reduced motion: the sheet fades (200), the numbers swap with the odometer's fade, a small photo fades in the bar.
//
//   quickAdd({ photo, product, commit })   a drink without options was tapped on its card (no sheet): the line is
//       already in S.cart. commit({ roll }) shows/updates the bar. The card photo, cut to a round token, takes the same
//       arc into the count and the bar catches it (the kiosk's flyToCart, in this moment's language). Reduced: numbers only.
import { toSheet, withCart } from './setup.js';
import { SPRING, runSpring, reduced, play, stageRect, clamp, wait, ease } from '../core/motion.js';
import { morph } from '../core/textmorph.js';
import { cupPoint } from './m4.js';

const FALL = 'cubic-bezier(.55,.055,.675,.19)';
const NS = 'http://www.w3.org/2000/svg';
const HOLDER_W = 136; // the cup holder's width
const TOKEN = 78; // the token's diameter as it sits in the holder

let squash = null;

const mk = (cls, parent, tag = 'div') => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.append(e);
  return e;
};
const place = (el, x, y, w, h) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

async function add({ fromEl, photo, button, sheet, commit }, app) {
  const bar = app.$('.cart-bar', app.sec.menu);
  const first = !bar || bar.hidden;
  const shown = shownOf(app, bar);

  if (reduced()) {
    await play(sheet, { opacity: [1, 0] }, { duration: 200, fill: 'forwards' }).finished.catch(() => {});
    commit({ roll: true });
    if (!bar) return;
    if (first) play(bar, { opacity: [0, 1] }, { duration: 200 });
    const c = stageRect(bar.querySelector('.cb-count'));
    const t = mk('m6-calm', app.fx);
    place(t, c.cx - 22, c.cy - 22, 44, 44);
    t.style.backgroundImage = `url("${fromEl.querySelector('img').currentSrc || fromEl.querySelector('img').src}")`;
    await play(t, { opacity: [0, 1, 0] }, { duration: 360 }).finished.catch(() => {});
    t.remove();
    return;
  }

  // ---- read everything off the sheet before it goes
  const P = { ...stageRect(photo), w: photo.offsetWidth, h: photo.offsetHeight };
  const C = cupPoint(sheet, 'center');
  const B = stageRect(button);
  const cx = C.stage.x - P.x, cy = C.stage.y - P.y; // the cup in the copy's own px
  const R = clamp(C.w * C.scale * 0.6, 90, 260);
  const Rbig = Math.hypot(Math.max(cx, P.w - cx), Math.max(cy, P.h - cy));
  const hx = B.cx, my = B.y + 6; // the holder's centre line and its mouth

  // ---- the holder: mouth (behind the token), token, front (the button's copy)
  const mouth = mk('m6-mouth', app.fx);
  place(mouth, hx - HOLDER_W / 2 + 4, my - 9, HOLDER_W - 8, 18);
  const wx = mk('m6-fly', app.fx);
  const wy = mk('m6-fly', wx);
  const shot = mk('m6-shot', wy);
  place(shot, P.x, P.y, P.w, P.h);
  const cup = fromEl.cloneNode(true);
  cup.querySelectorAll('canvas, .m5-ripple, .m5-target').forEach((n) => n.remove());
  shot.append(cup);
  const front = mk('m6-front', app.fx);
  front.dataset.theme = 'c';
  place(front, B.x, B.y, B.w, B.h);
  const copy = button.cloneNode(true);
  copy.classList.remove('is-pressed');
  copy.removeAttribute('data-act');
  front.append(copy);
  button.style.visibility = 'hidden';

  const L = (B.w - HOLDER_W) / 2;
  const SAID = 260; // «Добавлено» is read, then the button turns into the holder
  const [word, price] = copy.children;
  morph(word, app.data.UI.added);
  play(price, { opacity: [1, 0] }, { duration: 120, fill: 'forwards' });
  play(word, { opacity: [1, 0] }, { duration: 120, delay: SAID, fill: 'forwards' });
  play(copy, { clipPath: ['inset(0px 0px 0px 0px round 16px)', `inset(6px ${L}px 0px ${L}px round 14px 14px 32px 32px)`] }, { duration: 200, delay: SAID, fill: 'both' });
  play(mouth, { opacity: [0, 1], transform: ['scaleX(.6)', 'none'] }, { duration: 200, delay: SAID + 80, fill: 'backwards' });

  shot.style.transformOrigin = `${cx}px ${cy}px`;
  const k = TOKEN / (2 * R);
  play(shot, { clipPath: [`circle(${Rbig}px at ${cx}px ${cy}px)`, `circle(${R}px at ${cx}px ${cy}px)`] }, { duration: 280, fill: 'forwards' });
  play(shot, { transform: ['none', `translate(${hx - (P.x + cx)}px, ${my + 12 - (P.y + cy)}px) scale(${k})`] }, { duration: 300, delay: SAID, easing: ease.inOut, fill: 'both' });
  play(sheet, { opacity: [1, 0], transform: ['none', 'translateY(24px)'] }, { duration: 160, fill: 'forwards' }); // fast: no double exposure over the menu

  await wait(SAID + 300);
  commit({ roll: false, holdPills: true });
  if (!bar?.isConnected) { wx.remove(); mouth.remove(); front.remove(); return; }
  const land = hold(app, bar, first, shown);

  // the holder takes the weight, then dissolves where it stood
  front.style.transformOrigin = `50% 100%`;
  play(front, { transform: ['none', 'scale(1.04, .9)', 'none'] }, { duration: 200 });
  play(front, { opacity: [1, 0] }, { duration: 220, delay: 90, fill: 'forwards' });
  play(mouth, { opacity: [1, 0] }, { duration: 220, delay: 90, fill: 'forwards' });
  setTimeout(() => { front.remove(); mouth.remove(); }, 340);

  await toss(app, bar, wx, wy, hx, my + 12, land, first);
}

/** Before commit: what the bar shows now. */
function shownOf(app, bar) {
  return { count: app.nums.count?.value, total: app.nums.total?.value, word: bar?.querySelector('.cb-word')?.textContent };
}
/** After commit: the old numbers stay until the drink lands; a first bar rises from the edge. Returns the landing point. */
function hold(app, bar, first, shown) {
  if (!first) { // hold the old numbers: they roll when the drink arrives, not at the tap
    app.nums.count.set(shown.count, { instant: true });
    app.nums.total.set(shown.total, { instant: true });
    bar.querySelector('.cb-word').textContent = shown.word;
  }
  const cnt = stageRect(bar.querySelector('.cb-count'));
  if (first) { // «1 напиток» appears when the drink lands, not before
    bar.querySelector('.cb-l').style.opacity = '0';
    play(bar, { transform: ['translateY(140px)', 'none'] }, { duration: 420, easing: ease.drawer, fill: 'backwards' });
  }
  return { x: cnt.cx, y: stageRect(bar).y + 8 };
}

/** The token (wy inside wx, in app.fx) tossed from (hx, ty0) on an arc into the count; the bar catches it. */
async function toss(app, bar, wx, wy, hx, ty0, land, first) {
  const label = bar.querySelector('.cb-l');
  const dx = land.x - hx, dy = land.y - ty0;
  const peak = Math.min(0, dy) - 220; // a clear toss up and over, not a hop
  const up = Math.sqrt(-peak), down = Math.sqrt(dy - peak);
  const o = up / (up + down);
  wy.style.transformOrigin = `${hx}px ${ty0}px`;
  play(wx, { transform: ['translateX(0)', `translateX(${dx}px)`] }, { duration: 620, easing: ease.inOut, fill: 'forwards' });
  play(wy, { opacity: [1, 1, 0], offset: [0, 0.86, 1] }, { duration: 620, easing: 'linear', fill: 'forwards' });
  await play(wy, [
    { transform: 'translateY(0) scale(1)', easing: ease.out },
    { transform: `translateY(${peak}px) scale(.62)`, offset: o, easing: FALL },
    { transform: `translateY(${dy}px) scale(.2)` },
  ], { duration: 620, easing: 'linear', fill: 'forwards' }).finished.catch(() => {});
  wx.remove();
  label.style.opacity = '';
  app.updatePills();
  if (!bar.isConnected || bar.hidden) return;
  caught(app, bar, land, first);
}

/** The bar takes the drink: squat + spring back, rays and rings, the numbers roll, the label bumps. */
function caught(app, bar, at, first) {
  app.nums.count.set(app.data.cartCount(app.state.cart));
  app.nums.total.set(app.data.cartTotal(app.state.cart));
  const word = bar.querySelector('.cb-word');
  const w = app.data.drinks(app.data.cartCount(app.state.cart)).replace(/^\d+ /, '');
  if (word.textContent !== w) { word.textContent = w; play(word, { opacity: [0, 1] }, { duration: 220 }); }
  const label = bar.querySelector('.cb-l');
  label.style.transformOrigin = '0 50%';
  play(label, { transform: ['scale(1)', 'scale(1.03)', 'scale(1)'] }, { duration: 300 });
  if (first) play(label, { opacity: [0, 1] }, { duration: 200 });

  // the `scale` property, not transform: the bar's CSS transition on transform (its press) would make a spring lag
  squash?.stop();
  bar.style.transformOrigin = '50% 100%';
  squash = runSpring({
    from: 1, to: 1, v: -1.35, spring: SPRING.settle,
    onUpdate: (s) => { bar.style.scale = `${(1 + (1 - s) * 0.25).toFixed(4)} ${s.toFixed(4)}`; },
    onRest: () => { bar.style.scale = ''; },
  });
  burst(app, at);
}

/** 8 thin wine rays fanned above the landing point and 3 rings (their lower halves vanish on the wine bar). */
function burst(app, at) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '-60 -60 120 120');
  s.setAttribute('class', 'm6-burst');
  place(s, at.x - 60, at.y - 60, 120, 120);
  const node = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    s.append(e);
    return e;
  };
  for (let i = 0; i < 8; i++) {
    const a = ((-168 + (i * 156) / 7) * Math.PI) / 180;
    const r1 = 16, r2 = i % 2 ? 34 : 42, len = r2 - r1;
    const l = node('line', { x1: (Math.cos(a) * r1).toFixed(2), y1: (Math.sin(a) * r1).toFixed(2), x2: (Math.cos(a) * r2).toFixed(2), y2: (Math.sin(a) * r2).toFixed(2), 'stroke-dasharray': `${len} ${len}` });
    // drawn outward fast, then the tail leaves; the opacity holds until the second half (eased per segment, not overall)
    play(l, [
      { strokeDashoffset: len, opacity: 1, easing: ease.out },
      { strokeDashoffset: 0, opacity: 1, offset: 0.45, easing: ease.out },
      { strokeDashoffset: -len * 0.9, opacity: 0 },
    ], { duration: 380, easing: 'linear', fill: 'forwards' });
  }
  [12, 21, 30].forEach((r, i) => {
    const c = node('circle', { r, cx: 0, cy: 0 });
    play(c, { transform: ['scale(.6)', 'scale(1)'] }, { duration: 380, delay: i * 40, fill: 'both' });
    play(c, { opacity: [0.9, 0.7, 0], offset: [0, 0.5, 1] }, { duration: 380, delay: i * 40, easing: 'linear', fill: 'both' });
  });
  app.fx.append(s);
  setTimeout(() => s.remove(), 520);
}

/** A quick drink from its card: the photo is cut to a round token and tossed into the bar. */
async function quick({ photo, commit }, app) {
  const bar = app.$('.cart-bar', app.sec.menu);
  const first = !bar || bar.hidden;
  const shown = shownOf(app, bar);
  if (reduced() || !bar || !photo) return commit({ roll: true });
  const P = stageRect(photo);
  const img = photo.querySelector('img');
  commit({ roll: false, holdPills: true });
  const land = hold(app, bar, first, shown);
  const wx = mk('m6-fly', app.fx);
  const wy = mk('m6-fly', wx);
  const shot = mk('m6-shot', wy);
  place(shot, P.x, P.y, P.w, P.h);
  shot.innerHTML = `<img src="${img.currentSrc || img.src}" alt="" style="width:100%;height:100%;object-fit:cover">`;
  const r = Math.min(P.w, P.h) / 2;
  play(shot, { clipPath: [`inset(0px round 24px)`, `inset(${(P.h - 2 * r * 0.8) / 2}px ${(P.w - 2 * r * 0.8) / 2}px round ${r}px)`] }, { duration: 240, fill: 'forwards' });
  await toss(app, bar, wx, wy, P.cx, P.cy, land, first);
}

export const hooks = {
  addToCart(ctx, app) { return add(ctx, app); },
  quickAdd(ctx, app) { return quick(ctx, app); },
};

export const tour = {
  screen: 'menu',
  cap: '«Добавить»: напиток летит в корзину, счёт крутится при посадке',
  setup(t, { fresh }) {
    toSheet(t.app, fresh, 'latte'); // keeps the latte m4/m5 dressed when the tour comes straight from them
    if (t.app.state.open?.panel) t.app.openPanel(null);
    withCart(t.app); // a cart already: the count and total roll when the drink lands
  },
  async play(t) {
    await t.wait(700);
    await t.finger.tap('.sheet .add');
    await t.wait(2200);
  },
};

// m3 · «Карточка → напиток» — card press, card → drink sheet, and back. OWNER: builder A (m1, m2, m3).
// PLAN: PLAN.json → moments[2] (m3-card-to-sheet).
//
// HOOKS:
//   cardPress({ card, photo, product })   pointerdown on a card's photo, name or size chip (respond here: the lift).
//   cardRelease({ card, photo, product, opened })   the finger lifted or slid off (opened: the tap will open the sheet).
//   cardOpen({ card, photo, product, commit })   the tap opens the drink. S.open is set. commit() mounts div.sheet in
//       section.menu (absolute, inset 0, above the cart bar) and starts its steam/drops (they fade in from 340 ms).
//   sheetClose({ card, photo, sheet, commit })   «Меню» on the sheet. S.open is null, the sheet has .leaving (no taps).
//       commit() removes the sheet. Animate it back into `card` before calling commit.
//   card = li.card, photo = its .card-img (the rounded frame with the img), sheet = div.sheet.
// MAY TOUCH: .card-img and its img (lift), other li.card (neighbours step back while opening/closing), div.sheet as a whole,
//   .sheet-photo (the morphing frame), .sheet-shade, .sheet-head, and .sheet-ctl's children for the entrance only
//   (first ~500 ms, transform/opacity), colour-field layers you add to section.menu or app.fx.
// MUST NOT: touch .sheet-cup (m4 scales it), .panel/.opt (m5), .add (m6).
//
// What it does: on pointerdown the card's photo lifts (scale 1.05, −6 px), a little past the card's edge; a slide-off
// drops it back on the «касание» spring. On open the photo flies and grows into the sheet's big photo (one layer,
// transform + clip-path, 460 ms on the drawer curve — the kiosk's view-transition morph done by hand), while a colour
// field of the drink (its tint mixed with wine) pours out of the card as a circle (600 ms, in-out) and the neighbours step back;
// then the sizes and «Добавить» rise from below. «Меню» plays it backwards: the photo shrinks into its card and the
// circle closes into it. Reduced motion: crossfades only.
import { reduced, ease, play, freeze, runSpring, springOf, SPRING, stageRect, STAGE } from '../core/motion.js';
import { toMenu } from './setup.js';

let app = null;
const LIFT_Y = -6, LIFT_S = 0.05;
const PRESS = { ...springOf(1, 0.12) }; // reaches the lift in about the plan's 120 ms, critically damped
const OPEN_MS = 460, FIELD_MS = 600, FIELD_DELAY = 60, CLOSE_MS = 420;
const ASPECT = 0.8; // every drink photo is 4:5

export function init(a) {
  app = a;
  // the sheet can also leave without us (m6's «Добавить», a reset): never leave a field or a hidden photo behind
  new MutationObserver(() => { if (cur && !cur.sheet.isConnected) settle(cur); }).observe(app.sec.menu, { childList: true });
}

// ---- the lift ----------------------------------------------------------------------------------------------------
const lifts = new WeakMap(); // .card-img → spring of the lift amount (0 rest … 1 lifted)
function lift(photo, to, spring) {
  const prev = lifts.get(photo);
  prev?.stop();
  const s = runSpring({
    from: prev?.value ?? 0, v: prev?.velocity ?? 0, to, spring,
    onUpdate: (p) => { photo.style.transform = p ? `translateY(${LIFT_Y * p}px) scale(${1 + LIFT_S * p})` : ''; },
  });
  lifts.set(photo, s);
}
function rest(photo) {
  lifts.get(photo)?.stop();
  lifts.delete(photo);
  photo.style.transform = '';
}

// ---- geometry ----------------------------------------------------------------------------------------------------
/** The whole photo (not its crop) as object-fit: cover lays it into box R. */
function cover(R) {
  const w = Math.max(R.w, R.h * ASPECT), h = w / ASPECT;
  return { x: R.x + (R.w - w) / 2, y: R.y + (R.h - h) / 2, w, h };
}
const inset = (t, r, b, l, rad) => `inset(${t}px ${r}px ${b}px ${l}px round ${rad}px)`;
/** Transform + clip that make the flying photo (laid out at I) look like the card photo C. */
function atCard(I, C) {
  const s = C.w / I.w;
  return { transform: `translate(${C.x - I.x}px, ${C.y - I.y}px) scale(${s})`, clipPath: inset(0, 0, 0, 0, 24 / s) };
}
/** …and like the sheet's photo: the image cut to the photo frame P. */
const atSheet = (I, P) => ({ transform: 'none', clipPath: inset(P.y - I.y, I.x + I.w - P.x - P.w, I.y + I.h - P.y - P.h, P.x - I.x, 0) });
const far = (x, y) => Math.hypot(Math.max(x, STAGE.w - x), Math.max(y, STAGE.h - y)) + 4;

/** One layer that carries the photo between the card and the sheet, inside the sheet's hero (under its shade and name). */
function flyer(sheet, I) {
  const hero = sheet.querySelector('.sheet-hero');
  const H = stageRect(hero);
  const src = sheet.querySelector('.sheet-cup img');
  const el = document.createElement('div');
  el.className = 'm3-fly';
  Object.assign(el.style, { left: `${I.x - H.x}px`, top: `${I.y - H.y}px`, width: `${I.w}px`, height: `${I.h}px` });
  el.innerHTML = `<img src="${src.getAttribute('src')}" alt="" draggable="false" style="${src.getAttribute('style') ?? ''}">`;
  sheet.querySelector('.sheet-photo').after(el);
  return el;
}
/** The drink's colour field, poured from the card: night, with the drink's tint (mixed with wine) around the card. */
function field(sheet, product, C) {
  const el = document.createElement('div');
  el.className = 'm3-field';
  el.style.setProperty('--tint', product.tint ?? '#650103');
  el.style.setProperty('--fx', `${C.cx}px`);
  el.style.setProperty('--fy', `${C.cy}px`);
  el.innerHTML = '<div class="m3-tint"></div>';
  sheet.before(el);
  return el;
}

const neighbours = (card) => app.$$('.card', app.sec.menu).filter((c) => c !== card);
/** Only the cards the guest can see step back (fewer layers moving at once). */
const visibleNeighbours = (card) => neighbours(card).filter((n) => { const r = stageRect(n); return r.y < STAGE.h && r.y + r.h > 0; });
const STEP_BACK = { transform: 'scale(.94)', opacity: 0.4 };
/** The sheet's parts that rise in after the photo (time after open, px to rise). */
function parts(sheet) {
  const q = (s) => sheet.querySelector(s);
  const ctl = [...(q('.sheet-ctl')?.children ?? [])];
  return [
    [q('.sheet-shade'), 120, 0, 340], [q('.btn-back'), 200, -8, 320], [q('.sheet-head'), 200, 16, 380],
    ...ctl.map((el, i) => [el, 120 + Math.min(i, 3) * 20, 24, 320]),
  ].filter(([el]) => el);
}

// ---- the open / close state --------------------------------------------------------------------------------------
let cur = null; // { sheet, card, photo, fly, field, anims[], closing, done }

/** Ends whatever is in flight at once: the photo back, the field gone, the neighbours up. */
function settle(c) {
  if (!c || c.done) return;
  c.done = true;
  for (const a of c.anims) a.cancel();
  c.fly?.remove();
  c.field?.remove();
  if (c.photo) { c.photo.style.opacity = ''; rest(c.photo); }
  for (const n of neighbours(c.card)) for (const a of n.getAnimations()) if (a.id === 'm3') a.cancel();
  if (c.sheet.isConnected) {
    c.sheet.style.background = '';
    const sp = c.sheet.querySelector('.sheet-photo');
    if (sp) sp.style.opacity = '';
  }
  if (cur === c) cur = null;
}

export const hooks = {
  cardPress({ photo, product }) {
    // decode the big photo while the finger is down, so the flight does not decode on its first frame
    const im = new Image();
    im.src = app.data.photo(product, true);
    im.decode?.().catch(() => {});
    if (reduced() || cur) return; // reduced: the kiosk's own darkening press (CSS)
    lift(photo, 1, PRESS);
  },
  cardRelease({ photo, opened }) {
    if (!opened && lifts.has(photo)) lift(photo, 0, SPRING.touch);
  },

  cardOpen({ card, photo, product, commit }) {
    settle(cur);
    const C = stageRect(photo); // where the guest sees the photo now (lifted)
    commit();
    const sheet = app.$('.sheet', app.sec.menu);
    if (!sheet) return;
    if (reduced()) {
      rest(photo);
      play(sheet, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: ease.out });
      return;
    }
    const sp = sheet.querySelector('.sheet-photo');
    const P = stageRect(sp);
    const I = cover(stageRect(sheet.querySelector('.sheet-cup')));
    const c = (cur = { sheet, card, photo, anims: [], done: false });

    // the photo: one layer from the card to the sheet; the real one shows when it lands
    c.fly = flyer(sheet, I);
    sp.style.opacity = '0';
    photo.style.opacity = '0';
    const a = c.fly.animate([atCard(I, C), atSheet(I, P)], { duration: OPEN_MS, easing: ease.drawer, fill: 'both' });
    // the colour field pours out of the card under it
    sheet.style.background = 'transparent';
    c.field = field(sheet, product, C);
    const f = c.field.animate([{ clipPath: `circle(0px at ${C.cx}px ${C.cy}px)` }, { clipPath: `circle(${far(C.cx, C.cy)}px at ${C.cx}px ${C.cy}px)` }], { duration: FIELD_MS, delay: FIELD_DELAY, easing: ease.inOut, fill: 'both' }); // in-out: the circle is seen opening (out reads as a cut)
    // the neighbours step back; then the sheet's parts rise in order
    for (const n of visibleNeighbours(card)) c.anims.push(Object.assign(n.animate([{ transform: 'none', opacity: 1 }, STEP_BACK], { duration: 240, easing: ease.out, fill: 'forwards' }), { id: 'm3' }));
    for (const [el, delay, dy, duration] of parts(sheet)) {
      c.anims.push(el.animate([{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }], { duration, delay, easing: ease.out, fill: 'backwards' }));
    }
    c.anims.push(a, f);

    a.finished.then(() => {
      if (c.done || c.closing) return;
      sp.style.opacity = '';
      c.fly.remove();
      c.fly = null;
      photo.style.opacity = ''; // under the sheet now; ready for the way back
      rest(photo);
    }, () => {});
    f.finished.then(() => {
      if (c.done || c.closing) return;
      // the drink's colour sinks into the night of the sheet, then the sheet takes its own ground back
      const t = c.field.firstElementChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: ease.inOut, fill: 'forwards' });
      c.anims.push(t);
      t.finished.then(() => {
        if (c.done || c.closing) return;
        sheet.style.background = '';
        c.field.remove();
        c.field = null;
        for (const n of neighbours(card)) for (const x of n.getAnimations()) if (x.id === 'm3') x.cancel();
        c.done = true;
        if (cur === c) cur = null;
      }, () => {});
    }, () => {});
  },

  sheetClose({ card, photo, sheet, commit }) {
    const open = cur && cur.sheet === sheet ? cur : null;
    const target = card?.isConnected && photo ? photo : null;
    if (reduced() || !target) {
      settle(open);
      play(sheet, [{ opacity: 1 }, { opacity: 0 }], { duration: reduced() ? 200 : 240, easing: ease.out, fill: 'forwards' }).finished.then(() => commit(), () => commit());
      return;
    }
    // where the photo lands: its card at rest
    if (open) open.closing = true;
    rest(target);
    const C = stageRect(target);
    const sp = sheet.querySelector('.sheet-photo');
    const P = stageRect(sp);
    const I = cover(stageRect(sheet.querySelector('.sheet-cup')));
    const c = open ?? { sheet, card, photo: target, anims: [], done: false };
    c.closing = true;
    cur = c;

    // the photo: pick up the flying layer where it is, or make one over the sheet's photo
    if (c.fly) freeze(c.fly);
    else { c.fly = flyer(sheet, I); Object.assign(c.fly.style, atSheet(I, P)); }
    sp.style.opacity = '0';
    target.style.opacity = '0';
    // the field: still pouring (pick it up) or a full circle again; the drink's colour comes back as it closes
    sheet.style.background = 'transparent';
    if (c.field) { freeze(c.field); freeze(c.field.firstElementChild); }
    else {
      c.field = field(sheet, app.data.productById[card.dataset.pid], C);
      c.field.style.clipPath = `circle(${far(C.cx, C.cy)}px at ${C.cx}px ${C.cy}px)`;
      c.field.firstElementChild.style.opacity = '0';
    }
    const tint = c.field.firstElementChild;
    tint.animate({ opacity: 1 }, { duration: 200, easing: ease.out, fill: 'forwards' });
    // the sheet's parts sink away fast
    for (const [el] of parts(sheet)) { freeze(el); el.animate({ opacity: 0, transform: 'translateY(12px)' }, { duration: 160, easing: ease.out, fill: 'forwards' }); }
    // the neighbours come back as the circle closes over them
    for (const n of neighbours(card)) for (const x of n.getAnimations()) if (x.id === 'm3') x.cancel();
    for (const n of visibleNeighbours(card)) {
      Object.assign(n.animate([STEP_BACK, { transform: 'none', opacity: 1 }], { duration: 360, delay: 80, easing: ease.out, fill: 'backwards' }), { id: 'm3' });
    }
    const a = c.fly.animate(atCard(I, C), { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' }); // travels with the circle: both land together
    c.field.animate({ clipPath: `circle(0px at ${C.cx}px ${C.cy}px)` }, { duration: CLOSE_MS, easing: ease.inOut, fill: 'forwards' });

    const land = () => {
      if (c.done) return;
      c.done = true;
      c.fly?.remove();
      c.field?.remove();
      target.style.opacity = '';
      if (cur === c) cur = null;
      commit();
      // the photo settles back into its card
      const s = runSpring({ from: 1.03, to: 1, spring: SPRING.settle, onUpdate: (x) => { target.style.transform = x === 1 ? '' : `scale(${x})`; } });
      lifts.set(target, { stop: s.stop, value: 0, velocity: 0 });
    };
    a.finished.then(land, land);
  },
};

export const tour = {
  screen: 'menu',
  cap: 'Карточка приподнимается, фото летит в экран напитка, цвет разливается',
  setup(t, { fresh }) { toMenu(t.app, fresh); },
  async play(t) {
    await t.wait(500);
    await t.finger.tap('.card[data-pid="latte"] .card-photo', { hold: 320 }); // the press lifts the photo, the lift opens
    await t.wait(2300);
    await t.finger.tap('.sheet [data-act="sheet-back"]');
    await t.wait(1300);
    await t.finger.tap('.card[data-pid="raf"] .card-photo', { hold: 220 });
    await t.wait(1000);
  },
};

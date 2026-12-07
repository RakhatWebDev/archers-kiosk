// m1 · «Витрина» — the splash attract loop. OWNER: builder A (m1, m2, m3).
// PLAN: PLAN.json → moments[0] (m1-vitrina).
//
// HOOKS (lifecycle, no commit):
//   splashEnter({ el })   the splash was just rendered and shown (first load, «Сначала», after «Принято», after a reset).
//                         el = section.splash. Start the chapter clock / canvases here.
//   splashLeave({ el })   the splash is about to be replaced or re-rendered (also splash → splash). Stop everything here.
// MAY TOUCH: everything inside section.splash (.splash-photos, .hero, .splash-shade, .splash-body, .splash-logo, .langs;
//   add layers/canvases inside section.splash). The two [data-act="lang"] buttons stay (m2 and the shell use them).
//   fx/steam.js, fx/cold.js: additive API only (finger repulsor / push), the sheet's behaviour unchanged.
// MUST NOT: touch other screens. Pause every loop when document.hidden or not on the splash; DPR cap 2.
//
// What it does: every 7.2 s a «chapter» — the ground (stacked radial layers) crossfades to the drink's tone, the drink
// photo in an arch rises and settles, its name rises word by word in Prata, steam or drops live on it. A ticker of drink
// names runs underneath; a «Коснитесь» ring breathes on the arch's corner, and a tap on the arch orders (Russian menu,
// m2's circle from the finger). A finger (or the mouse, hovering) tilts the arch toward it on the «посадка» spring, a gloss slides with the tilt, the steam parts around the finger, drops are
// pushed sideways. Reduced motion: chapters crossfade (opacity only), a still drink list, no tilt, steam frozen.
import { reduced, ease, play, runSpring, SPRING, clamp } from '../core/motion.js';
import { steam } from '../fx/steam.js';
import { cold } from '../fx/cold.js';
import { ANCHORS } from '../fx/anchors.js';
import { toSplash } from './setup.js';

const CHAPTER_MS = 7200;
const TILT = 8; // degrees at the arch's edge
// ground: the drink's tone, always mixed with wine (PLAN principle 5); 'cool' for the cold drinks
const CHAPTERS = [
  { pid: 'latte', ground: 'coffee' },
  { pid: 'iced-latte', ground: 'cool' },
  { pid: 'raf', ground: 'wine' },
  { pid: 'matchalatte', ground: 'coffee' },
];
const TICKER = ['Латте', 'Раф', 'Капучино', 'Айс латте', 'Матча', 'Мокко', 'Флэт уайт', 'Горячий шоколад', 'Чаи', 'Лимонады', 'Красная стрела'];
const LIST = ['Латте', 'Раф', 'Матча', 'Лимонады'];

let app = null;
let V = null; // the live splash: { el, stage, grounds, copyBox, i, timer, cur: { card, copy, fx }, touch, springs, off }

export function init(a) {
  app = a;
  // decode the chapter photos once, so a chapter never enters half-loaded
  for (const c of CHAPTERS) { const im = new Image(); im.src = app.data.photo(app.data.productById[c.pid], true); }
}

export const hooks = {
  splashEnter({ el }) {
    stop();
    build(el);
    show(0, true);
    schedule();
  },
  splashLeave() {
    // m2 may hold the splash on screen under its circle for ~560 ms: the canvases go a beat later
    stop(700);
  },
};

/** Next chapter now (the tour uses it so a change is seen inside its dwell). */
export function nextChapter() {
  if (!V) return;
  show((V.i + 1) % CHAPTERS.length);
  schedule();
}

function stop(later = 0) {
  if (!V) return;
  const v = V;
  V = null;
  clearTimeout(v.timer);
  v.off();
  for (const s of Object.values(v.springs)) s.stop();
  const fxs = [...v.stage.querySelectorAll('.m1-card')].map((c) => c.fx).filter(Boolean);
  const kill = () => fxs.forEach((f) => f.destroy());
  if (later) setTimeout(kill, later); else kill();
}

function build(el) {
  const photos = el.querySelector('.splash-photos');
  photos.replaceChildren(); // the full-bleed heroes give way to chapters
  photos.insertAdjacentHTML('beforeend', `
    <div class="m1-grounds"></div>
    <div class="m1-stage"></div>
    <div class="m1-ring" aria-hidden="true"><span class="m1-ring-pulse"></span><span class="m1-ring-disc">Коснитесь</span></div>`);
  const ticker = TICKER.join(' · ') + ' · ';
  el.querySelector('.splash-shade').insertAdjacentHTML('afterend', `
    <div class="m1-copy" aria-live="off"></div>
    <div class="m1-ticker" aria-hidden="true"><div class="m1-track"><span>${ticker}</span><span>${ticker}</span></div></div>
    <p class="m1-list">${LIST.join(' · ')}…</p>`);
  const stage = photos.querySelector('.m1-stage');
  V = {
    el, stage, i: 0, timer: 0, touching: false, hoverUntil: 0,
    grounds: photos.querySelector('.m1-grounds'),
    ring: photos.querySelector('.m1-ring'),
    copyBox: el.querySelector('.m1-copy'),
    cur: null,
    springs: {},
    off: () => {},
  };
  bindTilt();
}

function schedule(ms = CHAPTER_MS) {
  if (!V) return;
  clearTimeout(V.timer);
  V.timer = setTimeout(() => {
    if (!V) return;
    if (document.hidden || V.touching || performance.now() < V.hoverUntil) return schedule(1500); // never change the drink under a finger (a resting mouse only holds it 2.5 s)
    nextChapter();
  }, ms);
}

// ---- one chapter ------------------------------------------------------------------------------------------------
const groundCls = (g) => `m1-ground m1-g-${g}`;

function show(i, first = false) {
  const v = V;
  const rm = reduced();
  const ch = CHAPTERS[i];
  const p = app.data.productById[ch.pid];
  v.i = i;

  // ground: a new radial layer crossfades in over the old one (colours are never animated)
  const g = document.createElement('div');
  g.className = groundCls(ch.ground);
  v.grounds.append(g);
  const olds = [...v.grounds.children].slice(0, -1);
  if (first) olds.forEach((o) => o.remove());
  else play(g, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: ease.inOut }).finished.then(() => olds.forEach((o) => o.remove()), () => {});

  // the old drink leaves softly, under the new one
  const old = v.cur;
  if (old) {
    old.card.classList.add('is-leaving');
    const a = play(old.card, rm ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0, scale: '1.02' }], { duration: rm ? 900 : 520, easing: rm ? ease.inOut : ease.out, fill: 'forwards' });
    a.finished.then(() => { old.fx?.destroy(); old.card.remove(); }, () => {});
    const words = [...old.copy.querySelectorAll('.m1-w > span, .m1-desc')];
    if (rm) play(old.copy, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: ease.inOut, fill: 'forwards' });
    else words.forEach((w, k) => play(w, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-40%)' }], { duration: 260, delay: k * 30, easing: ease.out, fill: 'forwards' }));
    setTimeout(() => old.copy.remove(), rm ? 460 : 280 + words.length * 30);
  }

  // the new drink: an arch with the photo, its steam or drops, and a gloss for the tilt
  const card = document.createElement('div');
  card.className = 'm1-card';
  const a = ANCHORS[p.id];
  card.innerHTML = `<img src="${app.data.photo(p, true)}" alt="" draggable="false" style="background-image:url(${app.data.photo(p)})">
    ${a ? `<canvas class="drink-fx${'rim' in a ? ' is-steam' : ''}" aria-hidden="true"></canvas>` : ''}
    <div class="m1-gloss"></div>`;
  v.stage.append(card);
  const cv = card.querySelector('canvas');
  card.fx = a && cv ? ('rim' in a ? steam(cv, a.rim, a.tone) : cold(cv, a.glass)) : null;
  card.fx?.start();
  if (rm) play(card, [{ opacity: 0 }, { opacity: 1 }], { duration: first ? 600 : 900, easing: ease.inOut, fill: 'backwards' });
  else play(card, [{ opacity: 0, translate: '0 24px', scale: '.96' }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: 700, delay: first ? 60 : 120, easing: ease.out, fill: 'backwards' });

  // the name rises word by word out of a mask, then the line under it
  const copy = document.createElement('div');
  copy.className = 'm1-copy-in';
  copy.innerHTML = `<h2 class="m1-name t-display">${p.name.split(' ').map((w) => `<span class="m1-w"><span>${w}</span></span>`).join(' ')}</h2>
    <p class="m1-desc">${p.desc}</p>`;
  v.copyBox.append(copy);
  const ws = [...copy.querySelectorAll('.m1-w > span')];
  const t0 = first ? 160 : 300;
  if (rm) play(copy, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: ease.inOut, fill: 'backwards' });
  else {
    ws.forEach((w, k) => play(w, [{ transform: 'translateY(105%)' }, { transform: 'none' }], { duration: 520, delay: t0 + k * 60, easing: ease.out, fill: 'backwards' }));
    play(copy.querySelector('.m1-desc'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: t0 + 140 + ws.length * 60, easing: ease.out, fill: 'backwards' });
  }

  v.cur = { card, copy, fx: card.fx };
}

// ---- the finger: tilt + gloss on the «посадка» spring, steam parts, drops are pushed ------------------------------
function bindTilt() {
  const v = V;
  const tilt = { x: 0, y: 0, g: 0 };
  const apply = () => {
    const c = v.cur?.card;
    if (!c) return;
    c.style.transform = tilt.g || tilt.x || tilt.y ? `perspective(1100px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` : '';
    const gl = c.querySelector('.m1-gloss');
    if (gl) { gl.style.opacity = String(clamp(tilt.g, 0, 1)); gl.style.transform = `translateX(${-tilt.y * 1.3}%)`; } // ±10 % of its width: the light stays on the cup
  };
  const mk = (k) => runSpring({ from: 0, to: 0, spring: SPRING.settle, onUpdate: (x) => { tilt[k] = x; apply(); } });
  v.springs = { x: mk('x'), y: mk('y'), g: mk('g') };

  let id = null; // the pointer that holds the arch (a finger, a pressed mouse, or a hovering mouse)
  let last = null;
  let tap = null; // where a press began: a lift close to it (a tap, not a tilt) orders
  const card = () => v.cur?.card;
  const over = (e) => { const c = card(); return c && !c.classList.contains('is-leaving') && c.contains(e.target); };

  function aim(e, k = 1) {
    const c = card();
    if (!c) return;
    const r = c.getBoundingClientRect();
    const nx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
    const ny = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
    v.springs.y.to(nx * TILT * k);
    v.springs.x.to(-ny * TILT * k);
    v.springs.g.to(k);
    c.fx?.touch?.(e.clientX, e.clientY);
    if (last && c.fx?.push) {
      const dt = Math.max(8, e.timeStamp - last.t) / 1000;
      c.fx.push(e.clientX, e.clientY, (e.clientX - last.x) / dt);
    }
    last = { x: e.clientX, t: e.timeStamp };
  }
  function relax() {
    id = null;
    last = null;
    v.touching = false;
    v.springs.x.to(0);
    v.springs.y.to(0);
    v.springs.g.to(0);
    for (const c of v.stage.querySelectorAll('.m1-card')) c.fx?.touch?.(null);
    v.ring.classList.remove('is-hidden');
  }
  function down(e) {
    if (!over(e) || (e.button ?? 0) > 0) return;
    tap = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (reduced()) return;
    id = e.pointerId;
    v.touching = true;
    v.ring.classList.add('is-hidden');
    last = null;
    aim(e);
  }
  function move(e) {
    if (id === e.pointerId && e.buttons !== 0) return aim(e);
    // a laptop: the mouse hovering over the arch tilts it at 3/4 strength
    if (e.pointerType !== 'mouse' || reduced()) return;
    if (over(e)) { id = e.pointerId; v.hoverUntil = performance.now() + 2500; aim(e, e.buttons ? 1 : 0.75); } else if (id === e.pointerId) relax();
  }
  function up(e) {
    const t = tap;
    tap = null;
    // «Коснитесь» means it: a tap on the arch (under 10 px, not a long hold) opens the menu from the finger
    if (e.type === 'pointerup' && t && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10 && performance.now() - t.t < 700) {
      relax();
      return app.chooseLang('ru', e);
    }
    if (id !== e.pointerId) return;
    if (e.pointerType === 'mouse' && e.type === 'pointerup' && over(e)) { v.touching = false; return aim(e, 0.75); } // still hovering
    relax();
  }
  v.stage.addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  v.el.addEventListener('pointerleave', relax);
  v.off = () => {
    v.stage.removeEventListener('pointerdown', down);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    v.el.removeEventListener('pointerleave', relax);
  };
}

export const tour = {
  screen: 'splash',
  cap: 'Витрина: главы сменяются, арка тянется к пальцу, пар расступается',
  dwell: 11000,
  setup(t, { fresh }) { toSplash(t.app, fresh); },
  async play(t) {
    await t.wait(1700);
    // a finger over the latte: the arch leans toward it, the gloss slides, the steam parts around the finger
    await t.finger.press({ x: 330, y: 400 });
    await t.finger.moveTo({ x: 500, y: 360 }, 900);
    await t.finger.moveTo({ x: 520, y: 600 }, 800);
    await t.finger.moveTo({ x: 320, y: 620 }, 800);
    await t.finger.moveTo({ x: 410, y: 430 }, 600);
    await t.wait(200);
    t.finger.release();
    await t.wait(1300);
    nextChapter(); // the next chapter: a cold drink, a cooler ground
    await t.wait(2200);
    await t.finger.drag({ x: 300, y: 600 }, { dx: 240, dy: -30, ms: 500 }); // a quick swipe pushes the drops aside
    await t.wait(1000);
  },
};

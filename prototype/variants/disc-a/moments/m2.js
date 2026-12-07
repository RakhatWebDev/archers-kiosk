// m2 · «Меню: вход и вкладки» — language → menu, category switch. OWNER: builder A (m1, m2, m3).
// PLAN: PLAN.json → moments[1] (m2-menu-entry-tabs).
//
// HOOKS:
//   languageChosen({ x, y, lang, button, commit })   a language button was pressed (on pointerup inside).
//       x, y: the touch in stage px. commit() renders the menu and shows it on top of the splash, which is hidden at once
//       unless you add .is-held to section.splash first (remove it when done). After commit the cards are in .grid.
//   categoryChange({ from, to, tabFrom, tabTo, commit })   a tab was pressed (on pointerdown). S.cat is already `to`.
//       commit() re-renders ul.grid (new li.card nodes) and sets the tabs' aria-pressed. Old cards are gone after commit:
//       animate them out before calling it. Rapid taps: each tap fires again; retarget from the current transform.
// MAY TOUCH: section.menu > .tabs (add one pill element inside it; style it in m2.css), li.card (whole-card transform/
//   opacity during entry/category change only), .grid-wrap background/tint layers you add, section.splash's photo layer
//   for the scale+fade under the circle, section.menu clip-path during entry.
// MUST NOT: re-render or reorder cards yourself; touch .card-img (m3), .cart-bar (m6).
//
// What it does: the language opens a cream circle from the finger (the menu, clip-path) over the splash, which leans
// back (scale 1.04 + fade); the first cards are dealt one after another. Tabs share ONE wine pill: it stretches from the
// old tab to the new one (0–120 ms) and contracts onto it (120–300 ms), drawn as a clip-path inset over a cream copy of
// the labels, so a label the pill crosses turns cream. Old cards sink and fade, new ones rise in a wave; the ground warms
// (coffee, hot drinks, tea) or cools (lemonades, cold drinks). Reduced motion: a 240 ms crossfade, the pill fades over.
import { reduced, ease, play, freeze, tween, STAGE } from '../core/motion.js';
import { toSplash } from './setup.js';

let app = null;
const TONE = { coffee: [1, 0], hot: [1, 0], tea: [0.55, 0], lemonade: [0, 0.6], cold: [0, 1] }; // [warm, cool]
const DEAL = 9; // only the first cards animate; the rest are simply there

export function init(a) {
  app = a;
  // the menu is re-rendered on every visit (innerHTML): give it the pill and the tint each time
  new MutationObserver(install).observe(app.sec.menu, { childList: true });
}

/** The pill (inside .tabs) and the two tint layers (behind everything in the menu), idempotent. */
function install() {
  const menu = app.sec.menu;
  const tabs = menu.querySelector('.tabs');
  if (!tabs) return;
  if (!menu.querySelector(':scope > .m2-tint')) {
    menu.insertAdjacentHTML('afterbegin', '<div class="m2-tint m2-warm" aria-hidden="true"></div><div class="m2-tint m2-cool" aria-hidden="true"></div>');
    const [w, c] = TONE[app.state.cat] ?? [0, 0];
    menu.querySelector('.m2-warm').style.opacity = w;
    menu.querySelector('.m2-cool').style.opacity = c;
  }
  if (tabs.querySelector('.m2-pill')) return;
  const pill = document.createElement('div');
  pill.className = 'm2-pill';
  pill.setAttribute('aria-hidden', 'true');
  pill.innerHTML = [...tabs.querySelectorAll('.tab')].map((t) => `<span class="tab m2-ghost">${t.textContent}</span>`).join('');
  tabs.append(pill);
  tabs.classList.add('m2-on');
  const on = tabs.querySelector('.tab[aria-pressed="true"]');
  if (on) pill.style.clipPath = clip(box(tabs, on));
}

// ---- the pill -----------------------------------------------------------------------------------------------------
/** A tab's box as insets from the .tabs box (what clip-path: inset() wants). */
function box(tabs, tab) {
  const W = tabs.clientWidth, H = tabs.clientHeight;
  const l = tab.offsetLeft, t = tab.offsetTop;
  return { t, r: W - l - tab.offsetWidth, b: H - t - tab.offsetHeight, l };
}
const clip = (q) => `inset(${q.t}px ${q.r}px ${q.b}px ${q.l}px round 999px)`;
const parse = (s) => {
  const n = (s.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
  return n.length >= 4 ? { t: n[0], r: n[1], b: n[2], l: n[3] } : null;
};

function movePill(tabTo) {
  const tabs = tabTo.parentElement;
  const pill = tabs.querySelector('.m2-pill');
  if (!pill) return;
  const to = box(tabs, tabTo);
  if (reduced()) {
    for (const a of pill.getAnimations()) a.cancel();
    pill.style.clipPath = clip(to);
    play(pill, [{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    return;
  }
  freeze(pill); // a tap mid-flight: go on from where the pill is now
  const from = parse(pill.style.clipPath) ?? to;
  pill.style.clipPath = clip(to);
  if (Math.abs(from.t - to.t) > 2) {
    // another row (the tabs wrap on a narrow screen): no stretch across rows
    pill.animate([{ clipPath: clip(from) }, { clipPath: clip(to) }], { duration: 300, easing: ease.out });
    return;
  }
  // phase 1: the leading edge runs to the far side of the new tab, the pill thins a little as it stretches; phase 2: the
  // trailing edge follows and the pill settles onto the tab
  const right = to.l > from.l;
  const mid = right ? { t: to.t + 3, b: to.b + 3, l: from.l, r: to.r } : { t: to.t + 3, b: to.b + 3, l: to.l, r: from.r };
  pill.animate([
    { clipPath: clip(from), easing: ease.out },
    { clipPath: clip(mid), offset: 0.4, easing: ease.out },
    { clipPath: clip(to) },
  ], { duration: 300 });
}

// ---- the ground: two stacked tint layers crossfade (colours are never animated) --------------------------------------
function tint(cat) {
  const menu = app.sec.menu;
  const [w, c] = TONE[cat] ?? [0, 0];
  tween(menu.querySelector('.m2-warm'), { opacity: String(w) }, { duration: 400, easing: ease.inOut });
  tween(menu.querySelector('.m2-cool'), { opacity: String(c) }, { duration: 400, easing: ease.inOut });
}

// ---- cards --------------------------------------------------------------------------------------------------------
/** The cards a guest can see now (the grid may be scrolled), at most `n`. */
function visible(n = DEAL + 3) {
  const wrap = app.sec.menu.querySelector('.grid-wrap');
  if (!wrap) return [];
  const w = wrap.getBoundingClientRect();
  return [...wrap.querySelectorAll('.card')].filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > w.top && r.top < w.bottom; }).slice(0, n);
}
function deal(cards, { dy, duration, stagger, delay = 0 }) {
  cards.slice(0, DEAL).forEach((c, i) => c.animate(
    [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }],
    { duration, delay: delay + i * stagger, easing: ease.out, fill: 'backwards' },
  ));
}

let swap = 0; // the pending re-render of the grid (old cards are still leaving)

export const hooks = {
  languageChosen({ x, y, commit }) {
    const { splash, menu } = app.sec;
    splash.classList.add('is-held');
    commit();
    install();
    const done = () => splash.classList.remove('is-held');
    if (reduced()) {
      play(menu, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: ease.out }).finished.then(done, done);
      return;
    }
    // the cream circle opens from the finger; the splash leans back under it
    const R = Math.hypot(Math.max(x, STAGE.w - x), Math.max(y, STAGE.h - y)) + 4;
    const a = menu.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${R}px at ${x}px ${y}px)` }], { duration: 620, easing: ease.inOut }); // in-out like m8/m9: the circle is seen opening (out covers it in ~0.1 s, a cut)
    splash.querySelector('.splash-photos')?.animate([{ scale: '1', opacity: 1 }, { scale: '1.04', opacity: 0.3 }], { duration: 620, easing: ease.out, fill: 'forwards' });
    deal(visible(), { dy: 24, duration: 360, stagger: 40, delay: 260 }); // dealt as the edge sweeps past them
    a.finished.then(done, done);
  },

  categoryChange({ to, tabTo, commit }) {
    install();
    movePill(tabTo);
    tint(to);
    clearTimeout(swap);
    const out = visible();
    if (reduced()) {
      // 240 ms crossfade: out 120, in 120
      out.forEach((c) => { freeze(c); c.animate({ opacity: 0 }, { duration: 120, easing: ease.out, fill: 'forwards' }); });
      swap = setTimeout(() => { commit(); visible().forEach((c) => c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: ease.out, fill: 'backwards' })); }, 120);
      return;
    }
    // old cards sink a little and fade; a tap mid-way picks them up where they are
    out.forEach((c) => { freeze(c); c.animate({ opacity: 0, transform: 'translateY(8px)' }, { duration: 140, easing: ease.out, fill: 'forwards' }); });
    swap = setTimeout(() => {
      commit();
      deal(visible(), { dy: 16, duration: 300, stagger: 30 });
    }, out.length ? 140 : 0);
  },
};

export const tour = {
  screen: 'splash',
  cap: 'Язык → кремовый круг из пальца, карточки раздаются; одна пилюля вкладок',
  setup(t, { fresh }) { toSplash(t.app, fresh); },
  async play(t) {
    await t.wait(700);
    await t.finger.tap('[data-act="lang"][data-lang="ru"]');
    await t.wait(1700);
    await t.finger.tap('.tab[data-cat="cold"]');
    await t.wait(1300);
    await t.finger.tap('.tab[data-cat="tea"]', { ms: 300 });
    await t.wait(160); // a second tap mid-flight: the pill turns from where it is
    await t.finger.tap('.tab[data-cat="coffee"]', { ms: 260 });
    await t.wait(700);
  },
};

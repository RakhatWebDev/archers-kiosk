// m7 · «Корзина и имя (тихий момент)» — the cart, the details screen's name. OWNER: builder C (m7, m8, m9).
// PLAN: PLAN.json → moments[6] (m7-cart-name). STATUS: built.
//
// HOOKS:
//   cartOpen({ bar, commit })   the cart bar was tapped. commit() renders section.cart and shows it (lines are
//       li.cart-line[data-key] in ul.cart-lines; the total is .cart-total, app.nums.cartTotal is its odometer).
//   qtyChange({ row, key, from, to, commit })   + or − on a line (not the last −). S.cart is updated. commit({ roll: true })
//       re-renders that line (a new li node) and rolls the total.
//   lineRemove({ row, key, commit })   the last − on a line (or your swipe via app.removeLine(key)). S.cart no longer has
//       it. commit({ roll: true }) removes the row and rolls the total; an empty cart goes back to the menu.
//   letterTyped({ field, span, ch })   a key on the kiosk keyboard (or the laptop's) added a letter: span = the new
//       span.ch inside .typed-text. (Backspace and «Придумать имя» re-render the name without a hook.)
// GESTURE: swipe-left delete on .cart-line is yours (core/gesture.js drag(), axis 'x'). After your own exit motion call
//   app.removeLine(key, { silent: true, roll: true }) (no hook, no second animation).
// MAY TOUCH: everything inside section.cart (row transforms, a delete layer you add behind a row), span.ch, .typed.
// MUST NOT: the keyboard keys' press (stays as the kiosk's 60/80 ms), the confirm button (m8's arrow).
//
// WHAT IT DOES (quiet on purpose: the guest thinks and types here)
//   open     the lines are dealt top to bottom: translateY 12 → 0 + opacity, 280 ms --ease-out, 40 ms stagger.
//   + / −    the line's quantity and price roll like the total (one odometer language, Drink App).
//   swipe    each line is a front plate over a wine «Убрать» layer. 10 px hysteresis, 1:1, rubber-band to the right and
//            past the delete threshold (the trash pops there); the release projects momentum: past the threshold the
//            row is thrown out with «бросок» seeded with the finger's speed, else it springs back. The rows below close
//            the gap (FLIP, 300 ms --ease-out), the total rolls. The trash button deletes the same way, by itself.
//   name     the name is set in Prata, big; each new letter: opacity + translateY 4 → 0, 120 ms. «Придумать имя» lays its
//            letters down one after another (22 ms apart). The keys keep the kiosk's own press.
//   hint     5 s on the cart without touching a line: «← Свайпните влево, чтобы убрать» (kk/en too) fades in above the
//            first line, and that line peeks 56 px left (the wine «Убрать» shows) and springs back. Once per order.
//   reduced  no stagger (one fade), a delete fades, letters just appear, the hint is text only (no peek).
import { toMenuWithCart } from './setup.js';
import { ease, SPRING, runSpring, tween, freeze, reduced } from '../core/motion.js';
import { drag, project, rubberband } from '../core/gesture.js';
import { odometer } from '../core/odometer.js';

const TRASH = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const TENGE = ' ₸';

let A = null; // the app, from init
const lineOf = (key) => A.$$('.cart-line', A.sec.cart).find((r) => r.dataset.key === key);

// ---- the swipe --------------------------------------------------------------------------------------------------
/** A cart line becomes a front plate (its content) over a wine «Убрать» layer, and learns the swipe. */
function dress(li) {
  if (li.classList.contains('is-dressed')) return;
  const front = document.createElement('div');
  front.className = 'cl-front';
  front.append(...li.childNodes);
  const del = document.createElement('div');
  del.className = 'cl-del';
  del.setAttribute('aria-hidden', 'true');
  del.innerHTML = `${TRASH}<span>${A.data.UI.remove}</span>`; // the kiosk's own word (data.ts remove)
  li.append(del, front);
  li.classList.add('is-dressed');
  swipe(li, front, del);
}
const dressAll = () => A.$$('.cart-line', A.sec.cart).forEach(dress);

function swipe(li, front, del) {
  const icon = del.querySelector('svg');
  let x = 0, base = 0, armed = false, s = null, gone = false;
  const W = () => li.offsetWidth; // layout px = stage px (the only scale is on #kiosk)
  const T = () => Math.min(200, W() * 0.34); // the delete threshold
  function set(v) {
    x = v;
    front.style.transform = v ? `translateX(${v.toFixed(2)}px)` : '';
    li.classList.toggle('is-open', v < 0 || gone); // the wine layer exists only while it can be seen (no hairline at rest)
    const past = -v >= T();
    if (past !== armed && !gone) {
      armed = past;
      tween(icon, { transform: past ? 'scale(1.22)' : 'scale(1)' }, { duration: past ? 240 : 180 });
    }
  }
  // resists to the right at once, and again past the threshold (PLAN: rubberband(overshoot, dim, .55))
  const shape = (raw) => (raw > 0 ? rubberband(raw, W()) : raw < -T() ? -T() + rubberband(raw + T(), W()) : raw);

  drag(li, {
    axis: 'x',
    start() {
      if (gone) return;
      hintOff(true); // found the swipe: no hint, ever, this visit
      s?.stop();
      s = null;
      base = x;
      li.classList.add('is-swiping');
    },
    move(g) { if (!gone) set(shape(base + g.dx)); },
    end(g) {
      if (gone) return;
      li.classList.remove('is-swiping');
      const aim = x + project(g.vx);
      if (!g.cancelled && aim < -T()) throwOut(g.vx);
      else s = runSpring({ from: x, to: 0, v: g.cancelled ? 0 : g.vx, spring: SPRING.throw, onUpdate: set, onRest: () => (s = null) });
    },
  });

  function throwOut(v) {
    gone = true;
    const key = li.dataset.key;
    if (reduced()) return fadeOut(li, () => A.removeLine(key, { silent: true, roll: true }));
    const end = -(W() + 40);
    s = runSpring({
      from: x, to: end, v: Math.min(v, -600), spring: SPRING.throw,
      onUpdate(v2) {
        set(v2);
        if (v2 <= end + 30 && s) { s.stop(); s = null; closeGap(li, () => A.removeLine(key, { silent: true, roll: true })); }
      },
    });
  }
  // the hint's peek: the plate slides 56 px (the wine «Убрать» shows), holds a beat, springs back. Any drag takes over.
  li._m7peek = () => {
    if (gone || x || s) return;
    const out = runSpring({ from: 0, to: -56, spring: SPRING.touch, onUpdate: set, rest: 0.05 });
    s = out;
    setTimeout(() => {
      if (s !== out) return;
      out.stop();
      s = runSpring({ from: x, to: 0, spring: SPRING.throw, onUpdate: set, rest: 0.05, onRest: () => (s = null) });
    }, 420);
  };
  // the trash button: the same exit, played by itself. done() removes the row (synchronously, before the gap closes)
  li._m7out = (done) => {
    if (gone) return;
    gone = true;
    if (reduced()) return fadeOut(li, done);
    freeze(front);
    li.classList.add('is-open');
    const a = front.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${-(W() + 40)}px)` }], { duration: 340, easing: ease.inOut, fill: 'forwards' });
    a.finished.then(() => closeGap(li, done), done);
  };
}

/** Reduced motion: the row only fades. */
function fadeOut(li, done) {
  li.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: ease.out, fill: 'forwards' }).finished.then(done, done);
}

/** The wine layer fades, the row is removed (done), and the rows below rise into the gap. */
function closeGap(li, done) {
  const del = li.querySelector('.cl-del');
  const h = li.offsetHeight;
  const below = [];
  for (let n = li.nextElementSibling; n; n = n.nextElementSibling) below.push(n);
  del.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: ease.out, fill: 'forwards' }).finished.then(() => {
    done();
    for (const r of below) if (r.isConnected) r.animate([{ transform: `translateY(${h}px)` }, { transform: 'none' }], { duration: 300, easing: ease.out });
  }, done);
}

// ---- the swipe hint: after 5 s of calm on the cart, once per order (until the splash), a quiet line + one peek -------
const HINT_MS = 5000;
const hint = { done: false, timer: 0, el: null };
function hintArm() {
  clearTimeout(hint.timer);
  if (!hint.done) hint.timer = setTimeout(hintShow, HINT_MS);
}
function hintShow() {
  const first = A.$('.cart-line', A.sec.cart);
  if (hint.done || A.state.screen !== 'cart' || !first) return;
  hint.done = true;
  const el = document.createElement('p');
  el.className = 'm7-hint';
  el.textContent = `← ${A.data.UI.swipeHint}`;
  A.$('.cart-in', A.sec.cart).append(el);
  hint.el = el;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: ease.out, fill: 'backwards' });
  if (!reduced()) first._m7peek?.();
}
/** A line was touched: a shown hint goes; before it shows, a swipe means it never will, a +/− only restarts the calm. */
function hintOff(swiped) {
  if (swiped) hint.done = true;
  const el = hint.el;
  hint.el = null;
  if (el) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: ease.out, fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  else if (A.state.screen === 'cart') hintArm();
}

// ---- the name ---------------------------------------------------------------------------------------------------
const rise = (span, delay = 0) => span.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 120, delay, easing: ease.out, fill: 'backwards' });

export const hooks = {
  cartOpen({ commit }, app) {
    commit();
    dressAll();
    const calm = reduced();
    app.$$('.cart-line', app.sec.cart).forEach((li, i) => li.animate(
      calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
      { duration: 280, delay: calm ? 0 : i * 40, easing: ease.out, fill: 'backwards' },
    ));
  },
  qtyChange({ key, from, to, commit }, app) {
    commit({ roll: true });
    const li = lineOf(key);
    const l = app.state.cart.find((x) => x.key === key);
    if (!li || !l) return;
    dress(li);
    const unit = app.data.unitPrice(l);
    odometer(li.querySelector('.cl-qty'), { value: from }).set(to);
    odometer(li.querySelector('.cl-price'), { value: unit * from, suffix: TENGE }).set(unit * to);
  },
  lineRemove({ row, commit }) {
    if (row?._m7out) row._m7out(() => commit({ roll: true }));
    else commit({ roll: true });
  },
  letterTyped({ span }) {
    if (span && !reduced()) rise(span);
  },
};

export function init(app) {
  A = app;
  // every way into the cart (the bar, «Назад», the tour's setups) and every re-rendered line gets the swipe
  new MutationObserver(dressAll).observe(app.sec.cart, { childList: true, subtree: true });
  // the hint's clock: arms on every arrival on the cart, stops on leaving; the splash (a new order) allows it again
  new MutationObserver(() => {
    clearTimeout(hint.timer);
    hint.el = null; // a re-render took it
    const scr = app.root.dataset.screen;
    if (scr === 'splash') hint.done = false;
    if (scr === 'cart') hintArm();
  }).observe(app.root, { attributes: true, attributeFilter: ['data-screen'] });
  app.sec.cart.addEventListener('pointerdown', (e) => { if (e.target.closest('.cart-lines')) hintOff(false); }, true);
  // «Придумать имя» re-renders the whole name without a hook: lay its letters down one after another.
  // A single-letter change (a key, backspace) or the same name re-rendered is left alone.
  let last = '';
  new MutationObserver(() => {
    const t = app.sec.details.querySelector('.typed-text');
    if (!t) return;
    const cur = t.textContent;
    const small = Math.abs(cur.length - last.length) <= 1 && (cur.startsWith(last) || last.startsWith(cur));
    last = cur;
    if (small || reduced()) return;
    [...t.children].forEach((ch, i) => rise(ch, i * 22));
  }).observe(app.sec.details, { childList: true, subtree: true });
}

export const tour = {
  screen: 'menu',
  cap: 'Корзина: строки въезжают, свайп удаляет; имя — буквами Prata',
  dwell: 11500,
  setup(t, { fresh }) { toMenuWithCart(t.app, fresh); },
  async play(t) {
    await t.wait(400);
    await t.finger.tap('.cart-bar');
    await t.wait(1300);
    await t.finger.tap('.cart-line [data-act="line"][data-d="1"]');
    await t.wait(900);
    await t.finger.drag('.cart-line:nth-child(2) .cl-body', { dx: -430, ms: 520 });
    await t.wait(1100);
    await t.finger.tap('[data-act="next"]');
    await t.wait(900);
    await t.finger.tap('.choice[data-here="1"]');
    await t.wait(500);
    for (const ch of 'АЙГЕРИМ') await t.finger.tap(`.kb-key[data-k="${ch}"]`, { hold: 60, ms: 230 });
    await t.wait(600);
  },
};

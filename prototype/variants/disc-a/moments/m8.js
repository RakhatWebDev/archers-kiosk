// m8 · «Выстрел» — «Подтвердить заказ» → «Покажите заказ бариста». OWNER: builder C (m7, m8, m9).
// PLAN: PLAN.json → moments[7] (m8-shot). STATUS: built.
//
// The arrow (fx/arrow.js, the kiosk's signature) is wired by the shell: hold #confirm to draw, lift to loose.
// HOOKS:
//   shotLanded({ overlay, center, size, takeOver })   the thud, 330 ms after release. overlay = div.ar (in the stage),
//       center = the target's centre {x, y} in stage px, size = its diameter. Do nothing → the arrow's own reveal runs
//       at 1000 ms (Show goes in under the wine overlay, which fades). Call takeOver() → { commit, dispose } to run your
//       own reveal: commit() renders and shows section.show under the overlay; dispose() removes the overlay.
//   showEnter({ el, receipt, name })   section.show was just rendered and shown (also from setups). receipt = .receipt,
//       name = .receipt-name (absent without a name). «Принято» arms after 1.5 s (its fill is CSS); the countdown is
//       .countdown > span (120 s, then back to the splash).
// MAY TOUCH: div.ar's children after the thud, elements you add to it or to app.fx, .receipt (dealt in), a ring you
//   add by .receipt-name, .countdown. fx/arrow.js only if the hook is not enough (it is the kiosk's signature: keep
//   its look and timing).
// MUST NOT: move the order text after it has landed; touch .accept (m9).
//
// WHAT IT DOES (ms after the thud)
//   0      the arrow's own hit plays untouched: the knock, the eye/ring pulse, two cream ripples leave the rim, the name.
//   300    the Show screen opens out of the bullseye: clip-path circle from the eye to past the farthest corner,
//          600 ms, chasing the ripples (the wine is what stays outside the circle). --ease-in-out, not the plan's
//          --ease-out: with --ease-out the circle swallows the whole target in 30 ms and reads as a cut; in-out lets the
//          bullseye visibly open, then sweeps, and it is the same curve m9 closes the circle with.
//   600    the receipt is dealt from above: translateY −24 + rotate −1.5° → 0 on «посадка» (baked into WAAPI keyframes),
//          opacity 420 ms --ease-out. From then on the order text never moves.
//   1020   by the name a small cup fills: a thin wine ring (stroke-dashoffset, linear) while coffee rises inside it,
//          then a cream latte-art heart is drawn on the coffee (900 ms --ease-out) and settles in. The countdown line
//          under the receipt is the ring now (the 120 s timeout itself is unchanged).
//   reduced: the kiosk's own calm path (no flight, a cross-fade through the wine), no deal, the ring full and the heart
//          drawn, static.
import { toDetails } from './setup.js';
import { ease, SPRING, spring, reduced } from '../core/motion.js';

const OPEN_AT = 300; // the hit reads first
const OPEN_MS = 600;
const DEAL_AT = 300; // after the circle starts: its edge is sweeping over the card by then
const FILL_MS = 4200; // not the 120 s wait: the heart would be drawn the instant the Show resets, i.e. never seen
const HEART_MS = 900;

/**
 * A spring baked into WAAPI keyframes: the same semi-implicit Euler step (1/240 s) as the arrow, sampled at 60 fps until
 * it rests. Runs on the compositor instead of a rAF loop. map(x) → a keyframe.
 */
export function springFrames(sp, { from = 0, to = 1, v = 0 } = {}, map = (x) => x) {
  const s = { x: from, v };
  const xs = [from];
  for (let i = 1; i < 240 * 4; i++) {
    spring(s, to, sp.k, sp.c, 1 / 240);
    if (i % 4 === 0) xs.push(s.x);
    if (Math.abs(s.x - to) < 2e-4 && Math.abs(s.v) < 4e-3) break;
  }
  xs.push(to);
  return { keyframes: xs.map(map), duration: ((xs.length - 1) * 1000) / 60 };
}

let opening = false; // showEnter: this Show comes in through the circle (deal in step with it)
let live = null; // the running reveal, so a new shot or a reset can clean up after it

export const hooks = {
  shotLanded({ center, size, takeOver }, app) {
    const t = takeOver();
    const show = app.sec.show;
    live?.();
    const timer = setTimeout(() => {
      opening = true;
      try { t.commit(); } finally { opening = false; }
      if (app.state.screen !== 'show') return t.dispose();
      const R = Math.hypot(Math.max(center.x, app.STAGE.w - center.x), Math.max(center.y, app.STAGE.h - center.y)) + 4;
      const at = `at ${center.x.toFixed(1)}px ${center.y.toFixed(1)}px`;
      show.style.zIndex = '75'; // over the overlay (70): the circle cuts the Show out of the wine
      const a = show.animate([{ clipPath: `circle(${(size * 0.077).toFixed(1)}px ${at})` }, { clipPath: `circle(${R.toFixed(1)}px ${at})` }], { duration: OPEN_MS, easing: ease.inOut });
      const done = () => { show.style.zIndex = ''; t.dispose(); live = null; };
      a.finished.then(done, done);
      live = () => a.cancel();
    }, OPEN_AT);
    live = () => { clearTimeout(timer); live = null; };
  },

  showEnter({ el, receipt }) {
    el.classList.add('m8');
    if (!receipt) return;
    const cup = makeCup();
    receipt.append(cup);
    if (reduced()) return; // the cup at rest is full, the heart drawn: nothing moves
    const at = opening ? DEAL_AT : 0;
    deal(receipt, at);
    fill(cup, at + 420);
  },
};

/** The receipt is dealt from above and settles; afterwards it never moves again. */
function deal(receipt, delay) {
  const { keyframes, duration } = springFrames(SPRING.settle, {}, (x) => ({
    transform: `translateY(${(-24 * (1 - x)).toFixed(2)}px) rotate(${(-1.5 * (1 - x)).toFixed(3)}deg)`,
  }));
  receipt.animate(keyframes, { duration, delay, easing: 'linear', fill: 'backwards' });
  receipt.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay, easing: ease.out, fill: 'backwards' });
}

const C = 2 * Math.PI * 33; // the ring's length
const HEART = 'M36.0 49.7C25.6 42.5 20.4 35.9 22.9 30.1C25.5 24.6 32.6 24.4 36.0 30.3C39.4 24.4 46.5 24.6 49.1 30.1C51.6 35.9 46.4 42.5 36.0 49.7Z';

function makeCup() {
  const cup = document.createElement('div');
  cup.className = 'm8-cup';
  cup.setAttribute('aria-hidden', 'true');
  cup.innerHTML = `<div class="m8-liq"><i></i></div>
    <svg viewBox="0 0 72 72"><circle class="m8-track" cx="36" cy="36" r="33"/>
    <circle class="m8-arc" cx="36" cy="36" r="33" transform="rotate(-90 36 36)" stroke-dasharray="${C.toFixed(2)}"/>
    <path class="m8-heart" d="${HEART}"/><path class="m8-tail" d="M36 21.5L36 52.5"/></svg>`;
  return cup;
}

/** The ring fills like a cup (linear: it is time), then the latte-art heart is drawn in cream and filled. */
function fill(cup, delay) {
  const arc = cup.querySelector('.m8-arc');
  const heart = cup.querySelector('.m8-heart');
  const L = heart.getTotalLength();
  heart.style.strokeDasharray = `${L.toFixed(2)} ${(L + 40).toFixed(2)}`; // no round-cap dot before it draws
  arc.animate([{ strokeDashoffset: C }, { strokeDashoffset: 0 }], { duration: FILL_MS, delay, easing: 'linear', fill: 'backwards' });
  cup.querySelector('.m8-liq > i').animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0%)' }], { duration: FILL_MS, delay, easing: 'linear', fill: 'backwards' });
  const h = delay + FILL_MS;
  heart.animate([{ strokeDashoffset: L + 20 }, { strokeDashoffset: 0 }], { duration: HEART_MS, delay: h, easing: ease.out, fill: 'backwards' });
  heart.animate([{ fillOpacity: 0 }, { fillOpacity: 1 }], { duration: 320, delay: h + HEART_MS - 260, easing: ease.out, fill: 'backwards' });
  // the heart lands: one small settle, the ring stays still
  const { keyframes, duration } = springFrames(SPRING.settle, { from: 1, to: 1, v: 1.6 }, (x) => ({ transform: `scale(${x.toFixed(4)})` }));
  heart.animate(keyframes, { duration, delay: h + HEART_MS - 120, easing: 'linear' });
  // the pull-through: the pitcher's last line down the heart (latte art, not a «like»)
  cup.querySelector('.m8-tail').animate([{ strokeDashoffset: 31 }, { strokeDashoffset: 0 }], { duration: 280, delay: h + HEART_MS - 60, easing: ease.out, fill: 'backwards' });
}

export const tour = {
  screen: 'details',
  cap: 'Стрела → круг открывает заказ → сердечко латте-арта',
  dwell: 9000,
  setup(t, { fresh }) { toDetails(t.app, fresh); },
  async play(t) {
    await t.wait(500);
    await t.finger.press('#confirm');
    await t.wait(900); // the string draws back under the finger
    t.finger.release();
    await t.wait(1600);
    t.finger.hide();
    await t.wait(5200); // the card is dealt, the cup fills, the heart is drawn
  },
};

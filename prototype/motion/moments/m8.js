// m8 · «Выстрел» — «Показать бариста» → the bow «Прицел» → the guest's ending. OWNER: builder C (m7, m8, m9).
// PLAN: PLAN.json → moments[7] (m8-shot). STATUS: built (round 4: the bow is bow/v2 «Прицел», the card prints).
//
// The bow (fx/aim.js, copied from bow/v2) is wired by the shell on the details panel: a press on #confirm brings the bow,
// arrow and target in and draws the string by itself; dragging from the button pulls it back like a slingshot (a dotted
// arc, aim-assist: it always hits); a plain tap (or Enter / VoiceOver) shoots by itself. The release sends the order.
// HOOKS:
//   shotLanded({ world, center, size, calm, commit })   the bow's close-up is done (impact + 560 ms; reduced: 700 ms).
//       world = div.aim-world (in the stage, z 4) as the bow left it: the target at 1.6× with the arrow in it. center /
//       size = the target ({x, y} stage px, 300). commit() renders and shows section.show and hides world (the shell
//       brings it back on the next order). Read world BEFORE commit.
//   showEnter({ el, receipt, name })   section.show was just rendered and shown (also from setups). receipt = .receipt
//       (inside .show-main, after h1.show-thanks and p.show-sub). «Бариста: принято» is the shell's: locked T.arm (15 s;
//       the tour 1.5 s) with a CSS fill, then m9's.
// MAY TOUCH: a still copy of world you put in section.show (.m8-emblem), a paper circle you add to section.show,
//   section.show's background and overflow during the reveal, .is-held on section.details during it, .show-top /
//   .show-thanks / .show-sub / .show-pay (they rise in), .receipt (fx/printer.js wraps and prints it), .countdown.
// MUST NOT: animate world itself (the bow owns it until reset), touch .accept / .barista-only (the shell, m9).
//
// WHAT IT DOES (ms after shotLanded)
//   0      the target becomes the emblem: a still copy of world (every node's drawn transform/opacity, read once) goes
//          into section.show, so it scrolls with the ending, and flies from the 1.6× close-up to its place above the
//          title (E, 170 px), 520 --ease-in-out. The paper opens from the bullseye: a paper circle scaled by transform
//          (520 --ease-in-out, no clip-path repaint) over the wine details panel, held under it till the paper is out.
//   280    the words rise, 70 ms apart: «Изменить заказ / Новый заказ», «Спасибо, Айгерим!», «Покажите заказ бариста»
//          (opacity + translateY 18 → 0, 440 --ease-out).
//   420    the order card prints (fx/printer.js): a thin wine slot opens (160), the paper feeds out of it in 4–12 steps
//          with short pauses (≈1 s), the torn zigzag edge last. Nothing on it moves after that.
//   reduced: the emblem and the ending cross-fade (320); the card fades in (150).
import { toDetails } from './setup.js';
import { ease, spring, reduced } from '../core/motion.js';
import { printReceipt } from '../fx/printer.js';

const E = { x: 410, y: 176 }, DE = 170; // the emblem on the ending (styles.css: .show-main leaves this space)
const FLY = 520;
const PRINT_AT = 420;

/**
 * A spring baked into WAAPI keyframes: the same semi-implicit Euler step (1/240 s) as the shell, sampled at 60 fps until
 * it rests. Runs on the compositor instead of a rAF loop. map(x) → a keyframe. (m9 uses it.)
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

let opening = false; // showEnter: this Show comes in through the paper (print in step with it)

/** world as it is drawn now, as a still copy: every node's computed transform and opacity written inline (one read pass). */
function still(world) {
  const from = [world, ...world.querySelectorAll('*')];
  const drawn = from.map((n) => { const c = getComputedStyle(n); return [c.transform, c.opacity]; });
  const copy = world.cloneNode(true);
  [copy, ...copy.querySelectorAll('*')].forEach((n, i) => { n.style.transform = drawn[i][0]; n.style.opacity = drawn[i][1]; });
  copy.querySelector('canvas')?.remove(); // the bow is gone by now; a cloned canvas is blank anyway
  copy.classList.remove('is-live');
  copy.classList.add('m8-emblem');
  copy.style.visibility = '';
  return copy;
}

export const hooks = {
  shotLanded({ world, center, calm, commit }, app) {
    const em = still(world);
    const from = em.style.transform;
    const { show, details } = app.sec;
    details.classList.add('is-held'); // the wine stays under the opening paper
    opening = !calm;
    try { commit(); } finally { opening = false; }
    if (app.state.screen !== 'show') return details.classList.remove('is-held');
    const EMB = `translate(${E.x - center.x}px,${E.y - center.y}px) scale(${DE / 300})`;
    em.style.transform = EMB;
    show.prepend(em);
    // the paper is out: the panel, the cart and the tray under it go (nothing composites or blinks behind the Show)
    const end = () => { details.classList.remove('is-held'); app.dropTray?.(); };
    if (calm) {
      em.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: ease.out, fill: 'backwards' });
      show.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: ease.out }).finished.then(end, end);
      return;
    }
    em.animate([{ transform: from }, { transform: EMB }], { duration: FLY, easing: ease.inOut });
    // the paper: a circle from the bullseye past the farthest corner, scaled (transform only); the Show is see-through
    // until it is out, and does not scroll (the circle would make it scrollable)
    const W = app.STAGE.w, H = app.STAGE.h;
    const R = Math.hypot(Math.max(center.x, W - center.x), Math.max(center.y, H - center.y)) + 4;
    const paper = document.createElement('div');
    paper.className = 'm8-paper';
    Object.assign(paper.style, { left: `${center.x - R}px`, top: `${center.y - R}px`, width: `${2 * R}px`, height: `${2 * R}px` });
    show.prepend(paper);
    show.style.background = 'transparent';
    show.style.overflow = 'hidden';
    const done = () => { paper.remove(); show.style.background = show.style.overflow = ''; end(); };
    paper.animate([{ transform: 'scale(.001)' }, { transform: 'scale(1)' }], { duration: FLY, easing: ease.inOut }).finished.then(done, done);
    show.querySelectorAll('.show-top, .show-thanks, .show-sub, .show-pay').forEach((n, i) => n.animate(
      [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }],
      { duration: 440, delay: 280 + i * 70, easing: ease.out, fill: 'backwards' },
    ));
  },

  showEnter({ el, receipt }) {
    el.classList.add('m8');
    if (receipt) printReceipt(receipt, { delay: opening && !reduced() ? PRINT_AT : 0 });
  },
};

export const tour = {
  screen: 'details',
  cap: 'Прицел: оттяните стрелу от кнопки — пунктир ведёт в мишень; попадание, «Спасибо» и чек печатается',
  dwell: 9500,
  setup(t, { fresh }) { toDetails(t.app, fresh); },
  async play(t) {
    await t.wait(600);
    await t.finger.press('#confirm'); // the bow, arrow and target come in; the string draws by itself
    await t.wait(450);
    await t.finger.moveTo({ x: 300, y: 1150 }, 650); // the finger takes the string and pulls it back like a slingshot
    await t.wait(450);
    t.finger.release(); // the arrow flies the dotted arc into the target
    await t.wait(700);
    t.finger.hide();
    await t.until(() => t.app.state.screen === 'show', 4000);
    await t.wait(3200); // the emblem flies up, the paper opens, the card prints
  },
};

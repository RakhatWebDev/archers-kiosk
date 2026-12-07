// printer · the order card «prints» like a thermal receipt printer under «Спасибо, <имя>!».
//
//   import { printReceipt } from '../lab/printer/printer.js'
//   const job = printReceipt(receipt, { delay: 0 })   // receipt = .receipt, already rendered with all its lines
//   job.finish()                                       // jump to the printed card (a tap, a screen change)
//   await job.finished                                 // resolves when the paper is out (or finished early)
//
// How (one read at call time, then writes only; no JS per frame: two WAAPI animations the compositor runs):
//   dom      the card is wrapped once: div.prn > (div.prn-slot, div.prn-feed > .receipt.prn-paper). The feed clips
//            with plain overflow: hidden (static, never animated); the slot is a thin wine bar on its top edge.
//            The paper loses its rounded corners and its bottom border and gets a zigzag torn edge (CSS mask).
//   0-160    the slot opens: scaleX .4 → 1, opacity 0 → 1 (ease.out).
//   160-1160 the paper comes out of the slot in n steps, n = clamp(round(H / 110), 4, 12) (≈5 for a 4-line order):
//            each step a short motor push (translateY, ease.out) then a hold; holds 30-120 ms, ±15 % jitter, step
//            lengths ±20 %, ±0.8 px sideways shake that ends at 0. A longer card gets more steps in the same ~1 s.
//            The lines are already printed on the paper: nothing is typed.
//   reduced  no slot motion, the card fades in 150 ms.
// Layout never moves: the feed has the card's final height from the start, so nothing below jumps.
// Calling it again on the same card finishes the running print first, then prints again.
import { ease, reduced } from '../../motion/core/motion.js';

const SLOT_MS = 160, FEED_MS = 1000, ZZ = 9; // ZZ: tooth height of the torn edge, px

let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.prn { position: relative; }
.prn-feed { overflow: hidden; margin: 0 -6px; padding: 0 6px; }
.prn-slot { position: absolute; z-index: 1; left: -14px; right: -14px; top: -4px; height: 8px; border-radius: 999px;
  background: var(--color-primary, #650103); box-shadow: inset 0 -3px 0 rgb(0 0 0 / .4); pointer-events: none; }
.prn-paper { border-radius: 0 !important; border-bottom: 0 !important; box-shadow: none !important; margin-top: 0 !important;
  -webkit-mask: linear-gradient(#000 0 0) top / 100% calc(100% - ${ZZ}px) no-repeat,
    conic-gradient(from -45deg at 50% 100%, #000 90deg, #0000 0) bottom / ${ZZ * 2}px ${ZZ}px repeat-x;
          mask: linear-gradient(#000 0 0) top / 100% calc(100% - ${ZZ}px) no-repeat,
    conic-gradient(from -45deg at 50% 100%, #000 90deg, #0000 0) bottom / ${ZZ * 2}px ${ZZ}px repeat-x; }`;
  document.head.append(s);
}

const live = new WeakMap(); // receipt → its running job

export function printReceipt(receipt, { delay = 0 } = {}) {
  live.get(receipt)?.finish();
  style();
  // read
  let prn = receipt.closest('.prn');
  const mt = prn ? null : getComputedStyle(receipt).marginTop;
  const pb = parseFloat(getComputedStyle(receipt).paddingBottom) || 0;
  // writes
  if (!prn) {
    prn = document.createElement('div');
    prn.className = 'prn';
    prn.style.marginTop = mt; // the card's own top margin moves to the wrapper: the slot sits on the paper's edge
    prn.innerHTML = '<div class="prn-slot" aria-hidden="true"></div><div class="prn-feed"></div>';
    receipt.replaceWith(prn);
    prn.lastChild.append(receipt);
    receipt.classList.add('prn-paper');
    receipt.style.paddingBottom = `${pb + ZZ}px`; // the teeth take no text
  }
  const slot = prn.firstChild;
  const H = receipt.offsetHeight; // read after our own class change: one forced layout at call time, none per frame

  const anims = [];
  if (reduced()) {
    anims.push(receipt.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay, easing: ease.out, fill: 'backwards' }));
  } else {
    anims.push(slot.animate([{ transform: 'scaleX(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: SLOT_MS, delay, easing: ease.out, fill: 'backwards' }));
    anims.push(receipt.animate(feedFrames(H), { duration: FEED_MS, delay: delay + SLOT_MS, fill: 'backwards' }));
  }
  const job = {
    finished: Promise.all(anims.map((a) => a.finished)).then(() => {}, () => {}),
    finish() {
      for (const a of anims) try { a.finish(); } catch { /* already gone */ }
    },
  };
  live.set(receipt, job);
  job.finished.then(() => { if (live.get(receipt) === job) live.delete(receipt); });
  return job;
}

/** Keyframes for the paper: hidden above the slot (−H) → 0 in n push-and-hold steps over one unit of time. */
export function feedFrames(H) {
  const n = Math.max(4, Math.min(12, Math.round(H / 110)));
  const r = (a) => (Math.random() * 2 - 1) * a; // ± a
  const len = Array.from({ length: n }, () => 1 + r(0.2));
  const sum = len.reduce((a, b) => a + b, 0);
  const per = FEED_MS / n;
  const hold = Array.from({ length: n - 1 }, () => Math.max(30, Math.min(120, per * 0.5)) * (1 + r(0.15)));
  const push = (FEED_MS - hold.reduce((a, b) => a + b, 0)) / n;
  const push_ease = 'cubic-bezier(.3,.7,.4,1)'; // a quick motor push that stops short
  const f = [];
  let y = -H - 2, t = 0;
  const at = (x, yy, ms, easing) => f.push({ transform: `translate(${x.toFixed(2)}px, ${yy.toFixed(2)}px)`, offset: Math.min(1, ms / FEED_MS), easing });
  at(0, y, 0, push_ease);
  for (let i = 0; i < n; i++) {
    y += ((H + 2) * len[i]) / sum;
    t += push;
    const last = i === n - 1;
    const x = last ? 0 : r(0.8);
    at(x, last ? 0 : y, last ? FEED_MS : t, 'linear');
    if (!last) { t += hold[i]; at(x, y, t, push_ease); }
  }
  return f;
}

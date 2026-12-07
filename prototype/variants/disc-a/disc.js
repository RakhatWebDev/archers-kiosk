// «Тихая цена» (variant disc-a): only the number changes. The markup of a price that can carry a discount (menu chips,
// size tiles, cart lines) and the live price-drop when the evening discount switches on or off.
// No badge and no % on the menu: the % shows once on the drink sheet, and on the barista card.
//
// A price-drop on one chip (switch-on), ~650 ms:
//   0 ms     the price row's number swaps under a mask: old up and out, new up 6 px → 0 on «посадка»
//   +120 ms  the small old price fades in to .45 (240 ms)
//   +200 ms  its wine strike draws, scaleX 0 → 1 from the left (240 ms)
//   +500 ms  the card's «до 22:00» fades in (300 ms)
// Switch-off runs it backwards and quicker: the strike leaves to the right (200 ms), the old price fades (160 ms), the
// number rolls back. Chips start 120 ms apart, at most 3 at once; only chips in view move (IntersectionObserver), the
// rest change without motion. Reduced motion: everything crossfades together in 200 ms, odometers swap.
import * as D from './data.js';
import { SPRING, runSpring, tween, reduced, ease } from './core/motion.js';

// shortcut: ?slow=N stretches this file's timings N× (the spring becomes an ease-out tween) to shoot the frame strip; drop it with the prototype
const SLOW = Math.max(1, +new URLSearchParams(globalThis.location?.search ?? '').get('slow') || 1);
const T = (ms) => ms * SLOW;

export const num = (n) => D.tenge(n).slice(0, -2); // without « ₸»
export const fmt = (s, o) => s.replace(/\{(\w)\}/g, (_, k) => o[k]);

/** The small struck old price; `on`: shown (.45, strike drawn), else waiting invisible in its reserved place. */
export const wasHTML = (n, on, dot) => `<span class="was" style="opacity:${on ? 0.45 : 0}">${dot ? '<span class="dot">·</span>' : ''}<span class="old">${num(n)}<i style="transform:scaleX(${on ? 1 : 0})"></i></span></span>`;

/** A chip's or a size tile's two rows: «350 мл · 1 390» (struck) over «1 180 ₸». A timed discount reserves its place. */
export function rowsHTML(pid, size, ml = 'ml', pr = 'pr') {
  const s = D.productById[pid].sizes[size];
  const d = D.discountOf(pid);
  const timed = D.timedRule(pid);
  const small = s.ml ? `<span class="dz-ml">${s.ml} ${D.UI.ml}</span>` : '';
  const was = d || timed ? wasHTML(s.price, !!d, !!s.ml) : '';
  return `${small || was ? `<span class="${ml} dz${timed ? ' is-timed' : ''}">${small}${was}</span>` : ''}`
    + `<span class="${pr}"><span class="num"><span${d ? ' class="is-disc"' : ''}>${D.tenge(d ? D.cut(s.price, d.pct) : s.price)}</span></span></span>`;
}

/** The number under its mask: the one on show leaves (up when the price drops), the new one settles in. */
function roll(box, text, on, delay) {
  clearTimeout(box._t);
  box._to = text;
  box._t = setTimeout(() => {
    const kids = [...box.children];
    kids.slice(0, -1).forEach((k) => k.remove()); // an older leaver: gone
    const old = kids.at(-1);
    old._sp?.stop();
    const nu = document.createElement('span');
    nu.textContent = text;
    nu.classList.toggle('is-disc', on);
    nu.style.opacity = '0';
    box.append(nu);
    const dir = on ? -1 : 1;
    const out = tween(old, { transform: `translateY(${dir * 100}%)`, opacity: '0' }, { duration: T(on ? 280 : 220) });
    if (out) out.finished.then(() => old.remove(), () => {}); else old.remove(); // cancelled: the next roll drops it
    if (SLOW > 1) { nu.style.opacity = '1'; nu.animate([{ opacity: 0, transform: `translateY(${-dir * 6}px)` }, { opacity: 1, transform: 'none' }], { duration: T(450), easing: ease.out, fill: 'backwards' }); return; }
    nu._sp = runSpring({
      from: 0, to: 1, spring: SPRING.settle,
      onUpdate: (x) => { nu.style.transform = `translateY(${(-dir * 6 * (1 - x)).toFixed(2)}px)`; nu.style.opacity = String(Math.min(1, x)); },
    });
  }, T(delay));
}
function swapNow(box, text, on) {
  clearTimeout(box._t);
  box._to = text;
  for (const k of box.children) k._sp?.stop();
  const nu = document.createElement('span');
  nu.textContent = text;
  nu.classList.toggle('is-disc', on);
  box.replaceChildren(nu);
}

/** Fades el to `on` (opacity 1 or `to`), interruptible; reduced: 200 ms at once. */
export function fade(el, on, { to = 1, ms = 300, delay = 0, instant = false } = {}) {
  if (!el) return;
  const v = String(on ? to : 0);
  if (instant) { el.getAnimations().forEach((a) => a.cancel()); el.style.opacity = v; return; }
  if (el.style.opacity === v && !el.getAnimations().length) return;
  tween(el, { opacity: v }, reduced() ? { duration: 200 } : { duration: T(ms), delay: T(delay), easing: ease.out });
}

/**
 * One chip / tile follows the price of (pid, size) as it is now. animate false: at once (off-screen, a hidden screen).
 * Returns true when something changed.
 */
export function follow(el, pid, size, animate) {
  const box = el.querySelector('.num');
  if (!box) return false;
  const s = D.productById[pid].sizes[size];
  const d = D.discountOf(pid);
  const on = !!d;
  const text = D.tenge(on ? D.cut(s.price, d.pct) : s.price);
  if ((box._to ?? box.lastElementChild?.textContent) === text) return false; // _to: where a pending roll is going
  const was = el.querySelector('.was');
  const bar = el.querySelector('.old i');
  if (!animate || reduced()) {
    swapNow(box, text, on);
    if (bar) { bar.getAnimations().forEach((a) => a.cancel()); bar.style.transform = `scaleX(${on ? 1 : 0})`; }
    fade(was, on, { to: 0.45, instant: !animate });
    if (animate) box.animate({ opacity: [0, 1] }, { duration: 200, easing: ease.out });
    return true;
  }
  roll(box, text, on, on ? 0 : 100);
  fade(was, on, on ? { to: 0.45, ms: 240, delay: 120 } : { to: 0.45, ms: 160, delay: 60 });
  if (bar) {
    bar.style.transformOrigin = on ? 'left' : 'right';
    tween(bar, { transform: `scaleX(${on ? 1 : 0})` }, { duration: T(on ? 240 : 200), delay: T(on ? 200 : 0) });
  }
  return true;
}

// ---- the menu: a queue, 120 ms apart, at most 3 cards moving --------------------------------------------------------
const STAGGER = T(120), SLOTS = 3, CHIP_MS = T(650);
let queue = [], running = 0, lastStart = -Infinity, timer = 0, gen = 0;
function pump() {
  clearTimeout(timer);
  while (queue.length && running < SLOTS) {
    const wait = lastStart + STAGGER - performance.now();
    if (wait > 0) { timer = setTimeout(pump, wait); return; }
    const job = queue.shift();
    lastStart = performance.now();
    if (SLOW > 1 && !running) window.__discT0 = lastStart; // the strip's clock starts with the first chip
    running++;
    job();
    setTimeout(() => { running--; pump(); }, CHIP_MS);
  }
}

/** A card's chips and its «до 22:00» line, to the price as it is now. */
function cardFollow(card, animate) {
  const pid = card.dataset.pid;
  let changed = false;
  for (const c of card.querySelectorAll('.chip')) changed = follow(c, pid, +c.dataset.size, animate) || changed;
  const on = !!D.discountOf(pid);
  fade(card.querySelector('.until'), on, { ms: 300, delay: animate && on ? 500 : 0, instant: !animate });
  return changed;
}

/** The menu grid follows a switch. Only cards in view move (moving: the menu is on and no sheet covers it). */
export function menuFollow(grid, moving) {
  const my = ++gen;
  queue = [];
  const cards = [...grid.querySelectorAll('.card')].filter((c) => D.timedRule(c.dataset.pid));
  if (!moving) { cards.forEach((c) => cardFollow(c, false)); return; }
  const io = new IntersectionObserver((entries) => {
    io.disconnect();
    if (my !== gen) return;
    for (const e of entries) {
      const card = e.target.closest('.card'); // it watches the chips' row: in view = its price can be seen
      if (!card?.isConnected) continue;
      if (e.isIntersecting) queue.push(() => card.isConnected && cardFollow(card, true));
      else cardFollow(card, false);
    }
    pump();
  }, { root: grid.closest('.grid-wrap') });
  cards.forEach((c) => io.observe(c.querySelector('.card-sizes')));
}

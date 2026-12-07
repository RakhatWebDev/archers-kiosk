// Lab harness for the demo pages (not part of the effects): fits the 820 x 1180 stage to the window, a rAF frame-pacing
// probe, an idle rAF counter, a detector for layout reads inside animation frames, ?slow=N slow motion for screenshot
// strips, and the «Меньше движения» toggle. Import it FIRST so its rAF wrapper is in place before the effects run.
import { setReduced, reduced } from '../motion/core/motion.js';

const rAF = window.requestAnimationFrame.bind(window);
let inFrame = false, pending = 0;
const stats = { reads: 0, readNames: new Set(), scheduled: 0 };

// ?slow=N: the clock the effects see (rAF timestamps, performance.now) runs N times slower
const slow = Number(new URLSearchParams(location.search).get('slow')) || 1;
const pnow = performance.now.bind(performance), t0 = pnow();
const clock = (t) => t0 + (t - t0) / slow;
if (slow !== 1) {
  performance.now = () => clock(pnow());
  const animate = Element.prototype.animate; // WAAPI runs on the document timeline: slow it the same way
  Element.prototype.animate = function (...a) { const x = animate.apply(this, a); x.playbackRate = 1 / slow; return x; };
}

window.requestAnimationFrame = (cb) => {
  stats.scheduled++;
  pending++;
  return rAF((t) => {
    pending--;
    inFrame = true;
    try { cb(clock(t)); } finally { inFrame = false; }
  });
};

// any of these inside a rAF callback is a layout (or style) read in an animation frame
const watch = (proto, name, getter) => {
  const d = Object.getOwnPropertyDescriptor(proto, name);
  const f = getter ? d.get : d.value;
  const wrapped = function (...a) { if (inFrame) { stats.reads++; stats.readNames.add(name); } return f.apply(this, a); };
  Object.defineProperty(proto, name, getter ? { ...d, get: wrapped } : { ...d, value: wrapped });
};
watch(Element.prototype, 'getBoundingClientRect');
watch(Element.prototype, 'getClientRects');
for (const n of ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop']) watch(HTMLElement.prototype, n, true);
const gcs = window.getComputedStyle;
window.getComputedStyle = function (...a) { if (inFrame) { stats.reads++; stats.readNames.add('getComputedStyle'); } return gcs.apply(this, a); };

/** Frame pacing while something animates: median interval and the share of frames > 25 ms. */
export function probe() {
  const ds = [];
  let last = 0, on = true;
  const f = (t) => { if (last) ds.push(t - last); last = t; if (on) rAF(f); };
  rAF(f);
  return {
    stop() {
      on = false;
      const s = [...ds].sort((a, b) => a - b);
      const r = (v) => Math.round(v * 10) / 10;
      return { frames: s.length, median: r(s[s.length >> 1] ?? 0), p95: r(s[Math.floor(s.length * 0.95)] ?? 0), max: r(s.at(-1) ?? 0), over25: r((100 * s.filter((d) => d > 25).length) / (s.length || 1)) + '%' };
    },
  };
}

/** rAF callbacks the page schedules in `ms` of idle (the probe's own are not counted). */
export function idle(ms = 2000) {
  const n0 = stats.scheduled;
  return new Promise((res) => setTimeout(() => res(stats.scheduled - n0), ms));
}

/** Layout/style reads seen inside rAF callbacks since the last reset. */
export const reads = { get count() { return stats.reads; }, get names() { return [...stats.readNames]; }, reset() { stats.reads = 0; stats.readNames.clear(); } };
export const framesPending = () => pending;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the stage fits the window
const fit = () => document.documentElement.style.setProperty('--k', String(Math.min(innerWidth / 820, innerHeight / 1180)));
addEventListener('resize', fit);
fit();

/** The toolbar: «Меньше движения» and any extra buttons [{ label, run }]. */
export function bar(extra = []) {
  const el = document.createElement('div');
  el.className = 'lab-bar';
  const rm = Object.assign(document.createElement('button'), { textContent: 'Меньше движения' });
  rm.setAttribute('aria-pressed', String(reduced()));
  rm.onclick = () => { setReduced(!reduced()); rm.setAttribute('aria-pressed', String(reduced())); };
  for (const x of extra) el.append(Object.assign(document.createElement('button'), { textContent: x.label, onclick: x.run }));
  el.append(rm);
  document.body.append(el);
  const out = Object.assign(document.createElement('pre'), { className: 'lab-out' });
  document.body.append(out);
  return (o) => { out.textContent = typeof o === 'string' ? o : JSON.stringify(o, null, 1); };
}

window.lab = { probe, idle, reads, sleep, framesPending, slow };

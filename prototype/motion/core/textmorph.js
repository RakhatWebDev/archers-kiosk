// textmorph · a label's text morphs letter by letter (Motion Primitives «Text Morph», on the kiosk's «посадка» spring).
//
//   import { morph, finish } from '../lab/textmorph/textmorph.js'
//   morph(label, 'Добавлено')                          // → a Promise that resolves when the label is plain text again
//   morph(label, `${UI.confirm} · ${tenge(total)}`)    // a price suffix is just more letters
//   finish(label)                                      // jump to the end now (a screen change)
//   morphAll([[tab, 'Coffee'], [bar, 'Cart']])         // many labels at once: reads batched (3 layouts in all)
//
// el holds plain text only (a <span> label inside the button is best; the button itself works when it has no icon).
// Call morph again at any time, mid-morph included: it retargets from where every letter is drawn right now.
//
// How (one read pass per call, then writes only; nothing is read inside animation frames):
//   read     the old text's letter boxes (or, mid-morph, the positions the last frame drew) and the new text's letter
//            boxes, both from a Range over el's single text node, so the kerning is the real one; el's own size too.
//   match    letters are keyed by character + occurrence («а0», «а1», …), as Motion Primitives does: a key in both texts
//            glides from its old box to its new one; a key only in the new text rises and fades in; a key only in the
//            old one fades and shrinks where it stood. Whitespace has no letter. Case-sensitive; any script (ru/kk/en).
//   draw     el gets one visually-hidden <span> with the full new text (the accessible name stays right all the time)
//            and an aria-hidden box of absolutely placed letter spans; one runSpring 0 → 1 drives every letter's
//            translate/scale/opacity and el's width/height from the old size to the new (a content-sized button does
//            not jump; that size write is the only layout per frame, and it is el's own box).
//   settle   at rest el.textContent = text and el's inline style is restored: no spans left.
//   reduced  instant swap.
import { SPRING, runSpring, reduced, clamp, lerp } from './motion.js';

const live = new WeakMap(); // el → the running morph
const HIDE = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap';

/** el's letters as boxes in el's own px (padding-box origin, unscaled: works inside the scaled stage). */
function measure(el, text) {
  // already this plain text: read only (morphAll batches its reads, so one write here would cost a layout per label)
  if (el.childNodes.length > 1 || (el.firstChild && el.firstChild.nodeType !== 3) || el.textContent !== text) el.textContent = text;
  const node = el.firstChild, r = el.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight, k = r.width / w || 1;
  const ox = r.left + el.clientLeft * k, oy = r.top + el.clientTop * k;
  const range = document.createRange(), seen = {}, letters = [];
  let i = 0;
  for (const ch of text) {
    if (!/\s/.test(ch)) {
      range.setStart(node, i);
      range.setEnd(node, i + ch.length);
      const b = range.getBoundingClientRect();
      seen[ch] = (seen[ch] ?? -1) + 1;
      letters.push({ ch, key: ch + seen[ch], x: (b.left - ox) / k, y: (b.top - oy) / k, h: b.height / k });
    }
    i += ch.length;
  }
  return { letters, w, h };
}

/** A letter's drawn state at spring progress p: position follows p (overshoot included), opacity/scale its own window. */
function at(l, p) {
  const q = clamp((p - l.t0) / l.t1, 0, 1);
  return { x: lerp(l.a.x, l.b.x, p), y: lerp(l.a.y, l.b.y, p), o: lerp(l.a.o, l.b.o, q), s: lerp(l.a.s, l.b.s, q) };
}

function draw(el, st, p) {
  st.p = p;
  el.style.width = lerp(st.w0, st.w1, p) + 'px';
  el.style.height = lerp(st.h0, st.h1, p) + 'px';
  for (const l of st.letters) {
    const v = at(l, p);
    l.el.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`;
    l.el.style.opacity = v.o;
  }
}

function settle(el, text) {
  const st = live.get(el);
  st?.anim?.stop();
  live.delete(el);
  el.textContent = text ?? st.text;
  if (!st) return;
  el.setAttribute('style', st.style ?? ''); // sync first: Chrome re-adds style="" when a CSSOM-dirty attribute is removed
  if (st.style == null) el.removeAttribute('style');
  st.resolve();
}

/** Jump a running morph to its end (plain text, styles restored). No-op when el is not morphing. */
export const finish = (el) => { if (live.has(el)) settle(el); };

/** Morph el's text to `text`. Returns a Promise that resolves when el is plain text again. */
export function morph(el, text, opts) { return morphAll([[el, text]], opts)[0]; }

/**
 * Morph several labels together ([[el, text], …], e.g. a language switch). Reads and writes are batched across all of
 * them (3 layouts in all, instead of 2 per label). Returns one Promise per pair.
 */
export function morphAll(pairs, { spring = SPRING.settle } = {}) {
  const out = [], jobs = [], instant = [];
  // 1 · reads: who moves; a fresh label's computed style
  pairs.forEach(([el, t], i) => {
    const text = String(t), st = live.get(el);
    if ((st ? st.text : el.textContent) === text) out[i] = st ? st.done : Promise.resolve();
    else if (reduced() || !el.isConnected || !el.offsetWidth) { instant.push([el, text]); out[i] = Promise.resolve(); }
    else if (st) jobs.push({ el, text, i, st, mid: true });
    else { const cs = getComputedStyle(el); jobs.push({ el, text, i, pos: cs.position, inline: cs.display === 'inline' }); }
  });
  // 2 · writes: instant swaps; a running morph stops where it is drawn; a fresh label becomes a morph
  for (const [el, text] of instant) settle(el, text);
  for (const j of jobs) {
    if (j.mid) { j.st.anim.stop(); continue; }
    const st = (j.st = { style: j.el.getAttribute('style'), static: j.pos === 'static' });
    st.done = new Promise((r) => (st.resolve = r));
    if (j.inline) j.el.style.display = 'inline-block'; // an inline box takes no width
    live.set(j.el, st);
  }
  // 3 · reads: where every letter is drawn now
  for (const j of jobs) {
    const st = j.st;
    if (j.mid) {
      j.from = st.letters.map((l) => ({ ch: l.ch, key: l.key, h: l.h, ...at(l, st.p) }));
      j.w0 = lerp(st.w0, st.w1, st.p);
      j.h0 = lerp(st.h0, st.h1, st.p);
    } else {
      const m = measure(j.el, j.el.textContent);
      j.from = m.letters.map((l) => ({ ...l, o: 1, s: 1 }));
      j.w0 = m.w;
      j.h0 = m.h;
    }
  }
  // 4 · writes: the new texts
  for (const j of jobs) {
    if (j.mid) j.el.style.width = j.el.style.height = '';
    j.el.textContent = j.text;
  }
  // 5 · reads: where they go
  for (const j of jobs) j.to = measure(j.el, j.text);
  // 6 · writes only from here on
  for (const j of jobs) out[j.i] = start(j, spring);
  return out;
}

/** Match the old letters to the new ones and start the spring (writes only). */
function start({ el, text, st, from, w0, h0, to }, spring) {
  const pool = new Map();
  for (const l of from) if (!(pool.get(l.key)?.o >= l.o)) pool.set(l.key, l); // the most visible copy of a key wins
  const letters = [];
  for (const t of to.letters) {
    const f = pool.get(t.key);
    pool.delete(t.key);
    const b = { x: t.x, y: t.y, o: 1, s: 1 };
    letters.push(f
      ? { ch: t.ch, key: t.key, h: t.h, a: f, b, t0: 0, t1: 0.5 } // glides (an exiting copy revives from where it is)
      : { ch: t.ch, key: t.key, h: t.h, a: { x: t.x, y: t.y + t.h * 0.35, o: 0, s: 0.6 }, b, t0: 0.15, t1: 0.6 }); // rises in
  }
  for (const f of pool.values()) {
    if (f.o > 0.01) letters.push({ ch: f.ch, key: f.key, h: f.h, a: f, b: { x: f.x, y: f.y - f.h * 0.2, o: 0, s: 0.6 }, t0: 0, t1: 0.45 }); // fades out
  }

  // 3 · the letters (writes only from here on)
  const sr = document.createElement('span');
  sr.style.cssText = HIDE;
  sr.textContent = text;
  const box = document.createElement('span');
  box.setAttribute('aria-hidden', 'true');
  for (const l of letters) {
    l.el = document.createElement('span');
    l.el.textContent = l.ch;
    // line-height = the glyph run's own height, so the span's glyph sits exactly where the Range measured it
    l.el.style.cssText = `position:absolute;left:0;top:0;white-space:pre;line-height:${l.h}px`;
    box.append(l.el);
  }
  el.textContent = '';
  el.append(sr, box);
  if (st.static) el.style.position = 'relative';
  el.style.boxSizing = 'border-box';
  Object.assign(st, { text, letters, w0, h0, w1: to.w, h1: to.h });
  draw(el, st, 0);
  st.anim = runSpring({ from: 0, to: 1, spring, rest: 0.001, onUpdate: (p) => draw(el, st, p), onRest: () => settle(el) });
  return st.done;
}

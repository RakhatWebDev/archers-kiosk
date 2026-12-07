// keyboard · the name keyboard of the details screen («Как вас зовут?»), comfortable to type a name on an iPad.
//
//   import { nameKeyboard } from '../lab/keyboard/keyboard.js'      (+ keyboard.css)
//   const kb = nameKeyboard({
//     field: el,              // the name field renders here (.nk-field.typed > .nk-text.typed-text > span.ch …, caret, ×)
//     keys: el,               // the keys render here (.nk)
//     value: S.name,          // start value (cut to max)
//     layout: D.lang,         // 'ru' | 'kk' | 'en' — the guest's language; the layout key flips its Cyrillic (РУС / ҚАЗ) ↔ ENG
//     max: 16,
//     placeholder: D.UI.namePh,
//     onChange(value, { ch, span }) {}   // every change made here (a key, ⌫, ×). On a typed letter: ch = what went in,
//   })                                   // span = its new span.ch (the app fires letterTyped({ field, span, ch }) with it)
//   kb.set(value)             // «Придумать имя»: replaces the name, no onChange (the caller already knows)
//   kb.type(ch) / kb.erase()  // the laptop's physical keyboard; both call onChange like a key
//   kb.value / kb.layout      // read; kb.setLayout('kk')
//   kb.destroy()              // timers, window listeners, DOM
//
// Integration into motion/app.js renderDetails: the keys carry data-kb (not data-act), so the shell's delegated taps
// ignore them; `case 'key'`, `case 'bksp'`, KB/KB_RU, renderName/type/erase and the old .kb*/.typed rules go. The
// field keeps the class names .typed/.typed-text/span.ch/.caret/.ph, so m7's MutationObserver (invent letters) keeps
// working; m7's tour line taps `.nk-key[data-k="…"]` instead of `.kb-key`. NAME_MAX 24 → 16.
//
// Why it is built this way:
//   commit on pointerdown   a letter goes in on touch-down, in touch-down order: two thumbs rolling over each other
//                           (the next key pressed before the last is lifted) can neither swap nor drop letters, and one
//                           touch is one letter (the click that follows is ignored; only a keyboard's click, detail 0,
//                           types). The key answers at once: .is-down in the same handler, painted the next frame.
//   callout                 a cream bubble above the finger shows the letter that went in (the finger hides the key).
//                           One per finger from a small pool, shown ≥ 90 ms so a 40 ms tap still flashes it. Moves by
//                           transform; the pop is a 90 ms WAAPI scale (reduced motion: it just appears).
//   no gaps between targets each key's hit area is its whole pitch (the visible cap is inset by a transparent border),
//                           so a touch between two caps still lands on the nearer key.
//   case                    the first letter and the one after a space or «-» are capitals, the rest lowercase; the
//                           keycaps show which (one data-case attribute, CSS text-transform).
//   ⌫                       erases on down; held 450 ms it repeats every 90 ms until the finger lifts or slides off.
//   geometry                key offsets are read once per layout (lazily, on the first touch, before any write);
//                           there is no rAF at all, so nothing to stop when idle.
import { ease, reduced } from './motion.js';

// the kiosk's Keyboard.tsx rows. The Cyrillic layout puts the nine Kazakh letters where the standard Kazakh layout has
// them: on the top row, instead of the digits (a name needs no digits). РУС and ҚАЗ share it, so a Kazakh name typed
// from the Russian menu needs no switch; the layout key only flips Cyrillic ↔ ENG. All layouts are four rows tall, so
// the keyboard never jumps when switched mid-word.
const CYR = ['ӘІҢҒҮҰҚӨҺ', 'ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'];
const ROWS = { ru: CYR, kk: CYR, en: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'] };
const SHORT = { ru: 'РУС', kk: 'ҚАЗ', en: 'ENG' };
const SPACE = { ru: 'пробел', kk: 'бос орын', en: 'space' };
const BKSP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11v14H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const REPEAT = { delay: 450, every: 90 };
const POP_MIN = 90; // ms a callout stays up, so the quickest tap still shows its letter
const SLIDE = 16; // px past ⌫ that stops its repeat

/** Appends a typed key: capitals start the name and each part after a space or «-»; no leading or doubled separator. */
export function typeChar(value, ch, max) {
  if (value.length >= max) return value;
  const sep = /[ -]$/.test(value);
  if ((ch === ' ' || ch === '-') && (value === '' || sep)) return value;
  return value + (value === '' || sep ? ch.toUpperCase() : ch.toLowerCase());
}

export function nameKeyboard({ field, keys, value = '', layout = 'ru', max = 16, placeholder = '', onChange = () => {} }) {
  let v = value.slice(0, max);
  let lay = ROWS[layout] ? layout : 'ru';
  const ORDER = [lay === 'en' ? 'ru' : lay, 'en']; // the layout key: the guest's Cyrillic ↔ ENG
  const flip = () => setLayout(lay === 'en' ? ORDER[0] : 'en');
  let geo = null; // key → { x, top } in .nk px, read lazily
  const downs = new Map(); // pointerId → { key, pop, at, rect }
  const pool = [];
  let rep = 0;

  field.innerHTML = `<div class="nk-field typed" role="textbox" aria-readonly="true" aria-label="${placeholder}">
    <span class="nk-text typed-text"></span><span class="nk-caret caret" aria-hidden="true"></span><span class="nk-ph ph">${placeholder}</span>
    <button type="button" class="nk-clear" aria-label="Стереть имя">${CROSS}</button></div>`;
  keys.innerHTML = `<div class="nk" role="group" aria-label="Клавиатура">
    <div class="nk-rows"></div>
    <div class="nk-row">
      <button type="button" class="nk-key nk-lang" data-kb="layout">${ORDER.map((l) => `<span data-l="${l}">${SHORT[l]}</span>`).join('')}</button>
      <button type="button" class="nk-key nk-space" data-kb="char" data-k=" "></button>
      <button type="button" class="nk-key nk-dash" data-kb="char" data-k="-" aria-label="Дефис">-</button>
      <button type="button" class="nk-key nk-bksp" data-kb="bksp" aria-label="Стереть">${BKSP}</button>
    </div></div>`;
  const $f = field.firstElementChild, text = $f.querySelector('.nk-text'), ph = $f.querySelector('.nk-ph'), clr = $f.querySelector('.nk-clear');
  const nk = keys.firstElementChild, rows = nk.querySelector('.nk-rows'), langKey = nk.querySelector('.nk-lang'), space = nk.querySelector('.nk-space');

  function renderRows() {
    rows.innerHTML = ROWS[lay].map((r, i) => `<div class="nk-row${lay !== 'en' && i === 0 ? ' nk-kz' : ''}">${[...r].map((k) => `<button type="button" class="nk-key" data-kb="char" data-k="${k}">${k}</button>`).join('')}</div>`).join('');
    nk.dataset.layout = lay;
    langKey.setAttribute('aria-label', `Раскладка: ${SHORT[lay]}`);
    space.textContent = SPACE[lay];
    space.setAttribute('aria-label', SPACE[lay]);
    geo = null;
    for (const [id, d] of downs) if (!d.key.isConnected) release(id); // a finger on a key that just went
  }
  function paint() {
    ph.hidden = !!v;
    clr.hidden = !v;
    nk.dataset.case = v === '' || /[ -]$/.test(v) ? 'upper' : 'lower';
    nk.toggleAttribute('data-full', v.length >= max);
    $f.classList.toggle('is-long', v.length > 11); // 16 wide letters in 44 px Prata would not fit the field
  }
  const span = (ch) => Object.assign(document.createElement('span'), { className: 'ch', textContent: ch });
  function set(next) {
    v = String(next).slice(0, max);
    text.replaceChildren(...[...v].map(span));
    paint();
  }

  function type(ch) {
    const next = typeChar(v, ch, max);
    if (next === v) {
      if (v.length >= max && !reduced()) $f.animate({ transform: ['none', 'translateX(-6px)', 'translateX(5px)', 'translateX(-2px)', 'none'] }, { duration: 260, easing: ease.out });
      return null;
    }
    const c = next.at(-1);
    v = next;
    const s = span(c);
    text.append(s);
    paint();
    onChange(v, { ch: c, span: s });
    return c;
  }
  function erase() {
    if (!v) return false;
    v = v.slice(0, -1);
    text.lastElementChild?.remove();
    paint();
    onChange(v, {});
    return true;
  }
  function stopRepeat() { clearTimeout(rep); clearInterval(rep); rep = 0; }

  // ---- the callout: one per finger, from a pool --------------------------------------------------------------------
  function pop(key, ch) {
    let p = pool.find((x) => !x.busy);
    if (!p) {
      const el = Object.assign(document.createElement('div'), { className: 'nk-pop', hidden: true });
      el.setAttribute('aria-hidden', 'true');
      el.append(document.createElement('b'));
      nk.append(el);
      pool.push((p = { el, busy: false, timer: 0 }));
    }
    clearTimeout(p.timer);
    p.busy = true;
    const g = geo.get(key);
    p.el.style.transform = `translate(${g.x}px, ${g.top}px)`;
    p.el.firstChild.textContent = ch;
    p.el.hidden = false;
    if (!reduced()) p.el.firstChild.animate({ transform: ['translateY(10px) scale(.55)', 'none'], opacity: [0, 1] }, { duration: 90, easing: ease.out });
    return p;
  }
  function unpop(p, at) {
    if (!p) return;
    p.timer = setTimeout(() => { p.el.hidden = true; p.busy = false; }, Math.max(0, POP_MIN - (performance.now() - at)));
  }

  // ---- pointers ----------------------------------------------------------------------------------------------------
  function readGeo() {
    // one read pass, before anything in this handler writes (offsets are unscaled .nk px; the stage's scale is irrelevant)
    geo = new Map();
    for (const k of nk.querySelectorAll('.nk-key')) geo.set(k, { x: k.offsetLeft + k.offsetWidth / 2, top: k.offsetTop });
  }
  function onDown(e) {
    if (e.button > 0) return;
    const key = e.target.closest('[data-kb]');
    if (!key || downs.has(e.pointerId)) return;
    e.preventDefault(); // no focus ring, no text selection, no compat mouse events
    if (!geo) readGeo();
    const rect = key.dataset.kb === 'bksp' ? key.getBoundingClientRect() : null;
    try { key.setPointerCapture(e.pointerId); } catch { /* a scripted pointer (the tour's finger) has no capture */ }
    key.classList.add('is-down');
    const d = { key, pop: null, at: performance.now(), rect };
    downs.set(e.pointerId, d);
    const kind = key.dataset.kb;
    if (kind === 'char') {
      const ch = type(key.dataset.k);
      if (ch && ch !== ' ' && ch !== '-') d.pop = pop(key, ch);
    } else if (kind === 'bksp') {
      stopRepeat();
      erase();
      rep = setTimeout(() => { rep = setInterval(() => { if (!erase()) stopRepeat(); }, REPEAT.every); }, REPEAT.delay);
    } else if (kind === 'layout') flip();
  }
  function release(id) {
    const d = downs.get(id);
    if (!d) return;
    downs.delete(id);
    d.key.classList.remove('is-down');
    unpop(d.pop, d.at);
    if (d.key.dataset.kb === 'bksp') stopRepeat();
  }
  const onUp = (e) => release(e.pointerId);
  function onMove(e) {
    const d = downs.get(e.pointerId);
    if (!d?.rect || !rep) return;
    const r = d.rect;
    if (e.clientX < r.left - SLIDE || e.clientX > r.right + SLIDE || e.clientY < r.top - SLIDE || e.clientY > r.bottom + SLIDE) stopRepeat();
  }
  // a hardware keyboard's Enter/Space on a focused key arrives as a click with detail 0; a touch's own click is ignored
  function onClick(e) {
    const key = e.target.closest('[data-kb]');
    if (!key || e.detail !== 0) return;
    if (key.dataset.kb === 'char') type(key.dataset.k);
    else if (key.dataset.kb === 'bksp') erase();
    else flip();
  }
  function onClear(e) {
    if (e.button > 0 || !v) return;
    e.preventDefault();
    set('');
    onChange(v, {});
  }
  function setLayout(l) {
    if (!ROWS[l] || l === lay) return;
    lay = l;
    renderRows();
  }

  nk.addEventListener('pointerdown', onDown);
  nk.addEventListener('pointermove', onMove);
  nk.addEventListener('lostpointercapture', onUp);
  nk.addEventListener('click', onClick);
  clr.addEventListener('pointerdown', onClear);
  clr.addEventListener('click', (e) => { if (e.detail === 0) onClear(e); });
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  const onResize = () => { geo = null; };
  addEventListener('resize', onResize); // shortcut: only a window resize re-measures; a container that resizes on its own needs a ResizeObserver

  renderRows();
  set(v);

  return {
    get value() { return v; },
    get layout() { return lay; },
    set,
    type,
    erase,
    setLayout,
    destroy() {
      stopRepeat();
      for (const p of pool) clearTimeout(p.timer);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      removeEventListener('resize', onResize);
      field.replaceChildren();
      keys.replaceChildren();
    },
  };
}

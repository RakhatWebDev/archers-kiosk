// The shell: state, the screen router, rendering, taps, the arrow, and the MOMENT HOOKS.
// Rule: an action changes the state at once; the hook decides WHEN the DOM follows by calling ctx.commit().
// A missing hook or a hook that throws commits at once (the plain default). See moments/CONTRACT.md.
import * as D from './data.js';
import { reduced, setReduced, toStage, stageRect, STAGE } from './core/motion.js';
import { odometer } from './core/odometer.js';
import { steam } from './fx/steam.js';
import { cold } from './fx/cold.js';
import { ANCHORS } from './fx/anchors.js';
import { arrowShot } from './fx/arrow.js';
import { createTour } from './core/tour.js';
import { rowsHTML, wasHTML, fmt, follow, fade, menuFollow } from './disc.js';
import { ease, tween, stageScale } from './core/motion.js';
import * as m1 from './moments/m1.js';
import * as m2 from './moments/m2.js';
import * as m3 from './moments/m3.js';
import * as m4 from './moments/m4.js';
import * as m5 from './moments/m5.js';
import * as m6 from './moments/m6.js';
import * as m7 from './moments/m7.js';
import * as m8 from './moments/m8.js';
import * as m9 from './moments/m9.js';

const MOMENTS = [m1, m2, m3, m4, m5, m6, m7, m8, m9];
const SHOW_MS = 120_000; // the barista screen returns to the splash on its own
const ARM_MS = 1500; // «Принято» waits: the 2nd tap of a double tap on «Подтвердить» must not record the order

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const kiosk = $('#kiosk');
const fxLayer = $('#fx');
const sec = Object.fromEntries($$('.screen', kiosk).map((s) => [s.dataset.screen, s]));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---- state ------------------------------------------------------------------------------------------------------
const S = {
  screen: null, // 'splash' | 'menu' | 'cart' | 'details' | 'show' (null until the first go)
  cat: 'coffee',
  cart: [], // { key, pid, size, mods, qty }
  open: null, // the drink sheet: { pid, size, mods, qty, panel }
  card: null, // the card the sheet came from (its li), for the way back
  here: null,
  name: '',
  armed: false,
};
const nums = {}; // live odometers: price (sheet «Добавить»), count + total (cart bar), cartTotal (cart screen)

// ---- hooks: merged from the moment files; two moments never own the same hook ----------------------------------
const hooks = {};
for (const m of MOMENTS) for (const [k, f] of Object.entries(m.hooks ?? {})) {
  if (hooks[k]) console.warn(`hook ${k} is defined twice`);
  hooks[k] = f;
}
/** Calls hook `name` with ctx. ctx.commit (if any) runs once; a missing or failing hook commits at once. */
function fire(name, ctx = {}) {
  if (ctx.commit) {
    const run = ctx.commit;
    let done = false;
    ctx.commit = (o = {}) => { if (!done) { done = true; run(o); } };
  }
  const fail = (err) => { console.error(`hook ${name}:`, err); ctx.commit?.(); };
  const h = hooks[name];
  if (!h) return ctx.commit?.();
  try {
    const r = h(ctx, app);
    if (r && typeof r.then === 'function') r.catch(fail);
    return r;
  } catch (err) { fail(err); }
}

// ---- the router -------------------------------------------------------------------------------------------------
const RENDER = { splash: renderSplash, menu: renderMenu, cart: renderCart, details: renderDetails, show: renderShow };
let showTimers = [];

/** Renders `name` and shows it on top. The previous screen is hidden unless a moment holds it (.is-held). */
function go(name) {
  const prev = S.screen;
  if (prev === 'splash') fire('splashLeave', { el: sec.splash }); // also splash → splash: it is rendered anew
  if (prev === 'details' && name !== 'details') shot?.let(false);
  if (prev === 'show') { showTimers.forEach(clearTimeout); showTimers = []; S.armed = false; }
  if (prev === 'menu' && name !== 'menu') dropSheet();
  closeAsk();
  quiet = performance.now();
  S.screen = name;
  RENDER[name]();
  for (const [k, el] of Object.entries(sec)) el.classList.toggle('is-on', k === name);
  kiosk.dataset.screen = name;
  if (name === 'splash') fire('splashEnter', { el: sec.splash });
  if (name === 'show') {
    showTimers.push(setTimeout(() => { S.armed = true; const b = $('.accept', sec.show); if (b) b.disabled = false; }, ARM_MS));
    showTimers.push(setTimeout(reset, SHOW_MS));
    fire('showEnter', { el: sec.show, receipt: $('.receipt', sec.show), name: $('.receipt-name', sec.show) });
  }
}

function reset() {
  shot?.kill();
  shot = null;
  Object.assign(S, { cat: 'coffee', cart: [], open: null, card: null, here: null, name: '', armed: false });
  D.setLang('ru');
  kiosk.lang = 'ru';
  for (const el of Object.values(sec)) el.classList.remove('is-held');
  fxLayer.replaceChildren();
  go('splash');
}

// ---- splash -----------------------------------------------------------------------------------------------------
function renderSplash() {
  sec.splash.innerHTML = `
    <div class="splash-photos">${D.HEROES.map((h, i) => `<img class="hero${i ? '' : ' on'}" src="assets/photos/${h}.webp" alt="" draggable="false">`).join('')}</div>
    <div class="splash-shade"></div>
    <div class="splash-body">
      <h1 class="splash-logo"><img src="assets/logo-round.svg" alt="Archer's Coffee" draggable="false"></h1>
      <div class="splash-space"></div>
      <nav class="langs">
        <div lang="kk"><span>Тілді таңдаңыз</span><button class="btn-primary" data-act="lang" data-lang="kk">Қазақша</button></div>
        <div lang="ru"><span>Выберите язык</span><button class="btn-primary" data-act="lang" data-lang="ru">Русский</button></div>
        <div lang="en"><span>Choose language</span><button class="btn-primary" data-act="lang" data-lang="en">English</button></div>
      </nav>
    </div>`;
}

// ---- menu -------------------------------------------------------------------------------------------------------
const MARK = `<svg viewBox="0 0 580 521" aria-hidden="true"><path fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round" d="M163 517c-5-1-7-1-8-2c0 0 1 0 4 0c2 0 5-1 7-1c2 0 6-1 8-1c5-1 7-1 17-2c6-1 9-2 12-2c1-1 3-1 6-2c2 0 5-1 5-1c1 0 3 0 4-1c10-2 19-4 26-6c1-1 4-1 6-2c6-2 15-5 17-6c0 0 2-1 4-1c6-3 13-6 21-10c10-5 14-7 23-13c24-16 43-32 59-49c4-5 13-16 14-17c1-1 2-2 3-4c2-3 8-11 10-14c1-1 2-3 3-5c1-2 4-6 5-9c8-13 18-35 23-51c1-5 3-10 3-11c0-1 1-3 1-4c1-3 1-5 2-7c0-1 0-4 1-6c1-5 1-6 0-6c-1-1-108 0-123 1c-8 1-15 1-19 3c-22 7-30 19-39 57c0 1 0 4-1 5c0 2-1 5-1 8c-2 9-3 13-4 16c-6 15-18 27-32 31c-4 2-4 1-1-4c1-1 1-3 1-4c1 0 1-1 1-1c1-1 5-17 8-32c1-2 1-5 2-6c0-2 0-3 0-4c4-16 8-35 11-41c9-27 23-39 49-44c11-2 7-1 98-2c69 0 77 0 78 1c0 0-1 10-1 14c-1 1-1 5-2 9c-1 10-3 16-6 29c-1 2-7 19-7 21c-1 1-2 4-3 7c-4 8-13 28-15 30c0 0-1 2-3 5c-6 10-14 22-22 32c-2 2-5 6-6 7c-5 5-19 20-23 23c-1 1-3 2-5 4c-5 4-12 10-15 12c-12 8-17 12-26 17c-10 6-21 11-30 15c-2 1-4 1-4 2c-1 0-3 1-4 1c-2 1-4 2-4 2c-1 0-4 1-11 4c-6 2-7 2-14 4c-2 0-6 1-7 2c-3 0-18 3-23 4c-14 2-17 3-33 4c-7 1-34 1-40 1zM513 267c0 0 1-1 4-6c1-1 2-3 2-3c-1-1-4-1-35-1c-27-1-56-1-74-1c-21-1-97-1-107-1c-26 1-33 1-55 2c-67 0-81 1-115 2c-30 1-86 3-99 4c-10 1-15 1-17 0c-4-1-7-4-9-7c-3-9 0-17 9-20c3 0 10 0 21 1c4 0 9 0 12 1c4 0 10 0 14 0c3 1 9 1 12 1c3 0 8 1 10 1c3 0 7 0 10 0c4 1 8 1 11 1c2 0 8 1 13 1c5 0 11 1 14 1c2 0 8 0 13 1c5 0 13 0 18 1c17 1 31 1 65 1c54 0 286-1 288-1c1-1 1-2 0-3c-1-2-2-3-3-5c-2-4-2-4 6-1c1 0 6 1 11 3c1 0 3 0 4 1c3 1 10 3 13 4c1 0 5 1 9 2c6 2 9 2 14 4c3 1 3 1-9 4c-3 1-8 3-10 3c-2 1-4 1-5 2c-2 0-11 3-18 5c-9 2-15 4-16 4c0 0 0 0-1-1zM441 238c0-1 0-2 0-2c0-1 0-2-1-3c0-1 0-3 0-4c-2-11-9-35-13-44c0 0-1-2-1-3c-1-2-1-3-5-11c-3-7-9-18-14-26c-4-6-6-9-11-17c-2-3-6-8-10-12c-1-3-3-5-4-6c-5-6-18-20-28-29c-8-7-20-16-30-23c-14-10-30-19-45-25c-3-1-6-2-6-2c-1-1-3-2-6-3c-2-1-5-2-6-2c-4-2-9-3-16-6c-4-1-18-5-23-6c-10-2-33-6-43-7c-6-1-7-1-7-1c1-2 34-1 48 0c22 2 42 6 60 12c6 2 17 6 22 8c9 4 10 5 17 8c7 3 11 5 21 11c10 6 28 19 40 30c5 4 20 20 23 23c11 14 15 19 22 30c8 11 17 28 23 42c0 0 1 2 1 2c3 7 8 22 11 32c3 13 7 33 6 34c0 0-6 0-12 0l-12 0-1 0zM262 235c-2 0-12-1-22-1c-9 0-21 0-26 0c-5 0-13-1-19-1c-5 0-13 0-17 0c-5 0-12-1-16-1c-43-1-63-1-84-2c-11-1-19-1-34-1c-14 0-19 0-19 0c0-2 9-5 17-6c6-1 17-2 25-3c4 0 10 0 16 0c10-1 51-1 80-1c10-1 25 0 35 0c29 0 51 1 53 0c5-1 7-3 15-11c15-14 15-14 16-19c1-7-5-14-15-17c-11-4-21-2-36 7c-10 5-16 8-23 10c-12 3-18 3-28 3l-8 0-3-1c-9-2-13-6-15-12c-1-5-1-7 2-7c15 4 32 4 46 0c8-2 15-5 30-12c15-8 21-9 32-8c18 1 36 12 40 25c2 4 2 10 1 14c-1 2-3 8-5 10c-1 1-7 7-9 9c-10 7-13 10-16 16c-3 6-4 8-5 9c-1 0-2 0-8 0z"/></svg>`;
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';

function renderMenu() {
  sec.menu.innerHTML = `
    <header class="menu-head">
      <div class="brand">${MARK}<span>Archer's Coffee</span></div>
      <button class="btn-ghost" data-act="restart"${D.cartCount(S.cart) ? '' : ' hidden'}>${D.UI.restart}</button>
    </header>
    <nav class="tabs" aria-label="${D.UI.menu}">${D.CATS.map((c) => `<button class="tab" data-act="tab" data-cat="${c.id}" aria-pressed="${c.id === S.cat}">${c.name}</button>`).join('')}</nav>
    <main class="grid-wrap"><h1 hidden>${D.CATS.find((c) => c.id === S.cat).name}</h1><ul class="grid"></ul></main>
    <button class="cart-bar" data-act="cart-bar" hidden>
      <span class="cb-l"><span><span class="cb-count"></span> <span class="cb-word"></span></span><span class="cb-total"></span></span>
      <span>${D.UI.checkout}</span>
    </button>`;
  nums.count = odometer($('.cb-count', sec.menu));
  nums.total = odometer($('.cb-total', sec.menu), { suffix: ' ₸' });
  renderGrid();
  updateBar();
  if (S.open) mountSheet();
}

// a timed discount's one muted line under the description; its place is kept while it is off, so nothing jumps
const untilHTML = (pid) => { const t = D.timedRule(pid); return t ? `<span class="until" style="opacity:${D.discountOf(pid) ? 1 : 0}">${fmt(D.UI.until, { t: t.until })}</span>` : ''; };
/** The sheet's one line with the %: the only place the guest sees it. */
function pctHTML(pid) {
  const d = D.discountOf(pid) ?? D.timedRule(pid);
  if (!d) return '';
  return `<p class="pct" style="opacity:${D.discountOf(pid) ? 1 : 0}">${fmt(d.until ? D.UI.pctUntil : D.UI.pctToday, { p: d.pct, t: d.until })}</p>`;
}
const inCart = (pid) => S.cart.filter((l) => l.pid === pid).reduce((s, l) => s + l.qty, 0);

function renderGrid() {
  const grid = $('.grid', sec.menu);
  const wrap = $('.grid-wrap', sec.menu);
  grid.innerHTML = D.PRODUCTS.filter((p) => p.cat === S.cat).map((p) => {
    const n = inCart(p.id);
    return `<li class="card" data-pid="${p.id}">
      <button class="card-photo" data-act="card" aria-label="${esc(p.name)}">
        <div class="card-img"><img src="${D.photo(p)}" alt="" draggable="false"></div>
        ${p.badge ? `<span class="badge">${p.badge}</span>` : ''}
        <span class="count-pill"${n ? '' : ' hidden'}>${n}</span>
      </button>
      <button class="card-name" data-act="card"><h3 class="t-card">${esc(p.name)}</h3><p>${esc(p.desc)}</p>${untilHTML(p.id)}</button>
      <div class="card-sizes">${p.sizes.map((s, i) => `<button class="chip" data-act="card" data-size="${i}">${rowsHTML(p.id, i)}</button>`).join('')}</div>
    </li>`;
  }).join('');
  $$('.tab', sec.menu).forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.cat === S.cat)));
  $('h1', wrap).textContent = D.CATS.find((c) => c.id === S.cat).name;
  wrap.scrollTop = 0; // a new category starts at the top
}

/** The cart bar's count, word and total. roll: the numbers roll (odometer) instead of swapping. */
function updateBar(o = {}) {
  const bar = $('.cart-bar', sec.menu);
  if (!bar) return;
  const n = D.cartCount(S.cart);
  bar.hidden = n === 0;
  $('[data-act="restart"]', sec.menu).hidden = n === 0; // nothing to start over from an empty cart
  $('.cb-word', bar).textContent = D.drinks(n).replace(/^\d+ /, '');
  nums.count.set(n, { instant: !o.roll });
  nums.total.set(D.cartTotal(S.cart), { instant: !o.roll });
  if (!o.holdPills) updatePills(); // m6 shows them when its drink lands
}
/** The «in cart» count pill on each menu card. */
function updatePills() {
  for (const li of $$('.card', sec.menu)) {
    const pill = $('.count-pill', li);
    const k = inCart(li.dataset.pid);
    pill.hidden = !k;
    pill.textContent = k;
  }
}

// ---- the drink sheet --------------------------------------------------------------------------------------------
let sheetFx = null;

function sheetHTML() {
  const o = S.open;
  const p = D.productById[o.pid];
  return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(p.name)}" data-theme="c" data-pid="${p.id}">
    <div class="sheet-hero">
      <div class="sheet-photo"><div class="sheet-cup">
        <img src="${D.photo(p, true)}" alt="" draggable="false" style="background-image:url(${D.photo(p)})">
        ${ANCHORS[p.id] ? `<canvas class="drink-fx${'rim' in ANCHORS[p.id] ? ' is-steam' : ''}" aria-hidden="true"></canvas>` : ''}
      </div></div>
      <div class="sheet-shade"></div>
      <button class="btn-outline btn-back" data-act="sheet-back">${BACK}${D.UI.menu}</button>
      <div class="sheet-head">
        ${p.badge ? `<span class="badge">${p.badge}</span>` : ''}
        <h2 class="t-display">${esc(p.name)}</h2>
        <p>${esc(p.desc)}${p.sizes.length === 1 && p.sizes[0].ml ? `, ${p.sizes[0].ml} ${D.UI.ml}` : ''}</p>
        ${pctHTML(p.id)}
      </div>
      <div class="panel-scrim" data-act="panel-close" hidden></div>
      <div class="panel" hidden></div>
    </div>
    <div class="sheet-ctl">
      ${p.sizes.length > 1 ? `<div class="sizes">${p.sizes.map((s, i) => `<button class="tile size" data-act="size" data-size="${i}" aria-pressed="${i === o.size}">${rowsHTML(p.id, i, 's-ml', 's-pr')}</button>`).join('')}</div>
      <button class="upsell" data-act="upsell"></button>` : ''}
      ${p.mods.length ? `<div class="groups" style="grid-template-columns:repeat(${p.mods.length},minmax(0,1fr))">${p.mods.map((g) => `<button class="tile group" data-act="group" data-group="${g}" aria-expanded="false"><span class="g-name">${D.GROUPS[g].name}</span><span class="g-sel"></span></button>`).join('')}</div>` : ''}
      <div class="buy">
        <div class="stepper"><button data-act="sq" data-d="-1" aria-label="−1">−</button><span class="sq">1</span><button data-act="sq" data-d="1" aria-label="+1">+</button></div>
        <button class="btn-primary add" data-act="add"><span>${D.UI.add}</span><span class="add-price"></span></button>
      </div>
    </div>
  </div>`;
}

/** Puts the sheet for S.open into the menu screen and starts its steam/drops. */
function mountSheet() {
  dropSheet();
  sec.menu.insertAdjacentHTML('beforeend', sheetHTML());
  const sheet = $('.sheet', sec.menu);
  nums.price = odometer($('.add-price', sheet), { suffix: ' ₸' });
  updateSheet();
  const p = D.productById[S.open.pid];
  const a = ANCHORS[p.id];
  const c = $('.drink-fx', sheet);
  if (a && c) {
    sheetFx = 'rim' in a ? steam(c, a.rim, a.tone) : cold(c, a.glass);
    sheetFx.timer = setTimeout(() => sheetFx?.start(), reduced() ? 0 : 340); // joins a beat after the sheet, already formed
  }
}
function dropSheet() {
  if (sheetFx) { clearTimeout(sheetFx.timer); sheetFx.destroy(); sheetFx = null; }
  $('.sheet', sec.menu)?.remove();
}

/** Sizes, upsell, groups, panel, qty and price from S.open. roll: the price rolls. */
function updateSheet(o = {}) {
  const sheet = $('.sheet', sec.menu);
  if (!sheet || !S.open) return;
  const op = S.open;
  const p = D.productById[op.pid];
  $$('.size', sheet).forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.size === op.size)));
  const up = $('.upsell', sheet);
  if (up) {
    const bigger = p.sizes[op.size + 1];
    const base = bigger ? op.size : 0; // at the biggest size the row stays, hidden: the photo does not move
    const next = p.sizes[base + 1];
    up.dataset.size = String(base + 1);
    up.classList.toggle('is-ghost', !bigger);
    const at = (size) => D.unitPrice({ pid: p.id, size, mods: [] }); // the discounted step, when there is one
    up.textContent = D.UI.sizeUp.replace('{ml}', next.ml).replace('{d}', D.tenge(at(base + 1) - at(base)));
  }
  for (const g of $$('.group', sheet)) {
    const sel = op.mods.filter((m) => D.modById[m].group === g.dataset.group).map((m) => D.modById[m].name);
    const s = $('.g-sel', g);
    s.textContent = sel.length ? sel.join(', ') : g.dataset.group === 'milk' ? D.UI.regular : '+';
    s.classList.toggle('is-set', !!sel.length);
    g.setAttribute('aria-expanded', String(op.panel === g.dataset.group));
  }
  for (const b of $$('.opt', sheet)) {
    const id = b.dataset.mod;
    b.setAttribute('aria-pressed', String(id === 'regular' ? !op.mods.some((m) => D.modById[m].group === 'milk') : op.mods.includes(id)));
  }
  $('.sq', sheet).textContent = op.qty;
  nums.price.set(D.unitPrice({ pid: op.pid, size: op.size, mods: op.mods }) * op.qty, { instant: !o.roll });
}

function renderPanel() {
  const sheet = $('.sheet', sec.menu);
  const op = S.open;
  const panel = $('.panel', sheet);
  sheet.classList.toggle('has-panel', !!op.panel);
  $('.panel-scrim', sheet).hidden = !op.panel;
  panel.hidden = !op.panel;
  if (op.panel) {
    const g = op.panel;
    const opts = [
      ...(g === 'milk' ? [`<button class="opt" data-act="opt" data-mod="regular"><span>${D.UI.regular}</span></button>`] : []),
      ...D.MODS.filter((m) => m.group === g).map((m) => `<button class="opt" data-act="opt" data-mod="${m.id}"><span>${m.name}</span><span class="opt-price">+${D.tenge(m.price)}</span></button>`),
    ];
    panel.innerHTML = `<p class="panel-title">${D.GROUPS[g].name}${D.GROUPS[g].max === 2 ? `<span> · ${D.UI.upToTwo}</span>` : ''}</p>
      <div class="panel-opts">${opts.join('')}</div>
      <button class="btn-outline" data-act="panel-close">${D.UI.done}</button>`;
  }
  updateSheet();
}

// ---- cart -------------------------------------------------------------------------------------------------------
const TRASH = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
function lineHTML(l) {
  const p = D.productById[l.pid];
  const ml = p.sizes[l.size].ml;
  return `<li class="cart-line" data-key="${esc(l.key)}">
    <img src="${D.photo(p)}" alt="" draggable="false">
    <div class="cl-body">
      <p class="t-card">${esc(p.name)} ${ml ? `<span class="cl-ml">${ml} ${D.UI.ml}</span>` : ''}</p>
      ${l.mods.length ? `<p class="cl-mods">${l.mods.map((m) => D.modById[m].name).join(', ')}</p>` : ''}
      <p class="cl-pr">${D.linePct(l) ? `${wasHTML(D.fullUnit(l) * l.qty, true)} ` : ''}<span class="cl-price">${D.tenge(D.unitPrice(l) * l.qty)}</span></p>
    </div>
    <div class="stepper"><button data-act="line" data-d="-1" aria-label="−1">${l.qty === 1 ? TRASH : '−'}</button><span class="cl-qty">${l.qty}</span><button data-act="line" data-d="1" aria-label="+1">+</button></div>
  </li>`;
}
function renderCart() {
  sec.cart.innerHTML = `
    <header class="cart-head">
      <div class="row"><button class="btn-outline btn-back" data-act="to-menu">${BACK}${D.UI.menu}</button><button class="btn-ghost" data-act="clear">${D.UI.clear}</button></div>
      <h1 class="t-title">${D.UI.yourOrder}</h1>
    </header>
    <main class="cart-list"><div class="cart-in"><ul class="cart-lines">${S.cart.map(lineHTML).join('')}</ul></div></main>
    <footer class="cart-foot"><div class="cart-foot-in">
      <div class="cart-save"><span class="cs-grace" style="opacity:0"></span><span class="cs-save" style="opacity:0"></span></div>
      <div class="cart-tot"><span>${D.UI.total}</span><span class="cart-total"></span></div>
      <button class="btn-primary" data-act="next">${D.UI.next}</button>
      <p>${D.UI.payAtBar}</p>
    </div></footer>`;
  nums.cartTotal = odometer($('.cart-total', sec.cart), { value: D.cartTotal(S.cart), suffix: ' ₸' });
  updateSave();
}
/** «Вы экономите 770 ₸» (right) and the grace note (left), in one row whose place is always kept. */
function updateSave(animate = false) {
  const row = $('.cart-save', sec.cart);
  if (!row) return;
  const save = D.cartFull(S.cart) - D.cartTotal(S.cart);
  const s = $('.cs-save', row);
  if (save > 0) s.textContent = fmt(D.UI.save, { s: D.tenge(save) }); // at 0 the last text fades out
  s.setAttribute('aria-hidden', String(!(save > 0)));
  fade(s, save > 0, { instant: !animate });
  const g = $('.cs-grace', row);
  g.textContent = D.UI.grace;
  const grace = !D.promo.evening && S.cart.some((l) => l.keep);
  g.setAttribute('aria-hidden', String(!grace));
  fade(g, grace, { instant: !animate });
}
/** One line's qty and price, and the total. A line at 0 is removed from the DOM here. */
function updateCartLine(key, o = {}) {
  const row = $$('.cart-line', sec.cart).find((r) => r.dataset.key === key);
  const l = S.cart.find((x) => x.key === key);
  if (row && !l) row.remove();
  else if (row) row.outerHTML = lineHTML(l);
  nums.cartTotal.set(D.cartTotal(S.cart), { instant: !o.roll });
  updateSave();
}

// ---- details ----------------------------------------------------------------------------------------------------
// the kiosk's Keyboard.tsx rows; the layout follows the splash's language (no РУС/ҚАЗ/ENG switch here)
const KB_RU = ['1234567890', 'ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'];
const KB = { ru: KB_RU, kk: ['1234567890', 'ӘІҢҒҮҰҚӨҺ', ...KB_RU.slice(1)], en: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'] };
const HERE_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M7 3v3M10 3v3M13 3v3"/></svg>';
const TOGO_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1M9 12a3 3 0 0 0 6 0"/></svg>';
const DICE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.3" fill="currentColor"/><circle cx="15" cy="15" r="1.3" fill="currentColor"/><circle cx="15" cy="9" r="1.3" fill="currentColor"/><circle cx="9" cy="15" r="1.3" fill="currentColor"/></svg>';
const BKSP = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" style="width:24px;height:24px;stroke-width:1.8"><path d="M9 5h11v14H9l-6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>';

function renderDetails() {
  const kb = KB[D.lang];
  sec.details.innerHTML = `
    <div class="details-form">
      <button class="btn-outline btn-back" data-act="to-cart">${BACK}${D.UI.back}</button>
      <h1 class="t-title">${D.UI.whereQ}</h1>
      <div class="choices">
        <button class="choice" data-act="here" data-here="1" aria-pressed="${S.here === true}">${HERE_ICO}<span>${D.UI.here}</span></button>
        <button class="choice" data-act="here" data-here="0" aria-pressed="${S.here === false}">${TOGO_ICO}<span>${D.UI.togo}</span></button>
      </div>
      <p class="divider-star" aria-hidden="true"><span>✦</span></p>
      <h2 class="t-section">${D.UI.nameQ} <span>${D.UI.optional}</span></h2>
      <div class="name-row">
        <div class="typed" aria-pressed="true" aria-label="${D.UI.nameQ}"><span class="typed-text"></span><span class="caret" aria-hidden="true"></span><span class="ph">${D.UI.namePh}</span></div>
        <button class="btn-outline invent" data-act="invent" aria-label="${D.UI.invent}">${DICE}<span>${D.UI.invent}</span></button>
      </div>
      <div class="kb-wrap"><div class="kb" role="group" aria-label="Клавиатура" style="--cols:${Math.max(...kb.map((r) => r.length))}">
        ${kb.map((row) => `<div class="kb-row">${[...row].map((k) => `<button class="kb-key" data-act="key" data-k="${k}">${k}</button>`).join('')}</div>`).join('')}
        <div class="kb-row">
          <button class="kb-key" data-act="key" data-k=",">,</button>
          <button class="kb-key kb-space" data-act="key" data-k=" " aria-label="Пробел"><span class="kb-space-mark"></span></button>
          <button class="kb-key" data-act="key" data-k="-">-</button>
          <button class="kb-key kb-fn" data-act="bksp" aria-label="Стереть">${BKSP}</button>
        </div>
      </div></div>
    </div>
    <footer class="details-foot">${S.here === null ? `<p class="need-where">${D.UI.pickWhere}</p>` : ''}<button class="btn-primary confirm" id="confirm"${S.here === null ? ' disabled' : ''}>${D.UI.confirm} · ${D.tenge(D.cartTotal(S.cart))}</button></footer>`;
  renderName();
}
/** The name as one span per letter (m7 animates the newest one). Returns the last span. */
function renderName() {
  const t = $('.typed-text', sec.details);
  if (!t) return null;
  t.replaceChildren(...[...S.name].map((ch) => Object.assign(document.createElement('span'), { className: 'ch', textContent: ch })));
  $('.ph', sec.details).hidden = !!S.name;
  return t.lastElementChild;
}
/** The kiosk's typeChar: names capitalise every word and after a hyphen; no leading space, «-» or «,»; no double spaces. */
function typeChar(value, ch, max = D.NAME_MAX) {
  if (value.length >= max) return value;
  if (value === '' && /^[ ,-]$/.test(ch)) return value;
  if (ch === ' ') return value.endsWith(' ') ? value : value + ' ';
  const upper = value === '' || /[ -]$/.test(value);
  return value + (upper ? ch.toUpperCase() : ch.toLowerCase());
}
function type(ch) {
  const next = typeChar(S.name, ch);
  if (next === S.name) return;
  S.name = next;
  const span = renderName();
  fire('letterTyped', { field: $('.typed', sec.details), span, ch: span?.textContent });
}
function erase() {
  S.name = S.name.slice(0, -1);
  renderName();
}
// a laptop demo types on the physical keyboard too
addEventListener('keydown', (e) => {
  if (S.screen !== 'details' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Backspace') { e.preventDefault(); erase(); }
  else if (e.key.length === 1 && /[\p{L}\d ,-]/u.test(e.key)) { e.preventDefault(); type(e.key); }
});

// ---- show (the barista card) ------------------------------------------------------------------------------------
function renderShow() { // a snapshot: a discount starting or ending later does not touch it
  const name = S.name.trim();
  const full = D.cartFull(S.cart);
  const save = full - D.cartTotal(S.cart);
  sec.show.innerHTML = `
    <div class="show-top"><button class="btn-outline btn-back" data-act="to-cart">${BACK}${D.UI.back}</button></div>
    <div class="show-main">
      <h1 class="t-title">${D.UI.showBarista}</h1>
      <p class="show-sub">${D.UI.payAtBar}</p>
      <div class="receipt" lang="ru">
        ${name ? `<p class="receipt-name">${esc(name)}</p>` : ''}
        <span class="pill${S.here ? '' : ' pill-togo'}">${S.here ? 'Здесь' : 'С собой'}</span>
        <ul class="receipt-lines">${S.cart.map((l) => {
          const p = D.productById[l.pid];
          const ml = p.sizes[l.size].ml;
          const pct = D.linePct(l);
          const base = p.sizes[l.size].price;
          const disc = pct ? `<p class="rm-disc"><span>${D.tenge(base).slice(0, -2)}</span> → ${D.tenge(D.cut(base, pct))} · скидка ${pct}%</p>` : '';
          return `<li><p><b>${l.qty}× ${esc(D.ticketName(p))}</b>${ml ? ` <span>${ml} мл</span>` : ''}</p>${disc}${l.mods.map((m) => `<p class="rm-mod">+ ${D.ticketMod(D.modById[m])}</p>`).join('')}</li>`;
        }).join('')}</ul>
        ${save ? `<div class="receipt-sum"><p><span>Без скидки</span><span>${D.tenge(full)}</span></p><p><span>Скидка</span><span>−${D.tenge(save)}</span></p></div>` : ''}
        <p class="receipt-total${save ? ' has-sum' : ''}"><span>${D.UI.total}</span><span>${D.tenge(D.cartTotal(S.cart))}</span></p>
        <button class="btn-primary accept" data-act="accept" disabled style="--arm:${ARM_MS}ms">${D.UI.accepted}</button>
      </div>
      <div class="countdown" aria-hidden="true"><span style="--d:${SHOW_MS}ms"></span></div>
    </div>`;
}

// ---- the arrow (the kiosk's signature, unchanged) ---------------------------------------------------------------
let shot = null;
let lifted = -Infinity;
function aim(create = true) {
  if (shot?.live()) return shot;
  if (!create) return null;
  const form = $('.details-form', sec.details);
  shot = arrowShot(form, S.name.trim(), () => { if (S.screen === 'details') go('show'); }, {
    container: kiosk,
    onLand: ({ root, center, size, takeOver }) => fire('shotLanded', { overlay: root, center, size, takeOver }),
  });
  return shot;
}
// a press draws the bow, the lift looses the arrow; sliding off lets the string down and nothing is ordered
kiosk.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('#confirm');
  if (!b || b.disabled || e.button > 0 || reduced()) return;
  try { b.setPointerCapture(e.pointerId); } catch { /* a scripted pointer has nothing to capture */ }
  b.classList.add('is-held');
  aim()?.hold();
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    b.classList.remove('is-held');
    const r = b.getBoundingClientRect();
    const pad = 12;
    const s = aim(false);
    if (s) lifted = performance.now();
    const inside = ev.type === 'pointerup' && ev.clientX > r.left - pad && ev.clientX < r.right + pad && ev.clientY > r.top - pad && ev.clientY < r.bottom + pad;
    s?.let(inside);
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
});
// keyboard, and reduced motion: the whole moment at once (the press already drew the bow, so its own click is spent)
kiosk.addEventListener('click', (e) => {
  const b = e.target.closest('#confirm');
  if (b && !b.disabled && performance.now() - lifted > 600) aim()?.fire();
});

// ---- the quiet window (the kiosk's hush/tooFresh): for 350 ms after a screen change a real touch is ignored, so the
// 2nd tap of a double tap on «Далее» never lands on «Подтвердить заказ» under it. Its click is swallowed too.
let quiet = 0;
let swallow = false;
kiosk.addEventListener('pointerdown', (e) => {
  swallow = e.isTrusted && performance.now() - quiet < 350;
  if (swallow) e.stopPropagation();
}, true);
kiosk.addEventListener('click', (e) => {
  if (swallow && e.isTrusted) { swallow = false; e.stopPropagation(); e.preventDefault(); }
}, true);

// ---- «Очистить заказ?»: the kiosk's Dialog, one at a time; any screen change closes it --------------------------
let asked = null;
function ask(title, yes, onYes) {
  closeAsk();
  asked = onYes;
  kiosk.insertAdjacentHTML('beforeend', `<div class="dlg"><div class="dlg-box" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
    <h2 class="t-section">${esc(title)}</h2>
    <button class="btn-primary" data-act="dlg-yes">${esc(yes)}</button>
    <button class="btn-outline" data-act="dlg-no">${D.UI.no}</button></div></div>`);
}
function closeAsk() { asked = null; $('.dlg', kiosk)?.remove(); }

// ---- taps: one delegated system. Acts in DOWN fire on pointerdown; the rest on a lift inside the control --------
const DOWN = new Set(['tab', 'size', 'upsell', 'opt', 'here', 'group']);
let pending = null;

kiosk.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  if (e.isTrusted) tour.touched(); // the owner's own touch takes over
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.closest('.leaving')) return;
  if (el.dataset.act === 'card') fire('cardPress', cardCtx(el));
  if (DOWN.has(el.dataset.act)) return act(el, e);
  pending = { el, id: e.pointerId };
});
addEventListener('pointerup', (e) => {
  if (!pending || e.pointerId !== pending.id) return;
  const { el } = pending;
  pending = null;
  const r = el.getBoundingClientRect();
  const pad = 12;
  const inside = e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad;
  if (el.dataset.act === 'card') fire('cardRelease', { ...cardCtx(el), opened: inside && !el.disabled });
  if (inside && !el.disabled && el.isConnected) act(el, e);
});
addEventListener('pointercancel', (e) => {
  if (!pending || e.pointerId !== pending.id) return;
  if (pending.el.dataset.act === 'card') fire('cardRelease', { ...cardCtx(pending.el), opened: false });
  pending = null;
});
// keyboard activation (Enter/Space) arrives as a click with detail 0
kiosk.addEventListener('click', (e) => {
  if (e.detail !== 0) return;
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) act(el, e);
});

function cardCtx(el) {
  const card = el.closest('.card');
  return { card, photo: $('.card-img', card), product: D.productById[card.dataset.pid] };
}
/** Where the touch was, in stage px (a keyboard click: the control's centre). */
function at(el, e) {
  if (e && e.clientX) return toStage(e.clientX, e.clientY);
  const r = stageRect(el);
  return { x: r.cx, y: r.cy };
}

function act(el, e) {
  const a = el.dataset.act;
  const sheet = $('.sheet', sec.menu);
  switch (a) {
    case 'lang': {
      if (S.screen !== 'splash' || el.dataset.used) return; // once: the splash is re-rendered on every visit
      el.dataset.used = '1';
      D.setLang(el.dataset.lang);
      kiosk.lang = D.lang;
      const { x, y } = at(el, e);
      return fire('languageChosen', { x, y, lang: el.dataset.lang, button: el, commit: () => go('menu') });
    }
    case 'restart': return ask(D.UI.restartAsk, D.UI.restart, reset);
    case 'dlg-yes': { const f = asked; closeAsk(); return f?.(); }
    case 'dlg-no': return closeAsk();
    case 'tab': {
      const to = el.dataset.cat;
      if (to === S.cat) return;
      const from = S.cat;
      S.cat = to;
      const tabs = $$('.tab', sec.menu);
      return fire('categoryChange', {
        from, to, tabFrom: tabs.find((t) => t.dataset.cat === from), tabTo: el,
        commit: () => renderGrid(),
      });
    }
    case 'card': {
      if (S.open) return;
      const ctx = cardCtx(el);
      S.open = { pid: ctx.product.id, size: +(el.dataset.size ?? 0), mods: [], qty: 1, panel: null };
      S.card = ctx.card;
      return fire('cardOpen', { ...ctx, commit: () => mountSheet() });
    }
    case 'sheet-back': {
      if (!S.open) return;
      S.open = null;
      sheet.classList.add('leaving', 'closing');
      return fire('sheetClose', { card: S.card, photo: S.card && $('.card-img', S.card), sheet, commit: () => dropSheet() });
    }
    case 'size': case 'upsell': {
      const to = +el.dataset.size;
      const from = S.open.size;
      if (to === from) return;
      S.open.size = to;
      return fire('sizeChange', {
        from, to, tile: $(`.size[data-size="${to}"]`, sheet), sheet, photo: $('.sheet-photo', sheet), cup: $('.sheet-cup', sheet),
        commit: (o) => updateSheet(o),
      });
    }
    case 'group': {
      S.open.panel = S.open.panel === el.dataset.group ? null : el.dataset.group;
      return renderPanel();
    }
    case 'panel-close': {
      S.open.panel = null;
      return renderPanel();
    }
    case 'opt': {
      const id = el.dataset.mod;
      const before = S.open.mods;
      S.open.mods = id === 'regular' ? before.filter((m) => D.modById[m].group !== 'milk') : D.toggleMod(before, id);
      const on = id === 'regular' ? true : S.open.mods.includes(id);
      const { x, y } = at(el, e);
      return fire('extraToggle', {
        opt: el, mod: D.modById[id] ?? { id: 'regular', group: 'milk', name: D.UI.regular, price: 0, color: '#F1E4CF' }, on, x, y,
        sheet, photo: $('.sheet-photo', sheet), cup: $('.sheet-cup', sheet),
        commit: (o) => updateSheet(o),
      });
    }
    case 'sq': {
      S.open.qty = Math.min(D.MAX_QTY, Math.max(1, S.open.qty + +el.dataset.d));
      return updateSheet();
    }
    case 'add': {
      const op = S.open;
      S.cart = D.addLine(S.cart, op.pid, op.size, op.mods, op.qty);
      S.open = null;
      sheet.classList.add('leaving');
      return fire('addToCart', {
        fromEl: $('.sheet-cup', sheet), photo: $('.sheet-photo', sheet), button: el, sheet, product: D.productById[op.pid],
        commit: (o) => { dropSheet(); updateBar(o); },
      });
    }
    case 'cart-bar': {
      if (S.screen !== 'menu') return;
      return fire('cartOpen', { bar: el, commit: () => go('cart') });
    }
    case 'to-menu': return go('menu');
    case 'clear': return ask(D.UI.clearAsk, D.UI.yesClear, () => { S.cart = []; go('menu'); });
    case 'line': {
      const row = el.closest('.cart-line');
      const key = row.dataset.key;
      const l = S.cart.find((x) => x.key === key);
      if (!l) return; // a leaving row's 2nd tap
      const from = l.qty;
      const to = Math.min(D.MAX_QTY, from + +el.dataset.d);
      if (to === from) return;
      if (to === 0) return removeLine(key, row);
      S.cart = S.cart.map((x) => (x === l ? { ...x, qty: to } : x));
      return fire('qtyChange', { row, key, from, to, commit: (o) => updateCartLine(key, o) });
    }
    case 'next': return go('details');
    case 'to-cart': return go('cart');
    case 'here': {
      S.here = el.dataset.here === '1';
      $$('.choice', sec.details).forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.here === '1') === S.here)));
      $('#confirm').disabled = false;
      $('.need-where', sec.details)?.remove();
      return;
    }
    case 'invent': {
      let n = D.inventName();
      for (let i = 0; i < 5 && n === S.name; i++) n = D.inventName();
      S.name = n;
      return renderName();
    }
    case 'key': return type(el.dataset.k);
    case 'bksp': return erase();
    case 'accept': {
      if (!S.armed || S.screen !== 'show') return;
      S.armed = false; // records once
      const { x, y } = at(el, e);
      return fire('accepted', { button: el, x, y, commit: () => reset() });
    }
  }
}

/** Removes a cart line through the lineRemove hook (the last «−», or m7's swipe). An empty cart goes back to the menu. */
function removeLine(key, row = $$('.cart-line', sec.cart).find((r) => r.dataset.key === key)) {
  S.cart = S.cart.filter((x) => x.key !== key);
  return fire('lineRemove', {
    row, key,
    commit: (o) => { if (S.cart.length) updateCartLine(key, o); else go('menu'); },
  });
}

// ---- the API moments and tours use (instant: no hooks) ----------------------------------------------------------
const app = {
  root: kiosk, fx: fxLayer, sec, state: S, data: D, nums, hooks, $, $$,
  reduced, STAGE,
  sheetFx: () => sheetFx,
  reset, go, updatePills, updateBar,
  /** Straight to the menu (no hook), category `cat`. */
  menu(cat = S.cat) { S.cat = cat; S.open = null; go('menu'); },
  setCat(cat) { S.cat = cat; if (S.screen === 'menu') renderGrid(); },
  /** Opens a drink sheet at once (tours). */
  openDrink(pid, size = 0) {
    if (S.screen !== 'menu') app.menu(D.productById[pid].cat);
    else if (S.cat !== D.productById[pid].cat) app.setCat(D.productById[pid].cat);
    S.open = { pid, size, mods: [], qty: 1, panel: null };
    S.card = $(`.card[data-pid="${pid}"]`, sec.menu);
    mountSheet();
  },
  closeDrink() { S.open = null; dropSheet(); },
  setSize(i, o) { if (S.open) { S.open.size = i; updateSheet(o); } },
  toggleMod(id, o) { if (S.open) { S.open.mods = D.toggleMod(S.open.mods, id); updateSheet(o); } },
  openPanel(group) { if (S.open) { S.open.panel = group; renderPanel(); } },
  /** Adds a line straight to the cart (tours fill a cart this way). */
  addLine(pid, size = 0, mods = [], qty = 1) { S.cart = D.addLine(S.cart, pid, size, mods, qty); updateBar(); },
  setQty(key, qty, o) { S.cart = S.cart.map((x) => (x.key === key ? { ...x, qty } : x)); updateCartLine(key, o); },
  /** Removes a line through the lineRemove hook (m7's swipe calls this after its own motion; pass o.silent to skip the hook). */
  removeLine(key, o = {}) {
    if (!o.silent) return removeLine(key);
    S.cart = S.cart.filter((x) => x.key !== key);
    if (S.cart.length) updateCartLine(key, o); else go('menu');
  },
  setHere(v) { S.here = v; if (S.screen === 'details') renderDetails(); },
  setName(v) { S.name = v; renderName(); },
  /** The splash's language, as if its button was pressed at e (m1: a tap on the arch orders in Russian). */
  chooseLang(lang, e) { const b = $(`[data-act="lang"][data-lang="${lang}"]`, sec.splash); if (b) act(b, e); },
  photoUrl: D.photo,
};
window.app = app; // for the console and the browser checks

// ---- the stage: 820 x 1180 scaled to fit the room ---------------------------------------------------------------
const room = $('#room');
function fit() {
  const r = room.getBoundingClientRect();
  const k = Math.min((r.width - 20) / STAGE.w, (r.height - 20) / STAGE.h);
  document.documentElement.style.setProperty('--k', String(Math.max(0.2, k)));
}
new ResizeObserver(fit).observe(room);
fit();

// ---- toolbar: reduced motion, restart, the tour -----------------------------------------------------------------
const rmBtn = $('#rm');
const syncRm = () => rmBtn.setAttribute('aria-pressed', String(reduced()));
rmBtn.addEventListener('click', () => { setReduced(!reduced()); syncRm(); });
addEventListener('reducedchange', syncRm);
syncRm();
$('#restart').addEventListener('click', () => { tour.stop(); reset(); });

// ---- «Скидка 20:00»: the evening discount, switched live (the toolbar, or the clock at 20:00 / 22:00) -------------
const discBtn = $('#disc');
function setEvening(on) {
  if (on === D.promo.evening) return;
  const was = new Map(S.cart.map((l) => [l.key, D.unitPrice(l)]));
  // grace: a line already in the cart keeps its discounted price after 22:00 (owner question 5; the prototype: to 22:10)
  if (!on) S.cart = S.cart.map((l) => (D.discountOf(l.pid)?.evening ? { ...l, keep: D.discountOf(l.pid).pct } : l));
  D.promo.evening = on;
  discBtn.setAttribute('aria-pressed', String(on));
  const menuOn = S.screen === 'menu';
  const calm = reduced();
  // the menu: cards in view drop their price one after another; under the sheet or off-screen, at once
  const grid = $('.grid', sec.menu);
  if (grid) menuFollow(grid, menuOn && !S.open);
  updateBar({ roll: menuOn && !calm, holdPills: true });
  // the open sheet: its tiles, the % line, the «Добавить» total
  const sheet = $('.sheet:not(.leaving)', sec.menu);
  if (sheet && S.open) {
    const pid = S.open.pid;
    $$('.size', sheet).forEach((t) => follow(t, pid, +t.dataset.size, menuOn));
    fade($('.pct', sheet), !!D.discountOf(pid), { delay: on ? 500 : 0, instant: !menuOn });
    updateSheet({ roll: menuOn && !calm }); // the upsell's step and the «Добавить» total
  }
  if (S.screen === 'cart') cartFollow(was);
  const c = $('#confirm', sec.details);
  if (c) c.textContent = `${D.UI.confirm} · ${D.tenge(D.cartTotal(S.cart))}`;
  // the barista card is a snapshot: not re-rendered
}
/** The cart on screen: a line whose price dropped plays the strike, its price rolls; the saving and the total follow. */
function cartFollow(was) {
  const calm = reduced();
  for (const l of S.cart) {
    const row = $$('.cart-line', sec.cart).find((r) => r.dataset.key === l.key);
    const from = was.get(l.key) * l.qty, to = D.unitPrice(l) * l.qty;
    if (!row || from === to) continue;
    const pr = $('.cl-pr', row);
    const price = $('.cl-price', row);
    if (!D.linePct(l) || $('.was', pr)) { row.outerHTML = lineHTML(l); continue; } // not a drop (none with the grace rule)
    const x0 = price.getBoundingClientRect().left;
    pr.insertAdjacentHTML('afterbegin', `${wasHTML(D.fullUnit(l) * l.qty, false)} `);
    fade($('.was', pr), true, { to: 0.45, ms: 240, delay: 120 });
    odometer(price, { value: from, suffix: ' ₸' }).set(to, { instant: calm });
    const bar = $('.old i', pr);
    if (calm) { bar.style.transform = 'scaleX(1)'; continue; }
    tween(bar, { transform: 'scaleX(1)' }, { duration: 240, delay: 200 });
    const dx = (x0 - price.getBoundingClientRect().left) / stageScale(); // the struck price pushed it right: it slides
    price.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 420, easing: ease.out });
  }
  nums.cartTotal.set(D.cartTotal(S.cart), { instant: calm });
  updateSave(true);
}
discBtn.addEventListener('click', () => setEvening(!D.promo.evening));
// the clock: the switch follows 20:00 and 22:00 as they pass (only the edges: the toolbar wins in between)
const evening = () => { const h = new Date().getHours(); return h >= 20 && h < 22; };
let clockWas = evening();
setInterval(() => { const e = evening(); if (e !== clockWas) { clockWas = e; setEvening(e); } }, 15_000);

for (const m of MOMENTS) m.init?.(app);
const tour = createTour({ app, moments: MOMENTS });

go('splash');
if (new URLSearchParams(location.search).has('check')) import('./core/check.js').then((m) => (window.checkResult = m.check()));

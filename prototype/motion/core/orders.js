// orders · «Последние заказы»: every order that reaches the order card is kept on this device (today only, newest 30)
// with its status, and a hidden staff screen lists them. Russian only (staff). No imports: drop it next to app.js.
//
// STORAGE (localStorage 'archers.orders.v1', a JSON array, newest first)
//   entry   { id, at (ms), name, here, total, status, lines: [{ qty, name, ml, mods: [text] }], cart: [{ pid, size, mods, qty }] }
//           lines = the barista card's text as it was shown (menu edits later do not change history);
//           cart  = the raw lines, so «Принять» can send the order down the same path as «Бариста: принято».
//   status  'shown' на экране → 'accepted' принят | 'missed' не принят | 'changed' изменён;  missed / changed → accepted
//           (staff «Принять»). 'accepted' is final; any other move is refused (mark() returns false).
//   safe    corrupted JSON / a foreign value / malformed entries read as nothing; storage blocked or full keeps the list
//           in memory for this session; a full storage first retries with the newest 10. Never touches other keys.
//
// SHELL WIRING (motion/app.js; S.orderId is new state, cleared in go() once the Show is left, reset() included):
//   order card shown       go('show'):          S.orderId = record(snapshot(S, D))        (an older 'shown' becomes 'missed')
//   «Бариста: принято»     act 'accept':        mark(S.orderId, 'accepted')               before fire('accepted')
//   «Изменить заказ»       go() leaving 'show' for 'cart':   mark(S.orderId, 'changed')   (the next Show records a new entry)
//   «Новый заказ», the idle dialog's reset, the Show's 120 s timeout (it opens the idle dialog, then reset()):
//                          go() leaving 'show' for anything else: mark(S.orderId, 'missed')
//                          → one line in go(): if (prev === 'show') mark(S.orderId, name === 'cart' ? 'changed' : 'missed')
//                            (after «Принято» it is refused: accepted is final, so the order stays «принят»)
//   page load              settle()             (a reload mid-Show leaves no order «на экране»)
//   the logo               holdToOpen(sec.menu's .brand, open) in renderMenu, holdToOpen(.splash-logo, open) in renderSplash
//                          (both are re-rendered: the listeners go with the old nodes, nothing to dispose)
//   open                   staff = openOrders(kiosk, { onClose: () => (staff = null), onAccept: (o) => <record o.cart, o.name, o.here> })
//                          the idle check treats an open staff screen as a non-splash screen:
//                            due = staff ? Date.now() - lastTouch > T.idle : <as now>;  reset() calls staff?.close()
//                          z-index 55: the idle dialog (.dlg, 60) opens above it.
// REAL KIOSK (archers-kiosk): its outbox (ak.outbox.v1, src/outbox.ts) only holds orders until the server answers, so it
//   cannot be this history. Port this storage as its own key next to sync.ts; record() where Kiosk.tsx shows the Show,
//   mark() where it calls accept() / resets; onAccept → sync.ts accept({ lines: o.cart, name: o.name, here: o.here, note: '' }).

export const KEY = 'archers.orders.v1';
export const MAX = 30;
export const HOLD_MS = 1500;
export const STATUS = { shown: 'на экране', accepted: 'принят', missed: 'не принят', changed: 'изменён' };
const NEXT = { shown: ['accepted', 'missed', 'changed'], missed: ['accepted'], changed: ['accepted'], accepted: [] };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const tenge = (n) => n.toLocaleString('ru-RU').replace(/\s/g, ' ') + ' ₸';
const hhmm = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const day = (t) => new Date(t).toDateString();
const reducedNow = () => document.documentElement.classList.contains('rm');

// ---- storage ----------------------------------------------------------------------------------------------------
const str = (v) => typeof v === 'string';
const isLine = (l) => !!l && Number.isInteger(l.qty) && l.qty > 0 && str(l.name) && (l.ml == null || Number.isFinite(l.ml))
  && Array.isArray(l.mods) && l.mods.every(str);
// cart goes to the order path on «Принять» (the real kiosk: sync.ts accept()): localStorage is a trust boundary
const isCartLine = (c) => !!c && str(c.pid) && Number.isInteger(c.size) && c.size >= 0 && Number.isInteger(c.qty) && c.qty > 0
  && Array.isArray(c.mods) && c.mods.every(str);
const valid = (o) => !!o && typeof o === 'object' && str(o.id) && Number.isFinite(o.at) && str(o.name) && typeof o.here === 'boolean'
  && Number.isFinite(o.total) && Object.hasOwn(NEXT, o.status) && Array.isArray(o.lines) && o.lines.every(isLine)
  && Array.isArray(o.cart) && o.cart.every(isCartLine);

let mem = [];
let broken = false; // the last write failed: this session's truth is `mem`

/** Today's entries, newest first, at most MAX. Never throws. */
export function list() {
  let raw = null;
  try { if (!broken) raw = localStorage.getItem(KEY) ?? '[]'; } catch { /* storage blocked (private mode, policy): memory */ }
  if (raw !== null) {
    let v = [];
    try { v = JSON.parse(raw); } catch { /* corrupted: read as empty, the next write replaces it */ }
    mem = Array.isArray(v) ? v.filter(valid) : [];
  }
  const today = day(Date.now());
  mem = mem.filter((o) => day(o.at) === today).sort((a, b) => b.at - a.at).slice(0, MAX);
  return mem;
}

function write(next) {
  mem = next;
  for (const l of [next, next.slice(0, 10)]) {
    try { localStorage.setItem(KEY, JSON.stringify(l)); broken = l !== next; return; } catch { /* full or blocked: try smaller */ }
  }
  broken = true;
}

/** The order card's content from the shell's state ({ name, here, cart }) and data.js (D). Status 'shown'. */
export function snapshot({ name = '', here = false, cart }, D) {
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    at: Date.now(),
    name: name.trim(),
    here: !!here,
    total: D.cartTotal(cart),
    status: 'shown',
    lines: cart.map((l) => {
      const p = D.productById[l.pid];
      return { qty: l.qty, name: D.ticketName(p), ml: p.sizes[l.size].ml ?? null, mods: l.mods.map((m) => D.ticketMod(D.modById[m])) };
    }),
    cart: cart.map(({ pid, size, mods, qty }) => ({ pid, size, mods: [...mods], qty })),
  };
}

/** Saves a new entry (the order card is on screen). Any older 'shown' becomes 'missed'. Returns its id, or null if malformed. */
export function record(entry) {
  if (!valid(entry)) return null;
  const rest = list().filter((o) => o.id !== entry.id).map((o) => (o.status === 'shown' ? { ...o, status: 'missed' } : o));
  write([{ ...entry }, ...rest].slice(0, MAX));
  return entry.id;
}

/** Moves entry `id` to `status` if the move is allowed (see NEXT). Returns true if it moved. */
export function mark(id, status) {
  const all = list();
  const o = all.find((x) => x.id === id);
  if (!o || !NEXT[o.status].includes(status)) return false;
  write(all.map((x) => (x === o ? { ...x, status } : x)));
  return true;
}

/** At startup no order is on screen: every 'shown' becomes 'missed'. */
export function settle() {
  const all = list();
  if (all.some((o) => o.status === 'shown')) write(all.map((o) => (o.status === 'shown' ? { ...o, status: 'missed' } : o)));
}

// ---- the barista card (the shell's renderShow markup, from an entry) ------------------------------------------
export function receiptHTML(o) {
  return `${o.name ? `<p class="receipt-name">${esc(o.name)}</p>` : ''}
    <span class="pill${o.here ? '' : ' pill-togo'}">${o.here ? 'Здесь' : 'С собой'}</span>
    <ul class="receipt-lines">${o.lines.map((l) => `<li><p><b>${l.qty}× ${esc(l.name)}</b>${l.ml ? ` <span>${l.ml} мл</span>` : ''}</p>${l.mods.map((m) => `<p class="rm-mod">+ ${esc(m)}</p>`).join('')}</li>`).join('')}</ul>
    <p class="receipt-total"><span>Итого</span><span>${tenge(o.total)}</span></p>`;
}

// ---- the staff screen -------------------------------------------------------------------------------------------
const NOTE = {
  shown: 'Сейчас на экране у гостя.',
  accepted: 'Бариста принял этот заказ.',
  missed: 'Бариста не принял этот заказ. Проверьте, готовится ли он.',
  changed: 'Гость вернулся и изменил этот заказ. Изменённый заказ — отдельной строкой.',
};
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';
const chip = (s) => `<span class="ord-chip is-${s}">${STATUS[s]}</span>`;
const what = (o) => o.lines.slice(0, 2).map((l) => l.name).join(', ') + (o.lines.length > 2 ? ` +${o.lines.length - 2}` : '');

/**
 * Renders «Последние заказы» into `container` (a positioned box, e.g. #kiosk) and returns { el, close }.
 * onAccept(entry) runs once when «Принять» moves an entry to 'accepted'; onClose() after «Закрыть» or close().
 */
export function openOrders(container, { onAccept, onClose } = {}) {
  const el = document.createElement('div');
  el.className = 'ord';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Последние заказы');
  el.innerHTML = `
    <header class="ord-head"><div><h1 class="t-title">Последние заказы</h1><p class="ord-sub"></p></div>
      <button class="btn-outline" data-o="close">Закрыть</button></header>
    <ul class="ord-list"></ul>
    <section class="ord-detail" aria-hidden="true"></section>`;
  const $ = (s) => el.querySelector(s);
  let open = null; // the id shown in the detail
  let closed = false;

  function renderList() {
    const all = list();
    const missed = all.filter((o) => o.status === 'missed').length;
    $('.ord-sub').textContent = `Сегодня на этом киоске · ${all.length}${all.length === MAX ? ' последних' : ''}${missed ? ` · не принято: ${missed}` : ''}`;
    $('.ord-list').innerHTML = all.length
      ? all.map((o) => `<li><button class="ord-row" data-o="row" data-id="${esc(o.id)}">
          <span class="ord-time">${hhmm(o.at)}</span>
          <span class="ord-who"><b>${o.name ? esc(o.name) : 'Без имени'}</b><span>${esc(what(o))}</span></span>
          <span class="ord-sum">${tenge(o.total)}</span>${chip(o.status)}</button></li>`).join('')
      : '<li class="ord-empty">Сегодня заказов ещё не было.</li>';
  }
  function renderDetail() {
    const o = list().find((x) => x.id === open);
    if (!o) return showDetail(null);
    $('.ord-detail').innerHTML = `
      <div class="ord-top"><button class="btn-outline btn-back" data-o="back">${BACK}Все заказы</button>
        <span class="ord-when">${hhmm(o.at)} ${chip(o.status)}</span>
        <button class="btn-outline" data-o="close">Закрыть</button></div>
      <div class="ord-card"><div class="receipt" lang="ru">${receiptHTML(o)}
        <p class="barista-only">${NOTE[o.status]}</p>
        ${o.status === 'accepted' ? '' : '<button class="btn-primary accept" data-o="accept">Принять</button>'}
      </div></div>`;
  }
  function showDetail(id) {
    open = id;
    if (id) renderDetail();
    $('.ord-detail').classList.toggle('is-in', !!id);
    $('.ord-detail').setAttribute('aria-hidden', String(!id));
    if (!id) renderList();
  }
  function close() {
    if (closed) return;
    closed = true;
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), reducedNow() ? 0 : 220); // the fade-out (orders.css .ord transition)
    onClose?.();
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-o]');
    if (!b || closed) return;
    const a = b.dataset.o;
    if (a === 'close') close();
    else if (a === 'row') showDetail(b.dataset.id);
    else if (a === 'back') showDetail(null);
    else if (a === 'accept' && mark(open, 'accepted')) {
      renderDetail();
      onAccept?.(list().find((x) => x.id === open));
    }
  });

  renderList();
  container.append(el);
  requestAnimationFrame(() => el.classList.add('is-in')); // one frame so the entry transition has a start
  return { el, close };
}

// ---- hold to open: the brand logo, 1.5 s, a ring fills under the finger ----------------------------------------
/**
 * Press and hold `el` for `ms` → onOpen(). A ring fills under the finger (CSS only, no rAF). Releasing early, moving
 * more than 10 px, pointercancel or a lost capture cancel it, and the tap goes on as before (el's old tap behaviour
 * is untouched). After a completed hold the lift and its click are swallowed. A second finger is ignored.
 * Returns dispose().
 */
export function holdToOpen(el, onOpen, { ms = HOLD_MS } = {}) {
  el.classList.add('hold-target');
  let id = null;
  let done = false;
  let x0 = 0, y0 = 0, timer = 0, ring = null, eatUntil = 0;

  const drop = (how) => {
    if (!ring) return;
    const r = ring;
    ring = null;
    r.classList.add(how);
    setTimeout(() => r.remove(), 220);
  };
  const end = () => { clearTimeout(timer); id = null; done = false; drop('is-off'); };

  const down = (e) => {
    if (id !== null || e.button > 0) return; // a second finger, a right click
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; done = false;
    try { el.setPointerCapture(id); } catch { /* a scripted pointer has nothing to capture */ }
    ring = document.createElement('div');
    ring.className = 'hold-ring';
    ring.setAttribute('aria-hidden', 'true');
    ring.style.cssText = `--ms:${ms}ms;transform:translate3d(${x0}px,${y0}px,0)`;
    ring.innerHTML = '<i class="hold-a"><b></b></i><i class="hold-b"><b></b></i>';
    document.body.append(ring);
    timer = setTimeout(() => {
      done = true;
      drop('is-done');
      onOpen();
    }, ms);
  };
  const move = (e) => {
    if (e.pointerId !== id || done) return;
    if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) end();
  };
  const up = (e) => {
    if (e.pointerId !== id) return;
    if (done) { e.stopImmediatePropagation(); eatUntil = performance.now() + 600; } // the lift after opening is no tap
    end();
  };
  const click = (e) => {
    if (performance.now() < eatUntil) { eatUntil = 0; e.stopImmediatePropagation(); e.preventDefault(); }
  };
  const menu = (e) => e.preventDefault(); // no long-press callout / context menu on the logo

  const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up], ['click', click], ['contextmenu', menu]];
  // capture: at the target, these run before the logo's own tap listeners, so stopImmediatePropagation holds them back
  for (const [t, f] of on) el.addEventListener(t, f, true);
  return () => { for (const [t, f] of on) el.removeEventListener(t, f, true); end(); el.classList.remove('hold-target'); };
}

// ---- self-check: console.assert only; restores whatever was stored ----------------------------------------------
export function selfCheck() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { return 'orders check: storage blocked, skipped'; }
  const e = (over = {}) => ({ id: Math.random().toString(36).slice(2), at: Date.now(), name: 'Тест', here: true, total: 1290, status: 'shown',
    lines: [{ qty: 1, name: 'Латте', ml: 350, mods: [] }], cart: [{ pid: 'latte', size: 0, mods: [], qty: 1 }], ...over });
  let fails = 0;
  const ok = (c, m) => { console.assert(c, m); if (!c) fails++; };
  try {
    for (const raw of ['{nope', '{"a":1}', '"x"', 'null', '[1,{"id":3},null]']) { localStorage.setItem(KEY, raw); ok(list().length === 0, `corrupted ${raw}`); }
    localStorage.setItem(KEY, JSON.stringify([e({ id: 'good' }), { id: 'bad' }, e({ id: 'proto', status: 'toString' })]));
    ok(list().length === 1 && list()[0].id === 'good', 'malformed entries dropped');

    localStorage.setItem(KEY, JSON.stringify([e({ id: 'old', at: Date.now() - 864e5 * 1.5 })]));
    ok(list().length === 0, 'yesterday pruned');
    record(e({ id: 'a' }));
    ok(!localStorage.getItem(KEY).includes('"old"'), 'yesterday gone from storage');

    record(e({ id: 'b' }));
    ok(list().find((o) => o.id === 'a').status === 'missed', 'older shown → missed');
    ok(mark('b', 'accepted') && !mark('b', 'missed') && list()[0].status === 'accepted', 'accepted is final');
    ok(mark('a', 'accepted'), 'missed → accepted');
    record(e({ id: 'c' }));
    ok(mark('c', 'changed') && !mark('c', 'shown') && mark('c', 'accepted'), 'shown → changed → accepted');
    ok(!mark('nope', 'accepted') && !mark('c', 'bogus'), 'unknown id / status refused');
    ok(record({ id: 'x' }) === null, 'malformed record refused');

    for (let i = 0; i < 35; i++) record(e({ id: 'n' + i, at: Date.now() + i }));
    ok(list().length === MAX && list()[0].id === 'n34' && list().at(-1).id === 'n5', 'cap 30, newest first');
    record(e({ id: 'z' }));
    localStorage.setItem(KEY, JSON.stringify(list().map((o) => (o.id === 'z' ? o : { ...o, status: 'accepted' }))));
    settle();
    ok(list().find((o) => o.id === 'z').status === 'missed', 'settle: shown → missed');
  } finally {
    try { saved == null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, saved); } catch { /* restored in memory only */ }
    broken = false;
  }
  return fails ? `orders check: ${fails} failed` : 'orders check: ok';
}

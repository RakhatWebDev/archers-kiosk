// Admin prototype: prices, «Сегодня нет», % discounts on a daily window. Everything lives in this browser's localStorage
// (keys «ak.adminproto.*»); the math and the clock rules are in discount.js, this file is the screen.

import * as D from './discount.js';
import { CATS, PRODUCTS, productById, photo, sizeLabel } from './data.js';

const KEY = 'ak.adminproto.state';
const UI_KEY = 'ak.adminproto.ui';
const CLOCK_KEY = 'ak.adminproto.clock';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const T = D.tenge;
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');   // a price field reads «1 290»; parsePrice takes the spaces back out
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

function drinksWord(n) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? 'напиток' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'напитка' : 'напитков';
}
const nDrinks = (n) => `${n} ${drinksWord(n)}`;
const nGen = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитка' : 'напитков'}`;   // для 1 напитка / для 4 напитков
const nDat = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'напитку' : 'напиткам'}`;   // к 1 напитку / к 4 напиткам
function pricesWord(n) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? 'цена' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'цены' : 'цен';
}

// ---------------------------------------------------------------- clock (Almaty, with a demo override)

// a broken or absurd stored offset (more than a year) falls back to real time instead of an Invalid Date
const readClock = () => { const n = Number(localStorage.getItem(CLOCK_KEY)); return Number.isFinite(n) && Math.abs(n) < 366 * 864e5 ? n : 0; };
let clockOffset = readClock();
const now = () => new Date(Date.now() + clockOffset);
function setClockOffset(ms) {
  clockOffset = ms;
  if (ms) localStorage.setItem(CLOCK_KEY, String(ms)); else localStorage.removeItem(CLOCK_KEY);
}

// ---------------------------------------------------------------- state

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
function seed() {
  const daily = { on: true, pct: 20, mode: 'schedule', days: ALL_DAYS, from: '20:00', to: '22:00' };
  return {
    v: 1,
    prices: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.sizes.map((s) => s.price)])),
    off: { 'red-arrow': D.bizDay(now()) },
    disc: {
      latte: clone(daily),
      cappuccino: clone(daily),
      raf: { on: true, pct: 15, mode: 'schedule', days: [4, 5], from: '22:00', to: '02:00' },
      'iced-latte': { on: false, pct: 10, mode: 'always', days: ALL_DAYS, from: '20:00', to: '22:00' },
    },
    paused: false,
    till: null,          // how the till gets the discount: null (not decided) | 'auto' | 'manual'
    history: [],
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1 && s.prices && s.disc && s.off && Array.isArray(s.history)) {
      // stored data is not trusted more than typing: a bad price goes back to the menu's, a bad rule shows «Ошибка в настройке»
      const okPrice = (n) => Number.isInteger(n) && n >= 0 && n <= D.PRICE_MAX;
      for (const p of PRODUCTS) if (!Array.isArray(s.prices[p.id]) || s.prices[p.id].length !== p.sizes.length || !s.prices[p.id].every(okPrice)) s.prices[p.id] = p.sizes.map((x) => x.price);
      for (const [k, r] of Object.entries(s.disc)) if (!productById[k] || !r || typeof r !== 'object') delete s.disc[k];
      for (const [k, v] of Object.entries(s.off)) if (!productById[k] || typeof v !== 'string') delete s.off[k];
      s.history = s.history.filter((e) => e && typeof e.id === 'string' && Array.isArray(e.changes));
      s.paused = !!s.paused;
      if (s.till !== 'auto' && s.till !== 'manual') s.till = null;
      return s;
    }
  } catch { /* a broken entry: start over */ }
  return seed();
}
let state = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

const ui = Object.assign({ tab: 'drinks', filter: 'all', q: '' }, (() => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch { return {}; } })());
const saveUi = () => localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, filter: ui.filter, q: ui.q }));
const sel = new Set();

const isOff = (pid) => state.off[pid] === D.bizDay(now());
const ruleOf = (pid) => state.disc[pid];
const hasOnRule = (pid) => !!ruleOf(pid)?.on;

// ---------------------------------------------------------------- changes, history, undo

function setField(c, v) {
  if (c.f === 'price') state.prices[c.pid][c.i] = v;
  else if (c.f === 'off') { if (v) state.off[c.pid] = v; else delete state.off[c.pid]; }
  else if (c.f === 'disc') { if (v) state.disc[c.pid] = clone(v); else delete state.disc[c.pid]; }
}
function getField(c) {
  if (c.f === 'price') return state.prices[c.pid][c.i];
  if (c.f === 'off') return state.off[c.pid] ?? null;
  return state.disc[c.pid] ?? null;
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function fieldText(c, v) {
  const p = productById[c.pid];
  if (c.f === 'price') return `${p.name}, ${sizeLabel(p.sizes[c.i])}: ${T(v)}`;
  if (c.f === 'off') return `${p.name}: ${v ? 'сегодня нет' : 'в наличии'}`;
  return `${p.name}: ${v ? `${D.describeRule(v)}${v.on ? '' : ' (выключена)'}` : 'без скидки'}`;
}
function commit(text, changes, { toast = true } = {}) {
  changes.forEach((c) => setField(c, c.after));
  const entry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, t: now().getTime(), text, changes };
  state.history.unshift(entry);
  state.history.length = Math.min(state.history.length, 40);
  save();
  afterChange(changes);
  if (toast) showToast(text, entry.id);
  return entry;
}
async function undo(id) {
  const e = state.history.find((x) => x.id === id);
  if (!e || e.undone) return;
  // an old entry must not silently overwrite what was changed after it
  const later = e.changes.filter((c) => !same(getField(c), c.after));
  if (later.length) {
    const list = (vals) => later.slice(0, 3).map((c) => fieldText(c, vals(c))).join('; ') + (later.length > 3 ? ` и ещё ${later.length - 3}` : '');
    const ok = await ask({ title: 'После этого меняли ещё раз', text: `Сейчас: ${list(getField)}. Вернуть как было до этой записи: ${list((c) => c.before)}?`, yes: 'Вернуть' });
    if (!ok || e.undone) return;
  }
  e.undone = true;
  const back = e.changes.map((c) => ({ ...c, before: getField(c), after: c.before }));
  // when later edits were overwritten, say what the value is now, not the old entry's «a → b»
  const text = later.length ? `Вернули как было: ${e.changes.slice(0, 3).map((c) => fieldText(c, c.before)).join('; ')}${e.changes.length > 3 ? ` и ещё ${e.changes.length - 3}` : ''}` : `Отменено: ${e.text}`;
  commit(text, back, { toast: false });
  showToast(text);
}
function afterChange(changes) {
  const pids = [...new Set(changes.map((c) => c.pid))];
  // a price: patch the field in place, so a tap on another control of the same row (which blurred the field) still lands
  if (changes.every((c) => c.f === 'price')) changes.forEach((c) => patchPrice(c.pid, c.i));
  else if (pids.length > 4) renderList(); else pids.forEach((pid) => updateRow(pid, true));
  renderFilters(); renderBanner(); renderBulk();
  if (ui.panel === 'log') renderLog();
  if (!$('#guest').hidden) renderGuest();
}

// ---------------------------------------------------------------- header: tabs, clock, pause

function renderTabs() {
  $$('.tabs button').forEach((b) => (b.dataset.tab === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('#tab-drinks').hidden = ui.tab !== 'drinks';
  const other = $('#tab-other');
  other.hidden = ui.tab === 'drinks';
  if (ui.tab !== 'drinks') {
    const name = ui.tab === 'report' ? 'Отчёт' : 'Добавки';
    other.innerHTML = `<div class="other"><h2>${name}</h2><p class="muted">В этом прототипе не показан: раздел остаётся как в текущей админке. Здесь проверяем напитки, наличие и скидки.</p>
      ${ui.tab === 'report' ? '<p class="muted" style="margin-top:8px">Когда появятся скидки, в отчёт стоит добавить строку «Скидки за день: −X ₸» и счётчик расхождений цены.</p>' : ''}
      <button class="btn btn-outline" style="margin-top:14px" data-act="tab" data-tab="drinks">К напиткам</button></div>`;
  }
}

function renderClock() {
  const a = D.almaty(now());
  const demo = !!clockOffset;
  const b = $('#clock');
  b.classList.toggle('is-demo', demo);
  b.innerHTML = `${demo ? '<span>Демо-время:</span>' : '<span>Алматы</span>'} <b>${D.DAYS[a.dow].toLowerCase()} ${a.hm}</b>`;
  b.setAttribute('aria-label', `${demo ? 'Демо-время' : 'Время Алматы'}: ${D.DAYS[a.dow]} ${a.hm}. Открыть настройку времени`);
}
function renderClockPop() {
  const a = D.almaty(now());
  $('#clockPop').innerHTML = `
    <h2>Время Алматы (UTC+5)</h2>
    <p>Админка и киоск считают скидки и «Сегодня нет» по Алматы, даже если часы этого компьютера в другом поясе.</p>
    <h2>Проверить другое время</h2>
    <p>Только в прототипе: посмотреть, как будут выглядеть статусы и цены.</p>
    <div class="days" role="group" aria-label="День">${D.DAYS.map((d, i) => `<button class="chip" data-act="clock-day" data-day="${i}" aria-pressed="${i === a.dow}">${d}</button>`).join('')}</div>
    <div class="row-time"><label class="visually-hidden" for="clockTime">Время</label><input id="clockTime" type="time" value="${a.hm}" class="time-in" style="min-height:44px;padding:0 10px;border-radius:10px;border:1.5px solid var(--line-ctl);font-size:16px"></div>
    <div class="pop-actions">
      ${clockOffset ? '<button class="btn btn-ghost btn-sm" data-act="clock-real">Реальное время</button>' : ''}
      <button class="btn btn-primary btn-sm" data-act="clock-apply">Показать</button>
    </div>`;
}
function toggleClockPop(open = $('#clockPop').hidden) {
  const pop = $('#clockPop');
  if (open) { renderClockPop(); pop.hidden = false; $('#clock').setAttribute('aria-expanded', 'true'); $('#clockTime').focus(); }
  else { pop.hidden = true; $('#clock').setAttribute('aria-expanded', 'false'); }
}
function applyClock() {
  const day = Number($('#clockPop [data-act="clock-day"][aria-pressed="true"]')?.dataset.day ?? D.almaty(now()).dow);
  const min = D.parseTime($('#clockTime').value);
  if (min === null) return;
  const target = D.almatyMoment(new Date(), day, min);
  setClockOffset(target - Date.now());
  toggleClockPop(false);
  tick(true);
  showToast(`Показано на ${D.DAYS[day].toLowerCase()} ${D.fmtTime(min)} по Алматы`);
}

function renderPause() {
  const b = $('#pause');
  b.setAttribute('aria-checked', String(!state.paused));
  b.innerHTML = `<span class="dot" aria-hidden="true"></span>${state.paused ? 'На паузе' : 'Принимает заказы'}`;
  b.setAttribute('aria-label', state.paused ? 'Киоск на паузе. Нажмите, чтобы снова принимать заказы' : 'Киоск принимает заказы. Нажмите, чтобы поставить на паузу');
}
async function togglePause() {
  if (!state.paused) {
    const ok = await ask({ title: 'Поставить киоск на паузу?', text: 'Гости не смогут сделать заказ, пока вы не включите приём снова.', yes: 'Поставить на паузу' });
    if (!ok) return;
  }
  state.paused = !state.paused;
  save(); renderPause();
  showToast(state.paused ? 'Киоск на паузе' : 'Киоск снова принимает заказы');
}

// ---------------------------------------------------------------- banner: Quick Resto

const TILL = {
  auto: 'Quick Resto даёт скидку сам: в нём нужна такая же скидка по расписанию',
  manual: 'кассир пробивает скидку вручную',
};
function renderBanner() {
  const all = PRODUCTS.filter((p) => ruleOf(p.id));
  const box = $('#banner');
  if (!all.length) { box.innerHTML = ''; return; }
  const nNow = all.filter((p) => liveNow(p.id)).length;   // the same counts as the filters «Все скидки» and «Скидка идёт сейчас»
  const nOffRules = all.filter((p) => !ruleOf(p.id).on).length;
  // the till question is the owner's: one quiet line on the manager's daily screen, the choice opens on demand
  const q = ui.tillOpen
    ? `<div class="banner-q"><span class="q">Как скидка попадает в чек на кассе? Решает владелец.</span>
      <div class="seg" role="group" aria-label="Как скидка попадает в чек">
        <button data-act="till" data-till="auto" aria-pressed="${state.till === 'auto'}">Quick Resto сам</button>
        <button data-act="till" data-till="manual" aria-pressed="${state.till === 'manual'}">Кассир вручную</button>
        <button data-act="till" data-till="" aria-pressed="${!state.till}">Не решено</button>
      </div></div>
      <p class="banner-hint">«Quick Resto сам»: в кассе заводят такую же скидку по расписанию, кассиру ничего делать не нужно. «Кассир вручную»: на карточке «Покажите бармену» появится строка скидки, кассир пробивает её сам.</p>`
    : `<p class="banner-till">Касса: ${state.till ? TILL[state.till] : 'не решено, как скидка попадает в чек'}. <button class="link" data-act="till-open">${state.till ? 'Изменить' : 'Выбрать'}</button></p>`;
  box.innerHTML = `<div class="banner" role="note">
    <p class="banner-main">Скидки настроены на ${nDrinks(all.length)}${nOffRules ? ` (выключено: ${nOffRules})` : ''}${nNow ? `, сейчас идут на ${nDrinks(nNow)}` : ', сейчас ни одна не идёт'}.</p>
    ${q}
  </div>`;
}

// ---------------------------------------------------------------- filters + list

const liveNow = (pid) => D.isActive(ruleOf(pid), now());
function matches(p) {
  if (ui.filter === 'disc' && !ruleOf(p.id)) return false;
  if (ui.filter === 'now' && !liveNow(p.id)) return false;
  if (ui.filter === 'off' && !isOff(p.id)) return false;
  const q = ui.q.trim().toLowerCase();
  return !q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q);
}
function renderFilters() {
  const n = { all: PRODUCTS.length, now: PRODUCTS.filter((p) => liveNow(p.id)).length, disc: PRODUCTS.filter((p) => ruleOf(p.id)).length, off: PRODUCTS.filter((p) => isOff(p.id)).length };
  const f = [['all', 'Все'], ['now', 'Скидка сейчас'], ['disc', 'Все скидки'], ['off', 'Сегодня нет']];
  const box = $('#filters');
  box.innerHTML = f.map(([k, t]) => `<button data-act="filter" data-filter="${k}" aria-pressed="${ui.filter === k}">${t} <span class="n">${n[k]}</span></button>`).join('');
}

function statusHtml(st) {
  return `<span class="st st-${st.kind}">${esc(st.text)}</span>`;
}
function rowHtml(p) {
  const pid = p.id, off = isOff(pid), r = ruleOf(pid), t = now();
  const st = D.ruleStatus(r, t);
  const live = D.isActive(r, t);
  const showAfter = r && r.on && D.validateRule(r).ok;
  const prices = state.prices[pid];
  const sizes = p.sizes.map((s, i) => {
    const id = `p-${pid}-${i}`;
    const after = showAfter ? D.discounted(prices[i], r.pct) : null;
    return `<div class="pf" data-key="${pid}:${i}">
      <label class="pf-lbl" for="${id}">${sizeLabel(s)}</label>
      <div class="pf-box"><input id="${id}" inputmode="numeric" enterkeyhint="done" autocomplete="off" data-price data-pid="${pid}" data-size="${i}" value="${num(prices[i])}" aria-label="${esc(p.name)}, ${sizeLabel(s)}, цена в тенге" aria-describedby="${id}-a"><span aria-hidden="true">₸</span></div>
      <p class="pf-after${live ? ' live' : ''}" id="${id}-a">${after === null ? '' : `${live ? 'сейчас' : 'со скидкой'} ${T(after)}`}</p>
      <p class="pf-err" role="alert" hidden></p>
      <span class="pf-saved" aria-hidden="true">Сохранено ✓</span>
    </div>`;
  }).join('');
  const disc = r
    ? `<div class="disc">
        <button class="mini" role="switch" aria-checked="${!!r.on}" data-act="disc-toggle" data-pid="${pid}" aria-label="Скидка на ${esc(p.name)} ${r.on ? 'включена' : 'выключена'}"><span class="track"><span class="knob"></span></span><span class="lbl" aria-hidden="true">Скидка</span></button>
        <button class="disc-btn" data-act="disc-open" data-pid="${pid}" aria-label="Изменить скидку: ${esc(p.name)}, ${esc(st.text)}, ${esc(D.describeRule(r))}">
          ${statusHtml(st)}<span class="disc-desc">${esc(D.describeRule(r))}</span>
        </button></div>`
    : `<button class="add-disc" data-act="disc-open" data-pid="${pid}" aria-label="Добавить скидку: ${esc(p.name)}">+ Скидка</button>`;
  return `<li class="row${off ? ' is-off' : ''}${sel.has(pid) ? ' is-sel' : ''}" data-pid="${pid}" data-sig="${sig(pid)}">
    <label class="check"><input type="checkbox" data-act="sel" data-pid="${pid}" ${sel.has(pid) ? 'checked' : ''} aria-label="Выбрать: ${esc(p.name)}"></label>
    <img class="thumb" src="${photo(p)}" alt="" width="48" height="60" loading="lazy">
    <div class="cell-name"><p class="name">${esc(p.name)}${p.badge ? `<span class="hit">${esc(p.badge)}</span>` : ''}</p>
      <p class="sub">${off ? 'Сегодня нет · вернётся в 05:00' : esc(p.desc)}</p></div>
    <div class="cell-prices">${sizes}</div>
    <div class="cell-disc">${disc}</div>
    <div class="cell-avail">
      <button class="switch" role="switch" aria-checked="${!off}" data-act="avail" data-pid="${pid}" aria-label="${esc(p.name)}: ${off ? 'сегодня нет' : 'в наличии'}"><span class="track"><span class="knob"></span></span><span class="lbl">${off ? 'Сегодня нет' : 'В наличии'}</span></button>
    </div>
  </li>`;
}
// what a row shows that can change with the clock alone (status chip, «Сегодня нет» rolling over at 05:00)
const sig = (pid) => `${isOff(pid) ? 1 : 0}|${D.ruleStatus(ruleOf(pid), now()).text}|${D.isActive(ruleOf(pid), now()) ? 1 : 0}`;

function renderList() {
  const list = $('#list');
  const focus = focusKey();
  const shown = PRODUCTS.filter(matches);
  if (!shown.length) {
    list.innerHTML = `<div class="empty"><p>${ui.filter === 'disc' ? 'Скидок пока нет.' : ui.filter === 'now' ? 'Сейчас скидка не идёт ни на один напиток.' : ui.filter === 'off' ? 'Сегодня всё в наличии.' : 'Ничего не нашлось.'}</p><button class="btn btn-outline" data-act="show-all">Показать все напитки</button></div>`;
    return;
  }
  list.innerHTML = CATS.map((c) => {
    const items = shown.filter((p) => p.cat === c.id);
    if (!items.length) return '';
    const nSel = items.filter((p) => sel.has(p.id)).length;
    return `<section class="cat" aria-labelledby="cat-${c.id}">
      <div class="cat-head">
        <label class="check"><input type="checkbox" data-act="cat-sel" data-cat="${c.id}" ${nSel === items.length ? 'checked' : ''} aria-label="Выбрать все: ${esc(c.name)}"></label>
        <h2 id="cat-${c.id}">${esc(c.name)}</h2><span class="count">${items.length}</span>
        <button class="btn btn-ghost btn-sm" data-act="cat-disc" data-cat="${c.id}">Скидка на категорию</button>
      </div>
      <ul class="cat-list">${items.map(rowHtml).join('')}</ul>
    </section>`;
  }).join('');
  $$('input[data-act="cat-sel"]').forEach((cb) => {
    const items = shown.filter((p) => p.cat === cb.dataset.cat);
    const n = items.filter((p) => sel.has(p.id)).length;
    cb.indeterminate = n > 0 && n < items.length;
  });
  restoreFocus(focus);
}
function focusKey() {
  const a = document.activeElement;
  if (!a || !$('#list').contains(a)) return null;
  return { act: a.dataset.act, pid: a.dataset.pid, size: a.dataset.size, price: a.hasAttribute('data-price'), cat: a.dataset.cat, start: a.selectionStart, end: a.selectionEnd, value: a.value };
}
function restoreFocus(k) {
  if (!k) return;
  let el;
  if (k.price) el = $(`input[data-price][data-pid="${k.pid}"][data-size="${k.size}"]`);
  else if (k.act && k.pid) el = $(`[data-act="${k.act}"][data-pid="${k.pid}"]`);
  else if (k.act && k.cat) el = $(`[data-act="${k.act}"][data-cat="${k.cat}"]`);
  if (!el) return;
  if (k.price) { el.value = k.value; }
  el.focus({ preventScroll: true });
  if (k.price && k.start != null) try { el.setSelectionRange(k.start, k.end); } catch { /* number-like inputs */ }
}
function updateRow(pid, flash = false) {
  const li = $(`.row[data-pid="${pid}"]`);
  const p = productById[pid];
  if (!li) { if (matches(p)) renderList(); return; }
  if (!matches(p) && !li.contains(document.activeElement)) { renderList(); return; }
  const focus = li.contains(document.activeElement) ? focusKey() : null;
  const tmp = document.createElement('ul');
  tmp.innerHTML = rowHtml(p);
  const next = tmp.firstElementChild;
  li.replaceWith(next);
  if (flash) { next.classList.add('flash'); setTimeout(() => next.classList.remove('flash'), 1000); }
  restoreFocus(focus);
  syncCatChecks();
}
function syncCatChecks() {
  $$('input[data-act="cat-sel"]').forEach((cb) => {
    const items = PRODUCTS.filter((p) => p.cat === cb.dataset.cat && matches(p));
    const n = items.filter((p) => sel.has(p.id)).length;
    cb.checked = n === items.length && n > 0;
    cb.indeterminate = n > 0 && n < items.length;
  });
}

// ---------------------------------------------------------------- price fields

function patchPrice(pid, i) {
  const inp = $(`input[data-price][data-pid="${pid}"][data-size="${i}"]`);
  if (!inp) return;
  inp.value = num(state.prices[pid][i]);
  const r = ruleOf(pid), after = document.getElementById(`p-${pid}-${i}-a`);
  if (after && r && r.on && D.validateRule(r).ok) after.textContent = `${D.isActive(r, now()) ? 'сейчас' : 'со скидкой'} ${T(D.discounted(state.prices[pid][i], r.pct))}`;
  const li = inp.closest('.row');
  li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash');
}

async function commitPrice(input) {
  if (!input.isConnected) return;
  const pid = input.dataset.pid, i = Number(input.dataset.size), p = productById[pid];
  const old = state.prices[pid][i];
  const box = input.closest('.pf');
  const err = $('.pf-err', box);
  const n = D.parsePrice(input.value);
  if (n === null) {
    input.setAttribute('aria-invalid', 'true');
    err.hidden = false; err.textContent = 'Целое число от 0 до 100 000';
    return;
  }
  input.removeAttribute('aria-invalid'); err.hidden = true;
  if (n === old) { input.value = num(old); return; }
  if (old > 0 && Math.abs(n - old) > old * 0.5) {
    const ok = await ask({ title: 'Цена меняется больше чем на 50%', text: `${p.name}, ${sizeLabel(p.sizes[i])}: было ${T(old)}, станет ${T(n)}. Сохранить?`, yes: 'Сохранить' });
    if (!ok) { const f = $(`input[data-price][data-pid="${pid}"][data-size="${i}"]`); if (f) f.value = num(old); return; }
  }
  commit(`${p.name}, ${sizeLabel(p.sizes[i])}: ${T(old)} → ${T(n)}`, [{ pid, f: 'price', i, before: old, after: n }]);
  const saved = $(`.pf[data-key="${pid}:${i}"] .pf-saved`);
  if (saved) { saved.classList.add('show'); setTimeout(() => saved.classList.remove('show'), 2000); }
}

// ---------------------------------------------------------------- availability + quick discount switch

function toggleAvail(pid) {
  const p = productById[pid], off = isOff(pid);
  commit(off ? `${p.name}: снова в наличии` : `${p.name}: сегодня нет · вернётся в 05:00`,
    [{ pid, f: 'off', before: state.off[pid] ?? null, after: off ? null : D.bizDay(now()) }]);
}
function setAvailMany(pids, makeOff) {
  const day = D.bizDay(now());
  const ch = pids.filter((pid) => isOff(pid) !== makeOff).map((pid) => ({ pid, f: 'off', before: state.off[pid] ?? null, after: makeOff ? day : null }));
  if (!ch.length) { showToast(makeOff ? 'Выбранные уже в стоп-листе' : 'Выбранные уже в наличии'); return; }
  commit(makeOff ? `Сегодня нет: ${nDrinks(ch.length)} · вернутся в 05:00` : `Снова в наличии: ${nDrinks(ch.length)}`, ch);
}
function toggleDisc(pid) {
  const p = productById[pid], r = ruleOf(pid);
  if (!r) return;
  const next = { ...clone(r), on: !r.on };
  commit(`${p.name}: скидка ${next.on ? 'включена' : 'выключена'} (${D.describeRule(next)})`, [{ pid, f: 'disc', before: clone(r), after: next }]);
}

// ---------------------------------------------------------------- selection + bulk bar

function setSel(pid, on) { on ? sel.add(pid) : sel.delete(pid); $(`.row[data-pid="${pid}"]`)?.classList.toggle('is-sel', on); const cb = $(`input[data-act="sel"][data-pid="${pid}"]`); if (cb) cb.checked = on; }
function renderBulk() {
  const bar = $('#bulkbar');
  [...sel].forEach((pid) => { if (!productById[pid]) sel.delete(pid); });
  document.body.classList.toggle('has-bulk', sel.size > 0);
  if (!sel.size) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.innerHTML = `<span class="bb-count" aria-live="polite">Выбрано: ${nDrinks(sel.size)}</span>
    <button class="btn btn-primary btn-sm" data-act="bulk-disc">Скидка для выбранных</button>
    <button class="btn btn-ghost btn-sm" data-act="bulk-off">Сегодня нет</button>
    <button class="btn btn-ghost btn-sm" data-act="bulk-on">В наличии</button>
    <button class="btn btn-ghost btn-sm" data-act="bulk-clear" aria-label="Снять выбор">Снять выбор</button>`;
  bar.hidden = false;
}

// ---------------------------------------------------------------- toast

let toastTimer, toastHeld = false, toastPending = null;
// a press on «Отменить» blurs a typed price field, which saves and would redraw the toast under the finger: hold the redraw till the press ends
$('#toast').addEventListener('pointerdown', () => { toastHeld = true; });
const releaseToast = () => {
  if (!toastHeld) return;
  setTimeout(() => { toastHeld = false; if (toastPending) { const p = toastPending; toastPending = null; showToast(...p); } });
};
document.addEventListener('pointerup', releaseToast, true);
document.addEventListener('pointercancel', releaseToast, true);
function showToast(text, undoId) {
  if (toastHeld) { toastPending = [text, undoId]; return; }
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.innerHTML = `<span class="t-text">${esc(text)}</span>${undoId ? `<button class="btn btn-ghost btn-sm" data-act="undo" data-id="${undoId}">Отменить</button>` : ''}`;
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  toastTimer = setTimeout(() => (t.hidden = true), undoId ? 7000 : 3500);
}

// ---------------------------------------------------------------- confirm dialog

let asking = false;   // the browser closes the dialog on Escape before our keydown sees it: this keeps that Escape from also closing the panel
function ask({ title, text, yes = 'Да', no = 'Отмена' }) {
  const d = $('#ask');
  asking = true;
  $('#askTitle').textContent = title; $('#askText').textContent = text;
  $('#askYes').textContent = yes; $('#askNo').textContent = no;
  return new Promise((resolve) => {
    d.addEventListener('close', () => { setTimeout(() => (asking = false)); resolve(d.returnValue === 'yes'); }, { once: true });
    d.returnValue = '';
    d.showModal();
    $('#askNo').focus();   // every ask guards a mistake (typo price, pause, reset): the safe answer is the default
  });
}

// ---------------------------------------------------------------- the discount panel (one drink or many)

let draft = null;   // { pids, on, pct (string, as typed), mode, days, from, to, existing }
let panelOpener = null;

function openPanel(pids, opener, kicker) {
  closeGuest();
  pids = pids.filter((pid) => productById[pid]);
  if (!pids.length) return;
  const rules = pids.map(ruleOf);
  const first = rules.find(Boolean);
  const same = rules.every((r) => JSON.stringify(r) === JSON.stringify(first));
  const base = (pids.length === 1 ? first : same ? first : null) ?? D.defaultRule();
  draft = { pids, on: pids.length === 1 && first ? !!base.on : true, pct: String(base.pct), mode: base.mode, days: [...base.days], from: base.from, to: base.to, existing: pids.length === 1 && !!first, tried: false };
  panelOpener = opener ?? document.activeElement;
  ui.panel = 'disc';
  const one = pids.length === 1 ? productById[pids[0]] : null;
  const panel = $('#panel');
  panel.innerHTML = `
    <div class="p-head">
      ${one ? `<img src="${photo(one)}" alt="">` : ''}
      <div><p class="p-kicker">${one ? 'Скидка' : esc(kicker ?? 'Скидка для выбранных')}</p><h2 id="panelTitle">${one ? esc(one.name) : nDrinks(pids.length)}</h2></div>
      <button class="p-close" data-act="panel-close" aria-label="Закрыть">×</button>
    </div>
    <div class="p-body">
      <div class="p-sec">
        <div class="p-onrow">
          <button class="switch" role="switch" id="pdOn" data-act="pd-on" aria-checked="${draft.on}"><span class="track"><span class="knob"></span></span><span class="lbl" id="pdOnLbl"></span></button>
        </div>
        <p class="p-hint">Выключенная скидка не удаляется: её можно включить одним нажатием, в том числе из списка.</p>
      </div>
      <div class="p-sec">
        <h3 id="pctLbl">Размер скидки</h3>
        <div class="pct-row">
          <div class="pct-box"><input id="pdPct" inputmode="numeric" enterkeyhint="done" autocomplete="off" maxlength="4" value="${esc(draft.pct)}" aria-labelledby="pctLbl" aria-describedby="pdPctErr"><span aria-hidden="true">%</span></div>
          ${[10, 15, 20, 25, 30].map((n) => `<button class="chip" data-act="pd-preset" data-pct="${n}" aria-pressed="false">${n}%</button>`).join('')}
        </div>
        <p class="p-err" id="pdPctErr" role="alert"></p>
        <div id="pdPrev" style="margin-top:12px"></div>
      </div>
      <div class="p-sec">
        <h3>Когда действует</h3>
        <div class="seg" role="group" aria-label="Когда действует">
          <button data-act="pd-mode" data-mode="schedule" aria-pressed="false">По расписанию</button>
          <button data-act="pd-mode" data-mode="always" aria-pressed="false">Всегда</button>
        </div>
        <div id="pdSched" style="margin-top:14px">
          <div class="days" role="group" aria-label="Дни недели">
            ${D.DAYS.map((d, i) => `<button class="chip" data-act="pd-day" data-day="${i}" aria-pressed="false">${d}</button>`).join('')}
            <button class="chip every" data-act="pd-every" aria-pressed="false">Каждый день</button>
          </div>
          <p class="p-err" id="pdDaysErr" role="alert"></p>
          <div class="time-row">
            <label>С<input id="pdFrom" type="time" value="${esc(draft.from)}" step="300"></label>
            <span class="dash">—</span>
            <label>До<input id="pdTo" type="time" value="${esc(draft.to)}" step="300"></label>
            <span class="tz">время Алматы</span>
          </div>
          <p class="p-err" id="pdTimeErr" role="alert"></p>
          <p class="p-hint" id="pdMidnight"></p>
        </div>
      </div>
      <div class="p-sec"><h3>Сейчас</h3><div class="now-line" id="pdNow"></div></div>
      <div class="p-sec"><h3>Как видит гость</h3><div id="pdGuest"></div></div>
      <div class="p-sec"><div class="qr-note" id="pdQr"></div></div>
      ${pids.length > 1 ? '<div class="p-sec"><div class="summary" id="pdSum"></div></div>' : ''}
    </div>
    <div class="p-foot">
      ${draft.existing ? '<button class="btn btn-ghost btn-danger" data-act="pd-delete">Удалить скидку</button>' : ''}
      <span class="grow"></span>
      <button class="btn btn-ghost" data-act="panel-close">Отмена</button>
      <button class="btn btn-primary" data-act="pd-save" id="pdSave"></button>
    </div>`;
  showPanel();
  updatePanel();
  setTimeout(() => { const f = $('#pdPct'); f.focus({ preventScroll: true }); f.select(); }, 30);
}
function showPanel() { $('#panel').hidden = false; $('#scrim').hidden = false; document.body.style.overflow = 'hidden'; }
function closePanel() {
  if ($('#panel').hidden) return;
  $('#panel').hidden = true; $('#scrim').hidden = true; document.body.style.overflow = '';
  ui.panel = null; draft = null;
  const back = panelOpener && document.contains(panelOpener) ? panelOpener : panelOpener?.dataset?.pid ? $(`[data-act="${panelOpener.dataset.act}"][data-pid="${panelOpener.dataset.pid}"]`) : null;
  back?.focus({ preventScroll: true });
  panelOpener = null;
}

const invalid = (el, bad) => (bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid'));
function draftRule() { const p = D.parsePct(draft.pct); return { on: draft.on, pct: p.ok ? p.value : draft.pct, mode: draft.mode, days: draft.days, from: draft.from, to: draft.to }; }
function updatePanel() {
  if (!draft) return;
  const r = draftRule();
  const v = D.validateRule(r);
  const pct = D.parsePct(draft.pct);
  // switch + mode + days
  $('#pdOn').setAttribute('aria-checked', String(draft.on));
  $('#pdOnLbl').textContent = draft.on ? 'Скидка включена' : 'Скидка выключена';
  $$('[data-act="pd-preset"]').forEach((b) => b.setAttribute('aria-pressed', String(pct.ok && pct.value === Number(b.dataset.pct))));
  $$('[data-act="pd-mode"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === draft.mode)));
  $('#pdSched').hidden = draft.mode !== 'schedule';
  $$('[data-act="pd-day"]').forEach((b) => b.setAttribute('aria-pressed', String(draft.days.includes(Number(b.dataset.day)))));
  $('[data-act="pd-every"]').setAttribute('aria-pressed', String(draft.days.length === 7));
  // errors: the % one as you type (empty is quiet until Save is tried), the rest at once
  const pctErr = pct.ok || (!draft.tried && draft.pct.trim() === '') ? '' : pct.error;
  $('#pdPctErr').textContent = pctErr;
  invalid($('#pdPct'), !!pctErr);
  $('#pdDaysErr').textContent = draft.mode === 'schedule' ? v.errors.days ?? '' : '';
  $('#pdTimeErr').textContent = draft.mode === 'schedule' ? v.errors.time ?? '' : '';
  invalid($('#pdFrom'), draft.mode === 'schedule' && !!v.errors.time);
  invalid($('#pdTo'), draft.mode === 'schedule' && !!v.errors.time);
  $('#pdMidnight').textContent = draft.mode === 'schedule' && !v.errors.time && D.overMidnight(r)
    ? `Через полночь: начинается в выбранный день в ${draft.from} и идёт до ${draft.to} следующего дня.` : '';
  // live prices
  $('#pdPrev').innerHTML = previewHtml(pct.ok ? pct.value : null);
  // now
  const t = now(), a = D.almaty(t);
  const nowLbl = `${clockOffset ? 'Демо-время' : 'Сейчас'} ${D.DAYS[a.dow].toLowerCase()} ${a.hm} по Алматы:`;
  if (!v.ok) $('#pdNow').innerHTML = `<span>${nowLbl}</span><span class="st st-invalid">Исправьте поля выше</span>`;
  else {
    const st = D.ruleStatus(r, t);
    $('#pdNow').innerHTML = `<span>${nowLbl}</span>${statusHtml(st)}<span class="muted">${st.kind === 'now' ? 'гость видит цену со скидкой' : 'гость видит обычную цену'}${st.sub && st.sub !== 'всегда' ? `, ${st.sub}` : ''}</span>`;
  }
  // guest card: the first drink, in the discount window
  const p = productById[draft.pids[0]];
  const activeNow = v.ok && D.isActive(r, t);
  $('#pdGuest').innerHTML = `<div class="p-guest">${guestCard(p, pct.ok && draft.on ? pct.value : 0)}
    <p class="cap">${!draft.on ? 'Скидка выключена: гость видит обычную цену.' : !pct.ok ? 'Введите процент, чтобы увидеть карточку со скидкой.' : activeNow ? 'Так карточка выглядит сейчас.' : `Так карточка выглядит в часы скидки (${esc(D.describeWhen(r))}). В остальное время гость видит обычную цену.`}
    ${draft.pids.length > 1 ? `<br><br>Показан первый из ${nGen(draft.pids.length)}.` : ''}<br><br>Итоговый вид карточки на киоске выбирается отдельно.</p></div>`;
  // Quick Resto
  const names = draft.pids.map((id) => productById[id].name);
  const what = `${v.ok ? esc(D.describeRule(r)) : '…'}, ${esc(names.length > 4 ? `${names.slice(0, 4).join(', ')} и ещё ${names.length - 4}` : names.join(', '))}`;
  const lead = { auto: 'Заведите в Quick Resto такую же скидку:', manual: 'Кассир пробивает скидку вручную:' }[state.till] ?? 'Касса пока не решена (Quick Resto сам или кассир вручную). Скидка:';
  const ex = state.prices[draft.pids[0]][0];
  // the till must land on the same sum as the kiosk: rounding and add-ons are checked on three test receipts before launch
  const check = pct.ok ? `<br><span class="muted">До запуска сверьте с кассой: ${T(ex)} −${pct.value}% у нас ${T(D.discounted(ex, pct.value))} (вниз до 10 ₸), скидка только на напиток, не на добавки.</span>` : '';
  $('#pdQr').innerHTML = `<b>${lead}</b> ${what}.${check}`;
  // bulk summary
  if ($('#pdSum')) $('#pdSum').innerHTML = summaryHtml(r, v.ok);
  // save
  const btn = $('#pdSave');
  btn.textContent = draft.pids.length > 1 ? `Применить к ${nDat(draft.pids.length)}` : 'Сохранить';
  btn.disabled = !v.ok;
}
function previewHtml(pct) {
  const rows = [];
  const many = draft.pids.length > 1;
  for (const pid of draft.pids) {
    const p = productById[pid];
    if (many) rows.push(`<tr class="dname"><td colspan="5">${esc(p.name)}${isOff(pid) ? ' <span class="muted">· сегодня нет</span>' : ''}</td></tr>`);
    p.sizes.forEach((s, i) => {
      const price = state.prices[pid][i];
      const nw = pct === null ? null : D.discounted(price, pct);
      rows.push(`<tr><td class="sz">${sizeLabel(s)}</td><td class="old">${T(price)}</td><td class="arrow">→</td><td class="new">${nw === null ? '—' : T(nw)}</td><td class="save">${nw === null ? '' : `−${T(price - nw)}`}</td></tr>`);
    });
  }
  const ex = state.prices[draft.pids[0]][0];
  const exact = pct === null ? null : (ex * (100 - pct)) / 100;
  const exTxt = exact === null ? '' : ` Например: ${T(ex)} − ${pct}% = ${String(exact).replace('.', ',')} → <b>${T(D.discounted(ex, pct))}</b>.`;
  return `<div ${many ? 'style="max-height:260px;overflow:auto"' : ''}><table class="prev" aria-label="Цены со скидкой"><tbody>${rows.join('')}</tbody></table></div>
    <p class="round">Цена со скидкой округляется вниз до 10 ₸, в пользу гостя.${exTxt}</p>`;
}
function summaryHtml(r, ok) {
  const pids = draft.pids;
  const nPrices = pids.reduce((s, pid) => s + productById[pid].sizes.length, 0);
  const replaced = pids.filter((pid) => ruleOf(pid) && JSON.stringify(ruleOf(pid)) !== JSON.stringify(ok ? D.cleanRule(r) : null));
  const offToday = pids.filter(isOff);
  return `<p class="s-main">${ok ? `${esc(D.describeRule(r))}${draft.on ? '' : ' (выключена)'}` : 'Исправьте поля выше'}</p>
    <p>Для ${nGen(pids.length)} (${nPrices} ${pricesWord(nPrices)}): ${esc(pids.map((id) => productById[id].name).join(', '))}.</p>
    ${replaced.length ? `<p><b>Заменит текущую скидку:</b> ${esc(replaced.map((id) => `${productById[id].name} (${D.describeRule(ruleOf(id))}${ruleOf(id).on ? '' : ', выключена'})`).join('; '))}.</p>` : ''}
    ${offToday.length ? `<p class="muted">Сегодня нет: ${esc(offToday.map((id) => productById[id].name).join(', '))}. Скидка сохранится и заработает, когда напиток вернётся.</p>` : ''}`;
}
async function savePanel() {
  draft.tried = true;
  const r = draftRule();
  if (!D.validateRule(r).ok) { updatePanel(); $('[aria-invalid="true"]', $('#panel'))?.focus(); return; }
  const clean = D.cleanRule(r);
  const d0 = draft;
  // a big % is guarded like a >50% price change
  if (clean.on && clean.pct >= 50) {
    const p = productById[d0.pids[0]], ex = state.prices[p.id][0];
    const ok = await ask({ title: `Скидка ${clean.pct}% — это очень много`, text: `${p.name}, ${sizeLabel(p.sizes[0])}: ${T(ex)} → ${T(D.discounted(ex, clean.pct))}${d0.pids.length > 1 ? ` (и ещё ${nDrinks(d0.pids.length - 1)})` : ''}. Сохранить?`, yes: 'Сохранить' });
    if (!ok || draft !== d0) return;
  }
  // many drinks: a different discount they already have is replaced only on a clear yes
  const replaced = d0.pids.length > 1 ? d0.pids.filter((pid) => ruleOf(pid) && !same(ruleOf(pid), clean)) : [];
  if (replaced.length) {
    const ok = await ask({ title: `Заменить скидку у ${nGen(replaced.length)}?`, text: `${replaced.map((id) => `${productById[id].name}: ${D.describeRule(ruleOf(id))}${ruleOf(id).on ? '' : ' (выключена)'}`).join('; ')}. Станет: ${D.describeRule(clean)}.`, yes: 'Заменить' });
    if (!ok || draft !== d0) return;
  }
  const ch = draft.pids
    .filter((pid) => JSON.stringify(ruleOf(pid) ?? null) !== JSON.stringify(clean))
    .map((pid) => ({ pid, f: 'disc', before: clone(ruleOf(pid) ?? null), after: clean }));
  const many = draft.pids.length > 1;
  const name = many ? nGen(draft.pids.length) : productById[draft.pids[0]].name;
  if (many) { sel.clear(); renderBulk(); }
  if (ch.length) commit(`${many ? 'Скидка для ' + name : name}: ${D.describeRule(clean)}${clean.on ? '' : ' (выключена)'}`, ch);
  else showToast('Без изменений');
  if (many) renderList();
  closePanel();
}
function deleteFromPanel() {
  const pid = draft.pids[0], p = productById[pid];
  commit(`${p.name}: скидка удалена`, [{ pid, f: 'disc', before: clone(ruleOf(pid)), after: null }]);
  closePanel();
}

// ---------------------------------------------------------------- journal (in the same side panel)

function openLog(opener) {
  closeGuest();
  panelOpener = opener ?? document.activeElement;
  ui.panel = 'log';
  showPanel();
  renderLog();
  $('#panel .p-close').focus();
}
function renderLog() {
  const items = state.history.slice(0, 20);
  $('#panel').innerHTML = `<div class="p-head"><div><p class="p-kicker">Последние изменения</p><h2 id="panelTitle">Журнал</h2></div><button class="p-close" data-act="panel-close" aria-label="Закрыть">×</button></div>
    <div class="p-body">${items.length ? `<ul class="log">${items.map((e) => {
      const a = D.almaty(e.t);
      return `<li class="${e.undone ? 'is-undone' : ''}"><time>${D.DAYS[a.dow].toLowerCase()} ${a.hm}</time><span class="l-text">${esc(e.text)}</span>${e.undone ? '' : `<button class="btn btn-ghost btn-sm" data-act="undo" data-id="${e.id}">Вернуть</button>`}</li>`;
    }).join('')}</ul>` : '<p class="muted" style="padding:16px 0">Пока ничего не меняли. Здесь появятся цены, наличие и скидки: что, когда, было → стало.</p>'}
    <p class="p-hint" style="margin-top:12px">В настоящей админке здесь же будет видно, кто изменил (журнал admin_events уже пишется).</p></div>`;
}

// ---------------------------------------------------------------- guest view

function guestCard(p, pct) {
  const off = isOff(p.id);
  const chips = p.sizes.map((s, i) => {
    const price = state.prices[p.id][i];
    const nw = pct ? D.discounted(price, pct) : price;
    return `<span class="gchip${pct ? ' is-disc' : ''}">${s.ml ? `<span class="ml">${s.ml} мл</span>` : ''}<span class="pr">${T(nw)}</span>${pct ? `<s aria-label="старая цена">${T(price)}</s>` : ''}</span>`;
  }).join('');
  return `<article class="gcard${off ? ' is-off' : ''}">
    <div class="gphoto"><img src="${photo(p)}" alt="" loading="lazy">${pct ? `<span class="gbadge">−${pct}%</span>` : p.badge ? `<span class="gbadge hitb">${esc(p.badge)}</span>` : ''}</div>
    ${off ? '<span class="gout">Сегодня нет</span>' : ''}
    <h4>${esc(p.name)}</h4><p class="gdesc">${esc(p.desc)}</p>
    <div class="gsizes">${chips}</div>
  </article>`;
}
function openGuest() {
  closePanel();
  $('#guest').hidden = false;
  document.body.style.overflow = 'hidden';
  renderGuest();
  $('#guest .p-close').focus();
}
function closeGuest() {
  if ($('#guest').hidden) return;
  $('#guest').hidden = true; document.body.style.overflow = '';
  $('[data-act="guest"]')?.focus({ preventScroll: true });
}
function renderGuest() {
  const t = now(), a = D.almaty(t);
  const nOn = PRODUCTS.filter((p) => D.isActive(ruleOf(p.id), t)).length;
  $('#guest').innerHTML = `<div class="m-head"><div><h2 id="guestTitle">Как видит гость</h2>
      <p class="m-sub">Меню на киоске ${clockOffset ? 'в демо-время' : 'сейчас'}: ${D.DAYS[a.dow].toLowerCase()} ${a.hm} по Алматы. Со скидкой сейчас: ${nDrinks(nOn)}. Итоговый вид карточки выбирается отдельно.</p></div>
      <button class="btn btn-outline btn-sm" data-act="clock">Другое время</button>
      <button class="p-close" data-act="guest-close" aria-label="Закрыть">×</button></div>
    <div class="m-body">${CATS.map((c) => `<h3>${esc(c.name)}</h3><div class="grid">${PRODUCTS.filter((p) => p.cat === c.id).map((p) => {
      const r = ruleOf(p.id);
      return guestCard(p, D.isActive(r, t) ? r.pct : 0);
    }).join('')}</div>`).join('')}</div>`;
}

// ---------------------------------------------------------------- clock tick: statuses change on their own

function tick(force = false) {
  renderClock();
  if (force) { renderFilters(); renderBanner(); renderList(); }
  else {
    let changed = false;
    for (const li of $$('.row')) {
      if (li.contains(document.activeElement)) continue;   // being edited: next tick
      if (li.dataset.sig !== sig(li.dataset.pid)) { updateRow(li.dataset.pid, true); changed = true; }
    }
    if (changed) { renderFilters(); renderBanner(); }
  }
  if (!$('#guest').hidden) renderGuest();
  if (ui.panel === 'disc') updatePanel();
}

// ---------------------------------------------------------------- events

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!$('#clockPop').hidden && !e.target.closest('.clock-wrap') && el?.dataset.act !== 'clock') toggleClockPop(false);
  if (!el || el.tagName === 'INPUT') return;
  const { act, pid } = el.dataset;
  switch (act) {
    case 'tab': ui.tab = el.dataset.tab; saveUi(); renderTabs(); break;
    case 'avail': toggleAvail(pid); break;
    case 'disc-toggle': toggleDisc(pid); break;
    case 'disc-open': openPanel([pid], el); break;
    case 'cat-disc': {
      const pids = PRODUCTS.filter((p) => p.cat === el.dataset.cat && matches(p)).map((p) => p.id);
      const narrowed = ui.filter !== 'all' || ui.q.trim();   // the button takes only the drinks shown: say so
      openPanel(pids, el, `${CATS.find((c) => c.id === el.dataset.cat).name}${narrowed ? ' · только показанные' : ''}`); break;
    }
    case 'filter': ui.filter = el.dataset.filter; saveUi(); renderFilters(); renderList(); break;
    case 'show-all': ui.filter = 'all'; ui.q = ''; $('#q').value = ''; saveUi(); renderFilters(); renderList(); break;
    case 'bulk-disc': openPanel([...sel], el); break;
    case 'bulk-off': setAvailMany([...sel], true); break;
    case 'bulk-on': setAvailMany([...sel], false); break;
    case 'bulk-clear': [...sel].forEach((id) => setSel(id, false)); syncCatChecks(); renderBulk(); break;
    case 'undo': undo(el.dataset.id); break;
    case 'pause': togglePause(); break;
    case 'till': state.till = el.dataset.till || null; ui.tillOpen = false; save(); renderBanner(); $('[data-act="till-open"]')?.focus(); break;
    case 'till-open': ui.tillOpen = true; renderBanner(); $('#banner .seg [aria-pressed="true"]')?.focus(); break;
    case 'guest': openGuest(); break;
    case 'guest-close': closeGuest(); break;
    case 'log': openLog(el); break;
    case 'reset': resetDemo(); break;
    case 'clock': if (!$('#guest').hidden) closeGuest(); toggleClockPop(); break;
    case 'clock-day': $$('#clockPop [data-act="clock-day"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el))); break;
    case 'clock-apply': applyClock(); break;
    case 'clock-real': setClockOffset(0); toggleClockPop(false); tick(true); showToast('Снова реальное время Алматы'); break;
    case 'panel-close': closePanel(); break;
    case 'pd-on': draft.on = !draft.on; updatePanel(); break;
    case 'pd-preset': draft.pct = el.dataset.pct; $('#pdPct').value = draft.pct; updatePanel(); break;
    case 'pd-mode': draft.mode = el.dataset.mode; updatePanel(); break;
    case 'pd-every': draft.days = draft.days.length === 7 ? [] : [...ALL_DAYS]; updatePanel(); break;
    case 'pd-day': {
      const d = Number(el.dataset.day);
      draft.days = draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d].sort();
      updatePanel(); break;
    }
    case 'pd-save': savePanel(); break;
    case 'pd-delete': deleteFromPanel(); break;
  }
});
$('#scrim').addEventListener('click', closePanel);

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.act === 'sel') { setSel(el.dataset.pid, el.checked); syncCatChecks(); renderBulk(); }
  if (el.dataset.act === 'cat-sel') {
    PRODUCTS.filter((p) => p.cat === el.dataset.cat && matches(p)).forEach((p) => setSel(p.id, el.checked));
    syncCatChecks(); renderBulk();
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'q') { ui.q = el.value; saveUi(); renderList(); }
  else if (el.id === 'pdPct') { draft.pct = el.value; updatePanel(); }
  else if (el.id === 'pdFrom') { draft.from = el.value; updatePanel(); }
  else if (el.id === 'pdTo') { draft.to = el.value; updatePanel(); }
  else if (el.hasAttribute('data-price')) {   // a fixed error clears as you type
    if (el.getAttribute('aria-invalid') && D.parsePrice(el.value) !== null) { el.removeAttribute('aria-invalid'); $('.pf-err', el.closest('.pf')).hidden = true; }
  }
});
document.addEventListener('focusout', (e) => {
  if (e.target.hasAttribute?.('data-price')) commitPrice(e.target);
});
document.addEventListener('keydown', (e) => {
  const el = e.target;
  if (el.hasAttribute?.('data-price')) {
    // preventDefault: otherwise this same Enter «clicks» the focused button of the >50% confirm and skips it
    if (e.key === 'Enter') { e.preventDefault(); if (D.parsePrice(el.value) === null) commitPrice(el); else el.blur(); }
    if (e.key === 'Escape') { el.value = num(state.prices[el.dataset.pid][Number(el.dataset.size)]); el.removeAttribute('aria-invalid'); $('.pf-err', el.closest('.pf')).hidden = true; el.blur(); }
    return;
  }
  // one drink: Enter saves; many: Enter only leaves the field, so a whole category is never overwritten by a reflex
  if (el.id === 'pdPct' && e.key === 'Enter') { e.preventDefault(); if (draft?.pids.length > 1) el.blur(); else savePanel(); return; }
  if (e.key === 'Escape') {
    if ($('#ask').open || asking) return;
    if (!$('#clockPop').hidden) { toggleClockPop(false); $('#clock').focus(); return; }
    if (!$('#panel').hidden) { closePanel(); return; }
    if (!$('#guest').hidden) closeGuest();
  }
  // keep Tab inside the open panel / modal
  if (e.key === 'Tab') {
    const box = !$('#panel').hidden ? $('#panel') : !$('#guest').hidden ? $('#guest') : null;
    if (!box) return;
    const f = $$('button:not([disabled]), input:not([disabled])', box).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});

async function resetDemo() {
  const ok = await ask({ title: 'Сбросить демо?', text: 'Цены, стоп-лист, скидки, журнал и демо-время вернутся к началу. Это только прототип: настоящее меню не затронуто.', yes: 'Сбросить' });
  if (!ok) return;
  for (const k of Object.keys(localStorage)) if (k.startsWith('ak.adminproto.')) localStorage.removeItem(k);
  clockOffset = 0;
  state = seed(); save();
  Object.assign(ui, { tab: 'drinks', filter: 'all', q: '' }); $('#q').value = '';
  sel.clear(); closePanel(); closeGuest();
  renderAll();
  showToast('Демо сброшено');
}

// another tab of the prototype changed the data: follow it
window.addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === CLOCK_KEY || e.key === null) {
    state = load(); clockOffset = readClock();
    renderAll();
  }
});

function renderAll() {
  renderTabs(); renderClock(); renderPause(); renderBanner(); renderFilters(); renderList(); renderBulk();
}

$('#q').value = ui.q;
save();
renderAll();
setInterval(tick, 15000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && tick());

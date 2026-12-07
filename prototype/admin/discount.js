// Discount math and schedule logic for the admin prototype. Pure: no DOM, no storage, no clock of its own.
// Every time question is asked about a Date given by the caller and answered in Almaty time (UTC+5, no DST since 2024),
// read through the UTC getters, so the computer's own time zone never matters.
// The same rules are meant to be ported 1:1 to the kiosk (TS) and to place_order (SQL).

export const ALMATY_OFFSET_MIN = 5 * 60;
export const ROUND_STEP = 10;          // a discounted price is rounded DOWN to 10 ₸ (in the guest's favour)
export const PCT_MIN = 1;
export const PCT_MAX = 90;
export const DAY_CUTOFF_HOUR = 5;      // the business day turns at 05:00 (a «Сегодня нет» comes back then)
export const PRICE_MAX = 100000;

export const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];          // index 0 = Monday
const DAYS_LOWER = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const DAYS_ACC = ['понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу', 'воскресенье'];

const pad = (n) => String(n).padStart(2, '0');

/** Almaty wall-clock parts of a moment. dow: 0 = Monday … 6 = Sunday; min: minutes since Almaty midnight. */
export function almaty(date) {
  const t = date instanceof Date ? date.getTime() : Number(date);
  if (!Number.isFinite(t)) throw new TypeError('almaty: not a date');
  const d = new Date(t + ALMATY_OFFSET_MIN * 60000);
  const hh = d.getUTCHours(), mm = d.getUTCMinutes();
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  return { dow: (d.getUTCDay() + 6) % 7, min: hh * 60 + mm, hh, mm, y, m, day, ymd: `${y}-${pad(m)}-${pad(day)}`, hm: `${pad(hh)}:${pad(mm)}` };
}

/** The business day (YYYY-MM-DD) a moment belongs to: Almaty date, turning at 05:00, not at midnight. */
export const bizDay = (date) => almaty((date instanceof Date ? date.getTime() : Number(date)) - DAY_CUTOFF_HOUR * 3600000).ymd;

/** The moment (ms) a given Almaty day-of-week and minute happen, in the same Almaty week as `date` (Monday-based). */
export function almatyMoment(date, dow, min) {
  const a = almaty(date);
  const t = date instanceof Date ? date.getTime() : Number(date);
  return t + ((dow - a.dow) * 1440 + (min - a.min)) * 60000 - (t % 60000);
}

// ---- input parsing ----

/** «20», « 20 % », «−20» → 20. Integers 1…90 only. Returns { ok, value } or { ok: false, error } (Russian, for the field). */
export function parsePct(input) {
  const s = String(input ?? '').trim().replace(/^[−–-]\s*/, '').replace(/\s*%$/, '').trim();
  if (s === '') return { ok: false, error: 'Введите процент' };
  if (!/^\d+$/.test(s)) return { ok: false, error: 'Только целое число, без запятой' };
  const n = Number(s);
  if (n < PCT_MIN || n > PCT_MAX) return { ok: false, error: `От ${PCT_MIN} до ${PCT_MAX} %` };
  return { ok: true, value: n };
}

/** A price field: an integer 0…100 000 (spaces allowed: «1 290»). null when it is not one. */
export function parsePrice(input) {
  const s = String(input ?? '').replace(/[\s  ]/g, '').replace(/₸$/, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n <= PRICE_MAX ? n : null;
}

/** «20:00» → 1200 minutes. «9:05» is fine; «24:00», «12:60», «» are null. */
export function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
}
export const fmtTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

// ---- money ----

/** The discounted price, rounded down to 10 ₸. pct 0 means no discount (the price as is). Throws on anything else out of range. */
export function discounted(price, pct) {
  if (!Number.isInteger(price) || price < 0 || price > PRICE_MAX) throw new RangeError('discounted: price must be an integer 0…100000');
  if (!Number.isInteger(pct) || pct < 0 || pct > PCT_MAX) throw new RangeError('discounted: pct must be an integer 0…90');
  if (pct === 0) return price;
  // integers all the way: price*(100-pct) is exact, one floor division, no float rounding at the .5 edges
  return Math.floor((price * (100 - pct)) / (100 * ROUND_STEP)) * ROUND_STEP;
}

/** Whole tenge with narrow no-break spaces: 1 290 ₸ (never wraps, independent of the browser's locale). */
export function tenge(n) {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (n < 0 ? '−' : '') + s + ' ₸';
}

// ---- rules ----
// A rule: { on: boolean, pct: number, mode: 'always' | 'schedule', days: number[] (0 = Mon), from: 'HH:MM', to: 'HH:MM' }.
// For a window over midnight (22:00–02:00) the day is the day it STARTS: «Пт 22:00–02:00» runs to 02:00 on Saturday.

export function validateRule(rule) {
  const errors = {};
  if (!rule || typeof rule !== 'object') return { ok: false, errors: { rule: 'Нет скидки' } };
  // a stored rule is checked strictly: an integer 1…90, not the lenient field parser («−20», «20 %» are typing, not data)
  if (!Number.isInteger(rule.pct) || rule.pct < PCT_MIN || rule.pct > PCT_MAX) errors.pct = typeof rule.pct === 'string' ? parsePct(rule.pct).error ?? `Целое число от ${PCT_MIN} до ${PCT_MAX}` : `Целое число от ${PCT_MIN} до ${PCT_MAX}`;
  if (rule.mode !== 'always' && rule.mode !== 'schedule') errors.mode = 'Выберите: всегда или по расписанию';
  if (rule.mode === 'schedule') {
    const days = Array.isArray(rule.days) ? rule.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    if (!days.length || days.length !== rule.days.length) errors.days = 'Выберите хотя бы один день';
    const f = parseTime(rule.from), t = parseTime(rule.to);
    if (f === null || t === null) errors.time = 'Время в формате ЧЧ:ММ, например 20:00';
    else if (f === t) errors.time = 'Время «с» и «до» совпадает';
    // over midnight is fine up to the 05:00 business-day turn; «10:00–06:00» is almost surely a typo for 16:00
    else if (f > t && t > DAY_CUTOFF_HOUR * 60) errors.time = `Через полночь — до ${pad(DAY_CUTOFF_HOUR)}:00 самое позднее: в это время начинается новый рабочий день`;
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

export const overMidnight = (rule) => rule?.mode === 'schedule' && parseTime(rule.from) > parseTime(rule.to);

/** Is the rule giving its discount at this moment? Off or broken rules never are. */
export function isActive(rule, date) {
  if (!rule || !rule.on || !validateRule(rule).ok) return false;
  if (rule.mode === 'always') return true;
  const a = almaty(date);
  const f = parseTime(rule.from), t = parseTime(rule.to);
  const has = (d) => rule.days.includes(d);
  if (f < t) return has(a.dow) && a.min >= f && a.min < t;
  return (has(a.dow) && a.min >= f) || (has((a.dow + 6) % 7) && a.min < t);   // over midnight: tail of yesterday's window
}

/** The price a guest sees at this moment. */
export const priceAt = (price, rule, date) => (isActive(rule, date) ? discounted(price, rule.pct) : price);

/** «каждый день 20:00–22:00», «пн, ср, пт 22:00–02:00», «всегда». */
export function describeWhen(rule) {
  if (!rule) return '';
  if (rule.mode === 'always') return 'всегда';
  const d = [...new Set(Array.isArray(rule.days) ? rule.days : [])].sort((a, b) => a - b);
  let days;
  if (d.length === 7) days = 'каждый день';
  else if (d.join() === '0,1,2,3,4') days = 'по будням';
  else if (d.join() === '5,6') days = 'по выходным';
  else if (d.length === 1) days = `в ${DAYS_ACC[d[0]]}`;
  else days = d.map((x) => DAYS_LOWER[x]).join(', ');
  return `${days} ${rule.from}–${rule.to}`;
}
export const describeRule = (rule) => (rule ? `−${Number(rule.pct)}% · ${describeWhen(rule)}` : '');

/**
 * The row's status chip. kind: none | invalid | off | now | today | later.
 * text: the chip («Действует сейчас», «Сегодня с 20:00», «Завтра с 20:00», «Пт с 20:00», «Выключена»); sub: an optional detail («до 22:00»).
 */
export function ruleStatus(rule, date) {
  if (!rule) return { kind: 'none', text: 'Без скидки' };
  if (!validateRule(rule).ok) return { kind: 'invalid', text: 'Ошибка в настройке' };
  if (!rule.on) return { kind: 'off', text: 'Выключена' };
  if (rule.mode === 'always') return { kind: 'now', text: 'Действует сейчас', sub: 'всегда' };
  const a = almaty(date);
  const f = parseTime(rule.from);
  if (isActive(rule, date)) return { kind: 'now', text: 'Действует сейчас', sub: `до ${rule.to}` };
  if (rule.days.includes(a.dow) && a.min < f) return { kind: 'today', text: `Сегодня с ${rule.from}` };
  for (let k = 1; k <= 7; k++) {
    const d = (a.dow + k) % 7;
    if (rule.days.includes(d)) return { kind: 'later', text: k === 1 ? `Завтра с ${rule.from}` : `${DAYS[d]} с ${rule.from}` };
  }
  return { kind: 'invalid', text: 'Ошибка в настройке' };
}

/** A fresh rule for the editor: every day 20:00–22:00, 20 %, on (the owner's example). */
export const defaultRule = () => ({ on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: '20:00', to: '22:00' });

/** Normalise a rule for storage: pct as a number, days sorted and unique. Only call on a valid rule. */
export function cleanRule(rule) {
  return {
    on: !!rule.on,
    pct: rule.pct,
    mode: rule.mode,
    days: [...new Set(rule.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b),
    from: fmtTime(parseTime(rule.from) ?? 1200),
    to: fmtTime(parseTime(rule.to) ?? 1320),
  };
}

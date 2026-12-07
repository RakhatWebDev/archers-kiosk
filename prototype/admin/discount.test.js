// Self-test for discount.js. Runs in the browser (selftest.html) and in Node: `node discount.test.js`
// (try `TZ=America/Los_Angeles node discount.test.js` too: the answers must not change).
// Every check is also a console.assert, so a failure shows in the console of either.

import * as D from './discount.js';

// Almaty time → the UTC moment, built without the local time zone: Almaty = UTC+5.
const at = (y, mo, d, hh, mm) => new Date(Date.UTC(y, mo - 1, d, hh - 5, mm));
// 2026-12-07 is a Monday.
const MON = (hh, mm) => at(2026, 12, 7, hh, mm);
const TUE = (hh, mm) => at(2026, 12, 8, hh, mm);
const SAT = (hh, mm) => at(2026, 12, 12, hh, mm);
const SUN = (hh, mm) => at(2026, 12, 13, hh, mm);
const rule = (o) => ({ on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: '20:00', to: '22:00', ...o });

export function runSelfTest() {
  const results = [];
  const check = (group, name, got, want) => {
    const ok = Object.is(got, want) || JSON.stringify(got) === JSON.stringify(want);
    console.assert(ok, `${group}: ${name} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    results.push({ group, name, ok, got, want });
  };
  const throws = (group, name, fn) => {
    let threw = false;
    try { fn(); } catch { threw = true; }
    check(group, name, threw ? 'throws' : 'no throw', 'throws');
  };

  // ---- rounding: down to 10 ₸ ----
  let g = 'Округление вниз до 10 ₸';
  check(g, '1 290 −20% = 1 032 → 1 030', D.discounted(1290, 20), 1030);
  check(g, '1 390 −20% = 1 112 → 1 110', D.discounted(1390, 20), 1110);
  check(g, '1 190 −15% = 1 011,5 → 1 010', D.discounted(1190, 15), 1010);
  check(g, '1 295 −10% = 1 165,5 → 1 160', D.discounted(1295, 10), 1160);
  check(g, '1 000 −10% = 900 ровно', D.discounted(1000, 10), 900);
  check(g, '650 −33% = 435,5 → 430', D.discounted(650, 33), 430);
  check(g, '1 290 −1% = 1 277,1 → 1 270', D.discounted(1290, 1), 1270);
  check(g, '0 ₸ остаётся 0', D.discounted(0, 20), 0);
  let allOk = true;
  for (let p = 0; p <= 5000; p += 7) for (let q = 1; q <= 90; q += 11) {
    const r = D.discounted(p, q);
    if (r % 10 !== 0 || r > p * (100 - q) / 100 || r <= p * (100 - q) / 100 - 10) allOk = false;
  }
  check(g, 'для всех цен 0…5000 и % 1…90: кратно 10, не выше точной, меньше чем на 10 ниже', allOk, true);

  // ---- 0 / 90 bounds ----
  g = 'Границы 0 и 90 %';
  check(g, '0% — цена без изменений (1 295)', D.discounted(1295, 0), 1295);
  check(g, '90%: 1 290 → 129 → 120', D.discounted(1290, 90), 120);
  throws(g, '91% — ошибка', () => D.discounted(1290, 91));
  throws(g, '−1% — ошибка', () => D.discounted(1290, -1));
  check(g, 'поле: «90» принимается', D.parsePct('90'), { ok: true, value: 90 });
  check(g, 'поле: «1» принимается', D.parsePct('1'), { ok: true, value: 1 });
  check(g, 'поле: «0» — ошибка', D.parsePct('0').ok, false);
  check(g, 'поле: «91» — ошибка', D.parsePct('91').ok, false);

  // ---- invalid input ----
  g = 'Неверный ввод';
  check(g, '« 20 % » → 20', D.parsePct(' 20 % ').value, 20);
  check(g, '«−20» (с минусом) → 20', D.parsePct('−20').value, 20);
  check(g, '«020» → 20', D.parsePct('020').value, 20);
  check(g, '«20,5» — ошибка', D.parsePct('20,5').ok, false);
  check(g, '«20.5» — ошибка', D.parsePct('20.5').ok, false);
  check(g, '«1e1» — ошибка', D.parsePct('1e1').ok, false);
  check(g, '«abc» — ошибка', D.parsePct('abc').ok, false);
  check(g, 'пусто — ошибка', D.parsePct('').error, 'Введите процент');
  check(g, 'null — ошибка', D.parsePct(null).ok, false);
  throws(g, 'цена дробная — ошибка', () => D.discounted(1290.5, 20));
  throws(g, 'цена строкой — ошибка', () => D.discounted('1290', 20));
  throws(g, '% дробный — ошибка', () => D.discounted(1290, 20.5));
  check(g, 'цена «1 290» → 1290', D.parsePrice('1 290'), 1290);
  check(g, 'цена «100001» — нет', D.parsePrice('100001'), null);
  check(g, 'цена «-5» — нет', D.parsePrice('-5'), null);
  check(g, 'время «9:05» → 545', D.parseTime('9:05'), 545);
  check(g, 'время «24:00» — нет', D.parseTime('24:00'), null);
  check(g, 'время «12:60» — нет', D.parseTime('12:60'), null);
  check(g, 'с = до — ошибка в правиле', D.validateRule(rule({ from: '20:00', to: '20:00' })).errors.time, 'Время «с» и «до» совпадает');
  check(g, 'без дней — ошибка в правиле', D.validateRule(rule({ days: [] })).errors.days, 'Выберите хотя бы один день');
  check(g, 'сломанное правило не действует', D.isActive(rule({ days: [] }), MON(21, 0)), false);
  check(g, 'сохранённый pct −20 — правило сломано', D.validateRule(rule({ pct: -20 })).ok, false);
  check(g, 'сохранённый pct «20» строкой — правило сломано', D.validateRule(rule({ pct: '20' })).ok, false);
  check(g, 'сохранённый pct 20.5 — правило сломано', D.validateRule(rule({ pct: 20.5 })).ok, false);
  check(g, 'сломанный pct: не действует и цена без скидки (не падает)', D.priceAt(1290, rule({ pct: -20 }), MON(21, 0)), 1290);
  check(g, 'сломанный pct: статус «Ошибка в настройке»', D.ruleStatus(rule({ pct: '20' }), MON(21, 0)).kind, 'invalid');
  check(g, 'дни не массивом — правило сломано, описание не падает', [D.validateRule(rule({ days: 5 })).ok, D.describeWhen(rule({ days: 5 }))], [false, ' 20:00–22:00']);
  check(g, 'выключенное правило не действует', D.isActive(rule({ on: false }), MON(21, 0)), false);
  check(g, 'выключенное: статус «Выключена»', D.ruleStatus(rule({ on: false }), MON(21, 0)).text, 'Выключена');

  // ---- an ordinary window 20:00–22:00 ----
  g = 'Окно 20:00–22:00 каждый день';
  const daily = rule();
  check(g, '19:59 — ещё нет', D.isActive(daily, MON(19, 59)), false);
  check(g, '20:00 — действует', D.isActive(daily, MON(20, 0)), true);
  check(g, '21:59 — действует', D.isActive(daily, MON(21, 59)), true);
  check(g, '22:00 — уже нет', D.isActive(daily, MON(22, 0)), false);
  check(g, 'цена в 21:00: 1 290 → 1 030', D.priceAt(1290, daily, MON(21, 0)), 1030);
  check(g, 'цена в 19:00: 1 290', D.priceAt(1290, daily, MON(19, 0)), 1290);
  check(g, 'статус в 21:00', D.ruleStatus(daily, MON(21, 0)), { kind: 'now', text: 'Действует сейчас', sub: 'до 22:00' });
  check(g, 'статус в 12:00', D.ruleStatus(daily, MON(12, 0)).text, 'Сегодня с 20:00');
  check(g, 'статус в 23:00', D.ruleStatus(daily, MON(23, 0)).text, 'Завтра с 20:00');
  check(g, 'описание', D.describeRule(daily), '−20% · каждый день 20:00–22:00');

  // ---- over midnight ----
  g = 'Окно через полночь 22:00–02:00';
  const fri = rule({ days: [4], from: '22:00', to: '02:00' });   // Friday night
  const FRI = (hh, mm) => at(2026, 12, 11, hh, mm);
  check(g, 'пт 21:59 — нет', D.isActive(fri, FRI(21, 59)), false);
  check(g, 'пт 22:00 — да', D.isActive(fri, FRI(22, 0)), true);
  check(g, 'пт 23:59 — да', D.isActive(fri, FRI(23, 59)), true);
  check(g, 'сб 00:00 — да (хвост пятницы)', D.isActive(fri, SAT(0, 0)), true);
  check(g, 'сб 01:59 — да', D.isActive(fri, SAT(1, 59)), true);
  check(g, 'сб 02:00 — нет', D.isActive(fri, SAT(2, 0)), false);
  check(g, 'сб 22:00 — нет (суббота не выбрана)', D.isActive(fri, SAT(22, 0)), false);
  check(g, 'пт 01:00 — нет (четверг не выбран)', D.isActive(fri, FRI(1, 0)), false);
  check(g, 'признак «через полночь»', D.overMidnight(fri), true);
  check(g, '22:00–05:00 — можно (до начала рабочего дня)', D.validateRule(rule({ from: '22:00', to: '05:00' })).ok, true);
  check(g, '22:00–05:01 — ошибка (позже 05:00)', D.validateRule(rule({ from: '22:00', to: '05:01' })).ok, false);
  check(g, '10:00–06:00 — ошибка (опечатка вместо 16:00)', D.validateRule(rule({ from: '10:00', to: '06:00' })).ok, false);
  check(g, 'статус сб 00:30', D.ruleStatus(fri, SAT(0, 30)).sub, 'до 02:00');
  check(g, 'статус пн 12:00 → «Пт с 22:00»', D.ruleStatus(fri, MON(12, 0)).text, 'Пт с 22:00');

  // ---- day of week at 23:59 / 00:00 Almaty ----
  g = 'День недели на стыке 23:59 / 00:00 (Алматы)';
  check(g, 'пн 23:59 → понедельник', D.almaty(MON(23, 59)).dow, 0);
  check(g, 'вт 00:00 → вторник', D.almaty(TUE(0, 0)).dow, 1);
  check(g, 'вс 23:59 → воскресенье', D.almaty(SUN(23, 59)).dow, 6);
  check(g, 'пн 00:00 → понедельник', D.almaty(MON(0, 0)).dow, 0);
  const monOnly = rule({ days: [0], from: '00:00', to: '23:59' });
  check(g, 'правило «пн 00:00–23:59»: пн 00:00 — да', D.isActive(monOnly, MON(0, 0)), true);
  check(g, '… пн 23:58 — да', D.isActive(monOnly, MON(23, 58)), true);
  check(g, '… пн 23:59 — нет («до» не включается)', D.isActive(monOnly, MON(23, 59)), false);
  check(g, '… вт 00:00 — нет', D.isActive(monOnly, TUE(0, 0)), false);
  check(g, '… вс 23:59 — нет', D.isActive(monOnly, SUN(23, 59)), false);
  check(g, '23:59 Алматы = 18:59 UTC', D.almaty(new Date(Date.UTC(2026, 11, 7, 18, 59))).hm, '23:59');
  check(g, 'рабочий день: вт 04:59 → ещё понедельник', D.bizDay(TUE(4, 59)), '2026-12-07');
  check(g, 'рабочий день: вт 05:00 → вторник', D.bizDay(TUE(5, 0)), '2026-12-08');

  // ---- a computer in another time zone ----
  g = 'Компьютер в другом часовом поясе';
  const moments = [MON(23, 59), TUE(0, 0), SAT(1, 0), MON(20, 30), TUE(4, 59)];
  const answer = () => moments.map((m) => [D.almaty(m).ymd, D.almaty(m).hm, D.almaty(m).dow, D.isActive(daily, m), D.isActive(fri, m), D.bizDay(m), D.ruleStatus(daily, m).text]);
  const before = answer();
  // Pretend to be a computer in New York (UTC−5) and then in Tokyo (UTC+9): every local getter lies.
  const P = Date.prototype;
  const names = ['getHours', 'getMinutes', 'getDay', 'getDate', 'getMonth', 'getFullYear', 'getTimezoneOffset'];
  const saved = names.map((n) => P[n]);
  for (const shift of [-5 * 60, 9 * 60]) {
    const fake = (fn) => function () { return fn(new Date(this.getTime() + shift * 60000)); };
    P.getHours = fake((d) => d.getUTCHours()); P.getMinutes = fake((d) => d.getUTCMinutes());
    P.getDay = fake((d) => d.getUTCDay()); P.getDate = fake((d) => d.getUTCDate());
    P.getMonth = fake((d) => d.getUTCMonth()); P.getFullYear = fake((d) => d.getUTCFullYear());
    P.getTimezoneOffset = () => -shift;
    let after;
    try { after = answer(); } finally { names.forEach((n, i) => (P[n] = saved[i])); }
    check(g, `как будто UTC${shift >= 0 ? '+' : '−'}${Math.abs(shift / 60)}: ответы те же`, after, before);
  }
  check(g, `часовой пояс этого компьютера: смещение ${-new Date().getTimezoneOffset() / 60} ч — ответ про пн 23:59 Алматы`, D.almaty(MON(23, 59)).hm + ' ' + D.DAYS[D.almaty(MON(23, 59)).dow], '23:59 Пн');

  // ---- formatting ----
  g = 'Формат';
  check(g, '1290 → «1 290 ₸»', D.tenge(1290), '1 290 ₸');
  check(g, '650 → «650 ₸»', D.tenge(650), '650 ₸');
  check(g, 'пн, ср, пт', D.describeWhen(rule({ days: [4, 0, 2] })), 'пн, ср, пт 20:00–22:00');
  check(g, 'по будням', D.describeWhen(rule({ days: [0, 1, 2, 3, 4] })), 'по будням 20:00–22:00');
  check(g, 'всегда', D.describeRule({ on: true, pct: 15, mode: 'always', days: [], from: '20:00', to: '22:00' }), '−15% · всегда');

  return results;
}

// Node: print and exit non-zero on a failure.
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('discount.test.js')) {
  const r = runSelfTest();
  const bad = r.filter((x) => !x.ok);
  for (const x of bad) console.log('FAIL', x.group, '—', x.name, 'got', JSON.stringify(x.got), 'want', JSON.stringify(x.want));
  console.log(`${r.length - bad.length}/${r.length} passed (TZ=${process.env.TZ ?? 'system'}, offset ${-new Date().getTimezoneOffset() / 60} h)`);
  process.exitCode = bad.length ? 1 : 0;
}

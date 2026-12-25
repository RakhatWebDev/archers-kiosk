// A port of prototype/admin/discount.test.js (every check is its own test) plus the shared vectors that db-check
// runs against the SQL functions. Times are built in UTC: the answers must not depend on the machine's time zone.
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as D from './discount'
import V from './discount.vectors.json'

// Almaty time → the UTC moment: Almaty = UTC+5. 2026-12-07 is a Monday.
const at = (y: number, mo: number, d: number, hh: number, mm: number) => Date.UTC(y, mo - 1, d, hh - 5, mm)
const MON = (hh: number, mm: number) => at(2026, 12, 7, hh, mm)
const TUE = (hh: number, mm: number) => at(2026, 12, 8, hh, mm)
const FRI = (hh: number, mm: number) => at(2026, 12, 11, hh, mm)
const SAT = (hh: number, mm: number) => at(2026, 12, 12, hh, mm)
const SUN = (hh: number, mm: number) => at(2026, 12, 13, hh, mm)
const rule = (o: Partial<Record<keyof D.Rule, unknown>> = {}) =>
  ({ on: true, pct: 20, mode: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 1320, ...o }) as D.Rule

const check = (name: string, got: () => unknown, want: unknown) => it(name, () => expect(got()).toEqual(want))
const throws = (name: string, fn: () => unknown) => it(name, () => expect(fn).toThrow())

describe('Округление вниз до 10 ₸', () => {
  check('1 290 −20% = 1 032 → 1 030', () => D.discounted(1290, 20), 1030)
  check('1 390 −20% = 1 112 → 1 110', () => D.discounted(1390, 20), 1110)
  check('1 190 −15% = 1 011,5 → 1 010', () => D.discounted(1190, 15), 1010)
  check('1 295 −10% = 1 165,5 → 1 160', () => D.discounted(1295, 10), 1160)
  check('1 000 −10% = 900 ровно', () => D.discounted(1000, 10), 900)
  check('650 −33% = 435,5 → 430', () => D.discounted(650, 33), 430)
  check('1 290 −1% = 1 277,1 → 1 270', () => D.discounted(1290, 1), 1270)
  check('0 ₸ остаётся 0', () => D.discounted(0, 20), 0)
  it('для всех цен 0…5000 и % 1…90: кратно 10, не выше точной, меньше чем на 10 ниже', () => {
    for (let p = 0; p <= 5000; p += 7) for (let q = 1; q <= 90; q += 11) {
      const r = D.discounted(p, q)
      expect(r % 10).toBe(0)
      expect(r).toBeLessThanOrEqual((p * (100 - q)) / 100)
      expect(r).toBeGreaterThan((p * (100 - q)) / 100 - 10)
    }
  })
  it('совпадает с формулой SQL (p*(100-pct))/1000*10 для всех цен 0…3000 и % 0…90', () => {
    const sql = (p: number, q: number) => (q >= 1 && q <= 90 ? Math.trunc((p * (100 - q)) / 1000) * 10 : p)
    for (let p = 0; p <= 3000; p += 1) for (let q = 0; q <= 90; q += 3) if (D.discounted(p, q) !== sql(p, q)) expect([p, q]).toBe('equal')
  })
})

describe('Границы 0 и 90 %', () => {
  check('0% — цена без изменений (1 295)', () => D.discounted(1295, 0), 1295)
  check('90%: 1 290 → 129 → 120', () => D.discounted(1290, 90), 120)
  throws('91% — ошибка', () => D.discounted(1290, 91))
  throws('−1% — ошибка', () => D.discounted(1290, -1))
  throws('цена выше 100 000 — ошибка', () => D.discounted(100001, 10))
  check('поле: «90» принимается', () => D.parsePct('90'), { ok: true, value: 90 })
  check('поле: «1» принимается', () => D.parsePct('1'), { ok: true, value: 1 })
  check('поле: «0» — ошибка', () => D.parsePct('0').ok, false)
  check('поле: «91» — ошибка', () => D.parsePct('91').ok, false)
})

describe('Неверный ввод', () => {
  const value = (s: unknown) => { const r = D.parsePct(s); return r.ok ? r.value : null }
  check('« 20 % » → 20', () => value(' 20 % '), 20)
  check('«−20» (с минусом) → 20', () => value('−20'), 20)
  check('«020» → 20', () => value('020'), 20)
  check('«20,5» — ошибка', () => D.parsePct('20,5').ok, false)
  check('«20.5» — ошибка', () => D.parsePct('20.5').ok, false)
  check('«1e1» — ошибка', () => D.parsePct('1e1').ok, false)
  check('«abc» — ошибка', () => D.parsePct('abc').ok, false)
  check('пусто — ошибка', () => D.parsePct(''), { ok: false, error: 'Введите процент' })
  check('null — ошибка', () => D.parsePct(null).ok, false)
  throws('цена дробная — ошибка', () => D.discounted(1290.5, 20))
  throws('цена строкой — ошибка', () => D.discounted('1290' as unknown as number, 20))
  throws('% дробный — ошибка', () => D.discounted(1290, 20.5))
  check('цена «1 290» → 1290', () => D.parsePrice('1 290'), 1290)
  check('цена «1 290 ₸» (узкий пробел) → 1290', () => D.parsePrice('1 290 ₸'), 1290)
  check('цена «100001» — нет', () => D.parsePrice('100001'), null)
  check('цена «-5» — нет', () => D.parsePrice('-5'), null)
  check('время «9:05» → 545', () => D.parseTime('9:05'), 545)
  check('время «24:00» — нет', () => D.parseTime('24:00'), null)
  check('время «12:60» — нет', () => D.parseTime('12:60'), null)
  check('время 545 → «09:05»', () => D.fmtTime(545), '09:05')
  check('конец в полночь (0 или 1440) → «24:00», не «00:00»', () => [D.fmtEnd(0), D.fmtEnd(1440)], ['24:00', '24:00'])
  check('конец в другое время — как fmtTime', () => [D.fmtEnd(120), D.fmtEnd(1350), D.fmtEnd(300)], ['02:00', '22:30', '05:00'])
  check('начало в полночь остаётся «00:00»', () => D.fmtTime(0), '00:00')
  check('скидка до полуночи: «каждый день 20:00–24:00», статус «до 24:00»', () => {
    const r = rule({ days: [0, 1, 2, 3, 4, 5, 6], from: 1200, to: 0 })
    return [D.describeWhen(r), D.ruleStatus(r, MON(21, 0)).sub]
  }, ['каждый день 20:00–24:00', 'до 24:00'])
  check('с = до — ошибка в правиле', () => D.validateRule(rule({ from: 1200, to: 1200 })).errors.time, 'Время «с» и «до» совпадает')
  check('время не числом — ошибка в правиле', () => D.validateRule(rule({ from: '20:00' })).errors.time, 'Время в формате ЧЧ:ММ, например 20:00')
  check('время 1440 — ошибка в правиле', () => D.validateRule(rule({ to: 1440 })).ok, false)
  check('без дней — ошибка в правиле', () => D.validateRule(rule({ days: [] })).errors.days, 'Выберите хотя бы один день')
  check('день 7 — ошибка в правиле', () => D.validateRule(rule({ days: [0, 7] })).ok, false)
  check('сломанное правило не действует', () => D.isActive(rule({ days: [] }), MON(21, 0)), false)
  check('сохранённый pct −20 — правило сломано', () => D.validateRule(rule({ pct: -20 })).ok, false)
  check('сохранённый pct «20» строкой — правило сломано', () => D.validateRule(rule({ pct: '20' })).ok, false)
  check('сохранённый pct 20.5 — правило сломано', () => D.validateRule(rule({ pct: 20.5 })).ok, false)
  check('сломанный pct: не действует и цена без скидки (не падает)', () => D.priceAt(1290, rule({ pct: -20 }), MON(21, 0)), 1290)
  check('сломанный pct: статус «Ошибка в настройке»', () => D.ruleStatus(rule({ pct: '20' }), MON(21, 0)).kind, 'invalid')
  check('дни не массивом — правило сломано, описание не падает', () => [D.validateRule(rule({ days: 5 })).ok, D.describeWhen(rule({ days: 5 }))], [false, ' 20:00–22:00'])
  check('режим неизвестен — ошибка в правиле', () => D.validateRule(rule({ mode: 'sometimes' })).errors.mode, 'Выберите: всегда или по расписанию')
  check('не правило — ошибка', () => D.validateRule(null).ok, false)
  check('выключенное правило не действует', () => D.isActive(rule({ on: false }), MON(21, 0)), false)
  check('выключенное: статус «Выключена»', () => D.ruleStatus(rule({ on: false }), MON(21, 0)).text, 'Выключена')
  check('нет правила: статус «Без скидки»', () => D.ruleStatus(null, MON(21, 0)), { kind: 'none', text: 'Без скидки' })
})

describe('Окно 20:00–22:00 каждый день', () => {
  const daily = rule()
  check('19:59 — ещё нет', () => D.isActive(daily, MON(19, 59)), false)
  check('20:00 — действует', () => D.isActive(daily, MON(20, 0)), true)
  check('21:59 — действует', () => D.isActive(daily, MON(21, 59)), true)
  check('22:00 — уже нет', () => D.isActive(daily, MON(22, 0)), false)
  check('цена в 21:00: 1 290 → 1 030', () => D.priceAt(1290, daily, MON(21, 0)), 1030)
  check('цена в 19:00: 1 290', () => D.priceAt(1290, daily, MON(19, 0)), 1290)
  check('статус в 21:00', () => D.ruleStatus(daily, MON(21, 0)), { kind: 'now', text: 'Действует сейчас', sub: 'до 22:00' })
  check('статус в 12:00', () => D.ruleStatus(daily, MON(12, 0)).text, 'Сегодня с 20:00')
  check('статус в 23:00', () => D.ruleStatus(daily, MON(23, 0)).text, 'Завтра с 20:00')
  check('описание', () => D.describeRule(daily), '−20% · каждый день 20:00–22:00')
  check('«всегда»: статус', () => D.ruleStatus(rule({ mode: 'always', days: [] }), MON(3, 0)), { kind: 'now', text: 'Действует сейчас', sub: 'всегда' })
  check('«всегда» действует и без дней', () => D.isActive(rule({ mode: 'always', days: [] }), SUN(4, 59)), true)
})

describe('Окно через полночь 22:00–02:00', () => {
  const fri = rule({ days: [4], from: 1320, to: 120 }) // Friday night
  check('пт 21:59 — нет', () => D.isActive(fri, FRI(21, 59)), false)
  check('пт 22:00 — да', () => D.isActive(fri, FRI(22, 0)), true)
  check('пт 23:59 — да', () => D.isActive(fri, FRI(23, 59)), true)
  check('сб 00:00 — да (хвост пятницы)', () => D.isActive(fri, SAT(0, 0)), true)
  check('сб 01:59 — да', () => D.isActive(fri, SAT(1, 59)), true)
  check('сб 02:00 — нет', () => D.isActive(fri, SAT(2, 0)), false)
  check('сб 22:00 — нет (суббота не выбрана)', () => D.isActive(fri, SAT(22, 0)), false)
  check('пт 01:00 — нет (четверг не выбран)', () => D.isActive(fri, FRI(1, 0)), false)
  check('признак «через полночь»', () => D.overMidnight(fri), true)
  check('подсказка «через полночь» для 22:00–02:00', () => D.runsPastMidnight(fri), true)
  check('20:00–00:00 кончается в 24:00 того же дня — без подсказки', () => D.runsPastMidnight(rule({ from: 1200, to: 0 })), false)
  check('22:00–05:00 — можно (до начала рабочего дня)', () => D.validateRule(rule({ from: 1320, to: 300 })).ok, true)
  check('22:00–05:01 — ошибка (позже 05:00)', () => D.validateRule(rule({ from: 1320, to: 301 })).ok, false)
  check('10:00–06:00 — ошибка (опечатка вместо 16:00)', () => D.validateRule(rule({ from: 600, to: 360 })).ok, false)
  check('20:00 «до закрытия»: слова, статус, без «через полночь»', () => {
    const till = rule({ to: D.TILL_CLOSING })
    return [D.describeWhen(till), D.ruleStatus(till, MON(21, 0)).sub, D.runsPastMidnight(till), D.isActive(till, SAT(4, 59)), D.isActive(till, SAT(5, 0))]
  }, ['каждый день с 20:00 до закрытия', 'до закрытия', false, true, false])
  check('статус сб 00:30', () => D.ruleStatus(fri, SAT(0, 30)).sub, 'до 02:00')
  check('статус пн 12:00 → «Пт с 22:00»', () => D.ruleStatus(fri, MON(12, 0)).text, 'Пт с 22:00')
  const sun = rule({ days: [6], from: 1320, to: 120 })
  check('вс 22:00–02:00: пн 01:00 — да (через неделю: вс → пн)', () => D.isActive(sun, at(2026, 12, 14, 1, 0)), true)
  check('вс 22:00–02:00: пн 02:00 — нет', () => D.isActive(sun, at(2026, 12, 14, 2, 0)), false)
})

describe('День недели на стыке 23:59 / 00:00 (Алматы)', () => {
  check('пн 23:59 → понедельник', () => D.almaty(MON(23, 59)).dow, 0)
  check('вт 00:00 → вторник', () => D.almaty(TUE(0, 0)).dow, 1)
  check('вс 23:59 → воскресенье', () => D.almaty(SUN(23, 59)).dow, 6)
  check('пн 00:00 → понедельник', () => D.almaty(MON(0, 0)).dow, 0)
  const monOnly = rule({ days: [0], from: 0, to: 1439 })
  check('правило «пн 00:00–23:59»: пн 00:00 — да', () => D.isActive(monOnly, MON(0, 0)), true)
  check('… пн 23:58 — да', () => D.isActive(monOnly, MON(23, 58)), true)
  check('… пн 23:59 — нет («до» не включается)', () => D.isActive(monOnly, MON(23, 59)), false)
  check('… вт 00:00 — нет', () => D.isActive(monOnly, TUE(0, 0)), false)
  check('… вс 23:59 — нет', () => D.isActive(monOnly, SUN(23, 59)), false)
  check('23:59 Алматы = 18:59 UTC', () => D.almaty(Date.UTC(2026, 11, 7, 18, 59)).hm, '23:59')
  check('рабочий день: вт 04:59 → ещё понедельник', () => D.bizDay(TUE(4, 59)), '2026-12-07')
  check('рабочий день: вт 05:00 → вторник', () => D.bizDay(TUE(5, 0)), '2026-12-08')
  check('almatyMoment: пт 22:00 той же недели', () => D.almatyMoment(MON(12, 0), 4, 1320), FRI(22, 0))
  throws('almaty: не дата — ошибка', () => D.almaty(NaN))
})

describe('Компьютер в другом часовом поясе', () => {
  const daily = rule()
  const fri = rule({ days: [4], from: 1320, to: 120 })
  const moments = [MON(23, 59), TUE(0, 0), SAT(1, 0), MON(20, 30), TUE(4, 59)]
  const answer = () => moments.map((m) => [D.almaty(m).ymd, D.almaty(m).hm, D.almaty(m).dow, D.isActive(daily, m), D.isActive(fri, m), D.bizDay(m), D.ruleStatus(daily, m).text])
  const before = answer()
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })
  for (const tz of ['America/New_York', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Asia/Almaty']) {
    it(`TZ=${tz}: ответы те же`, () => {
      vi.stubEnv('TZ', tz)
      expect(answer()).toEqual(before)
    })
  }
  for (const shift of [-5 * 60, 9 * 60]) {
    it(`местные геттеры лгут (UTC${shift >= 0 ? '+' : '−'}${Math.abs(shift / 60)}): ответы те же`, () => {
      const P = Date.prototype
      const fake = (get: (d: Date) => number) => function (this: Date) { return get(new Date(this.getTime() + shift * 60000)) }
      vi.spyOn(P, 'getHours').mockImplementation(fake((d) => d.getUTCHours()))
      vi.spyOn(P, 'getMinutes').mockImplementation(fake((d) => d.getUTCMinutes()))
      vi.spyOn(P, 'getDay').mockImplementation(fake((d) => d.getUTCDay()))
      vi.spyOn(P, 'getDate').mockImplementation(fake((d) => d.getUTCDate()))
      vi.spyOn(P, 'getMonth').mockImplementation(fake((d) => d.getUTCMonth()))
      vi.spyOn(P, 'getFullYear').mockImplementation(fake((d) => d.getUTCFullYear()))
      vi.spyOn(P, 'getTimezoneOffset').mockImplementation(() => -shift)
      expect(answer()).toEqual(before)
    })
  }
})

describe('Формат и хранение', () => {
  check('пн, ср, пт', () => D.describeWhen(rule({ days: [4, 0, 2] })), 'пн, ср, пт 20:00–22:00')
  check('по будням', () => D.describeWhen(rule({ days: [0, 1, 2, 3, 4] })), 'по будням 20:00–22:00')
  check('по выходным', () => D.describeWhen(rule({ days: [6, 5] })), 'по выходным 20:00–22:00')
  check('в пятницу', () => D.describeWhen(rule({ days: [4], from: 1320, to: 120 })), 'в пятницу 22:00–02:00')
  check('всегда', () => D.describeRule({ on: true, pct: 15, mode: 'always', days: [], from: 1200, to: 1320 }), '−15% · всегда')
  check('правило по умолчанию: каждый день 20:00–22:00, 20 %', () => [D.validateRule(D.defaultRule()).ok, D.describeRule(D.defaultRule())], [true, '−20% · каждый день 20:00–22:00'])
  check('cleanRule: дни по порядку без повторов', () => D.cleanRule(rule({ days: [4, 0, 4, 2] })).days, [0, 2, 4])
  check('строка таблицы → правило', () => D.ruleFromRow({ enabled: false, pct: 15, mode: 'schedule', days: [4], from_min: 1320, to_min: 120 }),
    { on: false, pct: 15, mode: 'schedule', days: [4], from: 1320, to: 120 })
  check('правило → строка таблицы → правило', () => D.ruleFromRow(D.ruleToRow(rule({ days: [1] }))), rule({ days: [1] }))
})

describe('Общие векторы (те же гоняет db-check против SQL)', () => {
  for (const [p, q, want] of V.discounted) check(`discounted(${p}, ${q}) = ${want}`, () => D.discounted(p, q), want)
  for (const w of V.windows) {
    check(`окно: ${w.name} → ${w.pct}%`, () => (D.isActive(w.rule as D.Rule, Date.parse(w.at)) ? w.rule.pct : 0), w.pct)
    it(`окно: ${w.name} — правило проходит проверку`, () => expect(D.validateRule(w.rule).ok).toBe(true))
  }
  for (const b of V.bizDay) check(`bizDay(${b.at}) = ${b.day}`, () => D.bizDay(Date.parse(b.at)), b.day)
  for (const a of V.acceptanceTime) {
    check(`acceptanceTime: ${a.name}`, () => {
      const t = D.acceptanceTime(a.at === null ? null : Date.parse(a.at), Date.parse(a.now))
      return [t, D.bizDay(t)]
    }, [Date.parse(a.use), a.day])
  }
})

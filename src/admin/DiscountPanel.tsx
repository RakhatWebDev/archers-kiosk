// The discount editor for one drink or many (a category, a selection): %, always or on a schedule in Almaty time,
// live prices, the guest's card, and for many drinks a summary of what changes. Saving is one set_discount call.
// The same editor makes «Скидка на все напитки» (shop): one rule beside the drinks' own, saved by set_shop_discount.
import { useRef, useState } from 'react'
import { tenge, type Product } from '../data'
import {
  DAYS, TILL_CLOSING, almaty, cleanRule, defaultRule, defaultShopRule, describeRule, describeWhen, discounted, fmtTime, isActive, parsePct,
  runsPastMidnight, parseTime, ruleStatus, tillClosing, validateRule, type Rule,
} from '../discount'
import { neverCloses, type Hours } from '../hours'
import { neverOpenIn } from '../adminMath'
import { Face, Tile } from '../next/Podium'
import { OpenFrom, OpenTill } from './Times'
import { nDat, nDrinks, nGen, nPrices, useModalKeys, type AskFn } from './ui'

const ALL = [0, 1, 2, 3, 4, 5, 6]
const key = (r: Rule | null | undefined) => (r ? JSON.stringify(cleanRule(r)) : 'null')
const ruleText = (r: Rule) => `${describeRule(r)}${r.on ? '' : ' (выключена)'}`

export function StatusChip({ rule, now }: { rule: Rule | null | undefined; now: number }) {
  const st = ruleStatus(rule, now)
  return <span className={`a-st a-st-${st.kind}`}>{st.text}{st.sub && st.sub !== 'всегда' ? ` · ${st.sub}` : ''}</span>
}

export type PanelProps = {
  products: Product[]
  kicker?: string
  /** «Скидка на все напитки»: its rule, null = none yet, and the opening hours it is checked against. products: the whole menu. */
  shop?: { rule: Rule | null; hours: Hours | null }
  now: number
  ask: AskFn
  onClose: () => void
  /** Saves (rule null = delete; ids: whose, of the shop's all) and resolves true when the server took it. */
  onSave: (ids: string[], rule: Rule | null, text: string) => Promise<boolean>
}

export default function DiscountPanel({ products, kicker, shop, now, ask, onClose, onSave }: PanelProps) {
  const one = !shop && products.length === 1 ? products[0] : null
  const saved = (p: Product) => (shop ? shop.rule ?? undefined : p.disc)
  const first = shop ? shop.rule ?? undefined : products.find((p) => p.disc)?.disc
  const allSame = products.every((p) => key(saved(p)) === key(first))
  const base = (one ? first : allSame ? first : undefined) ?? (shop ? defaultShopRule() : defaultRule())
  const existing = !!(shop ? shop.rule : one?.disc)
  // the switch starts where the other fields do: from the shared rule (one drink, or several with the same rule)
  const [on, setOn] = useState(base === first && first ? first.on : true)
  const [pct, setPct] = useState(String(base.pct))
  const [mode, setMode] = useState<Rule['mode']>(base.mode)
  const [days, setDays] = useState<number[]>(base.mode === 'schedule' ? [...base.days] : ALL)
  const [from, setFrom] = useState(fmtTime(base.from))
  const [to, setTo] = useState(fmtTime(base.to))
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLElement>(null)
  useModalKeys(box, onClose)

  const p = parsePct(pct)
  const draft = { on, pct: p.ok ? p.value : pct, mode, days, from: parseTime(from) ?? NaN, to: parseTime(to) ?? NaN } as Rule
  const v = validateRule(draft)
  const rule = v.ok ? cleanRule(draft) : null
  const pctErr = p.ok || (!tried && pct.trim() === '') ? '' : p.ok ? '' : p.error
  const sched = mode === 'schedule'
  const ids = products.map((x) => x.id)
  const many = !one
  const name = shop ? 'Скидка на все напитки' : one ? one.name.ru : nGen(products.length)

  async function save() {
    setTried(true)
    if (!rule) return
    const ex = products[0].sizes[0].price
    if (rule.on && rule.pct > 50 && !(await ask({
      title: `Скидка ${rule.pct}% — это очень много`,
      text: `${products[0].name.ru}: ${tenge(ex)} → ${tenge(discounted(ex, rule.pct))}${many ? ` (и ещё ${nDrinks(products.length - 1)})` : ''}. Сохранить?`,
      yes: 'Сохранить',
    }))) return
    const changed = products.filter((x) => key(saved(x)) !== key(rule)).map((x) => x.id)
    if (!changed.length) return onClose()
    setBusy(true)
    const ok = await onSave(changed, rule, `${many && !shop ? `Скидка для ${name}` : name}: ${ruleText(rule)}`)
    setBusy(false)
    if (ok) onClose()
  }
  async function remove() {
    setBusy(true)
    const ok = await onSave(ids, null, `${name}: скидка удалена`)
    setBusy(false)
    if (ok) onClose()
  }
  /** An end the new start has reached goes to «закрытия»: 20:00–19:00 would be a discount for 23 hours. */
  const pickFrom = (hm: string) => {
    const end = parseTime(to) ?? 0
    setFrom(hm)
    if (end > TILL_CLOSING && end <= (parseTime(hm) ?? 0)) setTo(fmtTime(TILL_CLOSING))
  }
  const toggleDay = (d: number) => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d].sort()))

  const a = almaty(now)
  const st = rule && ruleStatus(rule, now)
  const own = products.filter((x) => x.disc?.on)
  const replaced = many && !shop ? products.filter((x) => x.disc && key(x.disc) !== key(rule)) : []
  const offToday = products.filter((x) => x.off)
  const ex = products[0].sizes[0].price
  const exact = p.ok ? (ex * (100 - p.value)) / 100 : null
  const showPct = p.ok && on ? p.value : 0
  const nSizes = products.reduce((s, x) => s + x.sizes.length, 0)

  return (
    <>
      <div className="a-scrim" onClick={onClose} />
      <aside ref={box} className="a-panel" role="dialog" aria-modal="true" aria-labelledby="a-panel-title">
        <div className="a-p-head">
          {one && <Face p={one} />}
          <div>
            <p className="a-p-kicker">{one || shop ? 'Скидка' : (kicker ?? 'Скидка для выбранных')}</p>
            <h2 id="a-panel-title">{shop ? 'На все напитки' : one ? one.name.ru : nDrinks(products.length)}</h2>
          </div>
          <button type="button" className="a-close" onClick={onClose} aria-label="Закрыть">×</button>
        </div>
        <div className="a-p-body">
          <div className="a-p-sec">
            <button type="button" role="switch" aria-checked={on} className="a-switch" onClick={() => setOn(!on)}>
              <span className="a-track"><span className="a-knob" /></span>
              <span className="a-lbl">{on ? 'Скидка включена' : 'Скидка выключена'}</span>
            </button>
            <p className="a-hint">Выключенная скидка не удаляется: её можно включить одним нажатием, {shop ? 'в том числе вверху «Меню»' : 'в том числе из списка'}.</p>
          </div>

          <div className="a-p-sec">
            <h3 id="a-pct-lbl">Размер скидки</h3>
            <div className="a-pct-row">
              <div className="a-pct-box">
                <input id="a-pct" inputMode="numeric" enterKeyHint="done" autoComplete="off" maxLength={4} value={pct} autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  aria-labelledby="a-pct-lbl" aria-describedby="a-pct-err" aria-invalid={pctErr ? true : undefined}
                  onChange={(e) => setPct(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    // many drinks: Enter only leaves the field, so a whole category is never overwritten by a reflex
                    if (many) e.currentTarget.blur(); else void save()
                  }} />
                <span aria-hidden="true">%</span>
              </div>
              {[10, 15, 20, 25, 30].map((n) => (
                <button key={n} type="button" className="a-chip" aria-pressed={p.ok && p.value === n} onClick={() => setPct(String(n))}>{n}%</button>
              ))}
            </div>
            <p className="a-err" id="a-pct-err" role="alert">{pctErr}</p>
            <div className={many ? 'a-prev-scroll' : ''}>
              <table className="a-prev" aria-label="Цены со скидкой">
                <tbody>
                  {products.flatMap((x) => [
                    ...(many ? [<tr key={x.id} className="a-dname"><td colSpan={5}>{x.name.ru}{x.off && <span className="a-muted"> · сегодня нет</span>}</td></tr>] : []),
                    ...x.sizes.map((s, i) => {
                      const nw = p.ok ? discounted(s.price, p.value) : null
                      return (
                        <tr key={`${x.id}-${i}`}>
                          <td className="a-sz">{s.ml ? `${s.ml} мл` : 'Цена'}</td>
                          <td className="a-old">{tenge(s.price)}</td>
                          <td className="a-arrow">→</td>
                          <td className="a-new">{nw === null ? '—' : tenge(nw)}</td>
                          <td className="a-save">{nw === null ? '' : `−${tenge(s.price - nw)}`}</td>
                        </tr>
                      )
                    }),
                  ])}
                </tbody>
              </table>
            </div>
            <p className="a-hint">
              Цена со скидкой округляется вниз до 10 ₸, в пользу гостя; скидка только на напиток, добавки по полной цене.
              {exact !== null && p.ok && <> Например: <span className="a-nobr">{tenge(ex)} − {p.value}% = {String(exact).replace('.', ',')}</span> → <b className="a-nobr">{tenge(discounted(ex, p.value))}</b>.</>}
            </p>
          </div>

          <div className="a-p-sec">
            <h3>Когда действует</h3>
            <div className="a-seg" role="group" aria-label="Когда действует">
              <button type="button" aria-pressed={mode === 'always'} onClick={() => setMode('always')}>Всегда</button>
              <button type="button" aria-pressed={sched} onClick={() => setMode('schedule')}>По расписанию</button>
            </div>
            {sched && (
              <div className="a-sched">
                <div className="a-days" role="group" aria-label="Дни недели">
                  {DAYS.map((d, i) => <button key={d} type="button" className="a-chip" aria-pressed={days.includes(i)} onClick={() => toggleDay(i)}>{d}</button>)}
                  <button type="button" className="a-chip a-every" aria-pressed={days.length === 7} onClick={() => setDays(days.length === 7 ? [] : ALL)}>Каждый день</button>
                </div>
                <p className="a-err" role="alert">{v.errors.days ?? ''}</p>
                <div className="a-time-row">
                  <label>С<OpenFrom value={from} label="С (время Алматы)" bad={!!v.errors.time} says="a-time-err" onPick={pickFrom} /></label>
                  <span className="a-dash">—</span>
                  <label>До<OpenTill value={to} from={from} closing label="До (время Алматы)" bad={!!v.errors.time} says="a-time-err" onPick={setTo} /></label>
                  <span className="a-tz">время Алматы</span>
                </div>
                <p className="a-err" id="a-time-err" role="alert">{v.errors.time ?? ''}</p>
                {!v.errors.time && runsPastMidnight(draft) && (
                  <p className="a-hint">Через полночь: начинается в выбранный день в {from} и идёт до {to} следующего дня.</p>
                )}
                {shop && rule && tillClosing(rule) && neverCloses(shop.hours, now) && (
                  <p className="a-hint">Киоск сейчас работает круглосуточно, поэтому скидка закончится в 05:00.</p>
                )}
                {shop && rule && neverOpenIn(rule, shop.hours, now) && (
                  <p className="a-err" role="alert">В эти часы киоск закрыт, гости скидку не увидят. Проверьте время или режим работы в «Настройках».</p>
                )}
              </div>
            )}
          </div>

          <div className="a-p-sec">
            <h3>Сейчас</h3>
            <div className="a-now-line">
              <span>{DAYS[a.dow]} {a.hm} по Алматы</span>
              {!rule || !st ? <span className="a-st a-st-invalid">Исправьте поля выше</span> : (
                <>
                  <StatusChip rule={rule} now={now} />
                  <span className="a-muted">{st.kind === 'now' ? 'гость видит цену со скидкой' : 'гость видит обычную цену'}</span>
                </>
              )}
            </div>
          </div>

          <div className="a-p-sec">
            <h3>Как видит гость</h3>
            <div className="a-p-guest">
              <div className="nx look-steklo nx-podium a-tile1"><Tile p={products[0]} pct={products[0].off ? 0 : showPct} /></div>
              <p className="a-cap">
                {!on ? 'Скидка выключена: гость видит обычную цену.'
                  : !p.ok ? 'Введите процент, чтобы увидеть карточку со скидкой.'
                  : rule && isActive(rule, now) ? 'Так карточка выглядит сейчас.'
                  : `Так карточка выглядит в часы скидки (${rule ? describeWhen(rule) : '…'}). В остальное время гость видит обычную цену.`}
                {many && <><br /><br />Показан первый из {nGen(products.length)}.</>}
                {products[0].off && <><br /><br />Сейчас в стоп-листе: гость видит «Сегодня нет», без скидки.</>}
              </p>
            </div>
          </div>

          <div className="a-p-sec">
            <p className="a-qr-note">Настройте такую же скидку в Quick Resto: киоск не передаёт её на кассу.</p>
          </div>

          {many && (
            <div className="a-p-sec">
              <div className="a-summary">
                <p className="a-s-main">{rule ? ruleText(rule) : 'Исправьте поля выше'}</p>
                <p>Для {nGen(products.length)} ({nPrices(nSizes)}){shop ? '.' : <>: {products.map((x) => x.name.ru).join(', ')}.</>}</p>
                {shop && <p>Новые напитки попадут под неё сами.</p>}
                {shop && own.length > 0 && (
                  <p><b>Своя скидка есть у {nGen(own.length)}:</b> {own.map((x) => `${x.name.ru} −${x.disc!.pct}%`).join(', ')}. Скидки не складываются: гость получит ту, что больше.</p>
                )}
                {replaced.length > 0 && (
                  <p><b>Заменит текущую скидку:</b> {replaced.map((x) => `${x.name.ru} (${ruleText(x.disc!)})`).join('; ')}.</p>
                )}
                {offToday.length > 0 && (
                  <p className="a-muted">Сегодня нет: {offToday.map((x) => x.name.ru).join(', ')}. Скидка сохранится и заработает, когда напиток вернётся.</p>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="a-p-foot">
          {existing && <button type="button" className="a-btn a-btn-ghost a-btn-danger" disabled={busy} onClick={remove}>Удалить скидку</button>}
          <span className="a-grow" />
          <button type="button" className="a-btn a-btn-ghost a-cancel" onClick={onClose}>Отмена</button>
          <button type="button" className="a-btn a-btn-primary" disabled={!rule || busy} onClick={save}>
            {many && !shop ? `Применить к ${nDat(products.length)}` : 'Сохранить'}
          </button>
        </div>
      </aside>
    </>
  )
}

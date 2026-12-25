// «Настройки»: today (close now, work longer, cancel), the weekly opening hours, closed dates, the barista's PIN; behind a fold what is
// set up once: the Telegram group and the outside watchdog (healthchecks.io). Every change goes through the admin's run(), so it re-reads, logs and offers «Отменить» like the rest.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { serverNow } from '../data'
import { almaty, bizDay, DAYS, fmtEnd, fmtTime, parseTime } from '../discount'
import { ALWAYS_OPEN, closesAt, keptClosed, longerEnd, longerOvernight, neverCloses, nextTime, validateHours, workLonger, type DayMode, type Hours, type Override } from '../hours'
import { addClosed, backLabel, closedDateText, closeTime, draftHours, errText, healthcheckUrlOk, hoursDraft, openStatus, type HoursDraft } from '../adminMath'
import type { MenuRows } from '../menuRows'
import { shiftOf } from '../next/shift'
import { hashPin } from '../pin'
import type { AskFn, Db, RunFn } from './ui'

/** The header's and this tab's buttons, one implementation in Admin.tsx. */
export type HoursActions = { closeNow: () => Promise<void>; cancel: () => Promise<void>; liftPause: () => Promise<void> }

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
const MODES: [DayMode, string][] = [['open', 'По часам'], ['24h', 'Круглые сутки'], ['closed', 'Выходной']]
const ddmm = (iso: string) => {
  const a = almaty(Date.parse(iso))
  return `${String(a.day).padStart(2, '0')}.${String(a.m).padStart(2, '0')} в ${a.hm}`
}

/** The hours of the business day now, by the schedule. */
function byPlan(h: Hours | null, now: number): string {
  const day = bizDay(now), d = h?.closed?.includes(day) ? undefined : (h ?? ALWAYS_OPEN).days[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]
  return !d || d.mode === 'closed' ? 'выходной' : d.mode === '24h' ? 'круглые сутки' : `${fmtTime(d.from)}–${fmtEnd(d.to)}`
}

export default function Settings({ db, rows, hours, override, oldPause, now, busy, rev, ask, run, actions }: {
  db: Db; rows: MenuRows; hours: Hours | null; override: Override; oldPause: boolean; now: number
  busy: boolean; rev: number; ask: AskFn; run: RunFn; actions: HoursActions
}) {
  const raw = rows.settings.find((s) => s.key === 'hours')
  if (!raw) return <main className="a-settings"><p className="a-old-db" role="note">Режим работы, PIN и Telegram появятся после обновления базы.</p></main>
  return (
    <main className="a-settings">
      <div>
        <Today hours={hours} override={override} oldPause={oldPause} now={now} busy={busy} ask={ask} run={run} actions={actions} />
        <ClosedDates db={db} hours={hours} busy={busy} run={run} />
        <PinForm db={db} rev={rev} run={run} />
      </div>
      <div>
        {/* key: a schedule changed elsewhere (the journal's «Вернуть») starts the form again from it; a closed date saved
            in «Выходные дни» leaves the days and a draft of them alone */}
        <HoursForm key={JSON.stringify(hours?.days ?? raw.value)} hours={hours} broken={raw.value !== null && !hours} busy={busy} run={run} />
        <details className="a-card a-set">
          <summary>Служебное: Telegram и сторож</summary>
          <Telegram db={db} rev={rev} busy={busy} ask={ask} run={run} />
          <Watchdog db={db} rev={rev} busy={busy} ask={ask} run={run} />
        </details>
        <p className="a-hint">Вход в админку: <a className="a-link" href="#/login">аккаунт и выход</a></p>
      </div>
    </main>
  )
}

function Today({ hours, override, oldPause, now, busy, ask, run, actions }: {
  hours: Hours | null; override: Override; oldPause: boolean; now: number; busy: boolean; ask: AskFn; run: RunFn; actions: HoursActions
}) {
  const s = openStatus(hours, override, oldPause, now)
  const { early, later } = shiftOf(hours, override, now) // what makes sense at this moment, as on the barista's screen
  const [until, setUntil] = useState<string | null>(null) // «до» in the open form
  const [bad, setBad] = useState('')
  const id = useId()
  const prev = s.manual === 'closed' || s.manual === 'open_until' ? override : null
  const typed = until === null ? null : parseTime(until)
  // the kiosk would stay open overnight: it asks first, and the field says «завтра» when the end is a later
  // calendar day (set after midnight, 00:00 is tonight's 24:00: hours.ts longerEnd)
  const end = typed === null ? null : longerEnd(now, typed)
  const note = end?.tomorrow ? 'завтра' : typed === 0 ? 'это 24:00' : ''

  /** The toast says what the card will: a time set may not be when it closes. */
  const openTill = (min: number) => {
    const t = serverNow(), o = workLonger(t, min)
    return run([{ fn: 'set_override', args: { p_override: o } }], openStatus(hours, o, false, t).text, [{ fn: 'set_override', args: { p_override: prev } }])
  }
  async function longer(e: FormEvent) {
    e.preventDefault()
    const min = parseTime(until ?? ''), usual = closesAt(hours, null, serverNow())
    setBad('')
    if (min === null) return setBad('Время в формате ЧЧ:ММ, например 23:00')
    if (usual !== null && nextTime(serverNow(), min) <= usual) return setBad(`По графику работаем до ${closeTime(usual, serverNow())}, укажите время позже`)
    const end = longerEnd(serverNow(), min)
    const when = `${end.tomorrow ? 'завтра ' : ''}${end.hm}`
    if (longerOvernight(serverNow(), min) && !(await ask({
      title: 'Работать всю ночь?',
      text: `Киоск будет принимать заказы всю ночь, до ${when}.${end.tomorrow ? ' Если имели в виду сегодня, исправьте время.' : ''}`,
      yes: `Работать до ${when}`,
    }))) return
    if (await openTill(min)) setUntil(null)
  }
  return (
    <section className="a-card a-set" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Сегодня</h2>
      <p className={`a-set-status${s.open ? ' is-open' : ''}`}><i aria-hidden="true" />{s.text}</p>
      {s.manual === 'pause' ? (
        <>
          <p className="a-hint">Киоск поставили на паузу в старой версии админки. Пока пауза стоит, график и кнопки ниже не действуют.</p>
          <div className="a-set-acts">
            <button type="button" className="a-btn a-btn-primary" disabled={busy} onClick={() => void actions.liftPause()}>Снять паузу</button>
          </div>
        </>
      ) : (
        <>
          <p className="a-hint">По графику сегодня: {byPlan(hours, now)}.{s.manual === null && s.open && (neverCloses(hours, now)
            ? ' Так на все дни, поэтому сам киоск не закрывается. Часы работы можно задать в «Графике».'
            : ' Потом киоск закроется сам и снова откроется по графику.')}</p>
          <div className="a-set-acts">
            {s.open && <button type="button" className="a-btn a-btn-outline" disabled={busy} onClick={() => void actions.closeNow()}>Закрыть сейчас</button>}
            {s.manual && <button type="button" className="a-btn a-btn-outline" disabled={busy} onClick={() => void actions.cancel()}>{backLabel(hours, s.manual, now)}</button>}
            {early !== null && <button type="button" className="a-btn a-btn-outline" disabled={busy} onClick={() => void openTill(almaty(early).min)}>Открыть сейчас</button>}
            {later && (
              <button type="button" className="a-btn a-btn-outline" aria-expanded={until !== null}
                onClick={() => { setUntil(until === null ? fmtTime(almaty(later.guess).min) : null); setBad('') }}>{s.open ? 'Работать дольше' : 'Открыть сейчас'}</button>
            )}
          </div>
          {later && until !== null && <>
            <form className="a-time-row" onSubmit={(e) => void longer(e)} noValidate>
              <label>Сегодня работаем до
                <input type="time" step={300} value={until} aria-invalid={!!bad || undefined} autoFocus
                  aria-describedby={note ? `${id}-n ${id}-l` : `${id}-l`}
                  onChange={(e) => { setUntil(e.target.value); setBad('') }} />
              </label>
              {/* a time input cannot hold 24:00: midnight stays «00:00» in the field, and this says what it means */}
              {note && <span className="a-tomorrow" id={`${id}-n`}>{note}</span>}
              <button type="submit" className="a-btn a-btn-primary" disabled={busy}>Сохранить</button>
            </form>
            <p className="a-err" id={`${id}-l`} role="alert">{bad}</p>
            <p className="a-hint">Только на сегодня: завтра киоск снова работает по графику.</p>
          </>}
        </>
      )}
    </section>
  )
}

function HoursForm({ hours, broken, busy, run }: { hours: Hours | null; broken: boolean; busy: boolean; run: RunFn }) {
  const [start] = useState(() => hoursDraft(hours))
  const [d, setD] = useState<HoursDraft>(start)
  const [tried, setTried] = useState(false)
  const id = useId()
  const dirty = JSON.stringify(d) !== JSON.stringify(start)
  // no `closed` key: set_hours keeps the stored closed dates («Выходные дни» saves those itself)
  const next = draftHours(d)
  const v = validateHours(next)
  const err = (i: number) => (tried ? v.errors[i] ?? '' : '')
  const set = (i: number, p: Partial<HoursDraft[number]>) => setD((x) => x.map((row, j) => (j === i ? { ...row, ...p } : row)))

  function save(e: FormEvent) {
    e.preventDefault()
    setTried(true)
    if (!v.ok) return
    void run([{ fn: 'set_hours', args: { p_hours: next } }], 'График сохранён',
      hours ? [{ fn: 'set_hours', args: { p_hours: { days: hours.days } } }] : undefined)
  }
  return (
    <section className="a-card a-set" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>График</h2>
      {broken && <p className="a-old-db" role="note">Сохранённый график не читается, поэтому киоск работает круглосуточно. Задайте график заново.</p>}
      <form onSubmit={save} noValidate>
        <ul className="a-hours">
          {d.map((row, i) => (
            <li key={i} className="a-hours-row">
              <span className="a-hours-day" id={`${id}-d${i}`}><span aria-hidden="true">{DAYS[i]}</span><span className="sr-only">{DAY_NAMES[i]}</span></span>
              <div className="a-seg" role="group" aria-labelledby={`${id}-d${i}`}>
                {MODES.map(([m, t]) => (
                  <button key={m} type="button" aria-pressed={row.mode === m} onClick={() => set(i, { mode: m })}>{t}</button>
                ))}
              </div>
              {row.mode === 'open' && (
                <div className="a-time-row a-hours-times">
                  <label>С<input type="time" step={300} value={row.from} aria-label={`${DAY_NAMES[i]}: с`} aria-invalid={err(i) ? true : undefined}
                    aria-describedby={`${id}-e${i}`} onChange={(e) => set(i, { from: e.target.value })} /></label>
                  <label>До<input type="time" step={300} value={row.to} aria-label={`${DAY_NAMES[i]}: до`} aria-invalid={err(i) ? true : undefined}
                    aria-describedby={`${id}-e${i}`} onChange={(e) => set(i, { to: e.target.value })} /></label>
                </div>
              )}
              <p className="a-err a-hours-err" id={`${id}-e${i}`} role="alert">{err(i)}</p>
            </li>
          ))}
        </ul>
        <p className="a-err" role="alert">{tried ? v.errors[-1] ?? '' : ''}</p>
        <p className="a-hint">Время по Алматы. 00:00 значит «до полуночи». Закрыться можно и позже, но не после 05:00.</p>
        <div className="a-set-acts">
          <button type="button" className="a-btn a-btn-ghost" onClick={() => setD((x) => x.map(() => ({ ...x[0] })))}>Все дни как понедельник</button>
          {dirty && <button type="button" className="a-btn a-btn-ghost" onClick={() => { setD(start); setTried(false) }}>Сбросить</button>}
          <button type="submit" className="a-btn a-btn-primary" disabled={busy || !dirty}>Сохранить</button>
        </div>
      </form>
    </section>
  )
}

/**
 * «Выходные дни»: every «Добавить» and «Убрать» saves at once (set_hours with the stored days), with «Отменить» in the
 * toast, so a date in the list is a date in the schedule: nothing is lost on a tab change.
 */
function ClosedDates({ db, hours, busy, run }: { db: Db; hours: Hours | null; busy: boolean; run: RunFn }) {
  const [pick, setPick] = useState('')
  const [pickErr, setPickErr] = useState('')
  // a database without migration E drops the dates on save: ask whether hours_valid knows them (it refuses a broken
  // list there); undefined while asking, and on no answer assume it does
  const [canClose, setCanClose] = useState<boolean>()
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => {
    let live = true
    db.rpc('hours_valid', { p: { ...ALWAYS_OPEN, closed: 'x' } })
      .then(({ data, error }) => live && setCanClose(error ? true : data !== true))
    return () => void (live = false)
  }, [db])
  const today = bizDay(serverNow())
  const list = hours?.closed ?? []
  const save = (next: string[], text: string) => hours
    ? run([{ fn: 'set_hours', args: { p_hours: { days: hours.days, closed: next } } }], text,
      [{ fn: 'set_hours', args: { p_hours: { days: hours.days, closed: list } } }])
    : Promise.resolve(false)

  async function add() {
    const r = addClosed(list, pick, today)
    setPickErr(r.err)
    if (r.err) return
    if (await save(r.list, `Выходной день ${closedDateText(pick)} сохранён`)) setPick('')
  }
  function remove(x: string) {
    // the button goes with its row: keep the keyboard in this section
    field.current?.focus()
    void save(keptClosed(list.filter((y) => y !== x), today), `${closedDateText(x)} — снова по графику`)
  }
  return (
    <section className="a-card a-set" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Выходные дни</h2>
      {canClose === false ? <p className="a-old-db" role="note">Выходные дни появятся после обновления базы.</p>
        : !hours ? <p className="a-hint">Выходные дни можно задать, когда график сохранён.</p> : <>
          <p className="a-hint">Праздники и санитарные дни: киоск закрыт, даже если по графику день рабочий. Дата сохраняется сразу.</p>
          {list.length > 0 && (
            <ul className="a-closed" aria-labelledby={`${id}-h`}>
              {list.map((x) => (
                <li key={x}>
                  <span>{closedDateText(x)}{x < today && <span className="a-closed-past"> — прошла</span>}</span>
                  <button type="button" className="a-btn a-btn-ghost a-btn-sm" aria-label={`Убрать ${closedDateText(x)}`} disabled={busy}
                    onClick={() => remove(x)}>Убрать</button>
                </li>
              ))}
            </ul>
          )}
          <div className="a-time-row">
            <label>Дата<input ref={field} type="date" min={today} value={pick} aria-invalid={pickErr ? true : undefined} aria-describedby={`${id}-ce`}
              onChange={(e) => { setPick(e.target.value); setPickErr('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) void add() } }} /></label>
            <button type="button" className="a-btn a-btn-outline" disabled={busy} onClick={() => void add()}>Добавить</button>
          </div>
          <p className="a-err" id={`${id}-ce`} role="alert">{pickErr}</p>
        </>}
    </section>
  )
}

function PinForm({ db, rev, run }: { db: Db; rev: number; run: RunFn }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<string | null>(null)
  const id = useId()
  useEffect(() => {
    let live = true
    // the PIN itself is never readable; when it was last set is the journal's
    db.from('admin_events').select('at').eq('kind', 'pin').order('id', { ascending: false }).limit(1)
      .then(({ data }) => live && setLast((data as { at: string }[] | null)?.[0]?.at ?? null))
    return () => void (live = false)
  }, [db, rev])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!/^\d{4,6}$/.test(a)) return setErr('PIN — от 4 до 6 цифр')
    if (a !== b) return setErr('PIN не совпадают')
    setErr('')
    setBusy(true)
    try {
      const local = await hashPin(a)
      const ok = await run([{ fn: 'set_staff_pin', args: { p_pin: a, p_local: local } }], 'PIN бариста сохранён', undefined,
        (er) => { setErr(`Не сохранилось: ${errText(er)}`); return true })
      if (ok) { setA(''); setB('') }
    } catch {
      setErr('Этот браузер не смог зашифровать PIN. Откройте админку в Safari или Chrome')
    } finally {
      setBusy(false)
    }
  }
  const digits = (s: string) => s.replace(/\D/g, '').slice(0, 6)
  return (
    <section className="a-card a-set" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>PIN бариста</h2>
      <p className="a-hint">Открывает экран бариста на киоске: удержите логотип и введите PIN.</p>
      <form className="a-set-pin" onSubmit={save} noValidate>
        <label className="a-field"><span>Новый PIN</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={a} aria-invalid={err ? true : undefined}
            aria-describedby={`${id}-e`} onChange={(e) => setA(digits(e.target.value))} /></label>
        <label className="a-field"><span>Ещё раз</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={b} aria-invalid={err ? true : undefined}
            aria-describedby={`${id}-e`} onChange={(e) => setB(digits(e.target.value))} /></label>
        <button type="submit" className="a-btn a-btn-primary" disabled={busy || !a}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
      </form>
      <p className="a-err" id={`${id}-e`} role="alert">{err}</p>
      <p className="a-hint">{last ? `Последний раз меняли ${ddmm(last)}. ` : ''}4–6 цифр. Киоск узнает новый PIN в течение 5 минут.</p>
    </section>
  )
}

function Telegram({ db, rev, busy, ask, run }: { db: Db; rev: number; busy: boolean; ask: AskFn; run: RunFn }) {
  const [saved, setSaved] = useState<string | null>()   // undefined: loading
  const [chat, setChat] = useState('')
  const [err, setErr] = useState('')
  const [test, setTest] = useState<{ text: string[]; ok: boolean } | null>(null)
  const [testing, setTesting] = useState(false)
  const id = useId()
  useEffect(() => {
    let live = true
    db.from('settings').select('key, value').eq('key', 'telegram_chat_id').then(({ data, error }) => {
      if (!live) return
      const v = error ? null : (data as { value: unknown }[] | null)?.[0]?.value
      const s = typeof v === 'string' ? v : null
      setSaved(s)
      setChat(s ?? '')
    })
    return () => void (live = false)
  }, [db, rev])
  const dirty = saved !== undefined && chat.trim() !== (saved ?? '')

  async function save(e: FormEvent) {
    e.preventDefault()
    const c = chat.trim()
    if (c && !/^-?\d{5,20}$/.test(c)) return setErr('Chat id — число из 5–20 цифр; у группы он начинается с -100')
    setErr('')
    if (!c && !(await ask({ title: 'Убрать chat id?', text: 'Сообщения о киоске перестанут приходить в Telegram.', yes: 'Убрать' }))) return
    setTest(null)
    void run([{ fn: 'set_telegram_chat', args: { p_chat: c } }], c ? 'Chat id сохранён' : 'Chat id убран',
      [{ fn: 'set_telegram_chat', args: { p_chat: saved ?? '' } }], (er) => { setErr(`Не сохранилось: ${errText(er)}`); return true })
  }
  async function send() {
    setTesting(true)
    setTest(null)
    try {
      const { data, error } = await db.rpc('tg_test')
      if (error) return setTest({ ok: false, text: [`Не получилось: ${errText(error)}`] })
      const r = (data ?? {}) as { token?: boolean; chat?: boolean }
      const missing = [!r.token && 'Нет токена бота — добавьте по инструкции', !r.chat && 'Нет chat id'].filter((x): x is string => !!x)
      setTest(missing.length ? { ok: false, text: missing } : { ok: true, text: ['Тест отправлен. Если сообщение не пришло в группу, проверьте, что бот в неё добавлен'] })
    } catch {
      setTest({ ok: false, text: ['Нет связи с сервером'] })
    } finally {
      setTesting(false)
    }
  }
  return (
    <section className="a-set-in" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Telegram</h2>
      <p className="a-hint">Сюда приходят сообщения: киоск не на связи, неотправленные заказы, «⚠️ Заказ не сохранён сервером», «сегодня нет» при открытии и сводка дня.</p>
      <form className="a-set-tg" onSubmit={save} noValidate>
        <label className="a-field"><span>Chat id группы</span>
          <input inputMode="numeric" autoComplete="off" placeholder="-1001234567890" value={chat} disabled={saved === undefined}
            aria-invalid={err ? true : undefined} aria-describedby={`${id}-e`} onChange={(e) => { setChat(e.target.value); setErr('') }} /></label>
        <button type="submit" className="a-btn a-btn-primary" disabled={busy || !dirty}>Сохранить</button>
        <button type="button" className="a-btn a-btn-outline" disabled={testing || dirty} onClick={() => void send()}>
          {testing ? 'Отправляем…' : 'Отправить тест'}
        </button>
      </form>
      <p className="a-err" id={`${id}-e`} role="alert">{err}</p>
      {dirty && <p className="a-hint">Сначала сохраните chat id, потом отправьте тест.</p>}
      <div role="status" aria-live="polite">
        {test?.text.map((t) => <p key={t} className={test.ok ? 'a-set-ok' : 'a-err'}>{t}</p>)}
      </div>
    </section>
  )
}

/** «Сторож»: the healthchecks.io ping URL every ops_tick pings (20261209000400_pilot.sql). Read through
 *  healthcheck_url(), the admin's alone; a database without that migration has neither RPC (PGRST202). */
function Watchdog({ db, rev, busy, ask, run }: { db: Db; rev: number; busy: boolean; ask: AskFn; run: RunFn }) {
  const [saved, setSaved] = useState<string | null>()   // undefined: loading
  const [load, setLoad] = useState<'ok' | 'old' | { error: string }>('ok')
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  const id = useId()
  useEffect(() => {
    let live = true
    db.rpc('healthcheck_url').then(({ data, error }) => {
      if (!live) return
      if (error) {
        return setLoad(error.code === 'PGRST202' || error.code === '42883' ? 'old'
          : { error: error.code === '42501' ? 'нет прав' : 'обновите страницу' })
      }
      const s = typeof data === 'string' ? data : null
      setLoad('ok')
      setSaved(s)
      setUrl(s ?? '')
    }, () => { if (live) setLoad({ error: 'нет связи с сервером' }) })
    return () => void (live = false)
  }, [db, rev])
  const dirty = saved !== undefined && url.trim() !== (saved ?? '')

  async function save(e: FormEvent) {
    e.preventDefault()
    const u = url.trim()
    if (u && !healthcheckUrlOk(u)) return setErr('Нужен адрес вида https://hc-ping.com/… — скопируйте Ping URL проверки в healthchecks.io')
    setErr('')
    if (!u && !(await ask({ title: 'Убрать сторожа?', yes: 'Убрать',
      text: 'Сервер перестанет отмечаться в healthchecks.io, и тот сообщит в группу, что сервер молчит. Удалите проверку и там.' }))) return
    void run([{ fn: 'set_healthcheck_url', args: { p_url: u } }], u ? 'Адрес сторожа сохранён' : 'Сторож отключён',
      [{ fn: 'set_healthcheck_url', args: { p_url: saved ?? '' } }], (er) => { setErr(`Не сохранилось: ${errText(er)}`); return true })
  }
  return (
    <section className="a-set-in" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Сторож</h2>
      <p className="a-hint">Если сервер или его проверки по расписанию остановятся, сообщения выше перестанут приходить, и никто
        этого не заметит. Сторож — бесплатный сервис healthchecks.io: сервер отмечается у него каждые 5 минут, а когда отметки
        пропадают, healthchecks.io сам пишет в Telegram. Как подключить — в инструкции владельца, раздел «Сторож».</p>
      {load === 'old' ? <p className="a-old-db" role="note">Сторож появится после обновления базы.</p> : <>
        <form className="a-set-hc" onSubmit={save} noValidate>
          <label className="a-field"><span>Ping URL проверки</span>
            <input type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="https://hc-ping.com/…"
              value={url} disabled={saved === undefined} aria-invalid={err ? true : undefined} aria-describedby={`${id}-e`}
              onChange={(e) => { setUrl(e.target.value); setErr('') }} /></label>
          <button type="submit" className="a-btn a-btn-primary" disabled={busy || !dirty}>Сохранить</button>
        </form>
        <p className="a-err" id={`${id}-e`} role="alert">{err || (typeof load === 'object' ? `Не загрузилось: ${load.error}` : '')}</p>
        {saved === null && !dirty && <p className="a-hint">Сторож не подключён.</p>}
      </>}
    </section>
  )
}

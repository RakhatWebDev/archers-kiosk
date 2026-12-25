// «Настройки»: the day (the barista's own cards: close now, close later, open again), the weekly opening hours, closed dates, the shop's iPad, the
// barista's PIN, the way out of the admin; behind a fold what is set up once: the Telegram group and the outside watchdog (healthchecks.io).
// Every change goes through the admin's run(), so it re-reads, logs and offers «Отменить» like the rest.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { serverNow } from '../data'
import { DAYS, almaty, bizDay, fmtEnd, fmtTime, parseTime } from '../discount'
import { ALWAYS_OPEN, keptClosed, validateHours, type DayMode, type Hours, type Override } from '../hours'
import { addClosed, closedDateText, draftHours, errText, healthcheckUrlOk, hoursDraft, openStatus, type HoursDraft } from '../adminMath'
import { build, published } from '../build'
import type { MenuRows } from '../menuRows'
import { DayCards } from '../next/DayCards'
import { hashPin } from '../pin'
import { deviceNow } from './device'
import { readDevice, useReading } from './sales'
import type { AskFn, Db, RunFn } from './ui'

/** What the header's strip and this page do to the day, one implementation in Admin.tsx. set: an override, with «Отменить» for the one in force before. */
export type HoursActions = { set: (o: Override, done: string) => Promise<boolean>; liftPause: () => Promise<void> }

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
const MODES: [DayMode, string][] = [['open', 'По часам'], ['24h', '24 часа'], ['closed', 'Выходной']]
const ddmm = (iso: string) => {
  const a = almaty(Date.parse(iso))
  return `${String(a.day).padStart(2, '0')}.${String(a.m).padStart(2, '0')} в ${a.hm}`
}

export default function Settings({ db, rows, hours, override, oldPause, now, busy, rev, ask, run, actions }: {
  db: Db; rows: MenuRows; hours: Hours | null; override: Override; oldPause: boolean; now: number
  busy: boolean; rev: number; ask: AskFn; run: RunFn; actions: HoursActions
}) {
  const id = useId()
  const raw = rows.settings.find((s) => s.key === 'hours')
  if (!raw) return <main className="a-settings"><p className="a-old-db" role="note">Режим работы, PIN и Telegram появятся после обновления базы.</p></main>
  return (
    <main className="a-settings cr-list">
      <Today hours={hours} override={override} oldPause={oldPause} busy={busy} actions={actions} />
      {/* key: a schedule changed elsewhere (the journal's «Вернуть») starts the form again from it; a closed date saved
          in «Выходные дни» leaves the days and a draft of them alone */}
      <HoursForm key={JSON.stringify(hours?.days ?? raw.value)} hours={hours} broken={raw.value !== null && !hours} busy={busy} run={run} />
      <div className="a-pair">
        <ClosedDates db={db} hours={hours} busy={busy} run={run} />
        <Ipad db={db} open={openStatus(hours, override, oldPause, now).open} now={now} />
        <PinForm db={db} rev={rev} run={run} />
        <section className="a-card" aria-labelledby={`${id}-h`}>
          <h2 id={`${id}-h`}>Вход в админку</h2>
          <p className="a-hint">Зашли с чужого компьютера или телефона? Выйдите, чтобы без вас админку не открыли.</p>
          <a className="a-btn a-btn-outline" href="#/login">Аккаунт и выход</a>
        </section>
      </div>
      <details className="a-card">
        <summary>Служебное: Telegram и сторож</summary>
        <Telegram db={db} rev={rev} busy={busy} ask={ask} run={run} />
        <Watchdog db={db} rev={rev} busy={busy} ask={ask} run={run} />
      </details>
    </main>
  )
}

/** The barista's cards, saved as the owner's. The old «Пауза» (an admin from before the opening hours) stands above them all. */
function Today({ hours, override, oldPause, busy, actions }: { hours: Hours | null; override: Override; oldPause: boolean; busy: boolean; actions: HoursActions }) {
  const [doing, setDoing] = useState<string | null>(null)   // the button being saved
  if (oldPause) {
    return (
      <section className="sh-card sh-day" aria-label="Часы работы">
        <p className="sh-now"><i aria-hidden="true" />Сейчас закрыто</p>
        <p className="sh-big">Киоск на паузе</p>
        <p>Паузу поставили в старой версии админки. Пока она стоит, киоск закрыт и график не действует.</p>
        <button type="button" className="sh-btn is-green" disabled={busy} onClick={() => void actions.liftPause()}>Снять паузу</button>
      </section>
    )
  }
  return <DayCards owner hours={hours} override={override} busy={doing ?? (busy ? 'other' : null)} set={async (what, o, done) => {
    setDoing(what)
    const ok = await actions.set(o, done)
    setDoing(null)
    return ok
  }} />
}

const STEP = 15   // a day opens and closes on a quarter of an hour
const MIDNIGHT = 1440, DAWN = 300   // the day turns at 05:00: a closing up to then is counted on, past midnight
/** The times to choose from, in minutes, and the saved one when it lies between them. */
const times = (first: number, last: number, saved: number) => {
  const all = Array.from({ length: Math.floor((last - first) / STEP) + 1 }, (_, i) => first + i * STEP)
  return all.includes(saved) ? all : [...all, saved].sort((a, b) => a - b)
}
const Time = ({ min }: { min: number }) => <option value={fmtTime(min % MIDNIGHT)}>{min < MIDNIGHT ? fmtTime(min) : fmtEnd(min)}</option>

/** A day's opening and closing as lists: a time field says midnight as «00:00» or, on an iPad in English, «12:00 AM». */
function OpenFrom({ value, ...o }: { value: string } & TimeProps) {
  return <TimeList value={value} {...o}>{times(DAWN, MIDNIGHT - STEP, parseTime(value) ?? DAWN).map((m) => <Time key={m} min={m} />)}</TimeList>
}
function OpenTill({ value, from, ...o }: { value: string; from: string } & TimeProps) {
  const at = parseTime(value) ?? 0, all = times((parseTime(from) ?? DAWN) + STEP, MIDNIGHT + DAWN, at <= DAWN ? at + MIDNIGHT : at)
  return (
    <TimeList value={value} {...o}>
      {all.filter((m) => m <= MIDNIGHT).map((m) => <Time key={m} min={m} />)}
      <optgroup label="После полуночи">{all.filter((m) => m > MIDNIGHT).map((m) => <Time key={m} min={m} />)}</optgroup>
    </TimeList>
  )
}
type TimeProps = { label: string; bad: boolean; says: string; onPick: (hm: string) => void }
const TimeList = ({ value, label, bad, says, onPick, children }: TimeProps & { value: string; children: ReactNode }) => (
  <select value={value} aria-label={label} aria-invalid={bad || undefined} aria-describedby={says} onChange={(e) => onPick(e.target.value)}>{children}</select>
)

function HoursForm({ hours, broken, busy, run }: { hours: Hours | null; broken: boolean; busy: boolean; run: RunFn }) {
  const [start] = useState(() => hoursDraft(hours))
  const [d, setD] = useState<HoursDraft>(start)
  const id = useId()
  const dirty = JSON.stringify(d) !== JSON.stringify(start)
  // no `closed` key: set_hours keeps the stored closed dates («Выходные дни» saves those itself)
  const next = draftHours(d)
  const v = validateHours(next)
  const set = (i: number, p: Partial<HoursDraft[number]>) => setD((x) => x.map((row, j) => (j === i ? { ...row, ...p } : row)))

  function save(e: FormEvent) {
    e.preventDefault()
    if (!v.ok) return
    void run([{ fn: 'set_hours', args: { p_hours: next } }], 'График сохранён',
      hours ? [{ fn: 'set_hours', args: { p_hours: { days: hours.days } } }] : undefined)
  }
  return (
    <section className="a-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>График</h2>
      <p className="a-hint">По этим часам киоск сам открывается и закрывается каждую неделю. Время по Алматы.</p>
      {broken && <p className="a-old-db" role="note">Сохранённый график не читается, поэтому киоск работает круглосуточно. Задайте график заново.</p>}
      <form onSubmit={save}>
        <ul className="a-hours">
          {d.map((row, i) => {
            const bad = v.errors[i] ?? '', o = { bad: !!bad, says: `${id}-e${i}` }
            return (
              <li key={i}>
                <b id={`${id}-d${i}`} aria-label={DAY_NAMES[i]}><span className="a-far">{DAY_NAMES[i]}</span><span className="a-near">{DAYS[i]}</span></b>
                <div className="a-seg" role="group" aria-labelledby={`${id}-d${i}`}>
                  {MODES.map(([m, t]) => <button key={m} type="button" aria-pressed={row.mode === m} onClick={() => set(i, { mode: m })}>{t}</button>)}
                </div>
                {row.mode === 'open' && (
                  <div className="a-hours-times">
                    <OpenFrom value={row.from} label={`${DAY_NAMES[i]}: с`} {...o} onPick={(from) => set(i, { from })} />
                    <span aria-hidden="true">до</span>
                    <OpenTill value={row.to} from={row.from} label={`${DAY_NAMES[i]}: до`} {...o} onPick={(to) => set(i, { to })} />
                  </div>
                )}
                <p className="a-err" id={`${id}-e${i}`} role="alert">{bad}</p>
              </li>
            )
          })}
        </ul>
        <div className="a-set-acts">
          <button type="button" className="a-btn a-btn-outline" onClick={() => setD((x) => x.map(() => ({ ...x[0] })))}>Все дни как понедельник</button>
          {dirty && <button type="button" className="a-btn a-btn-ghost" onClick={() => setD(start)}>Сбросить</button>}
          <button type="submit" className="a-btn a-btn-primary" disabled={busy || !dirty}>Сохранить</button>
        </div>
      </form>
    </section>
  )
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
/** The shop's iPad as it last spoke of itself: is it there, has it sent every order, does it run the build that is published. */
function Ipad({ db, open, now }: { db: Db; open: boolean; now: number }) {
  const id = useId()
  const { got } = useReading(useCallback(async () => {
    const [row, latest] = await Promise.all([readDevice(db), published()])
    return { row, latest: latest ?? build() }
  }, [db]), 60_000)
  const d = got && deviceNow(got.row, open, now)
  return (
    <section className="a-card a-ipad" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>iPad в кофейне</h2>
      {!got ? <p className="a-hint">Смотрим, на связи ли он…</p> : !d ? <p className="a-hint">Киоск ещё ни разу не выходил на связь.</p> : <>
        <p className={`sh-now is-${d.state}`}><i aria-hidden="true" />{cap(d.text)}</p>
        {d.state === 'lost' && <p className="a-hint">Проверьте, включён ли iPad и есть ли на нём интернет.</p>}
        <ul>
          <li><b>{d.unsent ? `Не отправлено заказов: ${d.unsent}` : 'Все заказы отправлены'}</b>
            {d.unsent > 0 && <span>Они сохранены на iPad и уйдут сами, когда появится связь.</span>}</li>
          <li>{got.row!.app_version === got.latest ? <b>Стоит последняя версия киоска</b>
            : <><b>Версия старая</b><span>{d.state === 'on' ? 'Обновится сама за несколько минут, пока никто не заказывает.' : 'Обновится сама, когда iPad выйдет на связь.'}</span></>}</li>
        </ul>
      </>}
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
    <section className="a-card" aria-labelledby={`${id}-h`}>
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
    <section className="a-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>PIN бариста</h2>
      <p className="a-hint">Открывает окно бариста на киоске: удержите логотип и введите PIN.{last && ` Последний раз меняли ${ddmm(last)}.`}</p>
      <form className="a-set-pin" onSubmit={save} noValidate>
        <label className="a-field"><span>Новый PIN, 4–6 цифр</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={a} aria-invalid={err ? true : undefined}
            aria-describedby={`${id}-e`} onChange={(e) => setA(digits(e.target.value))} /></label>
        <label className="a-field"><span>Ещё раз</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={b} aria-invalid={err ? true : undefined}
            aria-describedby={`${id}-e`} onChange={(e) => setB(digits(e.target.value))} /></label>
        <p className="a-err" id={`${id}-e`} role="alert">{err}</p>
        <button type="submit" className="a-btn a-btn-primary" disabled={busy || !a}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
      </form>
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

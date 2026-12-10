// The staff screen on the kiosk (Russian), opened by holding the logo: a PIN pad first, then three tabs —
// «Последние заказы», «Сегодня нет» (the stop-list of drinks and add-ons) and «Режим работы» («Закрыть сейчас»,
// «Работать дольше», «Отменить»). The pad checks the PIN against the cached PBKDF2 record (pin.ts), so it opens offline;
// every write sends the PIN again and the server checks it (staff_* RPCs). The PIN lives in this component's state
// only: closing the screen, or the idle reset, forgets it.
import { useEffect, useRef, useState, type KeyboardEvent as KE } from 'react'
import { CATS, GROUPS, MODS, PRODUCTS, serverNow, type GroupId } from './data'
import { closeNow, closeNowForeverWhy, closeNowWarn, closedText, endHm, isOpen, longerEnd, longerGuess, longerOvernight, overrideActive, workLonger, type Override } from './hours'
import { checkPin, clearFails, lockLeft, noteFail } from './pin'
import { Orders } from './StaffOrders'
import { getPinLocal, queued, staffCall, sync, type KioskStatus, type StaffAnswer } from './sync'
import { reduced } from './fx/loop'
import { tooFresh } from './gesture'
import { mark, type CancelReason, type Entry } from './orders'

const PIN_MIN = 4
const PIN_MAX = 6
const STEP = 30 // «Работать дольше»: the time moves in half hours
const TICK_MS = 30_000 // «Режим работы» looks again whether the kiosk opened or closed

type Tab = 'orders' | 'stop' | 'hours'
const TABS: [Tab, string][] = [['orders', 'Последние заказы'], ['stop', 'Сегодня нет'], ['hours', 'Режим работы']]

// What a staff write that did not go through says. 'pin' never shows here: it sends the barista back to the pad.
const FAILED: Record<Exclude<StaffAnswer, 'ok' | 'pin'>, string> = {
  offline: 'Нет сети — не сохранено',
  pin_locked: 'Слишком много неверных PIN. Подождите минуту — не сохранено',
  error: 'Не сохранено. Попробуйте ещё раз',
}

/**
 * The kiosk's session ended (App.tsx gate): guests still order, the orders queue in the outbox and go once staff sign
 * the kiosk in again. Staff only: on the splash and the staff screen, never on a guest's order screens.
 */
export function SignedOutNotice({ className }: { className: string }) {
  return (
    <p role="status" lang="ru" className={className}>
      Киоск вышел из аккаунта — войдите <span className="whitespace-nowrap">(<a href="#/login" className="underline">Вход для персонала</a>)</span>
    </p>
  )
}

type StaffProps = { status: KioskStatus; signedOut: boolean; onClose: () => void; onAccept: (e: Entry) => string | null }

export function Staff({ status, signedOut, onClose, onAccept }: StaffProps) {
  const [pin, setPin] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  if (pin === null) return <PinPad note={why} signedOut={signedOut} onClose={onClose} onOpen={(p) => { setWhy(null); setPin(p) }} />
  // the server knows another PIN (changed in the admin since this iPad cached it): back to the pad with the new one
  const rejected = () => {
    setWhy('PIN сменили в админке. Введите новый')
    setPin(null)
    sync()
  }
  return <StaffTabs pin={pin} status={status} signedOut={signedOut} onClose={onClose} onAccept={onAccept} onRejected={rejected} />
}

// ---------------------------------------------------------------------------------------------------------------------

/** The kiosk's own digit pad, on the night ground like its keyboard. note: why the pad is back (a changed PIN). */
function PinPad({ note, signedOut, onClose, onOpen }: { note: string | null; signedOut: boolean; onClose: () => void; onOpen: (pin: string) => void }) {
  const [digits, setDigits] = useState('')
  const [msg, setMsg] = useState<string | null>(note)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const dots = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const locked = lockLeft(now)
  const none = getPinLocal() === null
  // a lock counts down by the second; a just-set PIN may still be on its way: one re-read when the pad opens
  useEffect(() => {
    if (!locked) return
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [locked])
  useEffect(() => sync(), [])
  // the pad holds the focus, so a keyboard types into it at once (autoFocus does nothing on a div); a disabled «Войти»
  // drops the focus to <body> while the PIN is checked, and it comes back here
  useEffect(() => {
    const el = root.current
    if (!busy && el && !el.contains(document.activeElement)) el.focus()
  }, [busy])

  const off = busy || locked > 0
  const type = (d: string) => {
    if (off) return
    setMsg(null)
    setDigits((s) => (s.length < PIN_MAX ? s + d : s))
  }
  const erase = () => !off && setDigits((s) => s.slice(0, -1))
  async function submit() {
    if (off || digits.length < PIN_MIN) return
    const local = getPinLocal()
    if (!local) return setMsg('PIN не задан. Задайте его в админке')
    setBusy(true)
    const ok = await checkPin(digits, local)
    setBusy(false)
    if (ok) {
      clearFails()
      return onOpen(digits)
    }
    noteFail(Date.now())
    setNow(Date.now())
    setDigits('')
    setMsg('Неверный PIN')
    const shake = reduced() ? { opacity: [1, 0.4, 1] } : { transform: ['none', 'translateX(-10px)', 'translateX(8px)', 'translateX(-4px)', 'none'] }
    dots.current?.animate(shake, { duration: 360, easing: 'ease-out' })
  }
  // a laptop or a hardware keyboard: digits, ⌫ and Enter
  const onKey = (e: KE) => {
    if (/^\d$/.test(e.key)) type(e.key)
    else if (e.key === 'Backspace') erase()
    else if (e.key === 'Enter') void submit()
    else return
    e.preventDefault()
  }

  const line = locked ? `Слишком много попыток. Попробуйте через ${Math.ceil(locked / 1000)} с`
    : busy ? 'Проверяем…'
    : msg ?? (none ? 'PIN не задан. Задайте его в админке' : 'Для бариста и старшего смены')
  const alert = !!locked || !!msg || none
  return (
    <div role="dialog" aria-modal="true" aria-label="Вход для персонала" lang="ru" data-theme="c" className="pin safe fade-in"
      ref={root} tabIndex={-1} onKeyDown={onKey}>
      <div className="pin-top">
        <button className="btn-outline" onClick={onClose}>Выйти</button>
      </div>
      <div className="pin-main">
        {signedOut && <SignedOutNotice className="pin-out" />}
        <h1 className="t-title">Введите PIN</h1>
        <div ref={dots} className="pin-dots" aria-label={`Введено цифр: ${digits.length}`} role="img">
          {Array.from({ length: Math.max(PIN_MIN, digits.length) }, (_, i) => <i key={i} className={i < digits.length ? 'is-on' : ''} />)}
        </div>
        <p className={`pin-msg${alert ? ' is-alert' : ''}`} role={alert ? 'alert' : undefined}>{line}</p>
        <div className="pin-pad" role="group" aria-label="Цифры">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" className="pin-key" disabled={off} onClick={() => type(d)}>{d}</button>
          ))}
          <button type="button" className="pin-key pin-fn" disabled={off || !digits} onClick={erase} aria-label="Стереть">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5h11v14H9l-6-7z" />
              <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
            </svg>
          </button>
          <button type="button" className="pin-key" disabled={off} onClick={() => type('0')}>0</button>
          <button type="button" className="pin-key pin-ok" disabled={off || digits.length < PIN_MIN} onClick={() => void submit()}>Войти</button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------

type TabsProps = { pin: string; status: KioskStatus; signedOut: boolean; onClose: () => void; onAccept: (e: Entry) => string | null; onRejected: () => void }

function StaffTabs({ pin, status, signedOut, onClose, onAccept, onRejected }: TabsProps) {
  const [tab, setTab] = useState<Tab>('orders')
  const [msg, setMsg] = useState<{ text: string; ok: boolean; n: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // what is being saved: one write at a time
  /** One staff write: busy while it runs, then its outcome on the message line. True when it was saved. */
  async function save(what: string, fn: 'staff_set_available' | 'staff_set_override', args: Record<string, unknown>, done: string) {
    if (busy) return false
    setBusy(what)
    const r = await staffCall(fn, { p_pin: pin, ...args })
    setBusy(null)
    if (r === 'pin') {
      onRejected()
      return false
    }
    // n: the same text again (a second «Нет сети») still reads as new
    setMsg((m) => ({ text: r === 'ok' ? done : FAILED[r], ok: r === 'ok', n: (m?.n ?? 0) + 1 }))
    return r === 'ok'
  }
  /** «Отменить заказ» / «Вернуть заказ»: null when the server took it (the entry follows), else what to say. */
  async function cancel(o: Entry, yes: boolean, reason?: CancelReason): Promise<string | null> {
    // place_order has not answered yet: the server has nothing to cancel, and the outbox would still send it
    if (yes && queued(o.id)) return 'Заказ ещё не ушёл на сервер — отменить можно, когда у киоска будет сеть'
    const r = await staffCall('staff_cancel_order', { p_pin: pin, p_id: o.id, p_cancel: yes, p_reason: reason ?? null })
    if (r === 'pin') {
      onRejected()
      return null
    }
    if (r !== 'ok') return FAILED[r]
    mark(o.id, yes ? 'cancelled' : 'accepted')
    return null
  }
  const pick = (t: Tab) => { setTab(t); setMsg(null) }
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])
  return (
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Экран персонала" lang="ru" className="ord safe fade-in">
      <header className="ord-head stf-head">
        <nav className="seg stf-tabs" aria-label="Разделы">
          {TABS.map(([id, label]) => <button key={id} aria-pressed={tab === id} onClick={() => pick(id)}>{label}</button>)}
        </nav>
        <button className="btn-outline" onClick={onClose}>Выйти</button>
      </header>
      {signedOut && <SignedOutNotice className="stf-msg is-alert" />}
      {msg && <p key={msg.n} role={msg.ok ? 'status' : 'alert'} className={`stf-msg fade-in${msg.ok ? '' : ' is-alert'}`}>{msg.text}</p>}
      {tab === 'orders' && <Orders onClose={onClose} onAccept={onAccept} onCancel={cancel} />}
      {tab === 'stop' && <StopList busy={busy} save={save} />}
      {tab === 'hours' && <HoursTab status={status} busy={busy} save={save} />}
    </div>
  )
}

/** What the menu says of a «product:id» or «modifier:id» switch now. */
const menuOff = (key: string) => {
  const i = key.indexOf(':')
  const kind = key.slice(0, i), id = key.slice(i + 1)
  return !!(kind === 'product' ? PRODUCTS.find((p) => p.id === id) : MODS.find((m) => m.id === id))?.off
}

type Save = (what: string, fn: 'staff_set_available' | 'staff_set_override', args: Record<string, unknown>, done: string) => Promise<boolean>

/** «Сегодня нет»: a switch per drink (by category) and per add-on (by group). The menu re-read after a save confirms it. */
function StopList({ busy, save }: { busy: string | null; save: Save }) {
  // saved but not yet re-read: what the switch shows meanwhile, while the menu still says what it said at the save
  // (`was`). Any re-read that changes it (ours confirming, or the owner in the admin) hands the switch back to the menu.
  const [mine, setMine] = useState<Record<string, { off: boolean; was: boolean }>>({})
  // dropped during render (React's «adjust state on a prop change»), so the overlay never comes back with an old value
  const stale = Object.keys(mine).filter((k) => mine[k].was !== menuOff(k))
  if (stale.length) setMine((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !stale.includes(k))))
  const flip = async (kind: 'product' | 'modifier', id: string, name: string, off: boolean) => {
    const key = `${kind}:${id}`
    const was = menuOff(key)
    const ok = await save(key, 'staff_set_available', { p_kind: kind, p_id: id, p_available: off }, off ? `«${name}» снова есть` : `«${name}» — сегодня нет`)
    if (ok) setMine((m) => ({ ...m, [key]: { off: !off, was } }))
  }
  const row = (kind: 'product' | 'modifier', id: string, name: string, inMenu: boolean) => {
    const key = `${kind}:${id}`
    const m = mine[key]
    const off = m && m.was === inMenu ? m.off : inMenu
    return (
      <li key={key}>
        <button role="switch" aria-checked={!off} aria-busy={busy === key || undefined} disabled={!!busy && busy !== key}
          className={`stf-row${off ? ' is-off' : ''}`} onClick={() => void flip(kind, id, name, off)}>
          <span className="stf-name">{name}</span>
          <span className="stf-state">{off ? 'Сегодня нет' : 'Есть'}</span>
        </button>
      </li>
    )
  }
  const groups = Object.keys(GROUPS) as GroupId[]
  return (
    <div className="ord-list stf-stop">
      <p className="stf-hint">Нажмите на позицию, чтобы убрать её из меню на сегодня или вернуть.</p>
      {CATS.map((c) => {
        const ps = PRODUCTS.filter((p) => p.cat === c.id)
        return ps.length ? (
          <section key={c.id} aria-label={c.name.ru}>
            <h2 className="stf-h">{c.name.ru}</h2>
            <ul className="stf-grid">{ps.map((p) => row('product', p.id, p.name.ru, !!p.off))}</ul>
          </section>
        ) : null
      })}
      {groups.map((g) => {
        const ms = MODS.filter((m) => m.group === g)
        return ms.length ? (
          <section key={g} aria-label={`Добавки: ${GROUPS[g].name.ru}`}>
            <h2 className="stf-h">Добавки · {GROUPS[g].name.ru}</h2>
            <ul className="stf-grid">{ms.map((m) => row('modifier', m.id, m.name.ru, !!m.off))}</ul>
          </section>
        ) : null
      })}
    </div>
  )
}

const untilHm = (o: Override) => (o?.until ? endHm(Date.parse(o.until)) : '')

/** «Режим работы»: where the kiosk is now, and the three buttons of the day. */
function HoursTab({ status, busy, save }: { status: KioskStatus; busy: string | null; save: Save }) {
  // the state is asked at the moment of each render, so a «Закрыть сейчас» that runs out shows here without a re-read
  const [, setTick] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => setTick((n) => n + 1), TICK_MS)
    return () => clearInterval(iv)
  }, [])
  const now = serverNow()
  const { hours, override } = status
  const [until, setUntil] = useState(() => longerGuess(hours, override, now))
  // a button that needs a second tap: «Закрыть сейчас» (always), «Работать дольше» through the night
  const [sure, setSure] = useState<'close' | 'longer' | null>(null)
  // the confirming tap lands on the same button: a double tap, or a second tap within 350 ms, is not a confirmation
  const armedAt = useRef(0)
  const arm = (what: 'close' | 'longer') => { armedAt.current = performance.now(); setSure(what) }
  const statusLine = useRef<HTMLParagraphElement>(null)
  const manual = overrideActive(override, now)
  // the old admin «Пауза» (kiosk_paused): only the admin lifts it
  const pausedOld = status.oldPause
  const open = status.ready && !pausedOld && isOpen(hours, override, now)
  const state = !status.ready ? 'Меню ещё не загружено: гости заказывают на кассе. Нужен интернет'
    : pausedOld ? 'Закрыто в админке («Пауза»). Снять паузу можно только в админке'
    : open ? (manual ? `Открыто: работаем дольше, до ${untilHm(override)}` : 'Сейчас открыто, по графику')
    : `${closedText(hours, now, 'ru', override)}${manual ? ' (закрыто кнопкой)' : ''}`
  const step = (d: number) => { setUntil((m) => (m + d * STEP + 1440) % 1440); setSure(null) }
  // «до 24:00 завтра» only when it really is tomorrow: set after midnight, a 24:00 end is tonight (hours.ts longerEnd)
  const end = longerEnd(now, until)
  const endText = `${end.tomorrow ? 'завтра ' : ''}${end.hm}`
  // every day 24h: no next opening, so «Закрыть сейчас» lasts until someone presses «Отменить»
  const forever = closeNow(hours, now)?.until === null
  async function close() {
    if (sure !== 'close') return arm('close')
    if (tooFresh(armedAt.current, performance.now())) return
    setSure(null)
    // the card (and the focused button) goes once the kiosk is closed: the status line takes the focus
    if (await save('close', 'staff_set_override', { p_override: closeNow(hours, serverNow()) }, 'Киоск закрыт')) statusLine.current?.focus()
  }
  async function longer() {
    if (longerOvernight(serverNow(), until) && sure !== 'longer') return arm('longer')
    if (sure === 'longer' && tooFresh(armedAt.current, performance.now())) return
    setSure(null)
    const e = longerEnd(serverNow(), until)
    await save('longer', 'staff_set_override', { p_override: workLonger(serverNow(), until) },
      `Работаем до ${e.hm}${e.tomorrow ? ' завтра' : ''}`)
  }
  return (
    <div className="ord-list stf-hours">
      <p ref={statusLine} tabIndex={-1} className={`stf-now${open ? ' is-open' : ''}`}><i aria-hidden="true" />{state}</p>
      {!open && !pausedOld && status.ready && <p className="stf-hint">Гость видит на заставке: «{closedText(hours, now, 'ru', override)}». Начатый заказ гость заканчивает.</p>}

      {open && (
        <section className="stf-card">
          <h2 className="stf-h">Закрыть сейчас</h2>
          <p className="stf-hint">{forever
            ? `${closeNowForeverWhy(hours, now)}, поэтому сам он не откроется: только по кнопке «Отменить» здесь или в админке.`
            : 'Киоск перестанет принимать новые заказы до следующего открытия по графику.'} Начатый заказ гость заканчивает.</p>
          {sure === 'close' && <p className="stf-warn" role="alert">{closeNowWarn(hours, now)}</p>}
          <div className="stf-acts">
            <button className="btn-primary" aria-busy={busy === 'close' || undefined} disabled={!!busy} onClick={() => void close()}>
              {sure === 'close' ? 'Да, закрыть' : 'Закрыть сейчас'}
            </button>
            {sure === 'close' && <button className="btn-outline" onClick={() => setSure(null)}>Не закрывать</button>}
          </div>
        </section>
      )}

      <section className="stf-card">
        <h2 className="stf-h">Работать дольше</h2>
        <p className="stf-hint">Киоск принимает заказы до этого времени, потом снова работает по графику.</p>
        <div className="stf-until">
          <div className="stepper" role="group" aria-label="До какого времени">
            <button aria-label="На полчаса раньше" onClick={() => step(-1)} disabled={!!busy}>−</button>
            <output className="stf-time" aria-live="polite">до {end.hm}{end.tomorrow ? ' завтра' : ''}</output>
            <button aria-label="На полчаса позже" onClick={() => step(1)} disabled={!!busy}>+</button>
          </div>
          <button className="btn-primary" aria-busy={busy === 'longer' || undefined} disabled={!!busy || pausedOld || !status.ready}
            onClick={() => void longer()}>
            {sure === 'longer' ? (end.tomorrow ? 'Да, до завтра' : 'Да, продлить') : 'Работать дольше'}
          </button>
        </div>
        {sure === 'longer' && (
          <div className="stf-acts">
            <p className="stf-warn" role="alert">Киоск будет открыт всю ночь, до {endText}. Продлить?</p>
            <button className="btn-outline" onClick={() => setSure(null)}>Не продлевать</button>
          </div>
        )}
      </section>

      {manual && (
        <section className="stf-card">
          <h2 className="stf-h">Отменить</h2>
          <p className="stf-hint">Снять ручную кнопку и работать по графику.</p>
          <button className="btn-outline" aria-busy={busy === 'cancel' || undefined} disabled={!!busy}
            onClick={() => void save('cancel', 'staff_set_override', { p_override: null }, 'Работаем по графику')}>
            Отменить
          </button>
        </section>
      )}
    </div>
  )
}

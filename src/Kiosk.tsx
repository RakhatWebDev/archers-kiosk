import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type Dispatch, type MouseEvent as ME, type PointerEvent as PE, type ReactNode, type RefObject, type SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import {
  CATS, PRODUCTS, GROUPS, MODS, UI, MAX_QTY, NAME_MAX, NOTE_MAX, productById, modById, isQuick, addLine, editLine, room, stepLine, cartSums,
  unitPrice, listPrice, sizePrice, pctAt, pctSignature, serverNow, lineOff, lineSize, pruneCart, toggleMod, tenge, drinks, inventName, fill,
  type Lang, type CatId, type CartLine, type Product, type GroupId,
} from './data'
import { bizDay, fmtEnd } from './discount'
import { closedLines, closedNow, restIn } from './closed'
import { photoFiles } from './photos'
import { rpcArgs, uuid } from './outbox'
import { acceptBlock, acceptCart, list, mark, nextKioskNo, record, settle, snapshot, type Entry } from './orders'
import { Receipt } from './StaffOrders'
import { SignedOutNotice, Staff } from './Staff'
import { Keyboard } from './Keyboard'
import { typeChar } from './typeChar'
import { Morph } from './Morph'
import { tray, type Tray } from './fx/tray'
import { accept, getStatus, logEvent, reportError, start, subscribe, sync } from './sync'
import { signedBackIn } from './gate'
import { HOLD_ACCEPT_MS, acceptId, acceptOrder, holdAction, leaveShow, notAccepted, showNo, type AcceptDeps, type AcceptInput, type ExitWhy } from './orderFlow'
import { Mark } from './Drink'
import { Back, Photo, PriceRows, Was } from './parts'
import { Taste, TasteFace } from './Taste'
import { suggest } from './suggest'
import { cannotAdd, chipLabel, defaultMods, quickAdd } from './quickAdd'
import { ribbonDrinks } from './ribbon'
import { rubberband, shouldDismiss, tooFresh } from './gesture'
import { anchorOf, MOD_COLOR, tintOf } from './fx/anchors'
import { cupPoint, levels, sizeRig, wave } from './fx/size'
import { carry, centre, local, pour, settleFills, syncFills } from './fx/extras'
import { Odo } from './Odo'
import { caught, holder, rise, token, toss } from './fx/toCart'
import { swipeLine, type Line } from './fx/cartFx'
import { clearDust, crumble } from './fx/dust'
import { closeMorph, landed, lift, openMorph, settle as settleMorph } from './fx/sheet'
import { steam } from './fx/steam'
import { cold } from './fx/cold'
import { reduced } from './fx/loop'
import { ease } from './fx/motion'
import { bowLabel, createAim, type Aim, type Hit } from './fx/aim'
import { holdBorder, showDraw } from './fx/holdBorder'
import { reveal, still } from './fx/reveal'
import { flipboard } from './fx/flipboard'
import { thanks } from './fx/beans'
import { vitrina, vitrinaSig } from './fx/vitrina'
import { deal, enterMenu, leave, movePill, placePill, tint, TONE, visible } from './fx/tabs'

type Screen = 'splash' | 'menu' | 'cart' | 'details' | 'show'
const IDLE_MS = 60_000 // no touches → "still there?"
const IDLE_COUNT = 15 // seconds before the order resets
const SHOW_MS = 120_000 // barista screen without an accept asks «Вы ещё здесь?», then returns to the splash
const HOLD_MS = 1500 // hold the logo this long for the staff PIN pad
const OPEN_TICK_MS = 30_000 // how often the idle splash looks whether the coffee shop opened or closed
const PRICE_TICK_MS = 15_000 // how often the kiosk looks whether a discount window opened or closed
const TOAST_MS = 4000 // quick-add toast with «Отменить»
const UPDATE_MS = 5 * 60_000 // how often the idle splash looks for a new deploy
const HINT_MS = 5000 // m7: calm on the cart before «← Свайпните влево, чтобы убрать»
const LANGS: [Lang, string, string][] = [
  ['kk', 'Қазақша', 'Қаз'],
  ['ru', 'Русский', 'Рус'],
  ['en', 'English', 'Eng'],
]
const CHOOSE: Record<Lang, string> = { kk: 'Тілді таңдаңыз', ru: 'Выберите язык', en: 'Choose language' }
// An option tile with nothing picked says what the drink gets: «Обычное» milk, «Без сиропа», «Без добавок»
const NONE: Record<GroupId, Record<Lang, string>> = { milk: UI.regular, syrup: UI.noSyrup, extra: UI.noExtra }
// The root's safe-area padding (under the camera and the home indicator) takes the screen's own colour.
const EDGE: Record<Screen, string> = { splash: 'bg-night', menu: 'bg-bg', cart: 'bg-bg', details: 'bg-night', show: 'bg-paper' }

/** A cart line opens its drink screen when there is something to change: never a stop-listed one (it is only removed). */
const editable = (l: CartLine) => {
  const p = productById[l.pid]
  return !lineOff(l) && (p.sizes.length > 1 || !!p.mods?.length)
}

// acceptOrder's wiring (Show and «Последние заказы»): the outbox, the history, one client_error if not queued
const acceptDeps: AcceptDeps = {
  queue: accept,
  mark: (id) => mark(id, 'accepted'),
  report: (reason, e) => reportError(e, 'accept', { reason }),
}

/** What the splash shows now, as one value: '' open, else the closed text (with its opening time). */
const closedKey = (s = getStatus()) => (closedNow(s) ? closedLines(s).ru : '')
const clock = () => Date.now()
const PRICE_SUFFIX = tenge(0).slice(1) // the narrow space and ₸ of tenge()
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** No morph (iPadOS 16–17, Reduce Motion) and every «Добавить»: the dark sheet fades instead of cutting dark ↔ cream.
 *  A sheet the finger pulled down leaves from where it was let go: opacity only. */
function fadeSheet(out: boolean) {
  const d = document.querySelector<HTMLElement>('[role=dialog]')
  if (out) d?.classList.add('leaving') // its buttons stop answering; the sheet swallows the 2nd tap of a double tap
  const still = calm() || !!d?.style.transform
  const opacity = out ? [1, 0] : [0, 1]
  const transform = out ? ['none', 'translateY(24px)'] : ['translateY(24px)', 'none']
  return d?.animate(still ? { opacity } : { opacity, transform }, {
    duration: out ? 200 : 300,
    // out runs the path backwards with its own ease-out: a reversed ease-out holds the sheet, then cuts it in the last frames
    easing: out ? 'ease-out' : 'cubic-bezier(.23,1,.32,1)',
    fill: out ? 'forwards' : 'none',
  })
}

/** signedOut: the session ended after this page ran as the kiosk (App.tsx gate); orders queue until staff sign in. */
export default function Kiosk({ signedOut = false }: { signedOut?: boolean }) {
  const status = useSyncExternalStore(subscribe, getStatus) // a new object after every menu re-read and outbox write
  const [lang, setLang] = useState<Lang>('ru')
  const [screen, setScreen] = useState<Screen>('splash')
  const [cat, setCat] = useState<CatId>('coffee') // the pressed tab: changes on the touch
  const [shownCat, setShownCat] = useState<CatId>('coffee') // the grid: follows once the old cards have sunk (m2)
  const [taste, setTaste] = useState<{ x: number; y: number } | null>(null) // «Мишень вкуса» over the menu; where the tap that opened it was
  const [held, setHeld] = useState(false) // m2: the splash stays under the menu's opening circle
  const [cart, setCart] = useState<CartLine[]>([])
  const [open, setOpen] = useState<{ pid: string; size: number } | null>(null)
  const [edit, setEdit] = useState<string | null>(null) // the cart line whose drink screen is open over the cart (its key)
  const [here, setHere] = useState<boolean | null>(null) // the guest answers; no default (audit 13)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [idle, setIdle] = useState<number | null>(null)
  const [askClear, setAskClear] = useState(false)
  const [added, setAdded] = useState<{ key: string; name: Product['name']; ml?: number } | null>(null) // the last quick add, for the undo toast
  const [showRound, setShowRound] = useState(0) // «Продолжить» on the Show: its timer and countdown start again
  const [askNew, setAskNew] = useState(false) // «Новый заказ» on the Show: «Начать заново?»
  const [staff, setStaff] = useState(false) // the staff PIN pad or the staff screen is open
  // the guest's number for this order: taken when its Show first opens, kept through «Изменить заказ», gone on reset.
  // The ref is the truth (shotDone may run from an older render); the state draws it on the card.
  const orderNo = useRef<number | null>(null)
  const [shownNo, setShownNo] = useState<number | null>(null)
  // re-renders the idle splash when the coffee shop opens or closes, or what the closed splash says changes. Compared
  // with what was last rendered (a re-read closes the splash on its own), never with the last tick's answer.
  const [, redrawSplash] = useState(0)
  const splashSaid = useRef('')
  const [, setPriceSig] = useState(pctSignature) // re-renders the prices when a discount window opens or closes
  // the Show's entry in «Последние заказы» (= the place_order p_id), when it appeared, and why it is being left
  const entryId = useRef<string | null>(null)
  const shownAt = useRef(0)
  const exitWhy = useRef<ExitWhy>('timeout')
  // S4a: true while the barista's accept plays out on the Show; the pruning effect never bounces that Show to the cart.
  // A ref, so the accept records once: a lift and a keyboard click in one task both see the old render, the ref flips at once.
  const accepting = useRef(false)
  // «Бариста: удерживайте» could not queue the order: the Show stays and says so (orderFlow.ts acceptOrder)
  // failed accepts (0 = none): each one re-mounts the alert, so a repeated failure is announced again
  const [saveFailed, setSaveFailed] = useState(0)
  const prevScreen = useRef<Screen>('splash')
  const onlyBarista = useRef<HTMLParagraphElement>(null)
  const lastTouch = useRef(0) // set when the idle countdown starts watching, before it is ever read
  const cardPhoto = useRef<HTMLElement | null>(null)
  const menuEl = useRef<HTMLDivElement>(null)
  const gridEl = useRef<HTMLElement>(null)
  const tabRow = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLDivElement>(null)
  const warm = useRef<HTMLDivElement>(null)
  const cool = useRef<HTMLDivElement>(null)
  const swap = useRef(0)
  const fieldHost = useRef<HTMLDivElement>(null) // m3: the drink's colour field pours here, under the sheet
  const fxLayer = useRef<HTMLDivElement>(null) // m6: the token, the holder and the burst fly here, above every screen
  // m6: the bar's numbers stay at their old values until the drink lands (first: the label waits too)
  const [barHold, setBarHold] = useState<{ count: number; total: number; first: boolean } | null>(null)
  const flights = useRef(0)
  const resets = useRef(0) // a flight that outlives a reset adds nothing
  // m7: the cart's rows (their swipe), the list (rows below a removed one rise), the swipe hint (once per order)
  const listEl = useRef<HTMLUListElement>(null)
  const rows = useRef(new Map<string, Line>())
  const [hint, setHint] = useState(false)
  const hintDone = useRef(false)
  const [hintClock, setHintClock] = useState(0)
  // when something last appeared or vanished under the guest's finger: a screen, the drink sheet, the undo toast, a card's «−», a dialog.
  // For 350 ms after it the kiosk ignores taps, so the 2nd tap of a double tap never lands on what is now underneath.
  const quiet = useRef(0)
  const hush = () => (quiet.current = performance.now())
  const t = (k: keyof typeof UI) => UI[k][lang]
  // S4a: the bow «Прицел» lives in Details (fx/aim.ts). When its close-up is done the Show renders over the details,
  // which stay mounted (held, inert) under m8's opening paper; m9's thank-you plays on the Show after the barista's accept.
  const [detailsHeld, setDetailsHeld] = useState(false)
  const [thanking, setThanking] = useState(false)
  const screenNow = useRef<Screen>('splash')
  useLayoutEffect(() => void (screenNow.current = screen), [screen])
  const showScreen = useRef<HTMLDivElement>(null)
  // S4b: the tray. «Далее» grows into the details panel over the cart, which stays mounted behind it (scaled, under a
  // scrim, inert); «Назад» collapses it back (closing keeps the panel mounted until it is in). React renders every layer.
  const rootEl = useRef<HTMLDivElement>(null)
  const cartEl = useRef<HTMLDivElement>(null)
  const panelEl = useRef<HTMLDivElement>(null)
  const nextBtn = useRef<HTMLButtonElement>(null)
  const skinEl = useRef<HTMLDivElement>(null)
  const scrimEl = useRef<HTMLDivElement>(null)
  const labelHost = useRef<HTMLDivElement>(null)
  const trayT = useRef<Tray | null>(null)
  const [closing, setClosing] = useState(false)
  const grow = useRef(false) // this arrival on the details came from «Далее»: it grows (any other way in arrives open)
  const trayPrev = useRef<Screen>('splash')
  useLayoutEffect(() => {
    const tr = tray({
      box: () => rootEl.current, panel: () => panelEl.current, behind: () => cartEl.current, button: () => nextBtn.current,
      skin: skinEl.current!, scrim: scrimEl.current!, label: labelHost.current!, onClosed: () => setClosing(false),
    })
    trayT.current = tr
    return () => {
      tr.dispose()
      trayT.current = null
    }
  }, [])
  // the details arrive: grow or open; «Назад»: collapse; under the Show it stays until the paper is out (detailsHeld
  // goes); any other exit (a reset, a re-read bounce to the cart, the Show left) drops it at once
  useLayoutEffect(() => {
    const prev = trayPrev.current
    trayPrev.current = screen
    const tr = trayT.current
    if (!tr) return
    if (screen === 'details') {
      if (prev !== 'details') tr.open({ instant: !grow.current })
    } else if (screen === 'cart' && closing) {
      if (prev === 'details') tr.close()
    } else if (!(screen === 'show' && detailsHeld)) tr.kill()
    grow.current = false
  }, [screen, detailsHeld, closing])
  /** «Далее»: the button grows into the panel (mid-collapse too: it turns back). */
  function toDetails() {
    grow.current = true
    setScreen('details')
  }
  /** «Назад»: the panel collapses back into «Далее»; the cart under it is not re-rendered. */
  function backToCart() {
    setClosing(!!trayT.current?.shown)
    setScreen('cart')
  }
  const showScroller = useRef<HTMLDivElement>(null)
  const showThanks = useRef<HTMLHeadingElement>(null)
  const emblemSlot = useRef<HTMLDivElement>(null)
  const printer = useRef<HTMLDivElement>(null)
  const revealStop = useRef<(() => void) | null>(null)
  const thanksStop = useRef<(() => void) | null>(null)
  const stopEnding = () => {
    revealStop.current?.()
    revealStop.current = null
    thanksStop.current?.()
    thanksStop.current = null
  }
  useEffect(() => stopEnding, [])
  // the Show is left (or never came): m8 finishes at once, the held details go
  useEffect(() => {
    if (screen === 'show') return
    revealStop.current?.()
    revealStop.current = null
  }, [screen])

  /** The bow's close-up is done: the Show renders over the held details and m8 plays (only from Details: a re-read that
   *  sent the guest to the cart meanwhile keeps them there). The shot itself recorded nothing. */
  function shotDone(h: Hit) {
    if (screenNow.current !== 'details') return
    const em = still(h.world) // read the world as drawn BEFORE the Show renders
    orderNo.current = showNo(orderNo.current, () => nextKioskNo(bizDay(serverNow())))
    flushSync(() => {
      setDetailsHeld(true)
      setShownNo(orderNo.current)
      setScreen('show')
    })
    h.world.style.visibility = 'hidden'
    const scr = showScreen.current, scroller = showScroller.current, slot = emblemSlot.current
    if (!scr || !scroller || !slot) return setDetailsHeld(false)
    // the number's split-flap: blank cards now, the flaps once the card is printed (the number is its top line, out last)
    const flip = flipboard(printer.current?.querySelector<HTMLElement>('.flip'))
    const stop = reveal({ screen: scr, scroller, slot, prn: printer.current }, em, {
      center: h.center, k: h.k, calm: h.calm, onOut: () => setDetailsHeld(false), onPrinted: () => flip.play(),
    })
    revealStop.current = () => {
      flip.dispose()
      stop()
    }
    // the confirm button went inert with the details: focus (and VoiceOver) moves to the thanks line, not to <body>
    showThanks.current?.focus({ preventScroll: true })
  }

  // A screen change the guest makes crossfades (iPadOS 18) instead of cutting dark ↔ light. Never for the accept,
  // reset(), the idle reset or pruning: those keep plain setScreen and change at once.
  function go(s: Screen, also?: () => void) {
    if (!('startViewTransition' in document)) {
      also?.()
      return setScreen(s)
    }
    document.startViewTransition(() => flushSync(() => { also?.(); setScreen(s) }))
  }

  function reset() {
    stopEnding()
    setDetailsHeld(false)
    setThanking(false)
    setSaveFailed(0)
    setClosing(false)
    setStaff(false)
    orderNo.current = null
    setShownNo(null)
    setAskNew(false)
    setScreen('splash')
    setCart([])
    setOpen(null)
    setEdit(null)
    setHere(null)
    setName('')
    setNote('')
    setIdle(null)
    setAskClear(false)
    setAdded(null)
    setCat('coffee')
    setShownCat('coffee')
    clearTimeout(swap.current)
    setHeld(false)
    setTaste(null)
    resets.current++
    hintDone.current = false
    setHint(false)
    flights.current = 0
    setBarHold(null)
    clearDust()
    fxLayer.current?.replaceChildren()
    sync() // every return to the splash re-reads the menu
  }

  useEffect(() => start(), [])
  // signed in again while mounted (e.g. from another tab): send what queued meanwhile at once
  const wasOut = useRef(signedOut)
  useEffect(() => {
    if (signedBackIn(wasOut.current, signedOut)) sync()
    wasOut.current = signedOut
  }, [signedOut])
  useEffect(() => void (splashSaid.current = closedKey(status)))
  // Opening and closing act on the idle splash only (a guest mid-order finishes): it looks again every OPEN_TICK_MS,
  // and the state bails out of the render while nothing changed.
  useEffect(() => {
    if (screen !== 'splash') return
    const iv = setInterval(() => closedKey() !== splashSaid.current && redrawSplash((n) => n + 1), OPEN_TICK_MS)
    return () => clearInterval(iv)
  }, [screen])
  // a reload in the middle of a Show leaves no order «на экране», and counts as not accepted
  useEffect(() => {
    for (const e of settle()) {
      logEvent('not_accepted', e.id, notAccepted(e, 'reload'))
    }
  }, [])


  // the page speaks the guest's language (the barista card keeps lang="ru"); Admin and Login are Russian
  useEffect(() => {
    document.documentElement.lang = lang
    return () => void (document.documentElement.lang = 'ru')
  }, [lang])

  // iPad: a pinch must not zoom the kiosk, a long press must not open the photo menu
  useEffect(() => {
    const no = (e: Event) => e.preventDefault()
    const kinds = ['gesturestart', 'contextmenu']
    kinds.forEach((k) => addEventListener(k, no))
    return () => kinds.forEach((k) => removeEventListener(k, no))
  }, [])

  useEffect(() => {
    if (!added) return
    const tm = setTimeout(() => setAdded(null), TOAST_MS)
    return () => clearTimeout(tm)
  }, [added])

  useEffect(() => {
    const mark = () => (lastTouch.current = Date.now())
    addEventListener('pointerdown', mark, true)
    addEventListener('keydown', mark, true)
    return () => {
      removeEventListener('pointerdown', mark, true)
      removeEventListener('keydown', mark, true)
    }
  }, [])

  // «Вы ещё здесь?»: 60 s without a touch on the menu, cart, details or the open staff screen; on the Show the SHOW_MS
  // timer opens it instead. Either way it then counts down here.
  useEffect(() => {
    if ((screen === 'splash' && !staff) || thanking) return // the thank-you hands back to the splash by itself
    lastTouch.current = Date.now()
    const iv = setInterval(() => {
      setIdle((s) => (s === null ? (screen !== 'show' && Date.now() - lastTouch.current > IDLE_MS ? IDLE_COUNT : null) : s - 1))
    }, 1000)
    return () => clearInterval(iv)
  }, [screen, staff, thanking])

  // A new deploy reaches the iPad by itself: on the idle splash the page asks every UPDATE_MS which bundle index.html
  // loads now and reloads if it is another one. Unsent orders survive: the outbox lives in localStorage.
  useEffect(() => {
    if (screen !== 'splash' || staff || thanking) return
    const mine = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')
    if (!mine) return // dev server: no hashed bundle
    let live = true
    const iv = setInterval(() => {
      fetch(location.pathname, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((html) => {
        const next = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1]
        if (live && next && next !== mine && screenNow.current === 'splash') location.reload()
      }).catch(() => {}) // offline: try again next time
    }, UPDATE_MS)
    return () => { live = false; clearInterval(iv) }
  }, [screen, staff, thanking])

  // A discount window opens or closes: one re-render with the new prices. Cart lines keep their own moment (grace).
  useEffect(() => {
    if (screen === 'splash') return
    const iv = setInterval(() => setPriceSig(pctSignature()), PRICE_TICK_MS) // the same string bails out of the render
    return () => clearInterval(iv)
  }, [screen])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the countdown ticks in an interval; at 0 reset() also clears refs, the DOM and re-reads
    if (idle !== null && idle <= 0) reset()
  }, [idle])

  useEffect(() => void hush(), [screen, open])

  // no accept in SHOW_MS: «Вы ещё здесь?»; «Продолжить» bumps showRound and the wait starts over
  useEffect(() => {
    if (screen !== 'show' || thanking) return
    const tm = setTimeout(() => setIdle(IDLE_COUNT), SHOW_MS)
    return () => clearTimeout(tm)
  }, [screen, showRound, thanking])

  // Looked up by id on every render, so a swapped menu never leaves a stale drink on screen.
  // A drink archived while its sheet is open stays there as off (setMenu keeps it in productById with off: true), like
  // a stop-listed one: the guest reads «Сегодня нет» instead of the sheet vanishing under the finger.
  const openP = open && (PRODUCTS.find((p) => p.id === open.pid) ?? productById[open.pid])
  if (open && !openP) setOpen(null)
  // A re-read menu may have dropped a drink, size or option: the cart, the totals and the barista read only what is left.
  const lines = pruneCart(cart)
  if (lines !== cart) setCart(lines) // pruneCart returns the same array once nothing is left to prune
  // count, total and saving over the lines that can still be ordered: the bar, the cart and the barista always agree
  const { count, total, saving, anyOff } = cartSums(lines)

  // What the Show records when it appears, as this render has it (read by the effect below, keyed on the screen only)
  const showOrder = useRef<Omit<AcceptInput, 'id' | 'no'>>({ lines: [], name: '', here: false, note: '' })
  useEffect(() => void (showOrder.current = { lines, name, here: !!here, note }))
  // The Show appears: it goes into «Последние заказы». Leaving it: to the cart is «изменён», anything else «не принят»
  // (refused after the accept: accepted is final), and an unaccepted order is logged for the admin report.
  useEffect(() => {
    const prev = prevScreen.current
    prevScreen.current = screen
    if (screen === 'show' && prev !== 'show') {
      entryId.current = record(snapshot({ ...showOrder.current, id: uuid(), no: orderNo.current ?? undefined }))
      shownAt.current = clock()
      exitWhy.current = 'timeout'
    } else if (prev === 'show' && screen !== 'show') {
      const id = entryId.current
      entryId.current = null
      accepting.current = false
      setSaveFailed(0)
      const leave = leaveShow(screen, exitWhy.current)
      // the numbers come from the entry: reset() has already emptied the cart
      if (mark(id, leave.status) && leave.status === 'missed') {
        logEvent('not_accepted', id, notAccepted(list().find((x) => x.id === id), leave.why, clock() - shownAt.current))
      }
    }
  }, [screen])
  // a hold on «Бариста: удерживайте» dies with the screen it started on: no late accept, no press left half-tracked
  useEffect(() => () => endPress(), [screen])
  // A re-read menu may have dropped the open category: show the first one instead of crashing.
  const curCat = CATS.find((c) => c.id === cat) ?? CATS[0]
  const gridCat = CATS.find((c) => c.id === shownCat) ?? CATS[0]

  // m2: the pill sits on the pressed tab (mount, a language's longer labels, a resize); a tap moves it itself
  useLayoutEffect(() => {
    const row = tabRow.current, p = pill.current
    if (screen !== 'menu' || !row || !p) return
    const put = () => {
      const on = row.querySelector<HTMLElement>('.tab[aria-pressed="true"]')
      if (on && !p.getAnimations().length) placePill(p, on)
    }
    put()
    const ro = new ResizeObserver(put)
    ro.observe(row)
    return () => ro.disconnect()
  }, [screen, lang])
  useEffect(() => () => clearTimeout(swap.current), [])

  /** m2: a tab, on the touch: the pill and the tint move at once, the old cards sink, then the new grid is dealt. */
  function chooseCat(c: CatId, tab: HTMLElement) {
    if (c === curCat.id) return
    setCat(c)
    tab.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    if (pill.current) movePill(pill.current, tab)
    tint(warm.current, cool.current, c)
    clearTimeout(swap.current)
    const wait = leave([...gridEl.current?.querySelectorAll<HTMLElement>('.rib-card') ?? [], ...visible(gridEl.current)])
    swap.current = window.setTimeout(() => {
      flushSync(() => setShownCat(c))
      // back to the grid that was leaving (a quick tap and return): its cards come back, also the style a second
      // leave's freeze() wrote into them mid-fade. A fresh ribbon's CSS entrance (rib-in) is kept: only the scripted
      // leave is undone
      gridEl.current?.querySelectorAll<HTMLElement>('.card, .rib-card').forEach((x) => {
        x.getAnimations().forEach((a) => { if (!(a instanceof CSSAnimation)) a.cancel() })
        x.style.opacity = ''
        x.style.transform = ''
      })
      deal(visible(gridEl.current), { dy: 16, duration: 300, stagger: 30 })
    }, wait)
  }

  /** m2: a language (or the arch: Russian) opens the menu as a circle from the finger over the held splash. */
  function chooseLang(l: Lang, x: number, y: number) {
    // the splash may be up to OPEN_TICK_MS behind the clock: the moment of the tap decides
    if (closedNow(getStatus())) return redrawSplash((n) => n + 1)
    flushSync(() => {
      setLang(l)
      setHeld(true)
      setScreen('menu')
    })
    const m = menuEl.current
    if (!m) return setHeld(false)
    void enterMenu(m, x, y, document.querySelector('.m1-layer')).then(() => setHeld(false))
    deal(visible(gridEl.current), { dy: 24, duration: 360, stagger: 40, delay: 260 }) // dealt as the edge sweeps past them
  }

  useEffect(() => {
    // An effect, not a render-time update: the screen being left must commit first, so the Show's record and exit
    // effects above see it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (screen === 'cart' && lines.length === 0) setScreen('menu')
    // something ran out (or left the menu) after the cart: the guest sees it marked there before the barista does
    if (screen === 'show' && accepting.current) return
    if ((screen === 'details' || screen === 'show') && (anyOff || lines.length === 0)) setScreen('cart')
  }, [screen, lines.length, anyOff])

  const inCart = (pid: string) => lines.filter((l) => l.pid === pid).reduce((s, l) => s + l.qty, 0)
  // «+» at a price that no longer holds starts a line of its own (stepLine)
  const inc = (key: string, d: number) => setCart((c) => stepLine(c, key, d))
  const decLast = (pid: string) => {
    const last = [...lines].reverse().find((l) => l.pid === pid)
    if (last) inc(last.key, -1)
    hush() // at 1 the pill unmounts: the 2nd tap must not quick-add on the photo
  }

  /**
   * One cup straight into the cart (a size chip; the photo of a drink without options): the default options, priced
   * at the tap. Nothing is added when it is off (stop-listed, archived) or 'full' (MAX_QTY or MAX_LINES): nothing flies,
   * nothing to undo, and the answer says which.
   */
  function quick(p: Product, size: number, photo: HTMLElement | null): 'added' | 'off' | 'full' {
    const at = serverNow()
    const r = quickAdd(lines, p.id, size, at)
    if (!r) return cannotAdd(lines, p.id, size, at) ?? 'off'
    const fx = fxLayer.current
    if (reduced() || !photo || !fx) setCart(r.lines)
    else {
      // m6 quickAdd: the card photo, cut to a round token, takes the arc into the bar's count
      const tk = token(fx, photo)
      holdBar()
      flushSync(() => setCart(r.lines))
      const bar = document.querySelector<HTMLElement>('.cart-bar')
      if (!bar) {
        tk.wx.remove()
        landBar()
      } else {
        const land = landingPoint(bar)
        if (lines.length === 0) rise(bar)
        void toss(tk, land).then(landBar)
      }
    }
    // the undo takes back this cup: the line it merged into, or the new one (after a window, a line of its own)
    setAdded({ key: r.key, name: p.name, ml: p.sizes[size].ml })
    return 'added'
  }

  /** The photo or the name: a drink with options opens its screen, one without goes straight into the cart. */
  function tap(p: Product, photo: HTMLElement | null) {
    if (isQuick(p)) return void quick(p, 0, photo) // the first size, as on its card
    cardPhoto.current = photo
    // where the guest sees the photo now (lifted)
    const b = photo?.getBoundingClientRect()
    flushSync(() => setOpen({ pid: p.id, size: 0 }))
    const parts = sheetParts()
    const card = photo?.closest<HTMLElement>('.card, .rib-card, .taste-card')
    if (!photo || !b || !parts || !card) return void fadeSheet(false)
    // m3: the card photo flies into the sheet and the drink's colour pours out of the card
    openMorph(parts, card, photo, { x: b.left, y: b.top, w: b.width, h: b.height }, tintOf(p))
  }

  /** «Мишень вкуса» opens as a circle from the finger (from the button's middle for a keyboard or VoiceOver). */
  function openTaste(e: ME<HTMLElement>) {
    const b = e.currentTarget.getBoundingClientRect()
    setTaste(e.detail ? { x: e.clientX, y: e.clientY } : { x: b.left + b.width / 2, y: b.top + b.height / 2 })
    hush()
  }

  // ---- m7 ----
  /** A row's exit is done: it leaves the cart and the rows below rise on «посадка». */
  function removeLine(key: string, now: boolean) {
    const drop = () => setCart((c) => c.filter((x) => x.key !== key))
    if (now) flushSync(drop) // the dust's sweep is done: the rows below rise into the gap from this layout
    else drop()
  }
  // A cart line's drink screen: it fades in over the cart, preset to the line. «Сохранить» puts the change into the line
  // (editLine: its quantity kept, priced at the tap like a fresh add, joined with an identical line as addLine would) as
  // the sheet fades out; «Отмена» (or a pull down) only fades it out.
  function openEdit(key: string) {
    flushSync(() => setEdit(key))
    fadeSheet(false)
    hush()
  }
  function closeEdit(key: string, commit?: () => void) {
    const end = () => {
      commit?.()
      setEdit((k) => (k === key ? null : k))
    }
    const a = fadeSheet(true)
    if (!a) return end()
    a.finished.finally(end)
  }
  function saveEdit(key: string, size: number, mods: string[]) {
    const at = serverNow()
    // a reset or a re-read meanwhile: editLine finds no line (or refuses) and the cart stays as it is
    closeEdit(key, () => setCart((c) => editLine(c, key, size, mods, at) ?? c))
  }
  // the line open on its drink screen; gone (removed, cleared, a reset), the screen goes with it
  const editL = screen === 'cart' && edit !== null ? lines.find((l) => l.key === edit) : undefined
  const editP = editL && productById[editL.pid]
  if (edit !== null && !editL) setEdit(null)

  // a screen change (or a reset) finishes every crumble: its line goes, the dust canvas goes
  useEffect(() => clearDust(), [screen])
  /** A line was touched: a shown hint goes; before it shows, a swipe means it never will, a +/− only restarts the calm. */
  function hintOff(swiped: boolean) {
    if (swiped) hintDone.current = true
    if (hint) setHint(false)
    else setHintClock((c) => c + 1)
  }
  useEffect(() => {
    if (screen !== 'cart' || hintDone.current) return
    const tm = setTimeout(() => {
      if (hintDone.current) return
      hintDone.current = true
      setHint(true)
      rows.current.get(lines[0]?.key)?.peek() // the first line peeks 56 px and springs back
    }, HINT_MS)
    return () => clearTimeout(tm)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the calm restarts on arrival and on a touch, not on every render
  }, [screen, hintClock])
  // leaving the cart takes a shown hint with it
  useEffect(() => () => setHint(false), [screen])

  // ---- m6: the bar holds its numbers while a drink is in the air; the last one to land lets them roll ----
  function holdBar() {
    flights.current++
    setBarHold((h) => h ?? { count, total, first: lines.length === 0 })
  }
  function landBar() {
    if (flights.current > 0) flights.current--
    const bar = document.querySelector<HTMLElement>('.cart-bar')
    if (flights.current === 0) flushSync(() => setBarHold(null))
    if (bar && fxLayer.current && !reduced()) caught(fxLayer.current, bar, bar.querySelector('.cb-l'), landingPoint(bar))
  }
  function landingPoint(bar: HTMLElement) {
    const c = (bar.querySelector('.cb-count') ?? bar).getBoundingClientRect()
    return { x: c.left + Math.min(c.width / 2, 24), y: bar.getBoundingClientRect().top + 8 }
  }
  /** «Добавить»: the button becomes a cup holder, the drink drops in as a token and is tossed into the bar. */
  async function addFromSheet(pid: string, size: number, mods: string[], qty: number, parts: { photo: HTMLElement | null; cup: HTMLElement | null; button: HTMLElement; sheet: HTMLElement | null }) {
    const at = serverNow() // priced at the tap, as the button showed it (not when the flight commits)
    const fx = fxLayer.current
    const { photo, cup, button, sheet } = parts
    if (reduced() || !fx || !photo || !cup || !sheet) {
      setCart((c) => addLine(c, pid, size, mods, qty, at))
      return closeSheet()
    }
    sheet.classList.add('leaving') // its buttons stop answering
    const gen = resets.current
    const first = lines.length === 0
    const c = cupPoint(cup, pid, 'center')
    holdBar()
    const tk = await holder(fx, { photo, cup, button, sheet, center: { x: c.x, y: c.y, w: c.w }, added: t('added') })
    if (gen !== resets.current) return tk.wx.remove() // reset meanwhile: nothing is added
    flushSync(() => {
      setCart((x) => addLine(x, pid, size, mods, qty, at))
      setOpen((o) => (o?.pid === pid ? null : o))
    })
    const bar = document.querySelector<HTMLElement>('.cart-bar')
    if (!bar) {
      tk.wx.remove()
      return landBar()
    }
    const land = landingPoint(bar)
    if (first) rise(bar)
    await toss(tk, land)
    if (gen === resets.current) landBar()
  }

  /** The open sheet's parts the m3 morph animates (React rendered them; the hosts are empty). */
  function sheetParts() {
    const sheet = document.querySelector<HTMLElement>('[role=dialog].sheet')
    const photo = sheet?.querySelector<HTMLElement>('.drink-photo')
    const cup = sheet?.querySelector<HTMLElement>('.sheet-cup')
    const flyHost = sheet?.querySelector<HTMLElement>('.m3-fly-host')
    if (!sheet || !photo || !cup || !flyHost || !fieldHost.current) return null
    return { sheet, photo, cup, flyHost, fieldHost: fieldHost.current }
  }

  function closeSheet() {
    const cur = open
    const a = fadeSheet(true)
    if (!a) return setOpen(null)
    // only this drink closes: state set during the 200 ms (an idle reset, a menu re-read) stays
    a.finished.finally(() => setOpen((o) => (o === cur ? null : o)))
  }

  // «Меню»: m3 plays the open backwards into the card. A sheet the finger pulled down fades from where it was let go.
  function closeView() {
    const parts = sheetParts()
    if (!parts || parts.sheet.style.transform || !openP) return closeSheet()
    parts.sheet.classList.add('leaving') // its buttons stop answering
    const cur = open
    const target = cardPhoto.current
    void closeMorph(parts, target?.closest<HTMLElement>('.card, .rib-card, .taste-card') ?? null, target, tintOf(openP)).then(() => {
      flushSync(() => setOpen((o) => (o === cur ? null : o)))
      if (target?.isConnected) landed(target)
    })
  }
  // whatever closed the sheet (an add, a reset, a re-read): no field or hidden photo is left behind
  useEffect(() => void (!open && settleMorph()), [open])

  // «Бариста: удерживайте»: one finger held HOLD_ACCEPT_MS accepts while the fill inside the button shows the time (a
  // guest tapping on, with one finger or two, never does). An early lift nudges the line above; sliding off (> 10 px), a
  // cancel, a lost capture or a second finger drop the press quietly. The click after a pointer press never acts: only
  // a keyboard's or VoiceOver's click (detail 0) accepts, at once. A busy page must not turn a short press into an accept:
  // the lift is timed by its event timeStamp, and a timer that fires late lets a queued lift or cancel run first.
  const press = useRef({ id: null as number | null, x: 0, y: 0, at: 0, ts: 0, timer: 0 })
  const acceptBtn = useRef<HTMLButtonElement>(null)
  function endPress(keepFill = false) {
    clearTimeout(press.current.timer)
    press.current.id = null
    if (!keepFill) delete acceptBtn.current?.dataset.hold
  }
  function pressDown(e: PE<HTMLButtonElement>) {
    const p = press.current
    if (p.id !== null) return endPress() // a second finger: never an accept
    if (e.button > 0 || accepting.current) return
    Object.assign(p, { id: e.pointerId, x: e.clientX, y: e.clientY, at: clock(), ts: e.timeStamp })
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a scripted pointer has nothing to capture */ }
    e.currentTarget.dataset.hold = ''
    p.timer = window.setTimeout(holdDue, HOLD_ACCEPT_MS)
  }
  // more than 100 ms late (a stall): wait one more task, so a lift or a cancel queued behind the stall is handled first
  function holdDue() {
    const p = press.current
    if (clock() - p.at > HOLD_ACCEPT_MS + 100) p.timer = window.setTimeout(() => pressEnd(HOLD_ACCEPT_MS), 0)
    else pressEnd(HOLD_ACCEPT_MS)
  }
  function pressEnd(heldMs: number) {
    const { x, y } = press.current
    const act = holdAction({ accepting: accepting.current, heldMs })
    endPress(act === 'accept')
    if (act === 'nudge') nudge(onlyBarista.current, calm())
    if (act === 'accept') accepted({ x, y })
  }
  const pressOff = (e: PE<HTMLButtonElement>) => void (e.pointerId === press.current.id && endPress())
  const baristaHold = {
    onPointerDown: pressDown,
    onPointerMove: (e: PE<HTMLButtonElement>) => {
      const p = press.current
      if (e.pointerId === p.id && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) endPress()
    },
    // when the finger lifted, not when a busy page got to it; an odd timeStamp origin can only shorten the hold
    onPointerUp: (e: PE<HTMLButtonElement>) => {
      const p = press.current
      if (e.pointerId === p.id) pressEnd(Math.min(e.timeStamp - p.ts, clock() - p.at))
    },
    onPointerCancel: pressOff,
    onLostPointerCapture: pressOff,
    onClick: (e: ME<HTMLButtonElement>) => void (e.detail === 0 && holdAction({ accepting: accepting.current, heldMs: HOLD_ACCEPT_MS }) === 'accept' && accepted(null)),
    onContextMenu: (e: ME<HTMLButtonElement>) => e.preventDefault(), // a long press is the gesture, not a menu
  }

  // The accept: FIRST the order is queued (once), then m9's thank-you plays from the finger (the button's centre for a
  // keyboard) with no idle, no Show timer, no pruning bounce (its layer swallows taps), and hands back to the splash at
  // 3.3 s. Not queued (storage full): no thank-you, the fill drops, the Show stays and says so.
  function accepted(at: { x: number; y: number } | null) {
    const button = acceptBtn.current
    if (!button) return
    accepting.current = true
    const r = acceptOrder({ id: acceptId(entryId.current, uuid), lines, name, here: here!, note, no: orderNo.current ?? undefined }, acceptDeps) // here is set: «Удерживайте, чтобы заказать» needs it
    if (!r.ok) {
      accepting.current = false
      delete button.dataset.hold
      return setSaveFailed((n) => n + 1)
    }
    setSaveFailed(0)
    button.dataset.done = '' // the ring closes only now, with the accept (index.css .hb)
    setIdle(null)
    setThanking(true)
    const b = button.getBoundingClientRect()
    const scr = showScreen.current
    if (!scr) return reset()
    thanksStop.current = thanks({
      screen: scr, button, lang,
      text: name.trim() ? fill(t('orderInName'), { n: name.trim() }) : t('orderIn'),
      x: at?.x ?? b.left + b.width / 2, y: at?.y ?? b.top + b.height / 2,
      commit: () => flushSync(reset),
    })
  }

  // «Принять» in «Последние заказы»: the same path (acceptOrder: queued first, then «принят»), with the guest's number
  // and the entry's id, so place_order records it once. A drink stop-listed or archived since the card is sent all the
  // same (place_order keeps it); only a size the kiosk cannot name fails, before anything is queued. A size the editor
  // moved since is followed by its id. It sends the total the barista card showed (e.total): if the menu's price
  // changed since, the server keeps that figure and flags price_mismatch (an old server answers price_changed, which
  // the outbox logs). An entry already accepted is not sent again.
  function staffAccept(e: Entry): string | null {
    const now = list().find((x) => x.id === e.id)?.status
    if (now === 'accepted') return null // the saved history: a double tap sees the first
    if (now === 'cancelled') return 'Заказ отменён — верните его, если гость передумал' // never re-sent as a fresh accept
    const o = { id: e.id, lines: acceptCart(e.cart), name: e.name, here: e.here, note: e.note, total: e.total, no: e.no }
    const block = acceptBlock(o.lines)
    if (block) return block
    try {
      rpcArgs(o)
    } catch {
      return 'Не удалось: напитка нет в меню'
    }
    return acceptOrder(o, acceptDeps).ok ? null : UI.notSavedFull.ru
  }
  const hold = useHold(() => { setStaff(true); hush() })
  const behind = open ? true : undefined // the menu under an open drink sheet
  const under = open || taste ? true : undefined // …and under «Мишень вкуса», whose cart bar and toast stay live

  return (
    <div
      ref={rootEl}
      className={`kiosk relative h-dvh overflow-hidden text-ink font-ui ${EDGE[screen]}`}
      onClickCapture={(e) => {
        // «Далее» mid-collapse is meant: it turns the tray back
        if (tooFresh(quiet.current, performance.now()) && !(closing && (e.target as Element).closest('[data-tray-next]'))) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
    >
      {(screen === 'splash' || held) && (
        <div className={held ? 'absolute inset-0' : 'h-full'} inert={held || staff || undefined}>
          <Splash closed={closedNow(status) ? closedLines(status) : null} live={!staff} signedOut={signedOut} onLang={chooseLang} hold={hold} />
        </div>
      )}

      {screen === 'menu' && (
        <div ref={menuEl} className="relative isolate h-full flex flex-col bg-bg">
          {/* m2: the ground warms or cools with the category */}
          <div ref={warm} aria-hidden="true" className="m2-tint m2-warm" style={{ opacity: TONE[curCat.id]?.[0] ?? 0 }} />
          <div ref={cool} aria-hidden="true" className="m2-tint m2-cool" style={{ opacity: TONE[curCat.id]?.[1] ?? 0 }} />
          {/* the drink sheet open over it: the menu behind is inert (no focus, no screen reader), the sheet is a dialog */}
          <header className="flex items-center justify-between gap-3 px-4 md:px-8 pt-4 pb-2" inert={under}>
            {/* held 1.5 s: the staff PIN pad */}
            <div {...hold} className={`${hold.className} flex items-center gap-2 text-primary`}>
              <Mark className="w-10 md:w-12" />
              {/* on a phone the name gives way to «Начать заново», so the header stays one line */}
              <span className={`font-display text-lg sm:text-xl md:text-2xl whitespace-nowrap ${lines.length > 0 ? 'max-sm:hidden' : ''}`}>Archer's Coffee</span>
            </div>
            <div className="flex items-center gap-1 md:gap-3">
              {lines.length > 0 && <button onClick={() => setAskClear(true)} className="btn-ghost text-muted whitespace-nowrap"><Morph text={t('restart')} /></button>}
              <LangSwitch lang={lang} onChange={setLang} />
            </div>
          </header>
          <nav className="no-scrollbar overflow-x-auto px-4 md:px-8 py-2 shrink-0" aria-label={t('menu')} inert={under}>
            <div ref={tabRow} className="tabs-row">
              {CATS.map((c) => (
                <button
                  key={c.id}
                  // on the touch, like the prototype; a keyboard's click (detail 0) too
                  onPointerDown={(e) => e.button === 0 && chooseCat(c.id, e.currentTarget)}
                  onClick={(e) => e.detail === 0 && chooseCat(c.id, e.currentTarget)}
                  aria-pressed={curCat.id === c.id}
                  className="tab"
                >
                  <TabFace c={c} lang={lang} />
                </button>
              ))}
              {/* one wine pill with cream copies of the labels, cut to the pressed tab by clip-path */}
              <div ref={pill} className="m2-pill" aria-hidden="true">
                {CATS.map((c) => <span key={c.id} className="tab m2-ghost"><TabFace c={c} lang={lang} /></span>)}
              </div>
            </div>
          </nav>
          {/* key: a new category starts at the top instead of keeping the old scroll */}
          <main ref={gridEl} key={gridCat.id} className="flex-1 overflow-y-auto px-4 md:px-8 pt-2 pb-36" inert={under}>
            {/* the tab above already shows the category: the heading is for screen readers, the photos start higher */}
            <h1 className="sr-only">{gridCat.name[lang]}</h1>
            {/* the first category only: the menu opens on it, the other tabs go straight to their drinks */}
            {gridCat.id === CATS[0]?.id && <Ribbon lang={lang} onTap={tap} onTaste={openTaste} />}
            <ul className="grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8">
              {PRODUCTS.filter((p) => p.cat === gridCat.id).map((p) => (
                <Card key={p.id} p={p} lang={lang} n={inCart(p.id)} onTap={tap} onAdd={quick} onDec={decLast} />
              ))}
              {/* the empty end of the last row (CSS hides it when the row is full) */}
              <li className="card taste-cell">
                <button className="taste-cell-btn" onClick={(e) => openTaste(e)} aria-label={`${t('tasteAsk')} ${t('tasteTitle')}`}><TasteFace lang={lang} /></button>
              </li>
            </ul>
          </main>
          {taste && <Taste lang={lang} from={taste} products={PRODUCTS} inert={behind} onPick={tap} onClose={() => { setTaste(null); hush() }} />}
          {lines.length > 0 && (
            <button onClick={() => go('cart', () => setTaste(null))} className="cart-bar" inert={behind}>
              {/* m6: the numbers roll when the drink lands (held until then); a first bar's label shows with it */}
              <span className="cb-l flex items-baseline gap-3" style={barHold?.first ? { opacity: 0 } : undefined}>
                <span className="cb-count">
                  <Odo value={barHold?.count ?? count} text={drinks(barHold?.count ?? count, lang)} />
                  {' '}
                  {/* «1 напиток» → «2 напитка»: the word morphs, the numbers roll beside it */}
                  <span aria-hidden="true"><Morph text={drinks(barHold?.count ?? count, lang).replace(/^\d+ /, '')} /></span>
                </span>
                <span className="font-normal opacity-85 tabular-nums">
                  <Odo value={barHold?.total ?? total} suffix={PRICE_SUFFIX} text={tenge(barHold?.total ?? total)} />
                  {anyOff && <span className="opacity-75"> · {t('soldOut')}</span>}
                </span>
              </span>
              <Morph text={t('checkout')} />
            </button>
          )}
          {/* stays mounted, so a screen reader hears each quick add */}
          <div role="status" inert={behind}>
            {/* gone from the cart (cleared, pruned by a menu re-read): nothing left to undo */}
            {added && lines.some((l) => l.key === added.key) && (
              <button
                onClick={() => { inc(added.key, -1); setAdded(null); hush() }}
                className={`toast toast-in ${taste ? 'toast-up' : ''}`}
              >
                {`+ ${added.name[lang]}${added.ml ? ` ${added.ml} ${t('ml')}` : ''} · `}
                <span className="font-semibold underline underline-offset-4">{t('undo')}</span>
              </button>
            )}
          </div>
          <div ref={fieldHost} aria-hidden="true" />
          {open && openP && (
            <DrinkView
              key={open.pid}
              p={openP}
              initSize={open.size}
              lines={lines}
              lang={lang}
              onClose={closeView}
              onAdd={(size, mods, qty, parts) => void addFromSheet(open.pid, size, mods, qty, parts)}
            />
          )}
        </div>
      )}

      {(screen === 'cart' || screen === 'details' || closing || detailsHeld) && (
        // under the details panel it stays mounted (the tray scales it), inert
        <div ref={cartEl} className="tray-behind safe absolute inset-0 flex flex-col bg-bg" inert={screen !== 'cart' || !!editL || undefined}>
          {/* the header sits in the list's column, the title on its own line under Back and «Очистить» */}
          <header className="w-full max-w-2xl mx-auto px-4 md:px-8 pt-4">
            <div className="flex items-center justify-between gap-3">
              <Back label={t('menu')} onClick={() => go('menu')} />
              <button onClick={() => setAskClear(true)} className="btn-ghost text-muted">{t('clear')}</button>
            </div>
            <h1 className="t-title mt-4 md:mt-6">{t('yourOrder')}</h1>
          </header>
          <main className="flex-1 overflow-y-auto">
            <div className="max-w-2xl mx-auto px-4 md:px-8 py-2">
              {/* m7: after 5 s without a touch on a line, once per order */}
              {hint && <p className="m7-hint" aria-hidden="true">← {t('swipeHint')}</p>}
              <ul ref={listEl} onPointerDownCapture={() => hintOff(false)}>
                {lines.map((l, i) => (
                  <CartRow
                    key={l.key}
                    l={l}
                    i={i}
                    lang={lang}
                    reg={(k, a) => (a ? rows.current.set(k, a) : rows.current.delete(k))}
                    onSwipe={() => hintOff(true)}
                    layer={() => fxLayer.current}
                    onRemove={(now) => removeLine(l.key, now)}
                    onInc={() => inc(l.key, 1)}
                    onDec={() => inc(l.key, -1)}
                    onEdit={editable(l) ? () => openEdit(l.key) : undefined}
                  />
                ))}
              </ul>
              <Suggest lang={lang} lines={lines} onAdd={(p) => { quick(p, 0, null); hush() }} />
            </div>
          </main>
          <footer className="border-t border-line">
            <div className="max-w-2xl mx-auto px-4 md:px-8 pt-3 pb-5">
              {/* reserved: the saving appearing or going never moves the total */}
              <p className={`cart-save ${saving > 0 ? '' : 'invisible'}`} aria-hidden={saving > 0 ? undefined : true}>
                {fill(t('youSave'), { n: tenge(saving) })}
              </p>
              <div className="flex justify-between items-baseline mb-3">
                <span className="text-lg text-muted">{t('total')}</span>
                <Odo className="text-[1.75rem] font-semibold tabular-nums" value={total} suffix={PRICE_SUFFIX} text={tenge(total)} />
              </div>
              {anyOff && <p role="status" className="text-primary font-medium text-center mb-2">{t('offNote')}</p>}
              <button ref={nextBtn} data-tray-next onClick={toDetails} disabled={anyOff} className="btn-primary w-full">
                {t('next')}
              </button>
              <p className="text-center text-base text-muted mt-2">{t('payAtBar')}</p>
            </div>
          </footer>
        </div>
      )}

      {editL && editP && (
        <DrinkView
          key={`edit:${editL.key}`}
          p={editP}
          initSize={editL.size}
          lines={lines}
          lang={lang}
          edit={editL}
          onClose={() => closeEdit(editL.key)}
          onSave={(size, mods) => saveEdit(editL.key, size, mods)}
        />
      )}

      {/* the tray's layers between the cart and the panel: React-empty, fx/tray.ts paints them */}
      <div ref={scrimEl} className="tray-scrim" aria-hidden="true" />
      <div ref={skinEl} className="tray-skin" aria-hidden="true" />
      <div ref={labelHost} className="tray-label" aria-hidden="true" />
      {(screen === 'details' || detailsHeld || closing) && (
        // one panel throughout, so the held details (and their bow) are the same mounted tree under the Show's paper
        <div ref={panelEl} className="tray-panel" inert={screen !== 'details' || undefined}>
          <Details
            lang={lang}
            total={total}
            here={here}
            setHere={setHere}
            name={name}
            setName={setName}
            note={note}
            setNote={setNote}
            onBack={backToCart}
            blocked={() => tooFresh(quiet.current, performance.now())}
            onDone={shotDone}
          />
        </div>
      )}

      {screen === 'show' && (
        // the outer layer carries the paper (m8 opens it as a circle) and m9's thank-you; the column scrolls inside it
        <div ref={showScreen} className="show-screen relative isolate h-full bg-paper">
          <div ref={showScroller} inert={thanking || undefined} className="show h-full overflow-y-auto overflow-x-hidden px-4 md:px-8 pt-4 pb-6 flex flex-col">
            <div className="show-top w-full max-w-[600px] mx-auto flex items-center justify-between gap-3">
              <Back label={t('editOrder')} onClick={() => go('cart')} />
              <button onClick={() => setAskNew(true)} className="btn-ghost text-muted">{t('newOrder')}</button>
            </div>
            <div className="show-main w-full max-w-[600px] mx-auto">
              {/* m8: the target the arrow hit lands here as the emblem */}
              <div ref={emblemSlot} className="m8-slot" aria-hidden="true" />
              <h1 ref={showThanks} tabIndex={-1} className="t-display show-thanks outline-none">{name.trim() ? fill(t('thanksName'), { n: name.trim() }) : t('thanks')}</h1>
              <p className="show-sub">{t('showBarista')}</p>
              <p className="show-pay">{t('payAtBar')}</p>
              {/* the printer: rendered here, fx/printer.ts only animates it */}
              <div ref={printer} className="prn mt-5">
                <div className="prn-slot" aria-hidden="true" />
                <div className="prn-feed">
                  <Receipt flip className="prn-paper" e={{ ...snapshot({ id: '', name, here: !!here, note, lines, no: shownNo ?? undefined }), saving, total }}>
                    {/* the guest's language: it tells the guest not to tap; the button itself is the barista's, in Russian */}
                    <p ref={onlyBarista} className="barista-only">{t('baristaOnly')}</p>
                    {/* a pointer hold of HOLD_ACCEPT_MS (the fill) or a keyboard's click: baristaHold above. The ring round it
                        runs on the same data-hold and --hold as the fill (CSS only), so the two always agree */}
                    <div className="relative mt-2" style={{ '--hold': `${HOLD_ACCEPT_MS}ms` } as CSSProperties}>
                      <button
                        ref={acceptBtn}
                        lang="ru"
                        {...baristaHold}
                        className="btn-primary hold-accept w-full min-h-18 text-2xl"
                      >
                        Бариста: удерживайте
                      </button>
                      <HoldRing />
                    </div>
                    {/* not queued (storage full): the barista takes the order from this screen */}
                    {saveFailed > 0 && <p key={saveFailed} role="alert" lang={lang} className="text-primary font-semibold text-center mt-2">{t('saveFailed')}</p>}
                  </Receipt>
                </div>
              </div>
              {/* SHOW_MS still runs (then «Вы ещё здесь?»), but its bar stays hidden: the hold fill is the one bar here (m8) */}
              <div className="countdown mt-5 invisible" aria-hidden="true">
                <span key={showRound} style={{ '--d': `${SHOW_MS}ms` } as CSSProperties} />
              </div>
              {status.pending > 0 && <p className="text-sm text-muted text-center mt-3">Не отправлено в отчёт: {status.pending}</p>}
            </div>
          </div>
        </div>
      )}

      <div ref={fxLayer} className="fx-layer" aria-hidden="true" />

      {staff && <Staff status={status} signedOut={signedOut} onClose={() => { setStaff(false); hush() }} onAccept={staffAccept} />}

      {askNew && (
        <Dialog title={t('restartAsk')}>
          <button className="btn-primary" onClick={() => { exitWhy.current = 'new_order'; reset() }}>{t('restart')}</button>
          <button autoFocus className="btn-outline" onClick={() => { setAskNew(false); hush() }}>{t('no')}</button>
        </Dialog>
      )}

      {askClear && (
        <Dialog title={t('clearAsk')}>
          {/* «Начать заново» in the menu goes back to the splash; «Очистить» in the cart stays in the menu */}
          <button className="btn-primary" onClick={screen === 'menu' ? reset : () => { setCart([]); setAdded(null); setAskClear(false) }}>{t('yesClear')}</button>
          <button autoFocus className="btn-outline" onClick={() => setAskClear(false)}>{t('no')}</button>
        </Dialog>
      )}

      {idle !== null && (
        <Dialog title={t('idleTitle')}>
          {/* over the staff screen (opened from the splash only) there is no guest order to reset: it is staff Russian */}
          <p className="text-lg -mt-2 mb-2">{staff && screen === 'splash'
            ? `Через ${Math.max(0, idle)} с экран персонала закроется`
            : fill(t('idleText'), { s: Math.max(0, idle) })}</p>
          <button
            autoFocus
            className="btn-primary"
            onClick={() => {
              lastTouch.current = Date.now()
              setIdle(null)
              if (screen === 'show') setShowRound((r) => r + 1)
              hush()
            }}
          >
            {t('keep')}
          </button>
          <button
            className="btn-outline"
            onClick={() => {
              if (screen === 'show') exitWhy.current = 'new_order' // the guest chose it; only the countdown is a timeout
              reset()
            }}
          >
            {t('restart')}
          </button>
        </Dialog>
      )}
    </div>
  )
}

/**
 * Press and hold for HOLD_MS → onOpen(). A ring fills under the finger (CSS only; it shows after 120 ms, so a plain tap
 * draws nothing). Moving more than 10 px, an early lift, a cancel or a second finger cancel it; after a completed hold
 * the lift's click is swallowed. Spread the returned props on the element (capture phase).
 */
function useHold(onOpen: () => void, ms = HOLD_MS) {
  const cb = useRef(onOpen)
  useEffect(() => void (cb.current = onOpen))
  const s = useRef({ id: null as number | null, x: 0, y: 0, timer: 0, ring: null as HTMLElement | null, done: false, eatUntil: 0 })
  const drop = (how: string) => {
    const r = s.current.ring
    if (!r) return
    s.current.ring = null
    r.classList.add(how)
    setTimeout(() => r.remove(), 220)
  }
  const end = () => {
    clearTimeout(s.current.timer)
    s.current.id = null
    s.current.done = false
    drop('is-off')
  }
  useEffect(() => () => end(), [])
  return {
    className: 'hold-target',
    onPointerDownCapture(e: PE<HTMLElement>) {
      const st = s.current
      if (st.id !== null) return end() // a second finger
      if (e.button > 0) return
      st.id = e.pointerId
      st.x = e.clientX
      st.y = e.clientY
      st.done = false
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a scripted pointer has nothing to capture */ }
      const ring = document.createElement('div')
      ring.className = 'hold-ring'
      ring.setAttribute('aria-hidden', 'true')
      ring.style.cssText = `--ms:${ms}ms;transform:translate3d(${st.x}px,${st.y}px,0)`
      ring.innerHTML = '<i class="hold-a"><b></b></i><i class="hold-b"><b></b></i>'
      document.body.append(ring)
      st.ring = ring
      st.timer = window.setTimeout(() => {
        st.done = true
        drop('is-done')
        cb.current()
      }, ms)
    },
    onPointerMoveCapture(e: PE<HTMLElement>) {
      const st = s.current
      if (e.pointerId !== st.id || st.done) return
      if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) end()
    },
    onPointerUpCapture(e: PE<HTMLElement>) {
      const st = s.current
      if (e.pointerId !== st.id) return
      if (st.done) st.eatUntil = performance.now() + 600 // the lift after opening is no tap
      end()
    },
    onPointerCancelCapture(e: PE<HTMLElement>) {
      if (e.pointerId === s.current.id) end()
    },
    onClickCapture(e: ME<HTMLElement>) {
      if (performance.now() < s.current.eatUntil) {
        s.current.eatUntil = 0
        e.stopPropagation()
        e.preventDefault()
      }
    },
    style: { touchAction: 'none' } as CSSProperties,
  }
}
type Hold = ReturnType<typeof useHold>

/** A locked control answers a tap: the line that explains it rises a little and turns wine, then settles (900 ms). */
function nudge(el: Element | null, still: boolean, color = ['#6E5A5C', '#650103', '#6E5A5C']) {
  el?.animate(still ? { color } : { color, transform: ['none', 'scale(1.08)', 'none'] }, { duration: 900, easing: 'ease-in-out' })
}

/** `closed`: what to say instead of the language buttons (no menu read yet: «order at the counter»; closed by the hours,
 *  «Закрыть сейчас» or the admin: «Мы закрыты. Откроемся…»), per language; null = open. m1 «Витрина» fills the
 *  React-empty layer while `live` (not under the staff screen); closed and untouched for REST_MS, it rests on a still
 *  frame until it opens or a finger touches the screen. */
function Splash({ closed, live, signedOut, onLang, hold }: { closed: Record<Lang, string> | null; live: boolean; signedOut: boolean; onLang: (l: Lang, x: number, y: number) => void; hold: Hold }) {
  const layer = useRef<HTMLDivElement>(null)
  const cb = useRef({ closed: !!closed, onLang })
  useEffect(() => void (cb.current = { closed: !!closed, onLang }))
  const isClosed = !!closed
  // rest: `since` is when it closed or was last touched (performance.now()); opening or a touch wakes it
  const since = useRef(0)
  const [resting, setResting] = useState(false)
  useEffect(() => {
    since.current = performance.now()
    return () => setResting(false)
  }, [isClosed])
  useEffect(() => {
    const first = restIn(isClosed, since.current, performance.now())
    if (resting || first === null) return
    // a touch only moves `since`: the timer looks again when it fires
    const check = () => {
      const wait = restIn(isClosed, since.current, performance.now())
      if (wait === 0) setResting(true)
      else if (wait !== null) tm = window.setTimeout(check, wait)
    }
    let tm = window.setTimeout(check, first)
    return () => clearTimeout(tm)
  }, [isClosed, resting])
  const wake = () => {
    since.current = performance.now()
    setResting(false)
  }
  // rebuilt when the menu it shows changes (Splash re-renders on every sync); an unchanged menu never restarts it
  const sig = vitrinaSig()
  const show = useRef<ReturnType<typeof vitrina> | null>(null)
  useEffect(() => {
    if (!live || !layer.current) return
    // a tap on the arch orders in Russian, from the finger; closed, it re-reads the menu instead
    const v = vitrina(layer.current, { photo: (p, big) => photoFiles(p, big)[0], onTap: (x, y) => (cb.current.closed ? sync() : cb.current.onLang('ru', x, y)) })
    show.current = v
    return () => {
      show.current = null
      v.dispose()
    }
  }, [live, sig])
  // after the build above (same keys), so a rebuilt vitrina starts at rest too
  const still = resting && isClosed
  useEffect(() => show.current?.rest(still), [still, live, sig])
  const from = (e: ME<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.detail === 0 ? [r.left + r.width / 2, r.top + r.height / 2] : [e.clientX, e.clientY]
  }
  return (
    <div data-theme="c" className="relative h-full overflow-hidden bg-night text-ink" onPointerDownCapture={wake}>
      {/* closed: the arch stays as a picture, without the «Коснитесь» ring that would promise an order */}
      <div ref={layer} className={`m1-layer${closed ? ' is-closed' : ''}`} />
      <div className="relative h-full flex flex-col items-center px-6 pt-5 pb-8 md:pt-10 md:pb-14 text-center pointer-events-none">
        {/* the roundel carries the name and the Kazakh tagline, so no separate heading text */}
        {/* held 1.5 s: the staff PIN pad */}
        <h1 {...hold} className={`${hold.className} pointer-events-auto`}>
          <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} className="m1-logo" />
        </h1>
        <div className="flex-1" />
        {closed ? (
          // A tap re-reads at once: after unpausing, the barista taps here instead of waiting up to 5 minutes.
          // One line per language, in the language buttons' height: a closed text is longer than «order at the counter».
          <button type="button" onClick={sync} className="w-full max-w-2xl grid gap-2 cursor-default pointer-events-auto">
            {LANGS.map(([code]) => (
              <span key={code} lang={code} className="text-on-dark text-lg md:text-[22px] leading-snug font-medium text-balance">
                {closed[code]}
              </span>
            ))}
          </button>
        ) : (
          <nav className="w-full max-w-xl grid grid-cols-3 gap-2 md:gap-3 pointer-events-auto">
            {LANGS.map(([code, label]) => (
              <div key={code} lang={code} className="flex flex-col justify-end gap-2">
                <span className="text-on-dark-2 text-sm md:text-base leading-tight">{CHOOSE[code]}</span>
                <button onClick={(e) => onLang(code, ...(from(e) as [number, number]))} className="btn-primary w-full">{label}</button>
              </div>
            ))}
          </nav>
        )}
        {/* for staff, in the bottom margin (no layout shift): the kiosk still takes orders, they wait in the outbox */}
        {signedOut && <SignedOutNotice className="pointer-events-auto absolute inset-x-6 bottom-1 md:bottom-4 text-on-dark-2 text-sm md:text-base font-semibold [&_a]:py-2" />}
      </div>
    </div>
  )
}

type DetailsProps = {
  lang: Lang
  total: number
  here: boolean | null
  setHere: (v: boolean) => void
  name: string
  setName: Dispatch<SetStateAction<string>>
  note: string
  setNote: Dispatch<SetStateAction<string>>
  onBack: () => void
  blocked: () => boolean // the quiet window after a screen change: a touch then is not a press on the bow
  onDone: (h: Hit) => void // the bow's close-up is done: the Show takes over
}

/** «Здесь или с собой» + name (+ optional note), typed on the kiosk's own keyboard. */
function Details({ lang, total, here, setHere, name, setName, note, setNote, onBack, blocked, onDone }: DetailsProps) {
  const [field, setField] = useState<'name' | 'note'>('name')
  const [noteOpen, setNoteOpen] = useState(note !== '')
  const [laid, setLaid] = useState(0) // «Придумать имя»: its letters are laid down one after another
  const [said, setSaid] = useState(false) // 200 ms in, «Далее» morphs into «Удерживайте, чтобы заказать · N ₸»
  useEffect(() => {
    const tm = setTimeout(() => setSaid(true), 200)
    return () => clearTimeout(tm)
  }, [])
  const t = (k: keyof typeof UI) => UI[k][lang]
  const isName = field === 'name'
  // what the keys type into, ahead of the render: two keys in one frame (a two-thumb rollover) build on each other
  const vals = useRef({ name, note })
  useLayoutEffect(() => void (vals.current = { name, note }), [name, note])
  const nameEl = useRef<HTMLDivElement>(null)
  const noteEl = useRef<HTMLDivElement>(null)
  const kbRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const ringRef = useRef<SVGSVGElement>(null)
  const confirmBox = useRef<HTMLDivElement>(null)
  const pickLine = useRef<HTMLParagraphElement>(null)
  // «Прицел»: one bow per details screen. A press on «Удерживайте, чтобы заказать» brings the bow, arrow and target in and
  // draws the string; held HOLD_DRAW_MS it shoots by itself; let go sooner, the string snaps back and the button says
  // «Держите до выстрела» for a moment. Dragging from the button pulls it like a slingshot;
  // Enter or VoiceOver shoots at once. From the shot (onShot) the form is inert: no «Назад», no typing, no second shot.
  // Nothing is recorded until the barista accepts.
  const [sent, setSent] = useState(false)
  const [holdOn, setHoldOn] = useState(false)
  const bow = useRef<Aim | null>(null)
  const cb = useRef({ blocked, onDone })
  useLayoutEffect(() => void (cb.current = { blocked, onDone }))
  const aimTexts = { pull: t('aimPull'), go: t('aimGo'), full: t('aimFull'), hold: t('aimHold') }
  useEffect(() => {
    let holdOnTm = 0
    const a = createAim({
      // the button steps back with the form while the string is drawn. Its box, not the footer: the ring beside it must
      // stay lit (it is the draw's progress), and not the button itself, whose inline opacity would undo its locked look
      host: hostRef.current!, surface: rootRef.current!, confirm: confirmRef.current, dim: [formRef.current!, confirmBox.current!],
      reveal: true, label: bowLabel(name, tenge(total)), texts: aimTexts,
      blocked: () => cb.current.blocked(),
      onShot: () => { // an assistive tap (a short press, then its click) shoots via fire(): no «Держите до выстрела» then
        clearTimeout(holdOnTm)
        flushSync(() => { setSent(true); setHoldOn(false) })
      },
      onDone: (h) => cb.current.onDone(h),
      onDraw: (u) => void (ringRef.current && showDraw(ringRef.current, u)), // the ring follows the bow's own draw
      onLive: (on) => void ringRef.current?.toggleAttribute('data-live', on), // no idle comet while the bow is out
      onHoldShort: () => { // a press let go before the shot: the button asks for a hold, 1.6 s (a repeat starts it again)
        clearTimeout(holdOnTm)
        setHoldOn(true)
        holdOnTm = window.setTimeout(() => setHoldOn(false), 1600)
      },
    })
    bow.current = a
    return () => {
      clearTimeout(holdOnTm)
      a.dispose()
      bow.current = null
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one bow per screen; the label and texts follow below
  }, [])
  useEffect(() => bow.current?.label(bowLabel(name, tenge(total))), [name, total])
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the words change with the language only
  useEffect(() => bow.current?.bind({ texts: aimTexts }), [lang])
  // Safari's toolbars can leave a phone too short for the whole kk keyboard: once the guest types or picks a field, show all of it
  const showKb = () => kbRef.current?.scrollIntoView({ block: 'nearest' })
  const put = (v: string) => {
    if (isName) setName((vals.current.name = v))
    else setNote((vals.current.note = v))
    showKb()
  }
  /** A key: the letter that went in (cased), or null. At the limit the field shakes. */
  const type = (ch: string): string | null => {
    const cur = isName ? vals.current.name : vals.current.note
    const max = isName ? NAME_MAX : NOTE_MAX
    if (isName && ch === ',') return null // the comma key is the note's
    const next = typeChar(cur, ch, max, isName ? 'words' : 'sentence')
    if (next === cur) {
      const f = (isName ? nameEl : noteEl).current
      if (cur.length >= max && f && !reduced()) f.animate({ transform: ['none', 'translateX(-6px)', 'translateX(5px)', 'translateX(-2px)', 'none'] }, { duration: 260, easing: ease.out })
      return null
    }
    put(next)
    return next.slice(-1)
  }
  const erase = () => {
    const cur = isName ? vals.current.name : vals.current.note
    if (!cur) return false
    put(cur.slice(0, -1))
    return true
  }
  const pick = (f: 'name' | 'note') => {
    setField(f)
    showKb()
  }
  // after the render that adds the note field
  useEffect(() => {
    if (noteOpen) kbRef.current?.scrollIntoView({ block: 'nearest' })
  }, [noteOpen])
  const invent = () => {
    setField('name')
    const cur = vals.current.name
    let n = inventName(lang).slice(0, NAME_MAX)
    for (let i = 0; i < 5 && n === cur; i++) n = inventName(lang).slice(0, NAME_MAX)
    setName((vals.current.name = n))
    setLaid((x) => x + 1)
  }

  // A laptop demo can type on the physical keyboard too. No deps: always bound to the current field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || sent) return
      const on = document.activeElement
      if (e.key === 'Enter' && (!on || on === document.body || !on.closest('button, a, input, textarea'))) {
        e.preventDefault()
        bow.current?.fire() // Enter on the focused «Удерживайте, чтобы заказать» clicks it (detail 0): the bow fires that itself
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        if (on?.closest('.btn-back')) rootRef.current?.focus({ preventScroll: true }) // a later Enter shoots, not «Назад»
        erase()
      } else if (e.key.length === 1 && /[\p{L}\d ,-]/u.test(e.key)) {
        e.preventDefault()
        if (on?.closest('.btn-back')) rootRef.current?.focus({ preventScroll: true }) // a later Enter shoots, not «Назад»
        type(e.key)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  return (
    <div ref={rootRef} tabIndex={-1} className="details relative h-full flex flex-col" inert={sent || undefined}>
      {/* the bow's layer: React leaves it empty, fx/aim.ts fits its design box into it */}
      <div ref={hostRef} className="aim-host" aria-hidden="true" />
      <div ref={formRef} className="flex-1 min-h-0 overflow-y-auto motion-safe:scroll-smooth flex flex-col px-5 md:px-10 pt-5 pb-4">
        <Back label={t('back')} onClick={onBack} className="self-start" />
        <h1 className="t-title mt-5 short:mt-3">{t('whereQ')}</h1>
        <div className="grid grid-cols-2 gap-3 md:gap-4 mt-5 short:mt-3">
          <button aria-pressed={here === true} onClick={() => setHere(true)} className="choice">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M7 3v3M10 3v3M13 3v3" />
            </svg>
            <span>{t('here')}</span>
          </button>
          <button aria-pressed={here === false} onClick={() => setHere(false)} className="choice">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1M9 12a3 3 0 0 0 6 0" />
            </svg>
            <span>{t('togo')}</span>
          </button>
        </div>
        <p className="divider-star my-4 md:my-6 short:my-2" aria-hidden="true">
          <span>✦</span>
        </p>
        <h2 className="t-section">
          {t('nameQ')} <span className="font-ui font-normal text-base md:text-lg opacity-75">{t('optional')}</span>
        </h2>
        <div className="flex gap-3 mt-3">
          <Field ref={nameEl} value={name} laid={laid} placeholder={t('namePh')} active={isName} onSelect={() => pick('name')} onClear={() => { pick('name'); setName((vals.current.name = '')) }} label={t('nameQ')} clearLabel={t('clearName')} />
          <button onClick={invent} className="btn-outline shrink-0 px-4" aria-label={t('invent')}>
            <svg viewBox="0 0 24 24" className="w-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="3.5" />
              <circle cx="9" cy="9" r="1.3" fill="currentColor" />
              <circle cx="15" cy="15" r="1.3" fill="currentColor" />
              <circle cx="15" cy="9" r="1.3" fill="currentColor" />
              <circle cx="9" cy="15" r="1.3" fill="currentColor" />
            </svg>
            <span className="hidden sm:inline">{t('invent')}</span>
          </button>
        </div>
        {noteOpen ? (
          <div className="mt-3 flex">
            <Field ref={noteEl} note value={note} placeholder={t('notePh')} active={!isName} onSelect={() => pick('note')} onClear={() => { pick('note'); setNote((vals.current.note = '')) }} label={t('addNote')} clearLabel={t('clearNote')} />
          </div>
        ) : (
          <button onClick={() => { setNoteOpen(true); setField('note') }} className="btn-ghost self-start -ml-3 mt-3">
            + {t('addNote')}
          </button>
        )}
        {/* docked above the confirm button like the iPad's own keyboard: spare space sits above it, not below */}
        <div ref={kbRef} className="mt-auto pt-5 short:pt-3 max-sm:-mx-3">
          <Keyboard
            lang={lang}
            upper={isName ? name === '' || /[ -]$/.test(name) : note === ''}
            full={(isName ? name : note).length >= (isName ? NAME_MAX : NOTE_MAX)}
            comma={!isName}
            onChar={type}
            onErase={erase}
          />
        </div>
      </div>
      <footer className="border-t border-on-dark/15 px-5 md:px-10 py-4">
        {/* until «Здесь / С собой» is picked; a tap on the locked confirm nudges it */}
        {here === null && <p ref={pickLine} className="pick-where">{t('pickWhere')}</p>}
        {/* fx/aim.ts owns the press: a hold shoots at full draw, a drag pulls the string, sliding back under 40 px sends
            nothing. Locked (no «Здесь / С собой» yet) a tap only nudges the line above. */}
        <div className="relative">
          <div ref={confirmBox}>
            <button
              ref={confirmRef}
              onClick={() => void (here === null && nudge(pickLine.current, calm(), ['#E7D9C4', '#FBF6EC', '#E7D9C4']))}
              onContextMenu={(e) => e.preventDefault()} // a long press is the gesture, not a menu
              aria-disabled={here === null || undefined}
              className="btn-primary w-full"
            >
              {/* the tray: «Далее» grew into this panel; its words become «Удерживайте, чтобы заказать · N ₸» letter by letter
                  (the button is held, not tapped: it says so itself), «Держите до выстрела» for a moment after a short press.
                  No letter glides: a letter crossing between words left one split («Пока зать») until it landed */}
              <Morph glide={false} text={said ? `${t(holdOn ? 'holdOn' : 'holdToOrder')} · ${tenge(total)}` : t('next')} />
            </button>
          </div>
          {/* the travelling border: a comet at rest, the bow's draw while held (onDraw); locked, a dim ring only */}
          <HoldRing ref={ringRef} lock={here === null} />
        </div>
      </footer>
    </div>
  )
}

/** The travelling border round a hold button (fx/holdBorder.ts): the svg goes beside its button, in a relative wrapper
 *  (the barista's right after it: index.css reads its data-hold). Decoration only: the button says what to do. */
function HoldRing({ ref, lock }: { ref?: RefObject<SVGSVGElement | null>; lock?: boolean }) {
  const own = useRef<SVGSVGElement>(null)
  const el = ref ?? own
  useEffect(() => holdBorder(el.current!), [el])
  return (
    <svg ref={el} className="hb" aria-hidden="true" data-lock={lock || undefined}>
      <path className="hb-t" />
      <path className="hb-c" pathLength={1} />
      <path className="hb-p" pathLength={1} />
    </svg>
  )
}

/** Looks like a text field but never opens the system keyboard: keys come from <Keyboard>. The name is set big in
 *  Prata (smaller past 11 letters); each new letter rises 4 px in 120 ms, «Придумать имя» lays its letters 22 ms apart. */
function Field(props: { ref: RefObject<HTMLDivElement | null>; value: string; placeholder: string; active: boolean; onSelect: () => void; onClear: () => void; label: string; clearLabel: string; note?: boolean; laid?: number }) {
  const { ref, value, placeholder, active, onSelect, onClear, label, clearLabel, note, laid = 0 } = props
  const text = useRef<HTMLSpanElement>(null)
  const was = useRef({ value, laid })
  useLayoutEffect(() => {
    const prev = was.current
    was.current = { value, laid }
    const box = text.current
    if (box && box.scrollWidth > box.clientWidth) box.scrollLeft = box.scrollWidth // a long note keeps its end (the caret's side) in view
    const chs = box?.children
    if (!chs || reduced()) return
    if (laid !== prev.laid) {
      ;[...chs].forEach((c, i) => c.animate({ opacity: [0, 1], transform: ['translateY(4px)', 'none'] }, { duration: 120, delay: i * 22, easing: ease.out, fill: 'backwards' }))
    } else if (value.length === prev.value.length + 1 && value.startsWith(prev.value)) {
      chs[chs.length - 1]?.animate({ opacity: [0, 1], transform: ['translateY(4px)', 'none'] }, { duration: 120, easing: ease.out })
    }
  }, [value, laid])
  // keyed by length: the blink restarts on every keystroke, so a new letter never lands in the caret's dark half
  const caret = active && <span key={value.length} className="nk-caret" aria-hidden="true" />
  return (
    <div
      ref={ref}
      role="textbox"
      aria-readonly="true"
      aria-label={label}
      tabIndex={0}
      onPointerDown={(e) => e.button === 0 && onSelect()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !active && (e.preventDefault(), onSelect())}
      className={`nk-field${note ? ' nk-note' : ''}${active ? ' is-on' : ''}${!note && value.length > 11 ? ' is-long' : ''}`}
    >
      <span ref={text} className="nk-text">
        {[...value].map((c, i) => <span key={i} className="ch">{c}</span>)}
      </span>
      {caret}
      {!value && <span className="nk-ph">{placeholder}</span>}
      {value && (
        <button
          type="button"
          className="nk-clear"
          aria-label={clearLabel}
          onPointerDown={(e) => {
            if (e.button > 0) return
            e.preventDefault()
            e.stopPropagation()
            onClear()
          }}
          onClick={(e) => e.detail === 0 && onClear()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
        </button>
      )}
    </div>
  )
}

function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div role="group" aria-label={CHOOSE[lang]} className="seg seg-sm">
      {LANGS.map(([code, , short]) => (
        <button key={code} aria-pressed={lang === code} onClick={() => onChange(code)}>{short}</button>
      ))}
    </div>
  )
}

/** A category on the rail: the photo of its first drink a guest can order now, and its name under it. */
function TabFace({ c, lang }: { c: (typeof CATS)[number]; lang: Lang }) {
  const own = PRODUCTS.filter((p) => p.cat === c.id)
  const p = own.find((x) => !x.off) ?? own[0]
  return (
    <>
      <span className="tab-photo" aria-hidden="true">{p && <Photo p={p} className="h-full w-full" />}</span>
      <span className="tab-name">{c.name[lang]}</span>
    </>
  )
}

/** «Добавить что-нибудь ещё?» under the cart's lines (suggest.ts): one tap adds one cup of the first size. */
function Suggest({ lang, lines, onAdd }: { lang: Lang; lines: CartLine[]; onAdd: (p: Product) => void }) {
  const drinks = suggest(PRODUCTS, lines.map((l) => l.pid))
  if (!drinks.length) return null
  const now = serverNow()
  return (
    <section className="more" aria-labelledby="more-l">
      <h2 id="more-l" className="ribbon-l !px-0">{UI.moreAsk[lang]}</h2>
      <ul className="more-row">
        {drinks.map((p) => (
          <li key={p.id} className="fade-in">
            <button className="more-card" onClick={() => onAdd(p)} aria-label={chipLabel(p, 0, lang, now)}>
              <span className="more-photo"><Photo p={p} className="h-full w-full" /></span>
              <span className="t-card more-name">{p.name[lang]}</span>
              <span className="more-price"><PriceRows p={p} i={0} lang={lang} at={now} /></span>
              <span className="more-plus" aria-hidden="true">+</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

type CardProps = {
  p: Product
  lang: Lang
  n: number
  onTap: (p: Product, photo: HTMLElement | null) => void
  onAdd: (p: Product, size: number, photo: HTMLElement | null) => 'added' | 'off' | 'full'
  onDec: (pid: string) => void
}

const ADDED_MS = 900 // a chip's «Добавлено» after its cup went into the cart (or «Больше нельзя» when none fits)

function Card({ p, lang, n, onTap, onAdd, onDec }: CardProps) {
  const photo = useRef<HTMLDivElement>(null)
  const ticket = useRef<HTMLSpanElement>(null)
  const off = !!p.off
  // «Сегодня нет» that arrives while the card is on screen moves in; a card that mounts stop-listed simply shows it
  const [seenOn, setSeenOn] = useState(!off)
  if (!off && !seenOn) setSeenOn(true)
  const live = off && seenOn
  const go = () => !off && onTap(p, photo.current)
  // a chip adds its size and says «Добавлено» on itself, or «Больше нельзя» when the line or the cart is full (the
  // drink screen's «Добавить» is disabled then); n: a new tap restarts it. The photo and the name open the drink.
  const [flash, setFlash] = useState<{ i: number; n: number; full: boolean } | null>(null)
  const add = (i: number) => {
    if (off) return
    const r = onAdd(p, i, photo.current)
    if (r !== 'off') setFlash((f) => ({ i, n: (f?.n ?? 0) + 1, full: r === 'full' }))
  }
  useEffect(() => {
    if (!flash) return
    const tm = setTimeout(() => setFlash(null), ADDED_MS)
    return () => clearTimeout(tm)
  }, [flash])
  const now = serverNow()
  const pct = pctAt(p, now)
  const rule = p.disc
  return (
    <li
      className={`card flex flex-col ${off ? 'so-card' : ''} ${live ? 'so-live' : ''}`}
      // a stop-listed card opens nothing: its ticket answers the finger instead; any other card's photo lifts (m3)
      onPointerDown={(e) => {
        if (off) return void ticket.current?.animate({ transform: ['scale(1)', 'scale(1.04)', 'scale(1)'] }, { duration: 250, easing: 'ease-out' })
        // a chip adds, it does not open: the photo stays where it is
        if (e.button > 0 || !photo.current || (e.target as Element).closest('.count-pill, .card-sizes')) return
        if (!isQuick(p)) new Image().src = photoFiles(p, true)[0] // decoded while the finger is down
        lift(photo.current, 1)
      }}
      // the lift's click (if any) runs first: an opening photo is hidden by then and stays where it is
      onPointerUp={() => requestAnimationFrame(() => photo.current && photo.current.style.opacity !== '0' && lift(photo.current, 0))}
      onPointerCancel={() => photo.current && lift(photo.current, 0)}
      onPointerLeave={() => photo.current && photo.current.style.opacity !== '0' && lift(photo.current, 0)}
    >
      {/* the count sits on the photo, beside its button (a button cannot hold another): the chips below never shift */}
      <div className="relative">
        <button onClick={go} aria-disabled={off || undefined} className="card-photo" aria-label={off ? `${p.name[lang]}, ${UI.soldOut[lang]}` : p.name[lang]}>
          <div ref={photo} className="absolute inset-0 overflow-hidden rounded-(--r-lg)">
            <Photo p={p} className="h-full w-full" />
            {/* a static grey copy over the colour photo: only its opacity ever moves */}
            {off && <div className="so-grey-layer absolute inset-0"><Photo p={p} className="so-grey h-full w-full" /></div>}
          </div>
          {off ? (
            <span ref={ticket} className="so-ticket">{UI.soldOut[lang]}</span>
          ) : (
            p.badge && <span className="badge absolute top-2.5 left-2.5">{UI[p.badge][lang]}</span>
          )}
        </button>
        {n > 0 && (
          <div className="count-pill">
            {isQuick(p) && <button onClick={() => onDec(p.id)} aria-label="−1" className="count-dec">−</button>}
            <span className="tabular-nums">{n}</span>
          </div>
        )}
      </div>
      <button onClick={go} aria-disabled={off || undefined} className="card-name text-left mt-2.5">
        <h3 className="t-card">{p.name[lang]}</h3>
        <p className="text-base text-ink/80 line-clamp-3 mt-1">{p.desc[lang]}</p>
        {pct > 0 && rule?.mode === 'schedule' && <span className="until">{fill(UI.until[lang], { t: fmtEnd(rule.to) })}</span>}
      </button>
      <div className="card-sizes mt-auto pt-2.5 flex items-center gap-2">
        {p.sizes.map((_, i) => (
          <button key={i} onClick={() => add(i)} aria-disabled={off || undefined} aria-label={chipLabel(p, i, lang, now)} className="chip relative flex-1 min-w-0 px-1">
            <PriceRows p={p} i={i} lang={lang} at={now} />
            {flash?.i === i && (
              // «Добавлено» is announced by the toast; «Больше нельзя» has no toast, so the chip says it aloud itself
              <span key={flash.n} className="chip-added" aria-hidden={!flash.full || undefined} role={flash.full ? 'alert' : undefined}>
                {flash.full ? UI.noMore[lang] : UI.added[lang]}
              </span>
            )}
          </button>
        ))}
      </div>
    </li>
  )
}

/**
 * «Хиты и сезонное»: a row of photo cards the finger swipes sideways (native scroll, snapping to a card). A tap opens
 * the drink exactly as its grid card's photo does (onTap: the sheet's flight from this photo, or one cup straight into
 * the cart for a drink without options); a swipe is the browser's scroll, which cancels the pointer, so no click.
 * Derived from the live menu at each render: no drinks when fewer than RIBBON_MIN qualify. «Мишень вкуса» always leads.
 */
function Ribbon({ lang, onTap, onTaste }: { lang: Lang; onTap: (p: Product, photo: HTMLElement | null) => void; onTaste: (e: ME<HTMLElement>) => void }) {
  const drinks = ribbonDrinks(PRODUCTS)
  const now = serverNow()
  return (
    <section className="ribbon" aria-labelledby="ribbon-l">
      <p id="ribbon-l" className="ribbon-l">{(drinks.length ? UI.ribbon : UI.tasteAsk)[lang]}</p>
      <ul className="ribbon-row no-scrollbar">
        <li className="rib-card" style={{ '--i': 0 } as CSSProperties}>
          <button className="rib-btn taste-entry" onClick={onTaste} aria-label={`${UI.tasteAsk[lang]} ${UI.tasteTitle[lang]}`}><TasteFace lang={lang} /></button>
        </li>
        {drinks.map((p, i) => <RibbonCard key={p.id} p={p} i={i + 1} lang={lang} at={now} onTap={onTap} />)}
      </ul>
    </section>
  )
}

function RibbonCard({ p, i, lang, at, onTap }: { p: Product; i: number; lang: Lang; at: number; onTap: (p: Product, photo: HTMLElement | null) => void }) {
  const photo = useRef<HTMLDivElement>(null)
  const badge = p.badge && UI[p.badge][lang]
  return (
    <li
      className="rib-card"
      style={{ '--i': i } as CSSProperties}
      // the same lift as a grid card's photo (m3); a swipe that turns into a scroll cancels the pointer and drops it
      onPointerDown={(e) => {
        if (e.button > 0 || !photo.current) return
        if (!isQuick(p)) new Image().src = photoFiles(p, true)[0] // decoded while the finger is down
        lift(photo.current, 1)
      }}
      onPointerUp={() => requestAnimationFrame(() => photo.current && photo.current.style.opacity !== '0' && lift(photo.current, 0))}
      onPointerCancel={() => photo.current && lift(photo.current, 0)}
      onPointerLeave={() => photo.current && photo.current.style.opacity !== '0' && lift(photo.current, 0)}
    >
      <button
        onClick={() => onTap(p, photo.current)}
        className="rib-btn"
        aria-label={`${p.name[lang]}${badge ? `, ${badge}` : ''}, ${tenge(sizePrice(p, 0, at))}`}
      >
        <div ref={photo} className="rib-face">
          <Photo p={p} className="h-full w-full" />
          <div className="rib-scrim" aria-hidden="true" />
          {badge && <span className="badge absolute top-2.5 left-2.5">{badge}</span>}
          <div className="rib-text" aria-hidden="true">
            <span className="t-card rib-name">{p.name[lang]}</span>
            {/* the first size, as its grid card's first chip shows it (and as a tap on a drink without options adds) */}
            <span className="rib-price"><PriceRows p={p} i={0} lang={lang} at={at} /></span>
          </div>
        </div>
      </button>
    </li>
  )
}

type RowProps = {
  l: CartLine
  i: number
  lang: Lang
  reg: (key: string, a: Line | null) => void
  layer: () => HTMLElement | null
  onSwipe: () => void
  onRemove: (now: boolean) => void
  onInc: () => void
  onDec: () => void
  onEdit?: () => void // the line opens its drink screen (a tap on it, or Enter / VoiceOver on its photo and name)
}

const INFO = 'flex-1 min-w-0 flex items-center gap-4 text-left' // a cart line's photo and text (a button when it opens)

/** m7: a cart line is a front plate over a wine «Убрать» layer; swiped left past the threshold (or its trash, or
 *  «Убрать» on a sold-out line) it crumbles into coffee dust (fx/dust) and the rows below rise. Dealt in on mount (CSS). */
function CartRow({ l, i, lang, reg, layer, onSwipe, onRemove, onInc, onDec, onEdit }: RowProps) {
  const li = useRef<HTMLLIElement>(null)
  const api = useRef<Line | null>(null)
  const cb = useRef({ onSwipe, onRemove, reg, layer, onEdit })
  useEffect(() => void (cb.current = { onSwipe, onRemove, reg, layer, onEdit }))
  useEffect(() => {
    // the swipe past the threshold, the trash («−» at 1) and «Убрать» all crumble the row into coffee dust
    const gone = () => {
      const row = li.current, fx = cb.current.layer()
      if (!row || !fx) return cb.current.onRemove(false)
      crumble(row, { layer: fx, done: (rise) => cb.current.onRemove(rise) })
    }
    const a = swipeLine(li.current!, { onStart: () => cb.current.onSwipe(), onOut: gone, onTap: () => cb.current.onEdit?.() })
    api.current = a
    cb.current.reg(l.key, a)
    return () => {
      a.dispose()
      cb.current.reg(l.key, null)
      api.current = null
    }
  }, [l.key])
  const out = () => (api.current ? api.current.out() : onRemove(false))
  const p = productById[l.pid]
  const ml = lineSize(l)?.ml
  const off = lineOff(l)
  const unit = unitPrice(l), was = listPrice(l)
  const t = (k: keyof typeof UI) => UI[k][lang]
  const mods = l.mods.map((m) => modById[m].name[lang])
  const info = (
    <>
      <Photo p={p} className={`w-20 h-25 md:w-24 md:h-30 shrink-0 rounded-(--r-sm) ${off ? 'so-grey' : ''}`} />
      <div className="flex-1 min-w-0">
        <p className="t-card">
          {p.name[lang]} {ml ? <span className="font-ui text-base font-normal text-muted whitespace-nowrap">{ml} {t('ml')}</span> : null}
        </p>
        {mods.length > 0 && <p className="text-base text-ink/80 mt-1">{mods.join(', ')}</p>}
        {off ? (
          <p className="font-semibold text-lg text-primary mt-1">{t('soldOut')}</p>
        ) : (
          <p className="tabular-nums font-semibold text-lg mt-1">
            {unit < was && <><Was n={was * l.qty} />{' '}</>}
            <Odo value={unit * l.qty} suffix={PRICE_SUFFIX} text={tenge(unit * l.qty)} />
          </p>
        )}
      </div>
    </>
  )
  return (
    <li ref={li} data-key={l.key} className="cart-line cl-deal" style={{ '--i': i } as CSSProperties}>
      <div className="cl-del" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
        </svg>
        <span>{t('remove')}</span>
      </div>
      <div className="cl-front py-4 flex items-center gap-4">
        {/* the photo and the name open the drink screen: a tap is swipeLine's (a press that never moves), so this
            button answers only Enter / VoiceOver (detail 0); a swipe that starts on it still swipes */}
        {onEdit ? (
          <button
            onClick={(e) => e.detail === 0 && onEdit()}
            aria-label={[fill(t('editChip'), { d: `${p.name[lang]}${ml ? ` ${ml} ${t('ml')}` : ''}` }), ...mods, tenge(unit * l.qty)].join(', ')}
            className={`cl-edit ${INFO}`}
          >
            {info}
          </button>
        ) : (
          <div className={INFO}>{info}</div>
        )}
        {off ? (
          <button onClick={out} className="btn-outline shrink-0">
            {t('remove')}
          </button>
        ) : (
          <Stepper value={l.qty} onDec={() => (l.qty === 1 ? out() : onDec())} onInc={onInc} />
        )}
      </div>
    </li>
  )
}

type StepperProps = { value: number; onDec: () => void; onInc: () => void; min?: number; max?: number }

function Stepper({ value, onDec, onInc, min = 0, max = MAX_QTY }: StepperProps) {
  return (
    // data-nodrag: a slightly missed «−» / «+» on a cart line (the count between them) is neither a swipe nor an edit
    <div className="stepper" data-nodrag>
      <button onClick={onDec} disabled={value <= min} aria-label="−1">
        {/* in the cart the last cup's «−» removes the line: a trash can says so */}
        {value === 1 && min === 0 ? (
          <svg viewBox="0 0 24 24" className="w-5 mx-auto" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
        ) : (
          '−'
        )}
      </button>
      <Odo className="tabular-nums" value={value} />
      <button onClick={onInc} disabled={value >= max} aria-label="+1">+</button>
    </div>
  )
}

function Dialog({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="safe fixed inset-0 z-60 bg-night/50 fade-in">
      <div className="h-full grid place-items-center p-6">
        <div role="alertdialog" aria-modal="true" aria-label={title} className="dialog-in bg-sheet text-ink rounded-(--r-lg) p-7 w-full max-w-sm grid gap-2 text-center">
          <h2 className="t-section mb-3">{title}</h2>
          {children}
        </div>
      </div>
    </div>
  )
}

type ViewProps = {
  p: Product
  initSize: number
  lines: CartLine[]
  lang: Lang
  onClose: () => void
} & (
  | { edit?: undefined; onAdd: (size: number, mods: string[], qty: number, parts: { photo: HTMLElement | null; cup: HTMLElement | null; button: HTMLElement; sheet: HTMLElement | null }) => void }
  // a cart line's drink screen: preset to the line; «Сохранить» (its cups, no stepper) instead of «Добавить», «Отмена» for «Меню»
  | { edit: CartLine; onSave: (size: number, mods: string[]) => void }
)

/** The "wow" screen: dark, a big photo, options as tiles laid over the photo. */
function DrinkView(props: ViewProps) {
  const { p, initSize, lines, lang, onClose, edit } = props
  const [size, setSize] = useState(initSize)
  const [mods, setMods] = useState<string[]>(() => (edit ? [...edit.mods] : defaultMods()))
  const [qty, setQty] = useState(1)
  const [panel, setPanel] = useState<GroupId | null>(null)
  const photo = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const pull = useRef<{ id: number; x0: number; y0: number; b: number; dy: number; on: boolean; s: { y: number; t: number }[] } | null>(null)
  const spring = useRef<Animation | null>(null)
  const fxCanvas = useRef<HTMLCanvasElement>(null)
  const fx = useRef<{ tap(x: number, y: number): void } | null>(null)
  // m4: the cup, the size pill and the glass gauge that one spring moves
  const cup = useRef<HTMLDivElement>(null)
  const sizesEl = useRef<HTMLDivElement>(null)
  const pillEl = useRef<HTMLSpanElement>(null)
  const trackEl = useRef<HTMLSpanElement>(null)
  const gaugeEl = useRef<SVGSVGElement>(null)
  const lvEl = useRef<SVGGElement>(null)
  const crestEl = useRef<SVGPathElement>(null)
  const rig = useRef<ReturnType<typeof sizeRig> | null>(null)
  const anchor = anchorOf(p.id)
  // An option that went into the stop-list (or out of the menu) drops out of the order and its price.
  const picked = mods.filter((id) => modById[id] && !modById[id].off)
  // Editing: what «Сохранить» would make of the cart now (the same array: nothing changed, the line keeps its own price;
  // null: the line it would join is full). Its cups are the line's.
  const saved = edit ? editLine(lines, edit.key, size, picked) : null
  const unit = edit && saved === lines ? unitPrice(edit) : unitPrice({ pid: p.id, size, mods: picked })
  // At MAX_QTY or MAX_LINES the cart takes fewer cups or none: the stepper and «Добавить» say so instead of a silent clamp.
  const left = room(lines, p.id, size, picked)
  const max = Math.max(1, left)
  const n = edit ? edit.qty : Math.min(qty, max)
  const bigger = p.sizes[size + 1]
  // at the biggest size the row stays, hidden, with the first size's text: same height, so the photo and the title do not move
  const up = bigger ? size : 0
  const next = p.sizes[up + 1] // undefined only for a one-size drink
  const groups = p.mods ?? []
  const ml = UI.ml[lang]
  const pickedIn = (g: GroupId) => picked.filter((m) => modById[m].group === g).map((m) => modById[m].name[lang])
  const now = serverNow()
  const pct = pctAt(p, now)

  // m5: an option answers on the touch (its cream fill opens from the finger, a drop flies into the cup); the choice is
  // committed on the lift or after 180 ms, so a press that becomes a carry is undone before the price ever rolls
  const panelEl = useRef<HTMLDivElement>(null)
  const fxHost = useRef<HTMLDivElement>(null)
  const surfaceHost = useRef<HTMLDivElement>(null)
  const press = useRef<{ id: string; before: string[]; after: string[]; done: boolean; go: () => void; flight: { cancel(): void } | null; timer: number } | null>(null)
  const latest = useRef(picked)
  useEffect(() => void (latest.current = picked))
  const base = () => (press.current && !press.current.done ? press.current.after : latest.current)
  const choose = (cur: string[], id: string) => (id === 'regular' ? cur.filter((m) => modById[m].group !== 'milk') : toggleMod(cur, id))
  const onIn = (mods: string[]) => (id: string) => (id === 'regular' ? !mods.some((m) => modById[m]?.group === 'milk') : mods.includes(id))
  const surface = () => {
    const c = cupPoint(cup.current!, p.id, 'surface')
    return { x: c.x, y: c.y, local: c.local, wLocal: c.local.w }
  }
  function pressOpt(e: PE<HTMLButtonElement>, id: string) {
    if (e.button > 0) return
    const opt = e.currentTarget
    press.current?.go() // an earlier quick press lands first
    const before = base()
    const after = choose(before, id)
    if (panelEl.current) syncFills(panelEl.current, opt, local(opt, e.clientX, e.clientY), onIn(after))
    const pr = { id, before, after, done: false, flight: null as { cancel(): void } | null, timer: 0, go: () => {} }
    pr.go = () => {
      if (pr.done) return
      pr.done = true
      clearTimeout(pr.timer)
      removeEventListener('pointerup', pr.go)
      setMods(pr.after)
    }
    pr.timer = window.setTimeout(pr.go, 180)
    addEventListener('pointerup', pr.go)
    press.current = pr
    if (id !== 'regular' && after.includes(id) && !reduced() && fxHost.current && surfaceHost.current && cup.current) {
      pr.flight = pour(fxHost.current, surfaceHost.current, surface, MOD_COLOR[id] ?? '#F1E4CF', e.clientX, e.clientY)
    }
  }
  useEffect(() => () => {
    const pr = press.current
    if (pr) { clearTimeout(pr.timer); removeEventListener('pointerup', pr.go) }
  }, [])
  // a pick made without a tap (Enter, VoiceOver: onClick with detail 0) moves no fill itself: the fills follow aria-pressed
  // here, before paint, so the label never sits on its own colour. A tap's fills already match by the time it commits.
  const pickedKey = picked.join()
  useLayoutEffect(() => {
    if (panelEl.current && !(press.current && !press.current.done)) settleFills(panelEl.current)
  }, [pickedKey, panel])
  // m5: an option can be carried onto the cup (bound while its panel is open)
  useEffect(() => {
    const el = panelEl.current
    if (!el || !fxHost.current || !surfaceHost.current) return
    const offs = [...el.querySelectorAll<HTMLButtonElement>('.opt[data-mod]:not([aria-disabled="true"])')]
      .filter((o) => o.dataset.mod !== 'regular')
      .map((opt) => {
        const id = opt.dataset.mod!
        return carry(opt, {
          fx: fxHost.current!, surfaceHost: surfaceHost.current!, surface, color: MOD_COLOR[id] ?? '#F1E4CF',
          zone: () => {
            const hero = (photo.current?.parentElement ?? el).getBoundingClientRect()
            return new DOMRect(hero.left, hero.top, hero.width, el.getBoundingClientRect().top - hero.top)
          },
          start() {
            // the press that turned into this carry is not a choice
            const pr = press.current
            if (pr?.id !== id) return
            pr.flight?.cancel()
            clearTimeout(pr.timer)
            removeEventListener('pointerup', pr.go)
            press.current = null
            if (pr.done) setMods(pr.before)
            pr.done = true
            syncFills(el, opt, centre(opt), onIn(pr.before))
          },
          drop() {
            const cur = latest.current
            if (cur.includes(id)) return
            const after = toggleMod(cur, id)
            setMods(after)
            if (panelEl.current) syncFills(panelEl.current, opt, centre(opt), onIn(after))
          },
        })
      })
    return () => offs.forEach((off) => off())
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- rebound per open panel
  }, [panel])

  // the panel enters as one surface: the tiles neither wave in nor pop, so a pick never replays an entrance
  const opts = (g: GroupId) => [
    ...(g === 'milk'
      ? [
          <button
            key="regular"
            data-mod="regular"
            aria-pressed={!picked.some((m) => modById[m].group === 'milk')}
            onPointerDown={(e) => pressOpt(e, 'regular')}
            onClick={(e) => e.detail === 0 && setMods(choose(picked, 'regular'))}
            className="opt m5"
          >
            <span className="m5-fill" aria-hidden="true" />
            <span>{UI.regular[lang]}</span>
          </button>,
        ]
      : []),
    // a stop-listed option stays in its slot, pale, and takes no taps (and no fill)
    ...MODS.filter((m) => m.group === g).map((m) => (
      <button
        key={m.id}
        data-mod={m.id}
        aria-pressed={m.off ? undefined : picked.includes(m.id)}
        aria-disabled={m.off || undefined}
        onPointerDown={(e) => !m.off && pressOpt(e, m.id)}
        onClick={(e) => e.detail === 0 && !m.off && setMods(toggleMod(picked, m.id))}
        className={`opt ${m.off ? 'opt-off' : 'm5'}`}
      >
        {!m.off && <span className="m5-fill" aria-hidden="true" />}
        <span>{m.name[lang]}</span>
        <span className="opt-price">{m.off ? UI.notToday[lang] : `+${tenge(m.price)}`}</span>
      </button>
    )),
  ]

  // Steam over a hot drink, drops on a cold glass: they join a beat after the sheet (the canvas fades in from 340 ms, CSS)
  // as an already formed plume, and stop with the sheet. Reduced motion: one still frame, no loop.
  useEffect(() => {
    const c = fxCanvas.current
    if (!c || !anchor) return
    const h = 'rim' in anchor ? steam(c, anchor.rim, anchor.tone) : cold(c, anchor.glass)
    const t = setTimeout(h.start, calm() ? 0 : 340)
    fx.current = h
    return () => {
      clearTimeout(t)
      h.destroy()
      fx.current = null
    }
  }, [anchor])

  // m4: built as the sheet mounts (before it paints, so m3's flight starts from the scaled cup); keyed on the drink
  useLayoutEffect(() => {
    if (!photo.current || !cup.current) return
    const r = sizeRig(
      { photo: photo.current.parentElement ?? photo.current, cup: cup.current, sizes: sizesEl.current, pill: pillEl.current, track: trackEl.current, gauge: gaugeEl.current, lv: lvEl.current, crest: crestEl.current },
      { pid: p.id, mls: p.sizes.map((x) => x.ml ?? 0), size, onSize: setSize },
    )
    rig.current = r
    return () => {
      r.dispose()
      rig.current = null
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one rig per sheet; size changes go through to()
  }, [p.id])
  useEffect(() => rig.current?.to(size), [size])

  // Swipe-down: the photo follows the finger and, let go far or fast enough, puts the drink back (maths in gesture.ts).
  // Written straight to the sheet's style, not through state on every frame; never while the options panel is open.
  // The sheet's ground runs on below its edge (the shadow), so an upward rubber band never shows the menu behind.
  function pullStart(e: PE<HTMLDivElement>) {
    const sh = sheet.current
    if (!sh || panel || !e.isPrimary || (e.target as Element).closest('button')) return
    // a finger that lands during the spring-back catches the sheet where it is, then moves it from there
    if (spring.current?.playState === 'running') {
      spring.current.commitStyles()
      spring.current.cancel()
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    // shortcut: b is the visual offset, so catching an upward rubber band mid-spring jumps a few px; invert rubberband() if seen
    const b = sh.style.transform ? new DOMMatrix(sh.style.transform).m42 : 0
    pull.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, b, dy: b, on: false, s: [] }
  }
  function pullMove(e: PE<HTMLDivElement>) {
    const g = pull.current
    const sh = sheet.current
    if (!g || e.pointerId !== g.id || !sh) return // a second finger (a pinch) never moves the sheet
    if (!g.on) {
      const ax = Math.abs(e.clientX - g.x0), ay = Math.abs(e.clientY - g.y0)
      if (Math.max(ax, ay) < 10) return
      // the dominant axis decides: sideways is m4's size drag, never a pull or a tap
      if (ax > ay) return void (pull.current = null)
      g.on = true
      g.y0 = e.clientY // tracking starts here, so the sheet does not jump the 10 px
    }
    const o = e.clientY - g.y0 + g.b
    g.dy = o < 0 ? rubberband(o, sh.offsetHeight) : o
    g.s = [...g.s.slice(-4), { y: e.clientY, t: e.timeStamp }]
    sh.style.transform = `translateY(${g.dy}px) scale(${1 - Math.max(0, g.dy) / 3000})`
  }
  function pullEnd(e: PE<HTMLDivElement>) {
    const g = pull.current
    const sh = sheet.current
    if (!g || e.pointerId !== g.id) return // another finger's lift does not end this pull
    pull.current = null
    if (!sh) return
    if (g.on) {
      // the release joins the last moves: a finger that stopped before lifting brings the speed down
      const s = [...g.s, { y: e.clientY, t: e.timeStamp }]
      const a = s[0]
      const z = s[s.length - 1]
      const v = ((z.y - a.y) / Math.max(1, z.t - a.t)) * 1000
      if (e.type === 'pointerup' && shouldDismiss(g.dy, v, sh.offsetHeight)) return onClose()
    } else if (e.type === 'pointerup') fx.current?.tap(e.clientX, e.clientY) // a tap, not a drag: the steam parts, a drop runs
    // springs back from a pull, or from a caught spring the finger then only tapped
    const from = sh.style.transform
    if (!from) return
    sh.style.transform = ''
    spring.current = sh.animate({ transform: [from, 'none'] }, { duration: 350, easing: 'cubic-bezier(.32,.72,0,1)' })
  }

  return (
    <div ref={sheet} role="dialog" aria-modal="true" aria-label={p.name[lang]} data-theme="c" className="sheet safe fixed inset-0 z-30 bg-bg text-ink flex flex-col shadow-[0_50vh_0_var(--color-bg)]">
      <div className="relative flex-1 min-h-0" onPointerDown={pullStart} onPointerMove={pullMove} onPointerUp={pullEnd} onPointerCancel={pullEnd}>
        <div ref={photo} className="drink-photo absolute inset-0 overflow-hidden touch-none">
          {/* m4 scales this about the cup's foot; the photo and its steam move as one */}
          <div ref={cup} className="sheet-cup absolute inset-0">
            <Photo p={p} big className="h-full w-full" />
            {/* m5: ripples on the drink's surface scale with the cup, under the steam */}
            <div ref={surfaceHost} className="absolute inset-0 pointer-events-none" aria-hidden="true" />
            {anchor && <canvas ref={fxCanvas} aria-hidden="true" className={`drink-fx absolute pointer-events-none ${'rim' in anchor ? 'inset-0 h-full w-full' : ''}`} />}
          </div>
        </div>
        {/* m4: the glass silhouette and the ml figure, the «Меню» button's mirror */}
        {p.sizes.length > 1 && (
          <div className="m4-gauge" aria-hidden="true">
            <svg ref={gaugeEl} viewBox="-2 0 46 56">
              <defs>
                <clipPath id={`m4clip-${p.id}`}>
                  <path d="M6.6 5 L10.7 48.4 Q11 51 13.6 51 L26.4 51 Q29 51 29.3 48.4 L33.4 5 Z" />
                </clipPath>
              </defs>
              <g clipPath={`url(#m4clip-${p.id})`}>
                <g ref={lvEl}>
                  <rect x="0" y="0" width="40" height="60" className="m4-liq" />
                  <path ref={crestEl} className="m4-liq" d={wave()} />
                </g>
              </g>
              <path className="m4-glass" d="M3.6 3 L8.2 48.6 Q8.7 54 14 54 L26 54 Q31.3 54 31.8 48.6 L36.4 3" />
              {levels(p.sizes.map((x) => x.ml ?? 1)).map((y, i) => <path key={i} className="m4-tick" d={`M38.6 ${y.toFixed(2)} H43`} />)}
            </svg>
            <span className="m4-fig">
              <Odo className="m4-ml" value={p.sizes[size].ml ?? 0} />
              <span className="m4-unit">{ml}</span>
            </span>
          </div>
        )}
        {/* m3: the photo's flyer between the card and the sheet (filled by fx/sheet.ts) */}
        <div className="m3-fly-host absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="absolute inset-0 drink-shade touch-none" />
        {/* a tap outside the open panel closes it; «Меню» comes later, so it stays on top */}
        {panel && <div aria-hidden="true" data-nodrag className="absolute inset-0" onClick={() => setPanel(null)} />}
        <Back autoFocus label={edit ? UI.cancel[lang] : UI.menu[lang]} onClick={onClose} className="absolute left-4 top-4 md:left-10 md:top-6 bg-night/70" />
        {/* the open panel covers the name: hidden, so its letters do not peek past the panel's rounded corners */}
        <div className={`sheet-head absolute inset-x-0 bottom-0 px-4 md:px-10 pb-3 pointer-events-none ${panel ? 'invisible' : ''}`}>
          {/* the drink went into the stop-list while its sheet was open; neutral words, no «{name} закончился» */}
          {p.off && <p role="status" className="so-note">{UI.justOut[lang]}</p>}
          {p.badge && !p.off && <span className="badge mb-2 inline-block">{UI[p.badge][lang]}</span>}
          <h2 className="t-display text-on-dark">{p.name[lang]}</h2>
          <p className="text-on-dark-2 text-base md:text-lg mt-1.5 max-w-[44ch]">
            {p.desc[lang]}
            {p.sizes.length === 1 && p.sizes[0].ml ? `, ${p.sizes[0].ml} ${ml}` : ''}
          </p>
          {/* the only % on the guest's screens */}
          {pct > 0 && p.disc && (
            <p className="sheet-pct">
              {p.disc.mode === 'schedule' ? fill(UI.pctUntil[lang], { p: pct, t: fmtEnd(p.disc.to) }) : fill(UI.pctToday[lang], { p: pct })}
            </p>
          )}
        </div>
        {/* a solid card anchored just above the controls, near the finger that opened it */}
        {panel && (
          <div ref={panelEl} data-nodrag className="panel-in absolute inset-x-4 md:inset-x-10 bottom-3 max-h-[calc(100%-6rem)] overflow-y-auto rounded-(--r-lg) border border-line bg-sheet p-4">
            <p className="pb-3 text-lg font-semibold">
              {GROUPS[panel].name[lang]}
              {GROUPS[panel].max > 1 && <span className="font-normal text-muted"> · {GROUPS[panel].max === 2 ? UI.upToTwo[lang] : fill(UI.upToN[lang], { n: GROUPS[panel].max })}</span>}
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 auto-rows-fr gap-2">{opts(panel)}</div>
            <button onClick={() => setPanel(null)} className="btn-outline w-full mt-3">{UI.done[lang]}</button>
          </div>
        )}
      </div>

      <div className="sheet-ctl px-4 md:px-10 pt-3 pb-5 space-y-3">
        {p.sizes.length > 1 && (
          // on the touch (m4); a keyboard's click (detail 0) too. One cream pill moves over the tiles with dark label copies.
          <div ref={sizesEl} className="sizes m4 grid grid-cols-2 gap-2">
            {p.sizes.map((_, i) => (
              <button
                key={i}
                aria-pressed={i === size}
                onPointerDown={(e) => e.button === 0 && setSize(i)}
                onClick={(e) => e.detail === 0 && setSize(i)}
                className="tile"
              >
                <PriceRows p={p} i={i} lang={lang} at={now} big />
              </button>
            ))}
            <span ref={pillEl} className="m4-pill" aria-hidden="true">
              <span ref={trackEl} className="m4-track">
                {p.sizes.map((_, i) => (
                  <span key={i} className="m4-copy">
                    <PriceRows p={p} i={i} lang={lang} at={now} big />
                  </span>
                ))}
              </span>
            </span>
          </div>
        )}
        {next && (
          <button
            onPointerDown={(e) => e.button === 0 && bigger && setSize(up + 1)}
            onClick={(e) => e.detail === 0 && setSize(up + 1)}
            className={bigger ? 'upsell' : 'upsell invisible'}
          >
            {fill(UI.sizeUp[lang], { ml: next.ml ?? '', d: tenge(sizePrice(p, up + 1, now) - sizePrice(p, up, now)) })}
          </button>
        )}
        {groups.length > 0 && (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0,1fr))` }}>
            {groups.map((g) => {
              const sel = pickedIn(g)
              return (
                // open is a gold ring, chosen is the cream fill: the two never look alike; a pick stays readable
                <button key={g} aria-expanded={panel === g} onClick={() => setPanel(panel === g ? null : g)} className="tile text-left items-start">
                  <span className="font-semibold">{GROUPS[g].name[lang]}</span>
                  <span className={`text-sm truncate w-full ${sel.length ? 'font-medium' : 'opacity-80'}`}>
                    {sel.length ? sel.join(', ') : NONE[g][lang]}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <div className="flex items-center gap-3">
          {/* editing keeps the line's cups: the cart's own stepper changes them */}
          {!edit && <Stepper value={n} min={1} max={max} onDec={() => setQty(Math.max(1, n - 1))} onInc={() => setQty(Math.min(max, n + 1))} />}
          <button
            onClick={(e) => (props.edit
              ? props.onSave(size, picked)
              : props.onAdd(size, picked, n, { photo: photo.current, cup: cup.current, button: e.currentTarget, sheet: sheet.current }))}
            disabled={p.off || (edit ? !saved : left === 0)}
            className="btn-primary flex-1 min-w-0 justify-between px-5 font-bold"
          >
            <span>{p.off ? UI.soldOut[lang] : !edit ? UI.add[lang] : saved ? UI.save[lang] : UI.noMore[lang]}</span>
            {/* editing a line of several cups: the sizes show one cup's price, so the total says how many */}
            <span className="flex items-baseline gap-2 whitespace-nowrap">
              {edit && n > 1 && <span className="text-sm font-medium opacity-80 tabular-nums" data-cups>{n} × {tenge(unit)}</span>}
              <Odo className="tabular-nums" value={unit * n} suffix={PRICE_SUFFIX} text={tenge(unit * n)} />
            </span>
          </button>
        </div>
      </div>
      {/* m5: the flying drop and a carried option (filled by fx/extras.ts) */}
      <div ref={fxHost} className="m5-fx" aria-hidden="true" />
    </div>
  )
}

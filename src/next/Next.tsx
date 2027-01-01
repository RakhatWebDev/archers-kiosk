// The kiosk in the shop (App.tsx), and in the preview on made-up data (src/dev/DevKiosk.tsx). Prices, the cart, the
// stop-list, the hours and the outbox are modules of their own beside it: here is the guest's way through them.
import './next.css'
import './steklo.css'
import './podium.css'
import './newyear.css'
import './nauryz.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ME, type PointerEvent as PE } from 'react'
import { flushSync } from 'react-dom'
import {
  PRODUCTS, UI, modById, productById, addLine, cartSums, cheapen, editLine, endVisit, fill, listPrice, pctSignature, pruneCart, room, serverNow, startVisit, stepLine, tenge, unitPrice,
  type CartLine, type CatId, type Lang, type Product,
} from '../data'
import { bizDay } from '../discount'
import { closedLines, closedNow } from '../closed'
import { acceptOrder, notAccepted, showNo, type AcceptDeps, type ExitWhy } from '../orderFlow'
import { keepOrders, list, mark, nextKioskNo, record, settle, snapshot, type Entry } from '../orders'
import { uuid } from '../outbox'
import { GLANCE_MS, accept, getStatus, glance, logEvent, reportError, start, subscribe, sync, type KioskStatus } from '../sync'
import { reduced } from '../fx/loop'
import { DRINK_MS, drinksOf, filmsOf } from '../splash'
import { overrideActive } from '../hours'
import { signedBackIn } from '../gate'
import { SignedOutNotice } from '../Staff'
import { warm } from '../warm'
import { Crew } from './Crew'
import { Cta } from './Cta'
import { Cut } from './Cut'
import { drip } from './flights'
import { liquid, type Liquid } from './liquid'
import type { Who } from './Name'
import { Film } from './Film'
import { FILMS, filmsWith, inSeason } from './films'
import { useFreshBuild } from './fresh'
import { Options } from './Options'
import { makeRoom } from './makeRoom'
import { Order } from './Order'
import { Back } from './Page'
import { Behind } from './Behind'
import { LOOKS, LookCtx, compare, keepLook, lookNow, type Look } from './looks'
import { dye, fourOf, modColor, parade, stir, vars } from './palette'
import { Logo } from './Logo'
import { Motifs } from './Quilt'
import { loadAll, pictureOf } from './pics'
import { useRest } from './rest'
import { Shelf } from './Shelf'
import { Shot } from './Shot'
import { Stage } from './Stage'
import { BallCap, Branches, Lights, Mantel } from './NewYear'
import { Baskur, Hangings } from './Nauryz'
import { nyAll } from './nypics'
import { nzAll } from './nzpics'
import { ThemeCtx, themeNow } from './season'
import { stars } from './sets'
import { Snowfall, type Snow } from './Snowfall'
import { standing } from './stand'
import { TX } from './texts'
import { send } from './wrap'

const FIND_MS = 1200 // a guest who has not swiped on by now looks at this drink
const PARK_MS = 900 // the menu that has gone down is out of sight by then
const FILMS_ONLY_MS = 1600 // in a showing of the films one drink stands between them for this long
const IDLE_MS = 60_000
const IDLE_COUNT = 15
const SHOW_MS = 120_000 // the ticket without the barista's hold
const BYE_MS = 14_000 // after it, back to the splash
const TWICE_MS = 450 // two taps on one spot this close are a double tap
const DAY_ORDERS = 400 // the barista's screen counts the whole day
const TICK_MS = 15_000 // discounts and opening hours are looked at this often
const SIDEWAYS = '(orientation: landscape) and (min-width: 900px)'
const LANGS: [Lang, string][] = [['kk', 'Қаз'], ['ru', 'Рус'], ['en', 'Eng']]

const deps: AcceptDeps = { queue: accept, mark: (id) => mark(id, 'accepted'), report: (reason, e) => reportError(e, 'accept', { reason }) }
type Phase = 'splash' | 'menu' | 'drink' | 'order' | 'show' | 'done'
const DEPTH: Record<Phase, number> = { splash: 0, menu: 1, drink: 2, order: 3, show: 4, done: 5 }
/** Who takes a turn on the splash: every drink, in «Стекло» the owner's choice, or else the ones photographed for it. */
const turns = (look: Look) => (look.id === 'steklo' ? drinksOf(PRODUCTS, getStatus().splash, (on) => stars(parade(on))) : parade(PRODUCTS))
const NOBODY: Who = { here: null, name: '', note: '' }

/** demo: the preview, on made-up data. It has no opening hours, and its address may choose another look or show the films in
 *  a row. signedOut: the kiosk's sign-in has ended (App.tsx's gate); guests order on, and the orders wait on the iPad. */
export default function Next({ demo = false, signedOut = false }: { demo?: boolean; signedOut?: boolean }) {
  const status = useSyncExternalStore(subscribe, getStatus)
  const [[phase, was], setNav] = useState<[Phase, Phase]>(['splash', 'splash'])
  const go = useCallback((to: Phase) => setNav(([at, before]) => (at === to ? [at, before] : [to, at])), [])
  const [lang, setLang] = useState<Lang>('ru')
  const [pid, setPid] = useState(() => turns(lookNow(demo))[0]?.id ?? PRODUCTS[0].id)
  const [dir, setDir] = useState(1)
  const [cat, setCat] = useState<CatId>('coffee')
  const [size, setSize] = useState(0)
  const [mods, setMods] = useState<string[]>([])
  const [cart, setCart] = useState<CartLine[]>([])
  const [editing, setEditing] = useState<string | null>(null) // the order's line open on the drink's screen
  const [who, setWho] = useState<Who>(NOBODY)
  const [ask, setAsk] = useState(false) // «Начать заново?»
  const [entry, setEntry] = useState<Entry | null>(null) // the order on the ticket, in the staff's history
  const [failed, setFailed] = useState(false)
  const [look, setLook] = useState<Look>(() => lookNow(demo))
  // season.ts; looked at again every TICK_MS, and it changes on the splash only: no guest sees the tree go in the middle of an order
  const themed = themeNow(status, demo), [theme, setTheme] = useState(themed)
  if (phase === 'splash' && theme !== themed) setTheme(themed)
  const dress = look.id === 'steklo' ? theme : null, newYear = dress === 'newyear', nauryz = dress === 'nauryz'
  const snow = useRef<Snow | null>(null)
  const [crew, setCrew] = useState(false) // the barista's screen, or its PIN, is open
  const [idle, setIdle] = useState<number | null>(null)
  const [priceSig, setPriceSig] = useState(pctSignature)
  const [, tick] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const cup = useRef<HTMLDivElement>(null)
  const fly = useRef<HTMLDivElement>(null)
  const liq = useRef<Liquid | null>(null)
  const touched = useRef(0)
  const opts = useRef<HTMLDivElement>(null)
  const orderNo = useRef<number | null>(null) // kept through «Изменить заказ»
  const chosen = useRef<Record<string, { size: number; mods: string[] }>>({}) // of the drinks the guest swiped past, till they leave the drink's screen
  const t = (k: keyof typeof UI) => UI[k][lang]
  const x = (k: keyof typeof TX) => TX[k][lang]

  // the preview is looked at by night too: only the barista's own «Закрыть сейчас» closes it
  const isShut = (s: KioskStatus) => (demo ? s.override?.kind === 'closed' && overrideActive(s.override, serverNow()) : closedNow(s))
  const closed = isShut(status)
  // a menu re-read may take the drink off the menu while the guest looks at it: it stays, with «Сегодня нет», and no other takes its place
  const p = productById[pid] ?? PRODUCTS[0]
  // a discount that has just begun is theirs too; the ticket's sum stands as the guest has read it
  const lines = phase === 'show' || phase === 'done' ? pruneCart(cart) : cheapen(pruneCart(cart))
  if (lines !== cart) setCart(lines)
  const sums = cartSums(lines)
  const at = Math.min(size, p.sizes.length - 1)
  const picked = mods.filter((m) => modById[m] && !modById[m].off && p.mods?.includes(modById[m].group))
  const one = { pid: p.id, size: at, mods: picked }, price = unitPrice(one), full = listPrice(one)
  const left = p.off ? 0 : editing ? 1 : room(lines, p.id, at, picked)
  const counts = useMemo(() => cart.reduce<Record<string, number>>((s, l) => ({ ...s, [l.pid]: (s[l.pid] ?? 0) + l.qty }), {}), [cart])

  useEffect(() => start(), [])
  const wasOut = useRef(signedOut)
  useEffect(() => {
    if (signedBackIn(wasOut.current, signedOut)) sync() // in another tab: what has queued meanwhile goes out at once
    wasOut.current = signedOut
  }, [signedOut])
  useEffect(() => { keepOrders(DAY_ORDERS); for (const e of settle()) logEvent('not_accepted', e.id, notAccepted(e, 'reload')) }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    return () => void (document.documentElement.lang = 'ru')
  }, [lang])
  useEffect(() => {
    const no = (e: Event) => e.preventDefault()
    const kinds = ['gesturestart', 'contextmenu']
    kinds.forEach((k) => addEventListener(k, no))
    return () => kinds.forEach((k) => removeEventListener(k, no))
  }, [])
  useEffect(() => {
    const iv = setInterval(() => { setPriceSig(pctSignature()); tick((n) => n + 1) }, TICK_MS)
    return () => clearInterval(iv)
  }, [])

  // ---- the ground ----
  // the shop window's wall is of the category on the shelves, any other ground of the drink on stage
  const onWall = look.id === 'vitrina' && phase === 'menu' ? PRODUCTS.find((q) => q.cat === cat) ?? p : p
  const base = fourOf(look.id, onWall)
  const four = look.id === 'sloi' ? stir(base, picked, (m) => modById[m]?.group) : base   // the same colours again are not poured again (liquid.ts)
  useEffect(() => {
    liq.current = liquid(cv.current!, look.id, four, reduced())
    return () => { liq.current?.dispose(); liq.current = null }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- built once a look; the next effect pours every later colour
  }, [look])
  const poured = useRef(onWall.id)
  useEffect(() => {
    liq.current?.pour(four, { fizz: onWall.cat === 'lemonade' || onWall.cat === 'cold', mix: poured.current === onWall.id, dir })
    poured.current = onWall.id
  }, [four, onWall, dir])
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [look])
  const covered = phase === 'order', shown = phase === 'show' || phase === 'done'
  useEffect(() => liq.current?.run(!covered), [covered, look])
  // the ground follows the cup: the patchwork is laid around it, the counter lies under it
  useEffect(() => {
    const el = root.current!, box = shown ? el.querySelector<HTMLElement>('.nx-served') : cup.current, name = el.querySelector<HTMLElement>('.nx-namebox')
    if (!box || !name || covered) return
    const put = () => {
      const o = el.getBoundingClientRect(), b = box.getBoundingClientRect(), n = name.getBoundingClientRect(), side = Math.min(b.width, b.height)
      liq.current?.place({
        x: (b.left + b.width / 2 - o.left) / o.width, y: (o.bottom - (shown ? b.top + b.height / 2 : b.bottom - side * 0.52)) / o.width, r: (side * (shown ? 0.66 : 0.56)) / o.width,
        floor: phase === 'menu' || shown ? -1 : (o.bottom - b.bottom + 6) / o.width,
        name: shown ? 9 : (o.bottom - n.bottom) / o.width,
      })
    }
    const ro = new ResizeObserver(put)
    ro.observe(box)
    ro.observe(el)
    return () => ro.disconnect()
  }, [phase, shown, covered, look])

  // ---- the splash: the drinks take turns ----
  const resting = phase !== 'splash' || crew, still = useRest(!resting && closed)
  // in «Стекло» a film about the coffee shop comes after a round of them, or after as many as the owner said
  const [film, setFilm] = useState(false)
  const rolls = film && !resting && !closed // by night, over «Мы закрыты», the drinks alone
  const since = useRef(0) // drinks since the last film
  const [turn, setTurn] = useState(0) // also when the owner left one drink only, and nothing else changes from turn to turn
  // ?roliki, in the preview, is a showing of the films in a row, ?roliki=tochnost starts it with that one. Whoever opens it asks for films: they come with the system's animations off too
  const [showing] = useState(() => (demo ? new URLSearchParams(location.search).get('roliki') : null))
  const every = filmsWith(status.splash), films = showing === null ? inSeason(filmsOf(every, status.splash)) : FILMS, any = films.length > 0
  const next = useCallback(() => {
    const all = turns(look), i = all.findIndex((q) => q.id === pid) + 1
    setFilm(false)
    setDir(1)
    setTurn((n) => n + 1)
    if (all.length) setPid(all[i % all.length].id)
  }, [look, pid])
  useEffect(() => {
    if (resting) since.current = 0
    if (resting || rolls || still) return
    const t = setTimeout(() => {
      const due = ++since.current >= (getStatus().splash?.every ?? turns(look).length)
      if (look.id !== 'steklo' || closed || !any || (showing === null && (reduced() || !due))) return next()
      since.current = 0
      setFilm(true)
    }, showing !== null ? FILMS_ONLY_MS : DRINK_MS)
    return () => clearTimeout(t)
  }, [showing, resting, rolls, still, closed, look, turn, next, any])
  useFreshBuild(!resting)
  // the pictures of all drinks are here before anybody asks for them; only then do the films take the network
  const [pictures, setPictures] = useState(false)
  const theirs = PRODUCTS.flatMap((q) => pictureOf(q) ?? []).join(' ') // the owner may change a photo while the kiosk is on
  useEffect(() => { if (look.id === 'steklo') void loadAll(theirs.split(' '), newYear ? nyAll() : nauryz ? nzAll() : []).then(() => { setPictures(true); warm() }) }, [look, theirs, newYear, nauryz])

  /** Leaves the ticket. To the order: «изменён» in the staff's history; anywhere else without an accept: «не принят». */
  function leaveTicket(why: ExitWhy | 'changed') {
    if (phase !== 'show' || !entry) return
    if (why === 'changed') return void mark(entry.id, 'changed')
    if (mark(entry.id, 'missed')) logEvent('not_accepted', entry.id, notAccepted(list().find((e) => e.id === entry.id), why, serverNow() - entry.at))
  }
  function reset(why: ExitWhy = 'timeout') {
    leaveTicket(why)
    endVisit()
    setPriceSig(pctSignature())
    // drinks chosen and nobody at the kiosk any more: the owner's report counts such guests
    if (why === 'timeout' && sums.count && !shown) logEvent('left', null, { cups: sums.count, total: sums.total })
    go('splash')
    if (look.id === 'steklo') setPid((cur) => (turns(look).some((q) => q.id === cur) ? cur : turns(look)[0]?.id ?? cur))
    setLang('ru')
    setCart([])
    setSize(0)
    setMods([])
    setEditing(null)
    setWho(NOBODY)
    setAsk(false)
    setEntry(null)
    setFailed(false)
    setIdle(null)
    touched.current = Date.now() // the clock below may tick once more before it stops: it does not ask again, over the splash
    setCrew(false)
    orderNo.current = null
    chosen.current = {}
    fly.current?.replaceChildren()
    sync()
  }
  const resetNow = useRef(reset)
  useEffect(() => void (resetNow.current = reset))

  // ---- a guest who left ----
  const asleep = phase === 'splash' && !crew
  // what the owner switches in the admin shows within half a minute, while nobody is at the kiosk
  useEffect(() => {
    if (!asleep || still) return
    const iv = setInterval(() => void glance(), GLANCE_MS)
    return () => clearInterval(iv)
  }, [asleep, still])
  const accepted = phase === 'done'
  useEffect(() => {
    if (asleep || accepted) return
    touched.current = Date.now()
    const mark = () => (touched.current = Date.now())
    addEventListener('pointerdown', mark, true)
    addEventListener('keydown', mark, true)
    const iv = setInterval(() => setIdle((s) => (s === null ? (Date.now() - touched.current > (phase === 'show' ? SHOW_MS : IDLE_MS) ? IDLE_COUNT : null) : s - 1)), 1000)
    return () => {
      clearInterval(iv)
      removeEventListener('pointerdown', mark, true)
      removeEventListener('keydown', mark, true)
    }
  }, [asleep, accepted, phase])
  useEffect(() => { if (idle !== null && idle <= 0) resetNow.current() }, [idle])
  useEffect(() => {
    if (!accepted) return
    const tm = setTimeout(() => resetNow.current(), BYE_MS)
    return () => clearTimeout(tm)
  }, [accepted])

  // ---- the menu and a drink ----
  function enter(l: Lang) {
    if (isShut(getStatus())) return sync()
    startVisit()
    setPriceSig(pctSignature())
    setFilm(false)
    setLang(l)
    setCat(PRODUCTS[0].cat)
    root.current?.querySelector('.nx-scroll')?.scrollTo({ top: 0, behavior: 'instant' }) // not where the last guest left it
    go('menu')
  }
  // The menu lies over the splash and is pulled down by its head: the logo's row, the handle, the tabs. It goes with the finger.
  // While the menu is still on its way up, the finger that means its head meets what is under it: anything but the list and the tray counts.
  const pull = useRef<{ id: number; x: number; y: number; at: number; dy: number; on: boolean } | null>(null)
  // The menu is some four hundred elements with three dozen pictures. Below the screen Safari does not keep it drawn, so it drew it all at the
  // tap, and the tap waited for it. So once it has gone down it lies under the stage, at its full place, drawn and ready, and comes up from
  // below as it always did. Not where the studio fades out at its side (steklo.css): it would be seen there.
  useLayoutEffect(() => {
    const all = [...root.current!.querySelectorAll<HTMLElement>('.nx-sheet, .nx-edge')]
    if (phase === 'splash' || phase === 'drink') {
      const t = setTimeout(() => { if (look.id === 'steklo' && !matchMedia(SIDEWAYS).matches) all.forEach((el) => el.classList.add('under')) }, PARK_MS)
      return () => clearTimeout(t)
    }
    for (const el of all) {
      if (!el.classList.contains('under')) continue
      el.classList.remove('under')
      if (phase !== 'menu' || reduced()) continue
      el.classList.add('rising') // its lamps wait
      el.animate({ transform: ['translateY(105dvh)', 'none'] }, { duration: 600, easing: 'cubic-bezier(.2, .9, .25, 1)' }).onfinish = () => el.classList.remove('rising')
    }
  }, [phase, look, dress])
  const sheets = () => [...root.current!.querySelectorAll<HTMLElement>('.nx-sheet, .nx-head, .nx-edge')]
  const lay = (dy: number | null) => sheets().forEach((el) => { el.style.transition = dy === null ? '' : 'none'; el.style.transform = dy === null ? '' : `translateY(${dy}px)` })
  function pullDown(e: PE<HTMLElement>) {
    if (phase !== 'menu' || e.button > 0 || pull.current || (e.target as HTMLElement).closest('.nx-scroll, .nx-tray')) return
    pull.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dy: 0, on: false }
  }
  function pullMove(e: PE<HTMLElement>) {
    const d = pull.current
    if (!d || d.id !== e.pointerId) return
    const dy = e.clientY - d.y
    if (!d.on) {
      if (Math.abs(e.clientX - d.x) > 12 && Math.abs(e.clientX - d.x) > dy) return void (pull.current = null) // along the tabs
      if (dy < 10) return
      d.on = true
      e.currentTarget.setPointerCapture(e.pointerId) // a button it began on is not tapped any more
    }
    lay(d.dy = Math.max(0, dy))
  }
  function pullUp(e: PE<HTMLElement>) {
    const d = pull.current
    if (!d || d.id !== e.pointerId) return
    pull.current = null
    if (!d.on) return
    lay(null)
    if (e.type === 'pointerup' && (d.dy > 120 || (d.dy > 40 && d.dy / (e.timeStamp - d.at) > 0.5))) closeMenu()
  }
  /** The splash again and a new order. Cups already in it are asked about first. */
  const closeMenu = () => (lines.length ? setAsk(true) : reset('new_order'))
  const closeRef = useRef(closeMenu)
  useEffect(() => void (closeRef.current = closeMenu))
  const onDown = useCallback(() => closeRef.current(), [])
  const show = useCallback((q: Product, d = 1) => {
    setDir(d)
    setPid(q.id)
    setSize(0)
    setMods([])
  }, [])
  const onSale = PRODUCTS.filter((q) => !q.off)
  const beside = (d: 1 | -1) => (onSale.length > 1 ? onSale[(onSale.findIndex((y) => y.id === p.id) + d + onSale.length) % onSale.length] : null)
  const swipe = (d: 1 | -1) => {
    const q = beside(d)
    if (!q) return
    chosen.current[p.id] = { size, mods }
    snow.current?.gust(-d * 420) // the snow goes the way of the cup
    show(q, d)
    const before = chosen.current[q.id] // back at a drink: with the size and the add-ons they had chosen for it
    if (before) { setSize(before.size); setMods(before.mods) }
  }
  // the stage takes what the drink's options leave of the screen. In «Стекло» its place is the same for all of them (roomOf in makeRoom.ts)
  useLayoutEffect(() => {
    const el = opts.current
    if (!el || look.id === 'steklo') return
    // the pane on its way to another height (Options.tsx): the stage goes straight to where it ends
    const ro = new ResizeObserver(() => {
      const pane = el.querySelector<HTMLElement>('.nx-optbody')!
      if (!pane.getAnimations().some((a) => a.playState === 'running')) makeRoom(pane)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [look])
  const tray = () => root.current?.querySelector<HTMLElement>('.nx-tray')
  const cupNow = () => cup.current?.querySelector<HTMLElement>('.nx-cup.now')
  const cartNow = useRef(lines)
  useEffect(() => void (cartNow.current = lines))
  const onPick = useCallback((q: Product) => { chosen.current = {}; show(q); go('drink') }, [show, go])
  const onQuick = useCallback((q: Product, img: HTMLElement | null) => {
    if (room(cartNow.current, q.id, 0, []) <= 0) return
    setCart((c) => addLine(c, q.id, 0, []))
    send(dress, true)(fly.current, img, img?.getBoundingClientRect(), tray())
  }, [dress])
  function onMods(next: string[], put: string | null, tile: HTMLElement) {
    setMods(next)
    if (put) drip(fly.current, tile, cupNow(), modColor(put), (x, y) => liq.current?.ripple(x, y))
  }
  /** «В заказ»: back to the menu, with the cup flying into the tray. An edited line goes back to the order. */
  function addDrink() {
    if (left <= 0) return
    if (editing) {
      const next = editLine(lines, editing, at, picked)
      if (next) setCart(next)
      return leaveDrink()
    }
    findOnShelf()
    const img = cupNow()?.querySelector<HTMLElement>('.nx-cut') ?? null, from = img?.getBoundingClientRect()
    flushSync(() => { setCart((c) => addLine(c, p.id, at, picked)); go('menu') })
    send(dress, false)(fly.current, img, from, tray())
  }
  /** Back in the menu the guest sees the drink they come from, also after swiping to one far from where they began. */
  function findOnShelf() {
    const list = root.current?.querySelector('.nx-scroll'), tile = list?.querySelector(`[data-id="${p.id}"]`)
    if (!list || !tile) return
    const a = list.getBoundingClientRect(), b = tile.getBoundingClientRect(), y = b.top - a.top // both go with the sheet, so where it is does not matter
    if (y < 0 || y + b.height > a.height) list.scrollTo({ top: list.scrollTop + y - (a.height - b.height) / 2, behavior: 'instant' })
  }
  // and the menu under the stage is there already, drawn, when they go back: done at the tap, it was the tap that waited
  const findNow = useRef(findOnShelf)
  useEffect(() => void (findNow.current = findOnShelf))
  const looksAt = phase === 'drink' && !editing ? p.id : null
  useEffect(() => {
    if (!looksAt) return
    const t = setTimeout(() => findNow.current(), FIND_MS)
    return () => clearTimeout(t)
  }, [looksAt])
  function leaveDrink() {
    if (!editing) findOnShelf()
    go(editing ? 'order' : 'menu')
    setEditing(null)
  }
  function edit(l: CartLine) {
    show(productById[l.pid])
    setSize(l.size)
    setMods(l.mods)
    setEditing(l.key)
    go('drink')
  }

  // ---- the order: what, for whom, the ticket, the barista's accept ----
  // the last cup taken out, or a drink stop-listed on the way: back to where it can be put right
  if (phase === 'order' && !lines.length) go('menu')
  const leaveNow = useRef(leaveTicket)
  useEffect(() => void (leaveNow.current = leaveTicket))
  const stuck = phase === 'show' && (sums.anyOff || !lines.length)
  useEffect(() => {
    if (!stuck) return
    leaveNow.current('changed')
    // oxlint-disable-next-line react/set-state-in-effect -- leaving the ticket also marks the staff's history
    go('order')
  }, [stuck, go])
  function place() {
    if (sums.anyOff || !lines.length || who.here === null) return
    orderNo.current = showNo(orderNo.current, () => nextKioskNo(bizDay(serverNow())))
    const e = snapshot({ id: uuid(), name: who.name, here: who.here, note: who.note, lines, no: orderNo.current })
    record(e)
    setEntry(e)
    setFailed(false)
    go('show')
  }
  function baristaAccepts() {
    if (phase !== 'show' || !entry) return
    // the sum the guest has read on the ticket, whatever the menu's prices are by now
    const r = acceptOrder({ id: entry.id, lines, name: who.name, here: entry.here, note: who.note, no: entry.no, total: entry.total }, deps)
    setFailed(!r.ok)
    if (!r.ok) return
    logEvent('accepted', entry.id, { shown_s: Math.max(0, Math.round((serverNow() - entry.at) / 1000)) }) // how long the guest waited, for the owner's report
    go('done')
  }

  // The second tap of a double tap lands on the next screen, on whatever lies under the finger there: it is not meant.
  const tapped = useRef({ at: -1e4, x: 0, y: 0, phase })
  function onlyOnce(e: ME) {
    const l = tapped.current, twice = e.detail > 0 && l.phase !== phase && e.timeStamp - l.at < TWICE_MS && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 40
    tapped.current = { at: e.timeStamp, x: e.clientX, y: e.clientY, phase: twice ? l.phase : phase }
    if (!twice) return
    e.preventDefault()
    e.stopPropagation()
  }

  // A colour set on the root is worked out again for everything under it, the whole menu too, and that is what held a swipe
  // up. In «Стекло» only the parts that show the drink's colours have them.
  const tint = vars(four)
  const shut = closedLines(status)
  const modal = idle !== null || ask || crew
  const alone = crew && phase === 'splash' // the barista's screen with no guest's order under it
  const back = DEPTH[phase] < DEPTH[was]
  const scene = phase === 'splash' || phase === 'menu' || phase === 'drink'
  const strips = demo && compare()
  return (
    <LookCtx value={look}>
    <ThemeCtx value={dress}>
    {strips && (
      <div ref={strip} className="nx-looks" role="group" aria-label="Вариант киоска, только в превью">
        {LOOKS.map((l) => <button key={l.id} type="button" aria-pressed={l.id === look.id} onClick={() => { keepLook(l.id); setLook(l) }}>{l.name}</button>)}
      </div>
    )}
    <div ref={root} className={`kiosk nx look-${look.id} ${strips ? 'demo' : ''} ${dress ? `${newYear ? 'ny' : 'nz'}${still ? ' is-still' : ''}` : ''} is-${phase} was-${was}`} style={look.id === 'steklo' ? { background: four[0] } : tint}
      onClickCapture={onlyOnce} onPointerDown={(e) => liq.current?.ripple(e.clientX, e.clientY)}>
      <Motifs />
      <canvas key={look.id} ref={cv} className="nx-liquid" aria-hidden="true" />
      <div className="nx-scene" inert={modal || undefined} aria-hidden={!scene || undefined} onPointerDown={pullDown} onPointerMove={pullMove} onPointerUp={pullUp} onPointerCancel={pullUp}>
        <Stage p={p} dir={dir} size={at} lang={lang} splash={phase === 'splash'} cupRef={cup} near={phase === 'drink' && !editing ? beside : null} onSwipe={swipe} onTap={() => { if (phase === 'splash') enter(lang) }} />
        {newYear && <><Snowfall on={(phase === 'splash' && !rolls && !still && !crew) || phase === 'drink'} late={phase === 'drink'} api={(s) => (snow.current = s)} /><Branches className="top" /><div className="ny-bank" aria-hidden="true" /><div className="ny-frost" aria-hidden="true" /></>}
        {nauryz && <Hangings className="top" />}
        {look.id === 'steklo' && <Film on={rolls} films={films} all={every} ready={pictures && status.ready && !closed} first={showing} busy={resting} onEnd={next} />}
        <div ref={opts} className="nx-opts" style={tint} inert={phase !== 'drink' || undefined}>
          <Options p={p} lang={lang} size={at} mods={picked} price={price} full={full} left={left} edit={editing !== null} onSize={setSize} onMods={onMods} onAdd={addDrink} />
        </div>
        <header className="nx-head" style={tint}>
          {newYear && phase === 'menu' && <Lights late />}
          {phase === 'drink' ? <Back label={editing ? t('cancel') : t('menu')} onClick={leaveDrink} /> : <Logo onHold={() => { lay(null); pull.current = null; setCrew(true) }} onTap={phase === 'splash' ? () => enter(lang) : undefined} />}
          {(phase === 'menu' || phase === 'drink') && (
            <>
              <div className="nx-langs">{LANGS.map(([c, s]) => <button key={c} type="button" lang={c} aria-pressed={c === lang} onClick={() => setLang(c)}>{s}</button>)}</div>
            </>
          )}
        </header>

        {phase === 'splash' && (
          <div className="nx-intro" style={tint}>
            {closed ? (
              <button type="button" className="nx-shut" onClick={sync}>{LANGS.map(([c]) => <span key={c} lang={c}>{shut[c]}</span>)}</button>
            ) : (
              <><Cta onClick={() => enter('ru')} />{newYear && <i className="ny-cap" aria-hidden="true" />}</>
            )}
            {signedOut && <SignedOutNotice className="nx-out" />}
          </div>
        )}

        {newYear && <Mantel />}{nauryz && <Baskur />}
        {/* not inert: that is worked out again for each of its four hundred elements, at the very tap that should open it */}
        <div className="nx-sheet" aria-hidden={phase !== 'menu' || undefined} onClickCapture={(e) => { if (phase !== 'menu') e.stopPropagation() }}>
          <Shelf lang={lang} cat={cat} counts={counts} priceSig={priceSig} menu={status} onPick={onPick} onQuick={onQuick} onCat={setCat} onDown={onDown} />
          <button type="button" className={`nx-tray ${lines.length ? 'full' : ''}`} style={tint} disabled={!lines.length} onClick={() => go('order')}>
            {lines.length ? (
              <>
                <span className="nx-cups" aria-hidden="true">
                  {lines.slice(-5).map((l) => { const dot = <span key={`${l.key}:${l.qty}`} className="nx-dot" style={{ ...dye(look.id, productById[l.pid]), ...standing(productById[l.pid]) }}><Behind cat={productById[l.pid].cat} /><Cut p={productById[l.pid]} small />{l.qty > 1 && <em>{l.qty}</em>}</span>; return newYear ? <span key={`${l.key}:${l.qty}`} className="ny-ball">{dot}<i /><BallCap /></span> : dot })}
                </span>
                <span key={sums.total} className="nx-go">{t('yourOrder')}<b>{tenge(sums.total)}</b></span>
              </>
            ) : x('empty')}
          </button>
        </div>
      </div>

      <div className="nx-steps" style={tint} inert={modal || undefined}>
        {phase === 'order' && lines.length > 0 && (
          <Order lang={lang} lines={lines} total={sums.total} saving={sums.saving} anyOff={sums.anyOff} who={who} back={back} onBack={() => go('menu')} onPlace={place}
            onWho={(w) => setWho((o) => ({ ...o, ...w }))}
            onStep={(k, d) => setCart(stepLine(lines, k, d))} onEdit={edit} onAdd={(q) => setCart((c) => addLine(c, q.id, 0, []))} />
        )}
        {(phase === 'show' || phase === 'done') && entry && (
          <Shot key={entry.id} lang={lang} entry={entry} drinks={lines.map((l) => productById[l.pid])} accepted={phase === 'done'} failed={failed} unsent={status.pending}
            onAccept={baristaAccepts} onEdit={() => { leaveTicket('changed'); go('order') }} onNew={() => setAsk(true)} onClose={() => reset('new_order')} />
        )}
      </div>
      {crew && <Crew tint={tint} status={status} signedOut={signedOut} demo={demo} deps={deps} inert={idle !== null} onClose={() => setCrew(false)} />}
      {ask && idle === null && (
        <div className="nx-veil">
          <div role="alertdialog" aria-modal="true" aria-label={t('restartAsk')} className="nx-still">
            <h2>{t('restartAsk')}</h2>
            <button type="button" autoFocus className="nx-btn" onClick={() => setAsk(false)}>{t('keep')}</button>
            <button type="button" className="nx-btn ghost" onClick={() => reset('new_order')}>{t('restart')}</button>
          </div>
        </div>
      )}
      {idle !== null && (
        <div className="nx-veil">
          <div role="alertdialog" aria-modal="true" aria-label={t('idleTitle')} className="nx-still">
            <h2>{t('idleTitle')}</h2>
            <p>{alone ? `Через ${Math.max(0, idle)} с экран бариста закроется` : fill(t('idleText'), { s: Math.max(0, idle) })}</p>
            <button type="button" autoFocus className="nx-btn" onClick={() => { touched.current = Date.now(); setIdle(null) }}>{t('keep')}</button>
            <button type="button" className="nx-btn ghost" onClick={() => reset('new_order')}>{alone ? 'Закрыть' : t('restart')}</button>
          </div>
        </div>
      )}
      <div ref={fly} className="nx-fly" aria-hidden="true" />
    </div>
    </ThemeCtx>
    </LookCtx>
  )
}

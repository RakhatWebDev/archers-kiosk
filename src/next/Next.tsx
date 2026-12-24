// «Чашка дня»: the new kiosk concept, previewed at #/dev-kiosk of a demo build (src/dev/DevKiosk.tsx). The working
// kiosk is Kiosk.tsx; App.tsx never mounts this one. Prices, the cart, the stop-list, the hours and the outbox are the
// working kiosk's own modules: only the guest's way through them is new.
import './next.css'
import './sloi.css'
import './vitrina.css'
import './tamgaly.css'
import './steklo.css'
import './svet.css'
import './stakan.css'
import './vecher.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as PE } from 'react'
import { flushSync } from 'react-dom'
import {
  PRODUCTS, UI, modById, productById, addLine, cartSums, editLine, fill, pctSignature, pruneCart, room, serverNow, stepLine, tenge, unitPrice,
  lineOff, type CartLine, type CatId, type Lang, type Product,
} from '../data'
import { bizDay } from '../discount'
import { closedLines, closedNow } from '../closed'
import { acceptOrder, notAccepted, showNo, type AcceptDeps, type ExitWhy } from '../orderFlow'
import { list, mark, nextKioskNo, record, settle, snapshot, type Entry } from '../orders'
import { uuid } from '../outbox'
import { accept, getStatus, logEvent, reportError, start, subscribe, sync } from '../sync'
import { reduced } from '../fx/loop'
import { Cut } from './Cut'
import { drip, toss } from './flights'
import { liquid, type Liquid } from './liquid'
import type { Who } from './Name'
import { Film } from './Film'
import { Options } from './Options'
import { Order } from './Order'
import { Back } from './Page'
import { Behind } from './Behind'
import { LOOKS, LookCtx, compare, keepLook, lookNow, type Look } from './looks'
import { dye, fourOf, modColor, parade, stir, vars } from './palette'
import { Motifs } from './Quilt'
import { Recall } from './Recall'
import { Shelf } from './Shelf'
import { Shot } from './Shot'
import { GOLD, SERIES, SIGNS, draw, gifted, nextStep, remember, signById, trail, type Visit } from './signs'
import { Stage } from './Stage'
import { stars } from './sets'
import { GIFT, TX } from './texts'

const PARADE_MS = 4600 // a drink's turn on the splash
const IDLE_MS = 60_000
const IDLE_COUNT = 15
const SHOW_MS = 120_000 // the ticket without the barista's hold
const BYE_MS = 14_000 // after it, back to the splash
const TICK_MS = 15_000 // discounts and opening hours are looked at this often
const LANGS: [Lang, string][] = [['kk', 'Қаз'], ['ru', 'Рус'], ['en', 'Eng']]

const deps: AcceptDeps = { queue: accept, mark: (id) => mark(id, 'accepted'), report: (reason, e) => reportError(e, 'accept', { reason }) }
type Phase = 'splash' | 'recall' | 'menu' | 'drink' | 'order' | 'show' | 'done'
const DEPTH: Record<Phase, number> = { splash: 0, menu: 1, recall: 2, drink: 3, order: 4, show: 5, done: 6 }
/** Who takes a turn on the splash: every drink, in «Стекло» the ones photographed for it. */
const turns = (look: Look) => (look.id === 'steklo' ? stars(parade(PRODUCTS)) : parade(PRODUCTS))
const NOBODY: Who = { here: null, name: '', note: '' }

export default function Next({ onTomorrow }: { onTomorrow?: () => void }) {
  const status = useSyncExternalStore(subscribe, getStatus)
  const [[phase, was], setNav] = useState<[Phase, Phase]>(['splash', 'splash'])
  const go = useCallback((to: Phase) => setNav(([at, before]) => (at === to ? [at, before] : [to, at])), [])
  const [lang, setLang] = useState<Lang>('ru')
  const [pid, setPid] = useState(() => turns(lookNow())[0]?.id ?? PRODUCTS[0].id)
  const [dir, setDir] = useState(1)
  const [cat, setCat] = useState<CatId>('coffee')
  const [size, setSize] = useState(0)
  const [mods, setMods] = useState<string[]>([])
  const [cart, setCart] = useState<CartLine[]>([])
  const [editing, setEditing] = useState<string | null>(null) // the order's line open on the drink's screen
  const [who, setWho] = useState<Who>(NOBODY)
  const [ask, setAsk] = useState(false) // «Начать заново?»
  const [from, setFrom] = useState<Visit | null>(null) // the visit the guest was recognised by
  const [entry, setEntry] = useState<Entry | null>(null) // the order on the ticket, in the staff's history
  const [failed, setFailed] = useState(false)
  const [sign, setSign] = useState<{ id: string; step: number; gift: boolean } | null>(null) // drawn with the first «Заказать», kept through «Изменить заказ»
  const [look, setLook] = useState<Look>(lookNow)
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
  const t = (k: keyof typeof UI) => UI[k][lang]
  const x = (k: keyof typeof TX) => TX[k][lang]

  const shutNow = () => !onTomorrow && closedNow(getStatus()) // the preview is looked at by night too
  const closed = !onTomorrow && closedNow(status)
  // a menu re-read may drop the drink on stage: the first one takes its place
  const p = PRODUCTS.find((q) => q.id === pid) ?? PRODUCTS[0]
  const lines = pruneCart(cart)
  if (lines !== cart) setCart(lines)
  const sums = cartSums(lines)
  const at = Math.min(size, p.sizes.length - 1)
  const picked = mods.filter((m) => modById[m] && !modById[m].off && p.mods?.includes(modById[m].group))
  const price = unitPrice({ pid: p.id, size: at, mods: picked })
  const left = p.off ? 0 : editing ? 1 : room(lines, p.id, at, picked)
  const counts = useMemo(() => cart.reduce<Record<string, number>>((s, l) => ({ ...s, [l.pid]: (s[l.pid] ?? 0) + l.qty }), {}), [cart])

  useEffect(() => start(), [])
  useEffect(() => { for (const e of settle()) logEvent('not_accepted', e.id, notAccepted(e, 'reload')) }, [])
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
  const covered = phase === 'order' || phase === 'recall', shown = phase === 'show' || phase === 'done'
  useEffect(() => liq.current?.run(!covered), [covered, look])
  // the ground follows the cup: the patchwork is laid around it, the counter lies under it
  useEffect(() => {
    const el = root.current!, box = shown ? el.querySelector<HTMLElement>('.nx-top') : cup.current, name = el.querySelector<HTMLElement>('.nx-namebox')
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
  const resting = phase !== 'splash'
  // in «Стекло» the film about the coffee shop comes after the last of them
  const [film, setFilm] = useState(false)
  const next = useCallback(() => {
    const all = turns(look), i = all.findIndex((q) => q.id === pid) + 1
    setFilm(false)
    setDir(1)
    if (all.length) setPid(all[i % all.length].id)
  }, [look, pid])
  useEffect(() => {
    if (resting || film) return
    const t = setTimeout(() => {
      if (look.id === 'steklo' && !reduced() && turns(look).at(-1)?.id === pid) setFilm(true)
      else next()
    }, PARADE_MS)
    return () => clearTimeout(t)
  }, [resting, film, look, pid, next])

  /** Leaves the ticket. To the order: «изменён» in the staff's history; anywhere else without an accept: «не принят». */
  function leaveTicket(why: ExitWhy | 'changed') {
    if (phase !== 'show' || !entry) return
    if (why === 'changed') return void mark(entry.id, 'changed')
    if (mark(entry.id, 'missed')) logEvent('not_accepted', entry.id, notAccepted(list().find((e) => e.id === entry.id), why, serverNow() - entry.at))
  }
  function reset(why: ExitWhy = 'timeout') {
    leaveTicket(why)
    go('splash')
    if (look.id === 'steklo') setPid((cur) => (turns(look).some((q) => q.id === cur) ? cur : turns(look)[0]?.id ?? cur))
    setLang('ru')
    setCart([])
    setSize(0)
    setMods([])
    setEditing(null)
    setWho(NOBODY)
    setAsk(false)
    setFrom(null)
    setEntry(null)
    setFailed(false)
    setSign(null)
    setIdle(null)
    orderNo.current = null
    fly.current?.replaceChildren()
    sync()
  }
  const resetNow = useRef(reset)
  useEffect(() => void (resetNow.current = reset))

  // ---- a guest who left ----
  const asleep = phase === 'splash'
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
    // a demo shows «наступило завтра» here: it waits longer for a finger
    const tm = setTimeout(() => resetNow.current(), onTomorrow ? 60_000 : BYE_MS)
    return () => clearTimeout(tm)
  }, [accepted, onTomorrow])

  // ---- the menu and a drink ----
  function enter(l: Lang) {
    if (shutNow()) return sync()
    setFilm(false)
    setLang(l)
    setCat(PRODUCTS[0].cat) // the shelf opens at its top
    go('menu')
  }
  // The menu lies over the splash and is pulled down by its head: the logo's row, the handle, the tabs. It goes with the finger.
  const pull = useRef<{ id: number; x: number; y: number; at: number; dy: number; on: boolean } | null>(null)
  const sheets = () => [...root.current!.querySelectorAll<HTMLElement>('.nx-sheet, .nx-head')]
  const lay = (dy: number | null) => sheets().forEach((el) => { el.style.transition = dy === null ? '' : 'none'; el.style.transform = dy === null ? '' : `translateY(${dy}px)` })
  function pullDown(e: PE<HTMLElement>) {
    if (phase !== 'menu' || e.button > 0 || pull.current || !(e.target as HTMLElement).closest('.nx-head, .nx-grab, .nx-tabs')) return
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
    if (q) show(q, d)
  }
  // the stage takes what the drink's options leave of the screen
  useLayoutEffect(() => {
    const el = opts.current
    if (!el) return
    // the pane on its way to another height (Options.tsx): the stage goes straight to where it ends
    const ro = new ResizeObserver(() => {
      const pane = el.firstElementChild as HTMLElement
      if (!pane.getAnimations().some((a) => a.playState === 'running')) root.current?.style.setProperty('--opt', `${el.offsetHeight}px`)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const tray = () => root.current?.querySelector<HTMLElement>('.nx-tray')
  const cupNow = () => cup.current?.querySelector<HTMLElement>('.nx-cup.now')
  const cartNow = useRef(lines)
  useEffect(() => void (cartNow.current = lines))
  const onPick = useCallback((q: Product) => { show(q); go('drink') }, [show, go])
  const onQuick = useCallback((q: Product, img: HTMLElement | null) => {
    if (room(cartNow.current, q.id, 0, []) <= 0) return
    setCart((c) => addLine(c, q.id, 0, []))
    toss(fly.current, img, img?.getBoundingClientRect(), tray())
  }, [])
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
    const img = cupNow()?.querySelector<HTMLElement>('.nx-cut') ?? null, from = img?.getBoundingClientRect()
    flushSync(() => { setCart((c) => addLine(c, p.id, at, picked)); go('menu') })
    toss(fly.current, img, from, tray())
  }
  function leaveDrink() {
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
    if (!sign) {
      const now = serverNow(), today = bizDay(now), step = nextStep(from, today)
      setSign({ id: draw(now, today, step, from), step, gift: !!GIFT && gifted(from, step, today) })
    }
    record(e)
    setEntry(e)
    setFailed(false)
    go('show')
  }
  /** The demo's own: the fifth visit at once, with this order and four visits before it. */
  function fifth() {
    const day = 86_400_000, now = serverNow(), pid = lines[0].pid
    const past = ['iced-latte', 'raf', 'lem-raspberry', pid].map((id, i) => ({ pid: id, sign: SIGNS[i * 3].id }))
    const before: Visit = { id: uuid(), day: bizDay(now - day), at: now - day, sign: past[3].sign, step: SERIES - 1, no: 0, here: who.here ?? true, cups: [{ pid, size: 0, mods: [], qty: 1 }], past }
    const e = snapshot({ id: uuid(), name: who.name, here: before.here, note: who.note, lines, no: nextKioskNo(bizDay(now)) })
    setFrom(before)
    setSign({ id: GOLD.id, step: SERIES, gift: !!GIFT })
    record(e)
    setEntry(e)
    go('show')
  }
  function baristaAccepts() {
    if (phase !== 'show' || !entry || !sign) return
    const r = acceptOrder({ id: entry.id, lines, name: who.name, here: entry.here, note: who.note, no: entry.no }, deps)
    setFailed(!r.ok)
    if (!r.ok) return
    const now = serverNow()
    remember({
      id: entry.id, day: bizDay(now), at: now, sign: sign.id, step: sign.step, no: entry.no ?? 0, here: entry.here,
      past: trail(from, sign.step, { pid: lines[0].pid, sign: sign.id }),
      cups: lines.map(({ pid, size, mods, qty }) => ({ pid, size, mods, qty })),
    }, now, from)
    go('done')
  }

  // ---- last time's order ----
  /** Last time's cups at today's prices, without what cannot be ordered today. */
  const again = (v: Visit) => v.cups.reduce<CartLine[]>((c, k) => {
    const next = addLine(c, k.pid, k.size, k.mods.filter((m) => modById[m]), k.qty)
    return productById[k.pid] && next.every((l) => !lineOff(l)) ? next : c
  }, [])
  function orderAgain(v: Visit) {
    const l = again(v)
    if (!l.length) return
    setFrom(v)
    setWho((w) => ({ ...w, here: v.here }))
    setCart(l)
    show(productById[l[0].pid])
    setCat(PRODUCTS[0].cat)
    go('order')
  }

  const shut = closedLines(status)
  const modal = idle !== null || ask
  const back = DEPTH[phase] < DEPTH[was]
  const scene = phase === 'splash' || phase === 'menu' || phase === 'drink'
  const strips = !!onTomorrow && compare()
  return (
    <LookCtx value={look}>
    {strips && (
      <div ref={strip} className="nx-looks" role="group" aria-label="Вариант киоска, только в превью">
        {LOOKS.map((l) => <button key={l.id} type="button" aria-pressed={l.id === look.id} onClick={() => { keepLook(l.id); setLook(l) }}>{l.name}</button>)}
      </div>
    )}
    <div ref={root} className={`kiosk nx look-${look.id} ${strips ? 'demo' : ''} is-${phase} was-${was}`} style={vars(four)}
      onPointerDown={(e) => liq.current?.ripple(e.clientX, e.clientY)}>
      <Motifs />
      <canvas key={look.id} ref={cv} className="nx-liquid" aria-hidden="true" />
      <div className="nx-scene" inert={modal || !scene || undefined} onPointerDown={pullDown} onPointerMove={pullMove} onPointerUp={pullUp} onPointerCancel={pullUp}>
        <Stage p={p} dir={dir} size={at} lang={lang} splash={phase === 'splash'} cupRef={cup} near={phase === 'drink' && !editing ? beside : null} onSwipe={swipe} onTap={() => { if (phase === 'splash') enter(lang) }} />
        {look.id === 'steklo' && <Film on={film && !resting} onEnd={next} />}
        <div ref={opts} className="nx-opts" inert={phase !== 'drink' || undefined}>
          <Options p={p} lang={lang} size={at} mods={picked} price={price} left={left} edit={editing !== null} onSize={setSize} onMods={onMods} onAdd={addDrink} />
        </div>
        <header className="nx-head">
          {phase === 'drink' ? <Back label={editing ? t('cancel') : t('menu')} onClick={leaveDrink} /> : <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} />}
          {(phase === 'menu' || phase === 'drink') && (
            <>
              {phase === 'menu' && !lines.length && <button type="button" className="nx-chip" onClick={() => go('recall')}>{x('wasHere')}</button>}
              <div className="nx-langs">{LANGS.map(([c, s]) => <button key={c} type="button" lang={c} aria-pressed={c === lang} onClick={() => setLang(c)}>{s}</button>)}</div>
            </>
          )}
        </header>

        {phase === 'splash' && (
          <div className="nx-intro">
            {closed ? (
              <button type="button" className="nx-shut" onClick={sync}>{LANGS.map(([c]) => <span key={c} lang={c}>{shut[c]}</span>)}</button>
            ) : (
              <button type="button" className="nx-cta" onClick={() => enter('ru')}><span>{TX.order.ru}</span></button>
            )}
          </div>
        )}

        <div className="nx-sheet" inert={phase !== 'menu' || undefined}>
          <Shelf lang={lang} cat={cat} counts={counts} priceSig={priceSig} menu={status} onPick={onPick} onQuick={onQuick} onCat={setCat} onDown={onDown} />
          <button type="button" className={`nx-tray ${lines.length ? 'full' : ''}`} disabled={!lines.length} onClick={() => go('order')}>
            {lines.length ? (
              <>
                <span className="nx-cups" aria-hidden="true">
                  {lines.slice(-5).map((l) => <span key={`${l.key}:${l.qty}`} className="nx-dot" style={dye(look.id, productById[l.pid])}><Behind cat={productById[l.pid].cat} /><Cut p={productById[l.pid]} small />{l.qty > 1 && <em>{l.qty}</em>}</span>)}
                </span>
                <span className="nx-go">{t('yourOrder')}<b key={sums.total}>{tenge(sums.total)}</b></span>
              </>
            ) : x('empty')}
          </button>
        </div>
      </div>

      <div className="nx-steps" inert={modal || undefined}>
        {phase === 'recall' && (
          <Recall lang={lang} onClose={() => go('menu')} priceOf={(v) => cartSums(again(v)).total} onAgain={orderAgain} />
        )}
        {phase === 'order' && lines.length > 0 && (
          <Order lang={lang} lines={lines} total={sums.total} saving={sums.saving} anyOff={sums.anyOff} who={who} back={back} onBack={() => go('menu')} onPlace={place}
            onWho={(w) => setWho((o) => ({ ...o, ...w }))}
            onStep={(k, d) => setCart(stepLine(lines, k, d))} onEdit={edit} onAdd={(q) => setCart((c) => addLine(c, q.id, 0, []))} />
        )}
        {(phase === 'show' || phase === 'done') && entry && sign && (
          <Shot key={entry.id} lang={lang} entry={entry} sign={signById(sign.id)} step={sign.step} trail={trail(from, sign.step, { pid: lines[0]?.pid ?? p.id, sign: sign.id })} gift={sign.gift} accepted={phase === 'done'} failed={failed}
            onAccept={baristaAccepts} onEdit={() => { leaveTicket('changed'); go('order') }} onNew={() => setAsk(true)} onClose={() => reset('new_order')}
            onTomorrow={onTomorrow && (() => { onTomorrow(); reset('new_order') })} onFifth={onTomorrow && fifth} />
        )}
      </div>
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
            <p>{fill(t('idleText'), { s: Math.max(0, idle) })}</p>
            <button type="button" autoFocus className="nx-btn" onClick={() => { touched.current = Date.now(); setIdle(null) }}>{t('keep')}</button>
            <button type="button" className="nx-btn ghost" onClick={() => reset('new_order')}>{t('restart')}</button>
          </div>
        </div>
      )}
      <div ref={fly} className="nx-fly" aria-hidden="true" />
    </div>
    </LookCtx>
  )
}

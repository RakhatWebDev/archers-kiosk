// «Чашка дня»: the new kiosk concept, previewed at #/dev-kiosk of a demo build (src/dev/DevKiosk.tsx). The working
// kiosk is Kiosk.tsx; App.tsx never mounts this one. Prices, the cart, the stop-list, the hours and the outbox are the
// working kiosk's own modules: only the guest's way through them is new.
import './next.css'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  PRODUCTS, UI, GROUPS, MODS, modById, productById, addLine, cartSums, fill, pctSignature, pruneCart, room, serverNow, stepLine, tenge, toggleMod, unitPrice,
  lineOff, type CartLine, type CatId, type Lang, type Product,
} from '../data'
import { bizDay } from '../discount'
import { closedLines, closedNow } from '../closed'
import { acceptOrder, notAccepted, type AcceptDeps, type ExitWhy } from '../orderFlow'
import { list, mark, nextKioskNo, record, settle, snapshot, type Entry } from '../orders'
import { uuid } from '../outbox'
import { accept, getStatus, logEvent, reportError, start, subscribe, sync } from '../sync'
import { reduced } from '../fx/loop'
import { calledBy } from './called'
import { Cut, SignArt } from './Cut'
import { Done } from './Done'
import { liquid, type Liquid } from './liquid'
import { Order } from './Order'
import { colorOf, inkOn, parade } from './palette'
import { Recall } from './Recall'
import { Shelf } from './Shelf'
import { draw, nextTrail, remember, signById, type Visit } from './signs'
import { Stage } from './Stage'
import { TX } from './texts'

const PARADE_MS = 4600 // a drink's turn on the splash
const IDLE_MS = 60_000
const IDLE_COUNT = 15
const DONE_MS = 120_000 // the ticket without the barista's hold
const BYE_MS = 9000 // after it, back to the splash
const TICK_MS = 15_000 // discounts and opening hours are looked at this often
const LANGS: [Lang, string, string][] = [['kk', 'Қазақша', 'Қаз'], ['ru', 'Русский', 'Рус'], ['en', 'English', 'Eng']]

const deps: AcceptDeps = { queue: accept, mark: (id) => mark(id, 'accepted'), report: (reason, e) => reportError(e, 'accept', { reason }) }
const fizzy = (p: Product) => p.cat === 'lemonade' || p.cat === 'cold'

export default function Next({ onTomorrow }: { onTomorrow?: () => void }) {
  const status = useSyncExternalStore(subscribe, getStatus)
  const [phase, setPhase] = useState<'splash' | 'menu' | 'done'>('splash')
  const [lang, setLang] = useState<Lang>('ru')
  const [pid, setPid] = useState(() => parade(PRODUCTS)[0]?.id ?? PRODUCTS[0].id)
  const [dir, setDir] = useState(1)
  const [cat, setCat] = useState<CatId>('coffee')
  const [size, setSize] = useState(0)
  const [mods, setMods] = useState<string[]>([])
  const [cart, setCart] = useState<CartLine[]>([])
  const [high, setHigh] = useState(false)
  const [panel, setPanel] = useState<'mods' | 'order' | 'recall' | null>(null)
  const [from, setFrom] = useState<{ v: Visit; hit: boolean } | null>(null)
  const [done, setDone] = useState<{ visit: Visit; entry: Entry; here: boolean; lines: CartLine[]; accepted: boolean; failed: boolean } | null>(null)
  const [idle, setIdle] = useState<number | null>(null)
  const [priceSig, setPriceSig] = useState(pctSignature)
  const [, tick] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const cup = useRef<HTMLDivElement>(null)
  const fly = useRef<HTMLDivElement>(null)
  const liq = useRef<Liquid | null>(null)
  const touched = useRef(0)
  const resets = useRef(0)
  const t = (k: keyof typeof UI) => UI[k][lang]
  const x = (k: keyof typeof TX) => TX[k][lang]

  const closed = closedNow(status)
  // a menu re-read may drop the drink on stage: the first one takes its place
  const p = PRODUCTS.find((q) => q.id === pid) ?? PRODUCTS[0]
  const lines = pruneCart(cart)
  if (lines !== cart) setCart(lines)
  const sums = cartSums(lines)
  const at = Math.min(size, p.sizes.length - 1)
  const picked = mods.filter((m) => modById[m] && !modById[m].off && p.mods?.includes(modById[m].group))
  const price = unitPrice({ pid: p.id, size: at, mods: picked })
  const left = p.off ? 0 : room(lines, p.id, at, picked)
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
  const color = colorOf(p), fizz = fizzy(p)
  useEffect(() => {
    liq.current = liquid(cv.current!, color, reduced())
    return () => { liq.current?.dispose(); liq.current = null }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- built once; the next effect pours every later colour
  }, [])
  const pourX = useRef(0.5)
  useEffect(() => {
    liq.current?.pour(color, pourX.current, fizz)
    pourX.current = 0.5
  }, [color, fizz])
  const covered = phase === 'done'
  useEffect(() => liq.current?.run(!covered), [covered])

  // ---- the splash: the drinks take turns ----
  const resting = phase !== 'splash' || panel !== null
  useEffect(() => {
    if (resting) return
    const iv = setInterval(() => {
      setPid((cur) => {
        const all = parade(PRODUCTS)
        return all.length ? all[(all.findIndex((q) => q.id === cur) + 1) % all.length].id : cur
      })
      setDir(1)
    }, PARADE_MS)
    return () => clearInterval(iv)
  }, [resting])

  /** Leaves the finished order: not accepted by the barista, it is «не принят» in the staff's history. */
  function leaveDone(why: ExitWhy) {
    if (done && !done.accepted && mark(done.entry.id, 'missed')) {
      logEvent('not_accepted', done.entry.id, notAccepted(list().find((e) => e.id === done.entry.id), why, serverNow() - done.entry.at))
    }
  }
  function reset(why: ExitWhy = 'timeout') {
    leaveDone(why)
    resets.current++
    setPhase('splash')
    setLang('ru')
    setCart([])
    setSize(0)
    setMods([])
    setHigh(false)
    setPanel(null)
    setFrom(null)
    setDone(null)
    setIdle(null)
    fly.current?.replaceChildren()
    sync()
  }
  const resetNow = useRef(reset)
  useEffect(() => void (resetNow.current = reset))

  // ---- a guest who left ----
  const asleep = phase === 'splash' && panel === null
  const accepted = !!done?.accepted
  useEffect(() => {
    if (asleep || accepted) return
    touched.current = Date.now()
    const mark = () => (touched.current = Date.now())
    addEventListener('pointerdown', mark, true)
    addEventListener('keydown', mark, true)
    const iv = setInterval(() => setIdle((s) => (s === null ? (Date.now() - touched.current > (phase === 'done' ? DONE_MS : IDLE_MS) ? IDLE_COUNT : null) : s - 1)), 1000)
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

  // ---- the menu ----
  function enter(l: Lang) {
    if (closedNow(getStatus())) return sync()
    setLang(l)
    setCat(PRODUCTS[0].cat) // the shelf opens at its top
    setSize(0)
    setMods([])
    setPhase('menu')
  }
  const show = useCallback((q: Product, d = 1, px = 0.5) => {
    pourX.current = px
    setDir(d)
    setPid(q.id)
    setCat(q.cat)
    setSize(0)
    setMods([])
  }, [])
  const swipe = (d: 1 | -1) => {
    const on = PRODUCTS.filter((q) => !q.off)
    if (!on.length) return
    const q = on[(on.findIndex((y) => y.id === p.id) + d + on.length) % on.length]
    show(q, d, d > 0 ? 0.9 : 0.1)
    setPanel(null)
  }

  /** The picked cup flies into the tray. The order already has it: the flight only shows where it went. */
  const toss = useCallback((img: HTMLElement | null) => {
    const layer = fly.current, bar = root.current?.querySelector<HTMLElement>('.nx-tray')
    if (!layer || !bar || !img || reduced()) return
    const a = img.getBoundingClientRect(), b = bar.getBoundingClientRect(), o = layer.getBoundingClientRect()
    const wrap = document.createElement('div'), g = img.cloneNode(true) as HTMLElement
    g.style.cssText = `width:${a.width}px;height:${a.height}px`
    wrap.className = 'nx-flying'
    wrap.style.cssText = `left:${a.left - o.left}px;top:${a.top - o.top}px`
    wrap.append(g)
    layer.append(wrap)
    const dx = b.left + 60 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2)
    const T = 620
    wrap.animate({ transform: ['none', `translateX(${dx}px)`] }, { duration: T, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
    g.animate({ transform: ['none', `translateY(${Math.min(-60, dy * 0.12 - 60)}px) scale(.8) rotate(-8deg)`, `translateY(${dy}px) scale(${Math.min(0.5, 60 / a.height)}) rotate(6deg)`], easing: ['ease-out', 'ease-in', 'linear'] }, { duration: T, fill: 'forwards' })
      .finished.then(() => { wrap.remove(); bar.animate({ transform: ['none', 'scale(1.025,.94)', 'scale(.995,1.02)', 'none'] }, { duration: 320, easing: 'ease-out' }) }, () => wrap.remove())
  }, [])
  const cartNow = useRef(lines)
  useEffect(() => void (cartNow.current = lines))
  const put = useCallback((pidNow: string, s: number, m: string[], img: HTMLElement | null) => {
    if (room(cartNow.current, pidNow, s, m) <= 0) return
    setCart((c) => addLine(c, pidNow, s, m))
    toss(img)
  }, [toss, cartNow])
  const onPick = useCallback((q: Product) => { show(q, 1); setHigh(false); setPanel(null) }, [show])
  const onQuick = useCallback((q: Product, img: HTMLElement | null) => put(q.id, 0, [], img), [put])

  // ---- the order ----
  function place(here: boolean) {
    if (sums.anyOff || !lines.length) return
    const now = serverNow(), today = bizDay(now)
    const trail = nextTrail(from?.v ?? null, !!from?.hit, today)
    const got = draw(now, today, trail, from?.v ?? null)
    const id = uuid(), no = nextKioskNo(today)
    const entry = snapshot({ id, name: calledBy(got.sign, lang), here, note: '', lines, no })
    record(entry)
    setDone({
      entry, here, lines, accepted: false, failed: false,
      visit: { id, day: today, at: now, ...got, no, trail, cups: lines.map(({ pid, size, mods, qty }) => ({ pid, size, mods, qty })) },
    })
    setPanel(null)
    setPhase('done')
  }
  function baristaAccepts() {
    if (!done || done.accepted) return
    const r = acceptOrder({ id: done.entry.id, lines: done.lines, name: done.entry.name, here: done.here, note: '', no: done.visit.no }, deps)
    if (r.ok) remember(done.visit, serverNow(), from?.v)
    setDone({ ...done, accepted: r.ok, failed: !r.ok })
  }

  // ---- last time's order ----
  /** Last time's cups at today's prices, without what cannot be ordered today. */
  const again = (v: Visit) => v.cups.reduce<CartLine[]>((c, k) => {
    const next = addLine(c, k.pid, k.size, k.mods.filter((m) => modById[m]), k.qty)
    return productById[k.pid] && next.every((l) => !lineOff(l)) ? next : c
  }, [])
  const fromSplash = (l: CartLine[]) => {
    if (l.length) { setCart(l); show(productById[l[0].pid]) }
    setCat(PRODUCTS[0].cat)
    setPhase('menu')
    setPanel(l.length ? 'order' : null)
  }

  const shut = closedLines(status)
  const groups = (p.mods ?? []).filter((g) => MODS.some((m) => m.group === g && !m.off))
  const behind = panel === 'order' || panel === 'recall' || idle !== null || phase === 'done'
  return (
    <div ref={root} className={`kiosk nx is-${phase} ${high ? 'is-high' : ''}`} style={{ '--c': color, '--on': inkOn(color) } as CSSProperties}
      onPointerDown={(e) => liq.current?.ripple(e.clientX, e.clientY)}>
      <canvas ref={cv} className="nx-liquid" aria-hidden="true" />
      <div className="nx-scene" inert={behind || undefined}>
        <Stage p={p} dir={dir} size={at} mods={picked} lang={lang} splash={phase === 'splash'} cupRef={cup} onSwipe={swipe}
          onTap={() => (phase === 'splash' ? enter(lang) : setHigh(false))}>
          {phase !== 'splash' && (
            <div className="nx-ctl">
              <p className="nx-desc" role="status"><b>{p.name[lang]}</b> {p.desc[lang]}</p>
              <div className="nx-row">
                {p.sizes.length > 1 ? (
                  <div className="nx-sizes" style={{ '--n': p.sizes.length, '--at': at } as CSSProperties}>
                    <i />
                    {p.sizes.map((s, i) => <button key={i} type="button" aria-pressed={i === at} onClick={() => setSize(i)}>{s.ml ?? i + 1}<small>{t('ml')}</small></button>)}
                  </div>
                ) : p.sizes[0].ml ? <span className="nx-one">{p.sizes[0].ml} {t('ml')}</span> : null}
                {groups.length > 0 && (
                  <button type="button" className={`nx-opt ${picked.length ? 'on' : ''}`} aria-expanded={panel === 'mods'} onClick={() => { setPanel(panel === 'mods' ? null : 'mods'); setHigh(false) }}>
                    {picked.length ? picked.map((m) => modById[m].name[lang]).join(' + ') : x(groups.includes('milk') ? 'milkSyrup' : 'options')}
                  </button>
                )}
                <button type="button" className="nx-btn nx-add" disabled={left <= 0} onClick={() => put(p.id, at, picked, cup.current?.querySelector<HTMLElement>('.nx-cup:not(.out) .nx-cut') ?? null)}>
                  {left <= 0 ? t(p.off ? 'soldOut' : 'noMore') : <><span>{x('add')}</span><b key={price}>{tenge(price)}</b></>}
                </button>
              </div>
            </div>
          )}
        </Stage>

        <header className="nx-head">
          <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} />
          {phase === 'menu' && (
            <>
              <button type="button" className="nx-chip" onClick={() => reset()}>{t('restart')}</button>
              <div className="nx-langs">{LANGS.map(([c, , s]) => <button key={c} type="button" lang={c} aria-pressed={c === lang} onClick={() => setLang(c)}>{s}</button>)}</div>
            </>
          )}
        </header>

        {phase === 'splash' && (
          <div className="nx-intro">
            {closed ? (
              <button type="button" className="nx-shut" onClick={sync}>{LANGS.map(([c]) => <span key={c} lang={c}>{shut[c]}</span>)}</button>
            ) : (
              <>
                <button type="button" className="nx-cta" onClick={() => enter('ru')}><span>{TX.touch.ru}</span></button>
                <div className="nx-start">{LANGS.map(([c, name]) => <button key={c} type="button" lang={c} onClick={() => enter(c)}>{name}</button>)}</div>
                <button type="button" className="nx-was" onClick={() => setPanel('recall')}>
                  <span className="nx-trio" aria-hidden="true">{['fox', 'owl', 'bear'].map((s) => <span key={s} className="nx-mini"><SignArt sign={signById(s)} /></span>)}</span>
                  {TX.wasHere.ru}
                </button>
              </>
            )}
          </div>
        )}

        <div className="nx-sheet" inert={phase !== 'menu' || undefined}>
          {panel === 'mods' ? (
            <div className="nx-mods">
              <button type="button" className="nx-chip" onClick={() => setPanel(null)}>{x('ready')}</button>
              {groups.map((g) => (
                <div key={g}>
                  <h2>{GROUPS[g].name[lang]}{GROUPS[g].max > 1 && <small>{GROUPS[g].max === 2 ? t('upToTwo') : fill(t('upToN'), { n: GROUPS[g].max })}</small>}</h2>
                  <div className="nx-chips">
                    {g === 'milk' && <button type="button" aria-pressed={!picked.some((m) => modById[m].group === 'milk')} onClick={() => setMods(picked.filter((m) => modById[m].group !== 'milk'))}>{t('regular')}</button>}
                    {MODS.filter((m) => m.group === g).map((m) => (
                      <button key={m.id} type="button" aria-pressed={picked.includes(m.id)} disabled={m.off} onClick={() => setMods(toggleMod(picked, m.id))}>
                        {m.name[lang]}<small>{m.off ? t('notToday') : `+${tenge(m.price)}`}</small>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Shelf lang={lang} pid={p.id} cat={cat} high={high} counts={counts} priceSig={priceSig} menu={status}
              onPick={onPick} onQuick={onQuick} onCat={setCat} onHigh={setHigh} />
          )}
        </div>

        {phase === 'menu' && (
          <button type="button" className={`nx-tray ${lines.length ? 'full' : ''}`} disabled={!lines.length} onClick={() => setPanel('order')}>
            {lines.length ? (
              <>
                <span className="nx-cups" aria-hidden="true">
                  {lines.slice(-4).map((l) => <span key={`${l.key}:${l.qty}`} className="nx-dot" style={{ background: colorOf(productById[l.pid]) }}><Cut p={productById[l.pid]} small />{l.qty > 1 && <em>{l.qty}</em>}</span>)}
                </span>
                <span className="nx-go">{x('order')}<b key={sums.total}>{tenge(sums.total)}</b></span>
              </>
            ) : <span className="nx-hint">{x('empty')}</span>}
          </button>
        )}
      </div>

      {panel === 'order' && lines.length > 0 && (
        <Order lang={lang} lines={lines} total={sums.total} saving={sums.saving} anyOff={sums.anyOff} onPlace={place} onClose={() => setPanel(null)}
          onStep={(k, d) => { const next = stepLine(lines, k, d); setCart(next); if (!next.length) setPanel(null) }} onAdd={(q) => setCart((c) => addLine(c, q.id, 0, []))} />
      )}
      {panel === 'recall' && (
        <Recall lang={lang} onClose={() => setPanel(null)} priceOf={(v) => cartSums(again(v)).total} onAnswer={(v, hit) => setFrom({ v, hit })}
          onAgain={(v) => fromSplash(again(v))} onOther={() => fromSplash([])} />
      )}
      {phase === 'done' && done && (
        <Done lang={lang} visit={done.visit} entry={done.entry} accepted={done.accepted} failed={done.failed} onAccept={baristaAccepts}
          onNew={() => reset('new_order')} onTomorrow={onTomorrow && (() => { onTomorrow(); reset('new_order') })} />
      )}
      {idle !== null && (
        <div className="nx-veil mid">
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
  )
}

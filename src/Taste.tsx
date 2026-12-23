// «Мишень вкуса»: every drink the guest can order now is a round photo on the logo's target, placed by its taste
// (taste.ts: hot above, iced below, strong coffee left, sweet and fruity right). The finger drags the sight: the photos
// under it swell like under a loupe and the card below shows the nearest drink; on the release the sight settles on it
// and an arrow lands. «Выбрать» opens the drink as its menu card would (onPick = the kiosk's tap).
// React renders everything; per frame only transforms, z-index and opacity are written, straight to the elements.
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { UI, isQuick, serverNow, sizePrice, tenge, type Lang, type Product } from './data'
import { photoFiles } from './photos'
import { discR, lens, nearest, spread, tasteOf, type Pt } from './taste'
import { Back, Photo, PriceRows } from './parts'
import { enterMenu } from './fx/tabs'
import { SPRING, clamp, ease, play, reduced, runSpring, type SpringRun } from './fx/motion'

const INNER = 0.85 // the disc inside the wine band, as a share of the target
const ANGLE = 38 // the arrow comes from the left: from below at the upper half, from above at the lower one, so it stays on the target
const ARROW = <svg viewBox="0 0 250 28"><path className="aim-vane" d="M17 14 L3 5.5 L27 5.5 L54 14 L27 22.5 L3 22.5 Z" /><path className="aim-edge" d="M14 14 H232" /><path className="aim-shaft" d="M14 14 H232" /><path className="aim-head" d="M250 14 L223 6 L229.5 14 L223 22 Z" /></svg>

type Props = {
  lang: Lang
  from: { x: number; y: number } // the tap that opened it, client px
  products: readonly Product[]
  inert?: boolean
  onPick: (p: Product, photo: HTMLElement | null) => void
  onClose: () => void
}

export function Taste({ lang, from, products, inert, onPick, onClose }: Props) {
  const drinks = products.filter((p) => !p.off)
  const ids = drinks.map((p) => p.id).join()
  const r = discR(drinks.length)
  // the places change only with the drinks on the target (a stop-list, a menu edit)
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- ids stands for drinks
  const pts = useMemo(() => spread(drinks.map(tasteOf), r), [ids])
  const [pid, setPid] = useState(() => (drinks.find((p) => p.badge === 'hit') ?? drinks[0])?.id)
  const [aiming, setAiming] = useState(false)
  // the drink ran out while it was aimed at: the first one
  const sel = Math.max(0, drinks.findIndex((p) => p.id === pid))
  const p = drinks[sel]

  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const discs = useRef<(HTMLButtonElement | null)[]>([])
  const sight = useRef<HTMLDivElement>(null)
  const tag = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLDivElement>(null)
  const photo = useRef<HTMLDivElement>(null)
  // what the frames read: the sight, how far the photos have flown out of the centre, the field's radius in px
  const s = useRef({ aim: { x: 0, y: 0 } as Pt, k: 0, px: 0, raf: 0, pointer: null as number | null, glide: null as SpringRun | null, timer: 0 })

  function paint() {
    const { aim, k, px } = s.current
    pts.forEach((h, i) => {
      const el = discs.current[i]
      if (!el) return
      const dx = h.x - aim.x, dy = h.y - aim.y
      const d = Math.hypot(dx, dy)
      const L = lens(d)
      const out = d > 1e-4 ? (L.push * k) / d : 0
      const z = 1 + (L.scale - 1) * k
      el.style.transform = `translate(${(h.x * k + dx * out) * px}px, ${(h.y * k + dy * out) * px}px) scale(${(z / 2) * (0.4 + 0.6 * k)})` // laid out at twice the size: sharp under the loupe
      el.style.zIndex = String(Math.round(z * 50))
    })
    const x = aim.x * px, y = aim.y * px
    if (sight.current) sight.current.style.transform = `translate(${x}px, ${y}px)`
    if (tag.current) {
      const half = px / INNER - tag.current.offsetWidth / 2
      tag.current.style.transform = `translate(${clamp(x, -half, half)}px, ${y - r * px * 2 - 46}px)`
    }
  }
  const frame = () => {
    if (!s.current.raf) s.current.raf = requestAnimationFrame(() => { s.current.raf = 0; paint() })
  }

  const hideArrow = () => {
    clearTimeout(s.current.timer)
    const a = arrow.current
    if (!a) return
    for (const x of a.getAnimations({ subtree: true })) x.cancel()
    a.style.opacity = '0'
  }
  /** The arrow flies in, sticks into the photo's lower edge and shivers; the sight answers the hit. */
  function shoot(i: number) {
    const a = arrow.current, h = pts[i]
    if (!a || !h) return
    const { px } = s.current
    const deg = h.y > 0 ? ANGLE : -ANGLE, rad = (deg * Math.PI) / 180, off = r * px * 1.35 // short of the centre, so the drink stays in sight
    const at = `translate(${h.x * px - Math.cos(rad) * off}px, ${h.y * px - Math.sin(rad) * off}px) rotate(${deg}deg)`
    a.style.transform = at
    a.style.opacity = '1'
    if (reduced()) return void play(a, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 })
    a.animate([{ transform: `${at} translateX(${-px * 1.3}px)`, opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: at, opacity: 1 }], { duration: 230, easing: 'cubic-bezier(.3,.4,.6,1)' })
    a.firstElementChild?.animate({ transform: [0, 3.6, -2.8, 1.8, -1, 0.4, 0].map((d) => `rotate(${d}deg)`) }, { duration: 520, delay: 215, easing: 'ease-out' })
    sight.current?.firstElementChild?.animate({ transform: ['scale(1)', 'scale(1.14)', 'scale(1)'] }, { duration: 380, delay: 210, easing: ease.out })
  }
  /** The sight settles on drink i, then the arrow. */
  function settleOn(i: number) {
    const st = s.current, to = pts[i], a = { ...st.aim }
    if (!to) return
    setPid(drinks[i].id)
    st.glide?.stop()
    st.glide = runSpring({ from: 0, to: 1, spring: SPRING.touch, onUpdate: (v) => { st.aim = { x: a.x + (to.x - a.x) * v, y: a.y + (to.y - a.y) * v }; paint() } })
    clearTimeout(st.timer)
    st.timer = window.setTimeout(() => shoot(i), reduced() ? 0 : 90)
  }

  // the field's size: at mount and on a resize
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    const st = s.current
    const put = () => { st.px = (el.clientWidth / 2) * INNER; hideArrow(); paint() }
    st.aim = { ...(pts[sel] ?? { x: 0, y: 0 }) }
    put()
    const ro = new ResizeObserver(put)
    ro.observe(el)
    return () => ro.disconnect()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the places changed: laid out anew round the drink aimed at
  }, [pts])

  // the opening: a circle from the finger, the photos fly out of the bullseye, the first arrow
  useLayoutEffect(() => {
    const st = s.current
    if (root.current) void enterMenu(root.current, from.x, from.y, null)
    let run: SpringRun | null = null
    const start = setTimeout(() => {
      run = runSpring({ from: 0, to: 1, spring: { k: 90, c: 15 }, onUpdate: (v) => { st.k = v; paint() } })
      st.timer = window.setTimeout(() => st.pointer === null && shoot(sel), reduced() ? 0 : 620)
    }, reduced() ? 0 : 160)
    return () => {
      clearTimeout(start)
      run?.stop()
      st.glide?.stop()
      clearTimeout(st.timer)
      cancelAnimationFrame(st.raf)
      st.raf = 0
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, [])

  function point(e: PE<HTMLElement>) {
    const b = e.currentTarget.getBoundingClientRect(), st = s.current
    const x = (e.clientX - b.left - b.width / 2) / st.px, y = (e.clientY - b.top - b.height / 2) / st.px
    const n = Math.max(1, Math.hypot(x, y))
    st.aim = { x: x / n, y: y / n }
    const i = nearest(pts, st.aim, 1)[0]
    if (drinks[i]) setPid(drinks[i].id)
    frame()
  }
  const up = (e: PE<HTMLElement>) => {
    if (e.pointerId !== s.current.pointer) return
    s.current.pointer = null
    setAiming(false)
    settleOn(nearest(pts, s.current.aim, 1)[0])
  }

  function close() {
    const el = root.current
    if (!el || el.classList.contains('leaving')) return
    el.classList.add('leaving')
    hideArrow()
    const b = el.getBoundingClientRect(), at = `${from.x - b.left}px ${from.y - b.top}px`
    const big = Math.hypot(b.width, b.height)
    const a = reduced()
      ? play(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
      : play(el, [{ clipPath: `circle(${big}px at ${at})` }, { clipPath: `circle(0px at ${at})` }], { duration: 420, easing: ease.inOut, fill: 'forwards' })
    a.finished.then(onClose, onClose)
  }

  const now = serverNow()
  return (
    <div ref={root} className="taste" inert={inert}>
      <header className="taste-head">
        <Back label={UI.menu[lang]} onClick={close} autoFocus />
        <div className="taste-title">
          <h2 className="t-title">{UI.tasteTitle[lang]}</h2>
          <p>{UI.tasteHint[lang]}</p>
        </div>
      </header>
      <div className="taste-mid">
        <div
          ref={field}
          className="taste-field"
          onPointerDown={(e) => {
            if (e.button > 0 || s.current.pointer !== null) return
            e.currentTarget.setPointerCapture(e.pointerId)
            s.current.pointer = e.pointerId
            s.current.glide?.stop()
            hideArrow()
            setAiming(true)
            point(e)
          }}
          onPointerMove={(e) => e.pointerId === s.current.pointer && point(e)}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
        >
          <Ground lang={lang} />
          {drinks.map((d, i) => (
            <button
              key={d.id}
              ref={(el) => void (discs.current[i] = el)}
              className="taste-disc"
              style={{ '--d': `${2 * r * INNER * 100}%` } as CSSProperties}
              // a finger aims through the field; this is for a keyboard and VoiceOver
              onClick={(e) => { if (e.detail === 0) { hideArrow(); settleOn(i) } }}
              aria-pressed={i === sel}
              aria-label={`${d.name[lang]}, ${tenge(sizePrice(d, 0, now))}`}
            >
              <Photo p={d} className="h-full w-full" />
            </button>
          ))}
          <div ref={sight} className="taste-sight" style={{ '--d': `${r * INNER * 100}%` } as CSSProperties} aria-hidden="true">
            <svg viewBox="-50 -50 100 100"><circle r="47" /><path d="M0-50V-41M0 50V41M-50 0H-41M50 0H41" /></svg>
          </div>
          <div ref={arrow} className="taste-arrow" aria-hidden="true">{ARROW}</div>
          {p && <div ref={tag} className={`taste-tag ${aiming ? 'is-on' : ''}`} aria-hidden="true">{p.name[lang]}</div>}
        </div>
      </div>
      {p && (
        <section className="taste-card" aria-label={p.name[lang]}>
          <div className="taste-shot">
            <div ref={photo} key={p.id} className="absolute inset-0 overflow-hidden rounded-(--r-lg)"><Photo p={p} className="h-full w-full" /></div>
          </div>
          <div className="taste-info">
            <h3 className="t-section" aria-live="polite">{p.name[lang]}</h3>
            <p className="taste-desc">{p.desc[lang]}</p>
            <div className="taste-buy">
              <span className="taste-price"><PriceRows p={p} i={0} lang={lang} at={now} /></span>
              <button
                className="btn-primary"
                onPointerDown={() => { if (!isQuick(p)) new Image().src = photoFiles(p, true)[0] }} // decoded while the finger is down
                onClick={() => onPick(p, photo.current)}
              >
                {(isQuick(p) ? UI.add : UI.pick)[lang]}
              </button>
            </div>
          </div>
          {drinks.length > 2 && (
            <div className="taste-near">
              <p>{UI.tasteNear[lang]}</p>
              {nearest(pts, pts[sel], 3).slice(1).map((i) => drinks[i] && (
                <button key={drinks[i].id} onClick={() => { hideArrow(); settleOn(i) }}>
                  <span><Photo p={drinks[i]} className="h-full w-full" /></span>
                  {drinks[i].name[lang]}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

/** The target itself: the wine band with the four tastes on it, the paper disc that warms up and cools down, its rings. */
function Ground({ lang }: { lang: Lang }) {
  const id = useId()
  const arc = (x0: number, y0: number, x1: number, y1: number, sweep: 0 | 1, rr: number) => `M${x0 * rr} ${y0 * rr}A${rr} ${rr} 0 0 ${sweep} ${x1 * rr} ${y1 * rr}`
  const q = Math.SQRT1_2
  // baselines: the letters stand in the middle of the band; the bottom one runs the other way, so it is not upside down
  const paths = [
    [UI.tasteHot, arc(-q, -q, q, -q, 1, 450)], [UI.tasteSweet, arc(q, -q, q, q, 1, 450)],
    [UI.tasteIced, arc(-q, q, q, q, 0, 474)], [UI.tasteStrong, arc(-q, q, -q, -q, 1, 450)],
  ] as const
  return (
    <svg className="taste-ground" viewBox="-500 -500 1000 1000" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F3D9B4" /><stop offset=".5" stopColor="#FBF6EC" /><stop offset="1" stopColor="#CFE0E2" /></linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#5B3524" stopOpacity=".34" /><stop offset=".5" stopColor="#5B3524" stopOpacity="0" /><stop offset=".55" stopColor="#D8516B" stopOpacity="0" /><stop offset="1" stopColor="#D8516B" stopOpacity=".2" /></linearGradient>
        {paths.map(([, d], i) => <path key={i} id={`${id}${i}`} d={d} />)}
      </defs>
      <circle r="500" fill="#650103" />
      <circle r={INNER * 500 + 9} fill="none" stroke="#A88452" strokeWidth="2" />
      <circle r={INNER * 500} fill={`url(#${id}g)`} />
      <circle r={INNER * 500} fill={`url(#${id}s)`} />
      {[0.75, 0.5, 0.25].map((k) => <circle key={k} r={k * INNER * 500} fill="none" stroke="#650103" strokeOpacity=".2" strokeWidth="2" />)}
      <circle r="10" fill="#650103" />
      {paths.map(([text], i) => (
        <text key={i} className="taste-pole"><textPath href={`#${id}${i}`} startOffset="50%" textAnchor="middle">{text[lang]}</textPath></text>
      ))}
    </svg>
  )
}

/** The way in: a wine card with a small target, first in the ribbon and in the empty end of a category's grid. */
export function TasteFace({ lang }: { lang: Lang }) {
  return (
    <span className="taste-face">
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <circle r="46" fill="#FBF6EC" /><circle r="35" fill="#650103" /><circle r="24" fill="#FBF6EC" /><circle r="12" fill="#650103" />
        <g transform="rotate(-38) translate(-62 0) scale(.25)"><g transform="translate(0 -14)">{ARROW.props.children}</g></g>
      </svg>
      <span className="taste-face-t">
        <span>{UI.tasteAsk[lang]}</span>
        <b>{UI.tasteTitle[lang]}</b>
      </span>
    </span>
  )
}

// The end of an order, all on one screen: the guest's drinks, the ticket for the barista, and after the barista's hold
// «Заказ принят», where the rider of the rock drawings hits the mark. The order goes to the outbox on that hold only; a
// guest who taps the button reads whose it is. What was ordered stays on the screen after the hold too: the barista may
// not have read it yet.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { UI, fill, tenge, type Lang, type Product } from '../data'
import type { Entry } from '../orders'
import { reduced } from '../fx/loop'
import { Sparks } from './Behind'
import { useLook } from './looks'
import { Cut } from './Cut'
import { Hold } from './Hold'
import { Chest, Hangings } from './Nauryz'
import { Branches, Gift } from './NewYear'
import { Back } from './Page'
import { Rider } from './Rider'
import { useTheme } from './season'
import type { ThemeId } from '../themes'
import { Snowfall, type Snow } from './Snowfall'
import { standOf } from './stand'
import { HAPPY, TX } from './texts'

const AIM_MS = 1350 // the rider comes in and draws
const FLIGHT_MS = 240
const TOLD_MS = 4000 // «Эту кнопку нажимает бариста» stands in the heading this long
const MOST = 4 // drinks in the picture; the ticket names them all
const mid = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }

/** The drinks of the order side by side, as they stand in the menu: their sizes to each other, and one line under them all.
 *  In a theme they are in a gift, or in a chest, with this name on it until the barista takes the order (newyear.css). */
function Served({ drinks, theme, name }: { drinks: readonly Product[]; theme: ThemeId | null; name: string }) {
  const all = [...new Map(drinks.map((p) => [p.id, p])).values()].slice(0, MOST).map((p) => ({ p, ...standOf(p) }))
  return (
    <div className="nx-served" style={{ '--sum': all.reduce((n, x) => n + x.wide, 0).toFixed(3) } as CSSProperties} aria-hidden="true">
      {all.map(({ p, tall, wide, sink, foot, tilt, x }, i) => (
        <span key={p.id} style={{ '--tall': tall, '--w': wide.toFixed(3), '--sink': sink.toFixed(3), '--foot': foot.toFixed(3), '--tilt': tilt.toFixed(3), '--x': x.toFixed(3), '--i': i } as CSSProperties}><Cut p={p} atOnce /></span>
      ))}
      {theme === 'newyear' ? <Gift name={name} /> : theme === 'nauryz' ? <Chest name={name} /> : null}
    </div>
  )
}

/** What was ordered. A list longer than its place says how much of it is below: the barista must not take what they see for the whole order. */
function Lines({ lines }: { lines: Entry['lines'] }) {
  const box = useRef<HTMLUListElement>(null)
  const [below, setBelow] = useState(0)
  const look = () => {
    const el = box.current!, end = el.getBoundingClientRect().bottom - 2
    setBelow([...el.children].filter((li) => li.getBoundingClientRect().bottom > end).length)
  }
  useLayoutEffect(() => {
    const ro = new ResizeObserver(look)
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="nx-list">
      <ul ref={box} onScroll={look}>
        {lines.map((l, i) => <li key={i}><b>{l.qty} ×</b> {l.name}{l.ml ? ` ${l.ml} мл` : ''}{l.mods.length > 0 && <small>{l.mods.join(', ')}</small>}{l.disc && <small className="nx-cut-price">{l.disc}</small>}</li>)}
      </ul>
      {below > 0 && <button type="button" onClick={() => box.current!.scrollBy({ top: box.current!.clientHeight * 0.8, behavior: 'smooth' })}>Ещё {below} ↓</button>}
    </div>
  )
}

/** unsent: orders taken before this one that the server has not got yet. The barista is the one to hear of it. */
export function Shot({ lang, entry, drinks, accepted, failed, unsent, onAccept, onEdit, onNew, onClose }: {
  lang: Lang; entry: Entry; drinks: readonly Product[]; accepted: boolean; failed: boolean; unsent: number
  onAccept: () => void; onEdit: () => void; onNew: () => void; onClose: () => void
}) {
  const look = useLook().id, theme = useTheme(), newYear = theme === 'newyear'
  const snow = useRef<Snow | null>(null)
  const root = useRef<HTMLElement>(null)
  const mark = useRef<SVGSVGElement>(null)
  const arrow = useRef<HTMLElement>(null)
  const [served] = useState(drinks) // as they were ordered, whatever the menu does meanwhile
  const [act, setAct] = useState<'aim' | 'loosed' | 'hit'>('aim')
  useEffect(() => {
    if (!accepted) return
    const still = reduced()
    let off = false
    const hit = () => { if (!off) setAct('hit') }
    const tm = setTimeout(() => {
      if (still) return hit()
      const a = mid(root.current!.querySelector('.nx-nock')!), b = mid(mark.current!), box = root.current!.getBoundingClientRect(), down = root.current!.scrollTop
      const turn = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
      const at = (p: { x: number; y: number }, k: number) => `translate(${p.x - box.left}px,${p.y - box.top + down}px) rotate(${turn}deg) scale(${k})`
      setAct('loosed')
      arrow.current!.animate([{ transform: at(a, 1), opacity: 1 }, { transform: at(b, 0.7), opacity: 1 }], { duration: FLIGHT_MS, easing: 'ease-out' }).finished.then(hit, () => {})
    }, still ? 0 : AIM_MS)
    return () => { off = true; clearTimeout(tm) }
  }, [accepted])

  // the gift opens: snow flies out of it
  useEffect(() => {
    if (!accepted || !newYear) return
    const tm = setTimeout(() => {
      const a = mid(root.current!.querySelector('.nx-served')!), b = root.current!.getBoundingClientRect()
      snow.current?.puff(a.x - b.left, a.y - b.top, 60)
    }, 160)
    return () => clearTimeout(tm)
  }, [accepted, newYear])

  // a guest's tap on the barista's button
  const [told, setTold] = useState(0)
  useEffect(() => {
    if (!told) return
    const tm = setTimeout(() => setTold(0), TOLD_MS)
    return () => clearTimeout(tm)
  }, [told])

  return (
    <section ref={root} className={`nx-show at-${act} ${accepted ? 'ok' : ''}`}>
      {newYear && <><Snowfall on api={(s) => (snow.current = s)} /><Branches /><i className="ny-ground" aria-hidden="true" /></>}
      {theme === 'nauryz' && <Hangings />}
      <header>
        {accepted
          ? <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} />
          : <><Back label={UI.editOrder[lang]} onClick={onEdit} /><button type="button" className="nx-chip" onClick={onNew}>{UI.newOrder[lang]}</button></>}
      </header>
      <Served drinks={served} theme={theme} name={entry.name} />
      <div className="nx-main-side">
        <h1 key={accepted ? 'in' : told} className={told && !accepted ? 'told' : ''} role="status">
          {accepted ? (entry.name ? fill(UI.orderInName[lang], { n: entry.name }) : UI.orderIn[lang]) : (told ? UI.baristaOnly : UI.showBarista)[lang]}
        </h1>
        {accepted && theme && <p className="nx-wish" lang={lang}>{HAPPY[theme][lang]}</p>}
        <div className={`nx-ticket ${accepted ? 'nx-day' : ''}`} lang="ru">
          {accepted && look === 'stakan' && <><Sparks /><b className="nx-label" lang={lang} aria-hidden="true">{TX.thanks[lang]}</b></>}
          <div className="nx-thead">
            {accepted && <svg ref={mark} className="nx-mark" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="46" /><circle r="29" /><circle r="11" /><g><circle r="50" /><path d="M-19 1L-6 14L20 -13" /></g></svg>}
            <b className="nx-no">№ {entry.no}</b><span>{[entry.name, entry.here ? UI.here.ru : UI.togo.ru].filter(Boolean).join(', ')}</span>
          </div>
          <Lines lines={entry.lines} />
          {entry.note && <p className="nx-note">{entry.note}</p>}
          <p className="nx-pay"><span lang={lang}>{UI.payAtBar[lang]}</span><b>{entry.saving > 0 && <s>{tenge(entry.total + entry.saving)}</s>}{tenge(entry.total)}</b></p>
          {accepted ? <button type="button" className="nx-btn" lang={lang} onClick={onClose}>{TX.gotIt[lang]}</button> : <Hold onDone={onAccept} onTap={() => setTold((n) => n + 1)} />}
          {failed && !accepted && <p role="alert" lang={lang} className="nx-fail">{UI.saveFailed[lang]}</p>}
          {unsent > 0 && !accepted && <p className="nx-unsent">Не отправлено в отчёт: {unsent}</p>}
        </div>
      </div>
      {accepted && <><Rider /><i ref={arrow} className="nx-arrow" aria-hidden="true" /></>}
    </section>
  )
}

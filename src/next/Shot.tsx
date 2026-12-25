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
import { Back } from './Page'
import { Rider } from './Rider'
import { standOf } from './stand'
import CUTS from './cuts.json'
import { TX } from './texts'

const AIM_MS = 1350 // the rider comes in and draws
const FLIGHT_MS = 240
const TOLD_MS = 4000 // «Эту кнопку нажимает бариста» stands in the heading this long
const MOST = 4 // drinks in the picture; the ticket names them all
const cuts: Record<string, { w: number; h: number }> = CUTS
const mid = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }

/** The drinks of the order side by side, each in its own size, all on one line. */
function Served({ drinks }: { drinks: readonly Product[] }) {
  const all = [...new Map(drinks.map((p) => [p.id, p])).values()].slice(0, MOST).map((p) => {
    const s = standOf(p), c = p.photo ? undefined : cuts[p.id]
    return { p, ...s, wide: s.tall * (c ? c.w / c.h : 1) }
  })
  return (
    <div className="nx-served" style={{ '--sum': all.reduce((n, x) => n + x.wide, 0).toFixed(3), '--low': Math.max(...all.map((x) => x.sink)).toFixed(3) } as CSSProperties} aria-hidden="true">
      {all.map(({ p, tall, wide, sink, foot, tilt, x }, i) => (
        <span key={p.id} style={{ '--tall': tall, '--w': wide.toFixed(3), '--sink': sink.toFixed(3), '--foot': foot.toFixed(3), '--tilt': tilt.toFixed(3), '--x': x.toFixed(3), '--i': i } as CSSProperties}><Cut p={p} /></span>
      ))}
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
        {lines.map((l, i) => <li key={i}><b>{l.qty} ×</b> {l.name}{l.ml ? ` ${l.ml} мл` : ''}{l.mods.length > 0 && <small>{l.mods.join(', ')}</small>}</li>)}
      </ul>
      {below > 0 && <button type="button" onClick={() => box.current!.scrollBy({ top: box.current!.clientHeight * 0.8, behavior: 'smooth' })}>Ещё {below} ↓</button>}
    </div>
  )
}

export function Shot({ lang, entry, drinks, accepted, failed, onAccept, onEdit, onNew, onClose }: {
  lang: Lang; entry: Entry; drinks: readonly Product[]; accepted: boolean; failed: boolean
  onAccept: () => void; onEdit: () => void; onNew: () => void; onClose: () => void
}) {
  const look = useLook().id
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

  // a guest's tap on the barista's button
  const [told, setTold] = useState(0)
  useEffect(() => {
    if (!told) return
    const tm = setTimeout(() => setTold(0), TOLD_MS)
    return () => clearTimeout(tm)
  }, [told])

  const rows = entry.lines.reduce((n, l) => n + (l.mods.length ? 2 : 1), entry.note ? 1 : 0)
  return (
    <section ref={root} className={`nx-show at-${act} ${accepted ? 'ok' : ''}`} style={{ '--many': Math.min(6, Math.max(0, rows - 2)) } as CSSProperties}>
      <header>
        {accepted
          ? <img src="/brand/logo-round.svg" alt="Archer's Coffee" draggable={false} />
          : <><Back label={UI.editOrder[lang]} onClick={onEdit} /><button type="button" className="nx-chip" onClick={onNew}>{UI.newOrder[lang]}</button></>}
      </header>
      <Served drinks={served} />
      <div className="nx-main-side">
        <h1 key={accepted ? 'in' : told} className={told && !accepted ? 'told' : ''} role="status">
          {accepted ? (entry.name ? fill(UI.orderInName[lang], { n: entry.name }) : UI.orderIn[lang]) : (told ? UI.baristaOnly : UI.showBarista)[lang]}
        </h1>
        <div className={`nx-ticket ${accepted ? 'nx-day' : ''}`} lang="ru">
          {accepted && look === 'stakan' && <><Sparks /><b className="nx-label" lang={lang} aria-hidden="true">{TX.thanks[lang]}</b></>}
          <div className="nx-thead">
            {accepted && <svg ref={mark} className="nx-mark" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="46" /><circle r="29" /><circle r="11" /><g><circle r="50" /><path d="M-19 1L-6 14L20 -13" /></g></svg>}
            <b className="nx-no">№ {entry.no}</b><span>{[entry.name, entry.here ? UI.here.ru : UI.togo.ru].filter(Boolean).join(', ')}</span>
          </div>
          <Lines lines={entry.lines} />
          {entry.note && <p className="nx-note">{entry.note}</p>}
          <p className="nx-pay"><span lang={lang}>{UI.payAtBar[lang]}</span><b>{tenge(entry.total)}</b></p>
          {accepted ? <button type="button" className="nx-btn" lang={lang} onClick={onClose}>{TX.gotIt[lang]}</button> : <Hold onDone={onAccept} onTap={() => setTold((n) => n + 1)} />}
          {failed && !accepted && <p role="alert" lang={lang} className="nx-fail">{UI.saveFailed[lang]}</p>}
        </div>
      </div>
      {accepted && <><Rider /><i ref={arrow} className="nx-arrow" aria-hidden="true" /></>}
    </section>
  )
}

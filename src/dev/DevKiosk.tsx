// DEV only (#/dev-kiosk): the kiosk on the same in-memory fake as #/dev-admin (seed menu, sample discounts: cold
// drinks and lemonades −20% every day 20:00–22:00, Раф −15% always), with the dev clock and a stop-list switch.
// sync.ts's dev branch re-reads the clock from ak.dev.v1 and the menu, hours and «Закрыть сейчас» from the shared fake on
// every refresh; right after it, before React renders, this puts the fake's menu in, so an edit in #/dev-admin shows here too.
import { useEffect, useReducer, useState } from 'react'
import Kiosk from '../Kiosk'
import Next from '../next/Next'
// the looks a guest does not get (../next/looks.ts); they need the letters of «Стекло» too
import '../next/sloi.css'
import '../next/vitrina.css'
import '../next/tamgaly.css'
import '../next/svet.css'
import '../next/stakan.css'
import '../next/vecher.css'
import { PRODUCTS, setClockOffset, setMenu } from '../data'
import { rowsToMenu } from '../menuRows'
import { subscribe, sync } from '../sync'
import { devDb } from './fakeDb'
import { DevBar } from './DevBar'
import { devOffset } from './seedRows'
import { replayDay, seedDay } from './seedDay'

// ?zamer: what this browser makes of the menu's first tile, read off a photo of the shop's iPad.
function Measure() {
  const [text, set] = useState('')
  useEffect(() => {
    const iv = setInterval(() => {
      const pic = document.querySelector<HTMLElement>('.nx-tile .nx-pic'), img = pic?.querySelector('img')
      if (!pic || !img) return
      const c = getComputedStyle(pic), i = getComputedStyle(img), b = getComputedStyle(pic.parentElement!), r = img.getBoundingClientRect()
      set([`место ${pic.offsetWidth}×${pic.offsetHeight}`, `кнопка ${b.display}/${b.alignItems}`, `фон ${c.backgroundColor.slice(0, 26)}`,
        `фото ${Math.round(r.width)}×${Math.round(r.height)} из ${img.naturalWidth}, ${img.complete ? 'загружено' : 'грузится'}, ${i.opacity}/${i.visibility}`,
        `экран ${innerWidth}×${innerHeight}`, /Version\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? navigator.userAgent.slice(-40)].join(' · '))
    }, 1000)
    return () => clearInterval(iv)
  }, [])
  return <p style={{ position: 'fixed', zIndex: 99, left: 0, right: 0, bottom: 0, margin: 0, padding: '8px 12px', background: '#000', color: '#fff', font: '16px/1.3 system-ui', pointerEvents: 'none' }}>Замер 2: {text}</p>
}

const apply = () => setMenu(rowsToMenu(devDb().rows()).menu)

// e2e/order.spec.ts reads the fake's orders through this. This module loads on the dev server's #/dev-kiosk only.
declare global { interface Window { akDevDb?: typeof devDb } }
window.akDevDb = devDb

// ?old: the kiosk before «Стекло» (Kiosk.tsx). No guest gets it any more; it stays until the new one has worked on the
// shop's iPad, and its own specs (order, review, ribbon) with it.
const query = new URLSearchParams(location.search)
const OLD = query.has('old')

// ?day, on the dev server: the made-up day of the preview (seedDay.ts)
export default function DevKiosk() {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    setClockOffset(devOffset())   // before the shared fake is made: it seeds its orders on the dev clock's day
    apply()
    if (!OLD) {
      if (__DEMO__ || query.has('day')) seedDay()
      void replayDay()
    }
    return subscribe(() => { apply(); redraw() })
  }, [])
  if (!OLD) return <><Next demo />{query.has('zamer') && <Measure />}</>
  return (
    <>
      <Kiosk />
      {!__DEMO__ && <DevBar
        onClock={() => { setClockOffset(devOffset()); sync() }}
        drinks={PRODUCTS.map((p) => ({ id: p.id, name: p.name.ru, off: !!p.off }))}
        onStop={async (id, off) => {
          await devDb().rpc('set_available', { p_kind: 'product', p_id: id, p_available: !off })
          sync()
        }} />}
    </>
  )
}

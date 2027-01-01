// DEV only (#/dev-kiosk): the kiosk on the same in-memory fake as #/dev-admin (seed menu, sample discounts: cold
// drinks and lemonades −20% every day 20:00–22:00, Раф −15% always), with the dev clock and a stop-list switch.
// sync.ts's dev branch re-reads the clock from ak.dev.v1 and the menu, hours and «Закрыть сейчас» from the shared fake on
// every refresh; right after it, before React renders, this puts the fake's menu in, so an edit in #/dev-admin shows here too.
import { useEffect, useReducer } from 'react'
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
import { zamer } from './zamer'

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
      if (query.has('zamer')) zamer()
    }
    return subscribe(() => { apply(); redraw() })
  }, [])
  if (!OLD) return <Next demo />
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

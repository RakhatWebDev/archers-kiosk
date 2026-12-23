// DEV only (#/dev-kiosk): the kiosk on the same in-memory fake as #/dev-admin (seed menu, sample discounts: cold
// drinks and lemonades −20% every day 20:00–22:00, Раф −15% always), with the dev clock and a stop-list switch.
// sync.ts's dev branch re-reads the clock from ak.dev.v1 and the menu, hours and «Закрыть сейчас» from the shared fake on
// every refresh; right after it, before React renders, this puts the fake's menu in, so an edit in #/dev-admin shows here too.
import { useEffect, useReducer } from 'react'
import Kiosk from '../Kiosk'
import Next from '../next/Next'
import { PRODUCTS, setClockOffset, setMenu } from '../data'
import { rowsToMenu } from '../menuRows'
import { subscribe, sync } from '../sync'
import { devDb } from './fakeDb'
import { DevBar } from './DevBar'
import { seedVisits } from './demoVisits'
import { devOffset, readDev, writeDev } from './seedRows'

const apply = () => setMenu(rowsToMenu(devDb().rows()).menu)

// e2e/order.spec.ts reads the fake's orders through this. This module loads on the dev server's #/dev-kiosk only.
declare global { interface Window { akDevDb?: typeof devDb } }
window.akDevDb = devDb

// A demo preview opens the new concept (src/next); ?old shows the working kiosk beside it. On the dev server the working
// kiosk stays the default (its e2e specs run here) and ?next opens the concept.
const query = new URLSearchParams(location.search)
const NEXT = query.has('next') || (__DEMO__ && !query.has('old'))

/** «Наступило завтра»: the fake clock moves to the next open day (the sample hours close on Sunday). */
function tomorrow() {
  const now = new Date(Date.now() + devOffset())
  now.setUTCDate(now.getUTCDate() + (now.getUTCDay() === 6 ? 2 : 1))
  writeDev({ ...readDev(), now: now.toISOString() })
  setClockOffset(devOffset())
}

export default function DevKiosk() {
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    setClockOffset(devOffset())   // before the shared fake is made: it seeds its orders on the dev clock's day
    apply()
    if (NEXT) seedVisits()
    return subscribe(() => { apply(); redraw() })
  }, [])
  if (NEXT) return <Next onTomorrow={tomorrow} />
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

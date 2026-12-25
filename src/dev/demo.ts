// A demo preview (vite.config.ts __DEMO__): every address opens the kiosk on the in-memory fake, except the sign-in, the
// admin and the fake admin. Its clock stands at a Tuesday noon, so the sample hours never show «Мы закрыты».
import { almatyMoment } from '../discount'
import { readDev, writeDev } from './seedRows'

const KEEP = ['#/dev-kiosk', '#/dev-admin', '#/login', '#/admin']

export function startDemo() {
  if (!readDev().now) writeDev({ ...readDev(), now: new Date(almatyMoment(Date.now(), 1, 12 * 60)).toISOString() })
  const land = () => { if (!KEEP.includes(location.hash)) history.replaceState(null, '', '#/dev-kiosk') }
  land()
  addEventListener('hashchange', land) // before App's own listener: it reads the corrected address
}

import { Suspense, lazy, useEffect, useState, type ReactElement } from 'react'
import Login from './Login'
import Kiosk from './next/Next'
import { useSession, type SessionState } from './session'
import { gate, type Gate } from './gate'
import { Mark } from './Drink'
import { UI } from './data'

// The admin is its own chunk: the kiosk never downloads it (nor keeps it in the service worker's cache). A failed
// chunk load (a deploy removed it under an open tab) lands in the ErrorBoundary, which reloads once the page answers.
const Admin = lazy(() => import('./Admin'))
// The offline routes on the in-memory fake (src/dev): the dev server and a demo preview only (__FAKE__, vite.config.ts).
// In any other build the ternary is false and Vite drops both.
const DevKiosk = __FAKE__ ? lazy(() => import('./dev/DevKiosk')) : () => null
const DevAdmin = __FAKE__ ? lazy(() => import('./dev/DevAdmin')) : () => null

// Routes: / kiosk (role kiosk), #/login staff sign-in, #/admin (role admin). Old #/bar and #/demo land on the kiosk.
export default function App() {
  const [route, setRoute] = useState(location.hash)
  const [ranAsKiosk, setRanAsKiosk] = useState(false)
  const session = useSession()
  const g = gate(route, session, ranAsKiosk)
  // once the kiosk ran on this page, a sign-out keeps it (gate.ts); set during render, React's «adjust state on a change»
  if (g === 'kiosk' && !ranAsKiosk) setRanAsKiosk(true)
  useEffect(() => {
    const f = () => setRoute(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  // dev server and demo preview: headless checks without a session or network
  if (__FAKE__ && route === '#/dev-kiosk') return <Suspense fallback={<Blank />}><DevKiosk /></Suspense>
  if (__FAKE__ && route === '#/dev-admin') return <Suspense fallback={<Blank />}><DevAdmin /></Suspense>
  return <Screen g={g} session={session} ranAsKiosk={ranAsKiosk} />
}

/**
 * The screen for a gate, App's only child (exported for App.test). 'kiosk' and 'kiosk-signed-out' are one element of
 * one type at one position, so the kiosk keeps its state (cart, screen) through TOKEN_REFRESHED and a sign-out;
 * offline it works on its cached menu. backToKiosk: a tap on the signed-out notice's link must not strand the iPad on
 * the staff form (Guided Access has no back gesture).
 */
export function Screen({ g, session, ranAsKiosk }: { g: Gate; session: SessionState; ranAsKiosk: boolean }): ReactElement {
  if (g === 'login') return <Login session={session} backToKiosk={ranAsKiosk} />
  if (g === 'blank') return <Blank />
  if (g === 'admin') return <Suspense fallback={<Blank />}><Admin /></Suspense>
  if (g === 'not-connected') return <NotConnected />
  return <Kiosk signedOut={g === 'kiosk-signed-out'} />
}

// The app's empty background: what shows while the session or a lazy screen loads, so nothing flashes.
const Blank = () => <div className="h-dvh bg-bg" />

function NotConnected() {
  return (
    <div className="h-dvh flex flex-col items-center justify-center gap-6 px-6 text-center bg-bg text-ink font-ui">
      <Mark className="w-20 text-primary" />
      {(['kk', 'ru', 'en'] as const).map((l) => (
        <p key={l} lang={l} className="font-display text-xl md:text-2xl max-w-xl">{UI.notConnected[l]}</p>
      ))}
      <a href="#/login" className="btn-ghost text-sm text-muted underline">Вход для персонала</a>
    </div>
  )
}

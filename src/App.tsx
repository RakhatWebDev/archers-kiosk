import { Suspense, lazy, useEffect, useState } from 'react'
import Kiosk from './Kiosk'
import Login from './Login'
import { useSession } from './session'
import { Mark } from './Drink'
import { UI } from './data'

// The admin is its own chunk: the kiosk never downloads it (nor keeps it in the service worker's cache). A failed
// chunk load (a deploy removed it under an open tab) lands in the ErrorBoundary, which reloads once the page answers.
const Admin = lazy(() => import('./Admin'))
// DEV only: the offline routes on the in-memory fake (src/dev). In a build the ternary is false and Vite drops both.
const DevKiosk = import.meta.env.DEV ? lazy(() => import('./dev/DevKiosk')) : () => null
const DevAdmin = import.meta.env.DEV ? lazy(() => import('./dev/DevAdmin')) : () => null

// Routes: / kiosk (role kiosk), #/login staff sign-in, #/admin (role admin). Old #/bar and #/demo land on the kiosk.
export default function App() {
  const [route, setRoute] = useState(location.hash)
  const session = useSession()
  useEffect(() => {
    const f = () => setRoute(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  // dev server only: headless checks without a session or network
  if (import.meta.env.DEV && route === '#/dev-kiosk') return <Suspense fallback={<Blank />}><DevKiosk /></Suspense>
  if (import.meta.env.DEV && route === '#/dev-admin') return <Suspense fallback={<Blank />}><DevAdmin /></Suspense>
  if (route === '#/login') return <Login session={session} />
  if (session === undefined) return <Blank />
  const role = session && session !== 'offline' ? session.user.app_metadata.role : undefined
  if (route === '#/admin') return role === 'admin' ? <Suspense fallback={<Blank />}><Admin /></Suspense> : <Login session={session} />
  // One branch, so the kiosk keeps its state through TOKEN_REFRESHED; offline it works on its cached menu.
  return session === 'offline' || role === 'kiosk' ? <Kiosk /> : <NotConnected />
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

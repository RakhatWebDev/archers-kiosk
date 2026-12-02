import { useEffect, useState } from 'react'
import Kiosk from './Kiosk'
import Admin from './Admin'
import Login, { useSession } from './Login'
import { Mark } from './Drink'
import { UI } from './data'

// Routes: / kiosk (role kiosk), #/login staff sign-in, #/admin (role admin). Old #/bar and #/demo land on the kiosk.
export default function App() {
  const [route, setRoute] = useState(location.hash)
  const session = useSession()
  useEffect(() => {
    const f = () => setRoute(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  if (import.meta.env.DEV && route === '#/dev-kiosk') return <Kiosk />   // dev server only: headless checks without a session
  if (route === '#/login') return <Login session={session} />
  if (session === undefined) return <div className="h-dvh bg-bg" />
  const role = session && session !== 'offline' ? session.user.app_metadata.role : undefined
  if (route === '#/admin') return role === 'admin' ? <Admin /> : <Login session={session} />
  // One branch, so the kiosk keeps its state through TOKEN_REFRESHED; offline it works on its cached menu.
  return session === 'offline' || role === 'kiosk' ? <Kiosk /> : <NotConnected />
}

function NotConnected() {
  return (
    <div className="h-dvh flex flex-col items-center justify-center gap-6 px-6 text-center bg-bg text-ink font-ui">
      <Mark className="w-20 text-primary" />
      {(['kk', 'ru', 'en'] as const).map((l) => (
        <p key={l} lang={l} className="font-display font-semibold text-2xl md:text-3xl max-w-xl">{UI.notConnected[l]}</p>
      ))}
      <a href="#/login" className="btn-ghost text-sm text-muted underline">Вход для персонала</a>
    </div>
  )
}

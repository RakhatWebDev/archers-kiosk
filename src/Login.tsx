import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { within, REQUEST_MS } from './outbox'
import { getStatus, subscribe } from './sync'
import { Mark } from './Drink'

export type SessionState = Session | null | 'offline' | undefined
const HOME: Record<string, string> = { kiosk: '#/', admin: '#/admin' }

/** `undefined` while loading; `'offline'` when the stored session cannot be checked without the network. */
export function useSession(): SessionState {
  const [s, setS] = useState<SessionState>()
  useEffect(() => {
    // A stored session that needs a refresh makes getSession wait ~30 s on auth-js retries with no fetch time limit.
    within(REQUEST_MS, supabase.auth.getSession()).catch(() => 'timeout' as const).then((r) => {   // a throw must not leave the gate blank
      const next = r === 'timeout' || isAuthRetryableFetchError(r.error) ? 'offline' : r.data.session
      setS((cur) => (cur === undefined ? next : cur))   // a late answer never overrides an auth event
    })
    // The only auth listener. It only sets state: a Supabase call inside this callback deadlocks auth-js.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setS(null)
      else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') setS(session)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  return s
}

/** Staff sign-in, Russian only. */
export default function Login({ session }: { session: SessionState }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function signIn(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await within(REQUEST_MS, supabase.auth.signInWithPassword({ email: email.trim(), password }))
      if (r === 'timeout') return setError('Нет связи с сервером')
      if (r.error) return setError(r.error.code === 'invalid_credentials' ? 'Неверная почта или пароль' : r.error.message)
      location.hash = HOME[r.data.user.app_metadata.role] ?? '#/login'
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))   // auth-js rethrows non-auth errors, e.g. a failed storage write
    } finally {
      setBusy(false)
    }
  }
  const { pending } = useSyncExternalStore(subscribe, getStatus)

  const role: string | undefined = session && session !== 'offline' ? session.user.app_metadata.role : undefined
  return (
    <div className="min-h-dvh grid place-items-center bg-bg text-ink font-ui px-4 py-10">
      <main className="w-full max-w-md rounded-3xl bg-sheet border border-line p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary mb-6">
          <Mark className="w-10" />
          <h1 className="font-display font-semibold text-3xl">Вход для персонала</h1>
        </div>
        {session && session !== 'offline' ? (
          <>
            <p className="text-lg">Вы вошли как {session.user.email} ({role ?? 'без роли'})</p>
            {/* queued orders go out under whoever signs in next: check before signing out or cleaning the database */}
            {pending > 0 && <p role="status" className="font-semibold text-primary mt-2">Не отправлено в отчёт: {pending}</p>}
            <div className="flex flex-wrap gap-3 mt-6">
              {role && HOME[role] && <a className="btn-primary" href={HOME[role]}>Открыть</a>}
              {/* local: the default 'global' would also sign the tablet out at its next refresh */}
              <button className="btn-outline" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Выйти</button>
            </div>
          </>
        ) : (
          <form onSubmit={signIn} className="flex flex-col gap-4">
            {session === 'offline' && <p role="alert" className="font-semibold text-primary">Нет связи с сервером</p>}
            <label>
              <span className="field-label">Email</span>
              <input className="field w-full" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              <span className="field-label">Пароль</span>
              <input className="field w-full" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && <p role="alert" className="text-primary"><b>Не получилось войти.</b> {error}</p>}
            <button className="btn-primary" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
            <p className="text-sm text-muted">На iPad входите из той иконки «Домой», с которой будет работать киоск: у неё своё хранилище.</p>
            <p className="text-sm text-muted">На планшете-витрине входите только под аккаунтом киоска.</p>
          </form>
        )}
      </main>
    </div>
  )
}

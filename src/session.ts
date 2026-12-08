import { useEffect, useState } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { within, REQUEST_MS } from './outbox'

export type SessionState = Session | null | 'offline' | undefined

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

// Which screen App mounts. Pure: App.tsx keeps the route, the session and whether this page has run as the kiosk.
import type { SessionState } from './session'

/** 'kiosk-signed-out': the kiosk stays (cart, screen, outbox) after its session ended; orders queue until staff sign in. */
export type Gate = 'login' | 'blank' | 'admin' | 'kiosk' | 'kiosk-signed-out' | 'not-connected'

/**
 * ranAsKiosk: this page load has mounted the kiosk. A later SIGNED_OUT (a sign-out elsewhere, a refresh the server
 * refused) then keeps it instead of NotConnected; a page opened with no session at all still gets NotConnected.
 */
export function gate(route: string, session: SessionState, ranAsKiosk: boolean): Gate {
  if (route === '#/login') return 'login'
  if (session === undefined) return 'blank'
  const role: unknown = session && session !== 'offline' ? session.user.app_metadata.role : undefined
  if (route === '#/admin') return role === 'admin' ? 'admin' : 'login'
  if (session === 'offline' || role === 'kiosk') return 'kiosk'
  return session === null && ranAsKiosk ? 'kiosk-signed-out' : 'not-connected'
}

/** The kiosk's session came back while it stayed mounted (Kiosk.tsx): send what the outbox queued meanwhile at once. */
export const signedBackIn = (wasSignedOut: boolean, signedOut: boolean) => wasSignedOut && !signedOut

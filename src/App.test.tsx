// App's root element per gate: the kiosk must keep its tree position through a sign-out (its cart and screen stay),
// and the staff form reached from the signed-out notice must lead back to the kiosk.
import { expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

vi.mock('./lib/supabase', () => ({ supabase: {} }))
vi.mock('./next/Next', () => ({ default: function Kiosk() { return null } }))
vi.mock('./Login', () => ({ default: function Login() { return null } }))

const { Screen } = await import('./App')
const screen = (g: Parameters<typeof Screen>[0]['g'], session: Parameters<typeof Screen>[0]['session'], ranAsKiosk: boolean) =>
  Screen({ g, session, ranAsKiosk })
const Kiosk = (await import('./next/Next')).default
const Login = (await import('./Login')).default

type El = ReactElement<Record<string, unknown>>

it('kiosk and kiosk-signed-out are the same element type and key at the root: a sign-out does not remount the kiosk', () => {
  const on = screen('kiosk', 'offline', true) as El
  const out = screen('kiosk-signed-out', null, true) as El
  expect(on.type).toBe(Kiosk)
  expect(out.type).toBe(on.type)
  expect(out.key).toBe(on.key)
  expect(on.props.signedOut).toBe(false)
  expect(out.props.signedOut).toBe(true)
})

it('the staff form offers the way back to the kiosk only when this page ran as the kiosk', () => {
  const after = screen('login', null, true) as El
  expect(after.type).toBe(Login)
  expect(after.props.backToKiosk).toBe(true)
  expect((screen('login', null, false) as El).props.backToKiosk).toBe(false)
})

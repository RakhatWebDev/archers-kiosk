// A sign-out never takes the kiosk away from a page that has run as the kiosk; a page opened without a session is unchanged.
import { expect, it } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import { gate } from './gate'

const as = (role?: string) => ({ user: { app_metadata: role ? { role } : {} } }) as unknown as Session

it('a page opened with no session shows NotConnected, as before', () => {
  expect(gate('', null, false)).toBe('not-connected')
  expect(gate('#/', null, false)).toBe('not-connected')
})

it('a sign-out after the page ran as the kiosk keeps the kiosk, marked signed out', () => {
  expect(gate('', null, true)).toBe('kiosk-signed-out')
  expect(gate('#/', null, true)).toBe('kiosk-signed-out')
})

it('the kiosk role or an unverifiable stored session is the kiosk', () => {
  for (const ran of [false, true]) {
    expect(gate('', as('kiosk'), ran)).toBe('kiosk')
    expect(gate('', 'offline', ran)).toBe('kiosk')
  }
})

it('another signed-in role on the kiosk route is NotConnected even after the kiosk ran', () => {
  expect(gate('', as('admin'), true)).toBe('not-connected')
  expect(gate('', as(), true)).toBe('not-connected')
})

it('login, admin and the loading gate are unchanged', () => {
  expect(gate('#/login', undefined, true)).toBe('login')
  expect(gate('#/login', null, true)).toBe('login')
  expect(gate('', undefined, true)).toBe('blank')
  expect(gate('#/admin', as('admin'), false)).toBe('admin')
  expect(gate('#/admin', null, true)).toBe('login')
  expect(gate('#/admin', as('kiosk'), true)).toBe('login')
})

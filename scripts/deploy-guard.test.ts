import { expect, it } from 'vitest'
import { deployLacks } from './deploy-guard.ts'

const FULL = { VITE_SUPABASE_URL: 'https://abcd.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_publishable_x' }

it('a build with the address and the key of the database may go out', () => {
  expect(deployLacks(FULL)).toEqual([])
  expect(deployLacks({ ...FULL, VITE_SUPABASE_URL: 'https://abcd.supabase.co/' })).toEqual([])
})

it('names what is not there: such a build is made without an error, and the kiosk does not start with it', () => {
  expect(deployLacks({})).toEqual(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'])
  expect(deployLacks({ ...FULL, VITE_SUPABASE_ANON_KEY: ' ' })).toEqual(['VITE_SUPABASE_ANON_KEY'])
})

it('an address that is not one, or of this computer, is as good as none', () => {
  for (const url of ['', 'https://<ref>.supabase.co', 'abcd.supabase.co', 'http://127.0.0.1:9']) expect(deployLacks({ ...FULL, VITE_SUPABASE_URL: url }), url).toEqual(['VITE_SUPABASE_URL'])
})

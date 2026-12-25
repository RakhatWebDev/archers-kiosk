import { loadConfigFromFile } from 'vite'
import { afterEach, expect, it, vi } from 'vitest'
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

// Cloudflare's GitHub app sees this repository, and a Worker linked to it would be built and published on every push to main.
const buildConfig = () => loadConfigFromFile({ command: 'build', mode: 'production' })
afterEach(() => vi.unstubAllEnvs())

it('a build that Cloudflare starts by itself after a push stops: the shop gets a new kiosk only by npm run deploy', async () => {
  vi.stubEnv('WORKERS_CI', '1')
  await expect(buildConfig()).rejects.toThrow('npm run deploy')
})

it('every other build goes on', async () => {
  vi.stubEnv('WORKERS_CI', undefined)
  expect((await buildConfig())?.config.build).toBeDefined()
})

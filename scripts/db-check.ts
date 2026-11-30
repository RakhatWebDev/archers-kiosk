import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'

loadEnv()
const url = process.env.VITE_SUPABASE_URL ?? ''
const anonKey = process.env.VITE_SUPABASE_ANON_KEY ?? ''

type Fn = () => Promise<void>
const checks: [string, Fn][] = []
const finals: [string, Fn][] = []

export const check = (name: string, fn: Fn): void => void checks.push([name, fn])
// Runs after every check(), whatever order later tasks register them in.
export const finalCheck = (name: string, fn: Fn): void => void finals.push([name, fn])

const opts = { auth: { persistSession: false, autoRefreshToken: false } }

export function service(): SupabaseClient {
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', opts)
}

export async function as(role: 'kiosk' | 'barista' | 'admin' | 'testkiosk' | 'anon'): Promise<SupabaseClient> {
  const sb = createClient(url, anonKey, opts)
  if (role === 'anon') return sb
  const R = role.toUpperCase()
  const { error } = await sb.auth.signInWithPassword({
    email: process.env[`${R}_EMAIL`] ?? '',
    password: process.env[`${R}_PASSWORD`] ?? '',
  })
  if (error) throw new Error(`sign-in as ${role} failed: ${error.message}`)
  return sb
}

export function expectEq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`)
}

// Passes only if the call returns an error (or rejects); with `code`, the error's code or message must match.
export async function expectError(
  p: PromiseLike<{ error: { code?: string; message?: string } | null }>,
  code?: string,
): Promise<void> {
  const { error } = await p
  if (!error) throw new Error('expected an error, got none')
  if (code && error.code !== code && !error.message?.includes(code))
    throw new Error(`expected error ${code}, got ${error.code}: ${error.message}`)
}

async function run(): Promise<void> {
  let failed = 0
  for (const [name, fn] of [...checks, ...finals]) {
    try {
      await fn()
      console.log(`PASS ${name}`)
    } catch (e) {
      failed++
      console.log(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  process.exit(failed ? 1 : 0)
}

check('env has project url and anon key', async () => {
  if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is empty')
})

setTimeout(run) // deferred so checks appended anywhere in this file still register

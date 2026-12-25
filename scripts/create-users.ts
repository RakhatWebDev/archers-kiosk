// Creates (or updates) the kiosk, barista, admin and testkiosk users with their role in app_metadata and
// stores their credentials in .env.local as <NAME>_EMAIL / <NAME>_PASSWORD. Idempotent: an existing user
// keeps its password unless --rotate (or .env.local has no password for it); --sync pushes the .env.local
// passwords to Supabase (after editing them by hand). Prints only emails and roles.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'

loadEnv()
const DOMAIN = 'archers-kiosk.example'
const USERS = [
  ['kiosk', 'kiosk'],
  ['barista', 'barista'],
  ['admin', 'admin'],
  ['testkiosk', 'kiosk'],
] as const
const rotate = process.argv.includes('--rotate')
const sync = process.argv.includes('--sync')

const sb = createClient(process.env.VITE_SUPABASE_URL ?? '', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
})

// shortcut: reads only the first 1000 users, fine while the project holds just these four
const { data: list, error: listError } = await sb.auth.admin.listUsers({ perPage: 1000 })
if (listError) throw new Error(`list users: ${listError.message}`)

let env = readFileSync('.env.local', 'utf8')
function setVar(key: string, value: string): void {
  const re = new RegExp(`^${key}=.*$`, 'm')
  env = re.test(env) ? env.replace(re, () => `${key}=${value}`) : `${env.trimEnd()}\n${key}=${value}\n`
}

for (const [name, role] of USERS) {
  const R = name.toUpperCase()
  const email = process.env[`${R}_EMAIL`] || `${name}@${DOMAIN}`
  const existing = list.users.find((u) => u.email === email)
  const fresh = rotate || !process.env[`${R}_PASSWORD`] // a password nobody has is useless: replace it
  const password = fresh ? randomBytes(18).toString('base64url') : (process.env[`${R}_PASSWORD`] ?? '')
  const { error } = existing
    ? await sb.auth.admin.updateUserById(existing.id, { app_metadata: { role }, ...(fresh || sync ? { password } : {}) })
    : await sb.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role } })
  if (error) throw new Error(`${email}: ${error.message}`)
  setVar(`${R}_EMAIL`, email)
  if (fresh) setVar(`${R}_PASSWORD`, password)
  writeFileSync('.env.local', env) // after every user, so a later failure never loses a set password
  console.log(`${email} ${role} ${existing ? 'updated' : 'created'}`)
}

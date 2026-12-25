// `npm run test:sql`: the SQL suite on a throwaway PostgreSQL 16 (CI runs it against a postgres:16 service).
// DATABASE_URL names a server and a database to connect to first; a fresh database is created next to it, gets
// supabase/tests/stubs.sql (what Supabase provides) and every migration in order, each in one transaction, then
// every other supabase/tests/*.sql in name order, each in its own psql with ON_ERROR_STOP. The database is dropped at
// the end. Needs psql on PATH and a superuser (the stubs register pg_cron and pg_net in pg_extension).
//
// Never point it at Supabase: the guard refuses supabase.co and pooler.supabase.com hosts.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { testDatabaseVerdict, urlParams } from './sql-test-guard.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const MIGRATIONS = join(root, 'supabase/migrations')
const TESTS = join(root, 'supabase/tests')

const given = process.env.DATABASE_URL
const verdict = testDatabaseVerdict(given)
if (!verdict.ok) {
  console.error(`test:sql отказ: ${verdict.reason}`)
  process.exit(2)
}
let server: URL
try {
  server = new URL(given ?? '')
} catch {
  console.error('test:sql отказ: DATABASE_URL не читается как URL')
  process.exit(2)
}
// The fresh database replaces the URL's path; a dbname parameter would win over it and run the suite elsewhere.
if (urlParams(given ?? '').some(([k]) => k === 'dbname')) {
  console.error('test:sql отказ: уберите dbname= из DATABASE_URL, база указывается в пути')
  process.exit(2)
}

// Only DATABASE_URL decides where psql connects: no PGHOST, PGSERVICE, PGDATABASE… from the shell.
const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('PG')))
env.PGOPTIONS = '-c client_min_messages=warning'

function psql(url: string, args: string[]): { ok: boolean; out: string } {
  const r = spawnSync('psql', ['--no-psqlrc', '--quiet', '-v', 'ON_ERROR_STOP=1', '-d', url, ...args],
    { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw new Error(`psql: ${r.error.message}`)
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() }
}

// A libpq conninfo value, quoted
const kv = (k: string, v: string) => `${k}='${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const name = `sqltest_${Date.now()}_${randomBytes(3).toString('hex')}`
const db = new URL(server)
db.pathname = `/${name}`
const created = psql(server.href, ['-c', `create database ${name}`])
if (!created.ok) {
  console.error(`test:sql: create database failed\n${created.out}`)
  process.exit(1)
}

let failed = 0
try {
  const setup = ['stubs.sql', ...readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()]
  for (const f of setup) {
    const r = psql(db.href, ['--single-transaction', '-o', '/dev/null', '-f', join(f === 'stubs.sql' ? TESTS : MIGRATIONS, f)])
    if (!r.ok) throw new Error(`${f} failed:\n${r.out}`)
    console.log(`applied ${f}`)
  }

  // What the suites read: the vectors the TS tests share, and how dblink reaches this database as this user
  // (host and port are the server's own, taken in SQL).
  const vars = [
    '-v', `discount_vectors=${readFileSync(join(root, 'src/discount.vectors.json'), 'utf8')}`,
    '-v', `hours_vectors=${readFileSync(join(root, 'src/hours.vectors.json'), 'utf8')}`,
    '-v', `dblink_auth=${[kv('user', decodeURIComponent(db.username) || 'postgres'), ...(db.password ? [kv('password', decodeURIComponent(db.password))] : [])].join(' ')}`,
  ]
  const suite = readdirSync(TESTS).filter((f) => f.endsWith('.sql') && f !== 'stubs.sql').sort()
  for (const f of suite) {
    const r = psql(db.href, [...vars, '-o', '/dev/null', '-f', join(TESTS, f)])
    if (r.ok) {
      console.log(`PASS ${f}${r.out ? `\n${r.out.replace(/^/gm, '  ')}` : ''}`)
    } else {
      failed++
      console.log(`FAIL ${f}\n${r.out.replace(/^/gm, '  ')}`)
    }
  }
} catch (e) {
  failed++
  console.log(`FAIL setup: ${e instanceof Error ? e.message : String(e)}`)
} finally {
  const dropped = psql(server.href, ['-c', `drop database if exists ${name} with (force)`])
  if (!dropped.ok) console.error(`test:sql: drop database ${name} failed\n${dropped.out}`)
}
console.log(failed ? `test:sql: ${failed} failed` : 'test:sql: all passed')
process.exit(failed ? 1 : 0)

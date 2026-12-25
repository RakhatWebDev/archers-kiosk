// Where `npm run test:sql` may run: the suite creates and drops a database and runs the migrations with stand-ins for
// Auth, Vault, pg_cron and pg_net, so DATABASE_URL must point at a throwaway PostgreSQL, never at a Supabase project.
// Every host the URL names counts: the authority (several hosts for libpq failover) and `host` / `hostaddr` query
// parameters, which libpq prefers over the authority. A `service` parameter hides its host in pg_service.conf: refused.
// The runner also drops PG* variables (PGHOST, PGSERVICE…) from psql's environment, so only this URL decides.

export type TestDbVerdict = { ok: true } | { ok: false; reason: string }

// supabase.co (db.<ref>.supabase.co) and supabase.com (<region>.pooler.supabase.com) with any subdomain
const SUPABASE_HOST = /(^|\.)supabase\.(co|com)$/

// The query parameters as libpq reads them: keys and values percent-decoded (servic%65= is service=), keys lower-cased
export function urlParams(url: string): [string, string][] {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).replace(/#.*$/, '') : ''
  return [...new URLSearchParams(query)].map(([k, v]) => [k.toLowerCase(), v])
}

export function urlHosts(url: string): string[] {
  const rest = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
  const end = rest.search(/[/?#]/)
  const authority = end < 0 ? rest : rest.slice(0, end)
  const hostPart = authority.slice(authority.lastIndexOf('@') + 1)
  const hosts = hostPart.split(',').map((h) => (h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.replace(/:\d*$/, '')))
  for (const [k, v] of urlParams(url)) if (k === 'host' || k === 'hostaddr') hosts.push(...v.split(','))
  return hosts.map((h) => {
    let s = h
    try {
      s = decodeURIComponent(h)
    } catch {
      // a malformed escape is judged as written
    }
    return s.trim().toLowerCase().replace(/\.+$/, '')
  }).filter((h) => h !== '')
}

export function testDatabaseVerdict(url: string | undefined): TestDbVerdict {
  if (!url) return { ok: false, reason: 'DATABASE_URL не задан: укажите одноразовую PostgreSQL, например postgres://postgres:postgres@127.0.0.1:5432/postgres' }
  if (!/^postgres(ql)?:\/\//i.test(url)) return { ok: false, reason: 'DATABASE_URL должен начинаться с postgres:// или postgresql://' }
  if (urlParams(url).some(([k]) => k === 'service')) return { ok: false, reason: 'DATABASE_URL с service=: хост из pg_service.conf не проверить, укажите хост в самом URL' }
  const supabase = urlHosts(url).filter((h) => SUPABASE_HOST.test(h))
  if (supabase.length) {
    return { ok: false, reason: `DATABASE_URL указывает на Supabase (${supabase.join(', ')}): набор создаёт и удаляет базу, его запускают только на одноразовой PostgreSQL.` }
  }
  return { ok: true }
}

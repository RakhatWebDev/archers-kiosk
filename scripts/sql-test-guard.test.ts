import { describe, expect, it } from 'vitest'
import { testDatabaseVerdict, urlHosts } from './sql-test-guard.ts'

const refused = (url: string | undefined) => testDatabaseVerdict(url).ok === false

describe('testDatabaseVerdict', () => {
  it('allows a local or CI PostgreSQL', () => {
    for (const url of ['postgres://postgres:postgres@localhost:5432/postgres', 'postgresql://postgres@127.0.0.1:54349/postgres',
      'postgres://u:p@[::1]:5432/db', 'postgres:///postgres?host=/var/run/postgresql', 'postgres://postgres@db-test:5432/x'])
      expect(testDatabaseVerdict(url), url).toEqual({ ok: true })
  })

  it('refuses a Supabase database or pooler host, whatever the case, port or trailing dot', () => {
    for (const url of ['postgresql://postgres:pw@db.abcdefghijklmnop.supabase.co:5432/postgres',
      'postgres://postgres.abcdefghijklmnop:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
      'postgres://postgres@pooler.supabase.com/postgres', 'postgres://postgres@DB.ABC.SUPABASE.CO/postgres',
      'postgres://postgres@db.abc.supabase.co./postgres', 'postgres://postgres@supabase.co/postgres'])
      expect(refused(url), url).toBe(true)
  })

  it('names the Supabase host in the reason', () => {
    const v = testDatabaseVerdict('postgres://u:p@db.abc.supabase.co:5432/postgres')
    expect(v).toEqual({ ok: false, reason: expect.stringContaining('db.abc.supabase.co') })
  })

  it('refuses a Supabase host hidden in a host list, a host or hostaddr parameter, or percent-encoding', () => {
    for (const url of ['postgres://u@localhost:5432,db.abc.supabase.co:5432/postgres',
      'postgres://u@localhost/postgres?host=db.abc.supabase.co', 'postgres://u@localhost/postgres?ho%73t=db.abc.supabase.co',
      'postgres://u@localhost/postgres?sslmode=require&hostaddr=x.pooler.supabase.com',
      'postgres://u@%64b.abc.supabase.co/postgres', 'postgres://u:p%40ss@db.abc.supabase.co/postgres'])
      expect(refused(url), url).toBe(true)
  })

  it('refuses a pg_service.conf service, whose host it cannot see', () => {
    expect(refused('postgres:///postgres?service=prod')).toBe(true)
    expect(refused('postgres:///postgres?servic%65=prod')).toBe(true)
    expect(refused('postgres://u@localhost/postgres?sslmode=disable&SERVICE=prod')).toBe(true)
  })

  it('refuses a missing or non-PostgreSQL URL', () => {
    for (const url of [undefined, '', 'https://abc.supabase.co', 'mysql://localhost/db']) expect(refused(url), String(url)).toBe(true)
  })

  it('does not take a lookalike for Supabase', () => {
    for (const url of ['postgres://u@notsupabase.co/db', 'postgres://u@supabase.co.example.org/db', 'postgres://supabase.co@localhost/db'])
      expect(testDatabaseVerdict(url), url).toEqual({ ok: true })
  })
})

describe('urlHosts', () => {
  it('reads every host libpq would try', () => {
    expect(urlHosts('postgres://u:p@h1:5432,[::1]:6432,h3/db?host=h4,h5&sslmode=disable')).toEqual(['h1', '::1', 'h3', 'h4', 'h5'])
  })

  it('reads none for a Unix socket default', () => {
    expect(urlHosts('postgres:///db')).toEqual([])
  })
})

// Puts the previous Worker version (the client) back with `npx wrangler@4 rollback`, but only while the kiosk is online
// with an empty outbox (rollback-guard.ts). Database migrations are not rolled back.
// Needs VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local, and wrangler signed in as for `npm run deploy`.
import { spawnSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'
import { rollbackVerdict, type DeviceRow } from './rollback-guard.ts'

loadEnv()
const sb = createClient(process.env.VITE_SUPABASE_URL ?? '', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
})

let rows: DeviceRow[]
try {
  const { data, error } = await sb.from('devices').select('id, kind, last_seen, pending')
  if (error) throw new Error(error.message)
  rows = data
} catch (e) {
  console.error(`Не удалось прочитать состояние киоска из Supabase (${e instanceof Error ? e.message : String(e)}).`)
  console.error('Без него неизвестно, есть ли в киоске неотправленные заказы. Откат не выполнен.')
  process.exit(1)
}

const verdict = rollbackVerdict(rows, new Date())
if (!verdict.ok) {
  for (const r of verdict.reasons) console.error(`• ${r}`)
  console.error('Откат не выполнен. Повторите, когда киоск на связи и все заказы отправлены.')
  process.exit(1)
}

console.log('Киоск на связи, неотправленных заказов нет. Возвращаю предыдущую версию приложения…')
// one command string: on Windows npx is a .cmd, which needs a shell
const run = spawnSync('npx --yes wrangler@4 rollback', { stdio: 'inherit', shell: true })
process.exit(run.status ?? 1)

// Builds the client and publishes it to Cloudflare Workers (wrangler.jsonc), unless the build would not start (deploy-guard.ts).
// Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local, and wrangler signed in.
import { spawnSync } from 'node:child_process'
import { loadEnv } from 'vite'
import { deployLacks } from './deploy-guard.ts'

const lacks = deployLacks(loadEnv('production', process.cwd(), 'VITE_')) // the same files, in the same order, as the build reads
if (lacks.length) {
  console.error(`В .env.local нет ${lacks.join(' и ')} или значение неверное (образец: .env.example).`)
  console.error('С такой сборкой киоск не запустится. Ничего не опубликовано.')
  process.exit(1)
}
// one command string: on Windows npm and npx are .cmd files, which need a shell
const run = spawnSync('npm run build && npx --yes wrangler@4 deploy', { stdio: 'inherit', shell: true })
process.exit(run.status ?? 1)

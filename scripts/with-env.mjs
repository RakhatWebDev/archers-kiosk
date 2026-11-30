import { spawnSync } from 'node:child_process'

process.loadEnvFile('.env.local')
const r = spawnSync(process.argv.slice(2).join(' '), { stdio: 'inherit', shell: true })
process.exit(r.status ?? 1)

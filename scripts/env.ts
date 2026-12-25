let loaded = false

export function loadEnv(): void {
  if (loaded) return
  process.loadEnvFile('.env.local')
  loaded = true
}

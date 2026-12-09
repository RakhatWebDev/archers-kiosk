// The end-to-end spec (npm run test:e2e): Chromium against the vite dev server's #/dev-kiosk, which runs on the
// in-memory fake DB (src/dev/fakeDb.ts). The VITE_SUPABASE_* values are placeholders: no request reaches Supabase.
import { defineConfig } from '@playwright/test'

const PORT = 5199

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 820, height: 1180 },   // the iPad in portrait
    trace: 'retain-on-failure',
    browserName: 'chromium',
    // a Chromium installed elsewhere (e.g. a preinstalled one): CI uses its own from `npx playwright install`
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    // --bypass-lock: a dev server already running for this project (npm run dev), or the last run's still shutting
    // down, must not stop the spec; --strictPort still refuses a taken port
    command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,   // always this config's server, with the placeholder env below
    timeout: 60_000,
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:9', VITE_SUPABASE_ANON_KEY: 'e2e-placeholder' },
  },
})

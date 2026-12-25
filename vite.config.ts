/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Cloudflare builds a repository linked to a Worker on every push to main and publishes the result, here without the keys
// of the database and before its migrations. The shop's kiosk changes only by npm run deploy, so that build stops.
if (process.env.WORKERS_CI) throw new Error('Живой киоск публикует только npm run deploy (README, Deploy). Сборка остановлена, на сайте ничего не изменилось.')

// https://vite.dev/config/
// A Vercel preview of a claude/* branch opens the kiosk on the in-memory fake (src/dev), with no sign-in, so the owner
// can try the work on any device and no order reaches the shop. Production and every other branch never carry it.
const demo = process.env.VERCEL_ENV === 'preview' && !!process.env.VERCEL_GIT_COMMIT_REF?.startsWith('claude/')

// Out of /assets/, which the service worker keeps whole and never prunes: the splash films (src/next/rolik; it would also
// answer a player that asks for a part of a film with all of it), and the 20 MB that cut a drink out of its photo.
const assetFileNames = ({ names: [name = ''] }: { names: string[] }) =>
  `${name.endsWith('.mp4') ? 'rolik' : /\.(wasm|onnx)$/.test(name) ? 'vyrez' : 'assets'}/[name]-[hash][extname]`

export default defineConfig(({ command }) => ({
  define: { __DEMO__: JSON.stringify(demo), __FAKE__: JSON.stringify(demo || command === 'serve') },
  plugins: [react(), tailwindcss()],
  build: { rolldownOptions: { output: { assetFileNames } } },
  // the admin's worker that cuts a drink out of its photo (src/admin/cutout)
  worker: { format: 'es', rolldownOptions: { output: { assetFileNames } } },
  optimizeDeps: { exclude: ['onnxruntime-web', '@jsquash/webp'] }, // both find their .wasm beside themselves
  // host: true lets a phone on the same Wi-Fi open the dev server
  server: { host: true },
  preview: { host: true },
  // prototype/ is the approved static motion prototype kept for the port; its own node tests are not app tests.
  // e2e/ is Playwright's (npm run test:e2e), not vitest's.
  test: { exclude: ['**/node_modules/**', 'prototype/**', 'e2e/**'] },
}))

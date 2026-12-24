/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// A Vercel preview of a claude/* branch opens the kiosk on the in-memory fake (src/dev), with no sign-in, so the owner
// can try the work on any device and no order reaches the shop. Production and every other branch never carry it.
const demo = process.env.VERCEL_ENV === 'preview' && !!process.env.VERCEL_GIT_COMMIT_REF?.startsWith('claude/')

export default defineConfig(({ command }) => ({
  define: { __DEMO__: JSON.stringify(demo), __FAKE__: JSON.stringify(demo || command === 'serve') },
  plugins: [react(), tailwindcss()],
  // The splash films (src/next/rolik) stay out of /assets/: the service worker keeps that folder whole, and it answers a
  // player that asks for a part of a film with all of it.
  build: { rolldownOptions: { output: { assetFileNames: ({ names }) => (names[0]?.endsWith('.mp4') ? 'rolik/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]') } } },
  // host: true lets a phone on the same Wi-Fi open the dev server
  server: { host: true },
  preview: { host: true },
  // prototype/ is the approved static motion prototype kept for the port; its own node tests are not app tests.
  // e2e/ is Playwright's (npm run test:e2e), not vitest's.
  test: { exclude: ['**/node_modules/**', 'prototype/**', 'e2e/**'] },
}))

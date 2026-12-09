/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // host: true lets a phone on the same Wi-Fi open the dev server
  server: { host: true },
  preview: { host: true },
  // prototype/ is the approved static motion prototype kept for the port; its own node tests are not app tests.
  // e2e/ is Playwright's (npm run test:e2e), not vitest's.
  test: { exclude: ['**/node_modules/**', 'prototype/**', 'e2e/**'] },
})

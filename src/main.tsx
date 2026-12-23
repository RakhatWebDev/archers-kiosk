import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './ErrorBoundary.tsx'
import { reportError } from './sync'
import { startDemo } from './dev/demo'

if (__DEMO__) startDemo()

addEventListener('error', (e) => reportError(e.error ?? e.message, 'window'))
addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'))

// The offline start (public/sw.js). Production only: in dev a worker would sit between Vite and its modules.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      // What this load fetched before the worker took over (photos, fonts): the worker saves what it would have.
      .then((reg) => reg.active?.postMessage({ warm: performance.getEntriesByType('resource').map((r) => r.name) }))
      .catch(() => {}) // no worker (private mode, blocked storage): the kiosk still runs, only not offline
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

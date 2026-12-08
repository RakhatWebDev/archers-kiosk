import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './ErrorBoundary.tsx'
import { reportError } from './sync'

addEventListener('error', (e) => reportError(e.error ?? e.message, 'window'))
addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

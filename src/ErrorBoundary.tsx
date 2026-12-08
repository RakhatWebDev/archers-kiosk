import { Component, type ReactNode } from 'react'
import { UI } from './data'
import { MENU_KEY } from './menuRows'
import { Mark } from './Drink'
import { reportError } from './sync'

/** A render crash shows a branded screen, drops the menu cache (a bad cache may be the cause) and reloads. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  componentDidCatch(error: unknown) {
    reportError(error, 'render')
    // The only removal: the outbox (ak.outbox.v1) holds accepted orders and must survive.
    try { localStorage.removeItem(MENU_KEY) } catch { /* storage blocked: the reload still helps */ }
    // Reload only once the page is reachable: offline with no saved page (no service worker yet), Safari shows its
    // offline page, which nobody can leave under Guided Access.
    setInterval(() => fetch(location.pathname, { cache: 'no-store' }).then((r) => r.ok && location.reload()).catch(() => {}), 5000)
  }

  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <div className="h-dvh flex flex-col items-center justify-center gap-6 px-6 text-center bg-bg text-ink font-ui">
        <Mark className="w-20 text-primary" />
        {(['kk', 'ru', 'en'] as const).map((l) => (
          <p key={l} lang={l} className="font-display text-xl md:text-2xl">{UI.crash[l]}</p>
        ))}
      </div>
    )
  }
}

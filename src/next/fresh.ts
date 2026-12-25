// A new build reaches an open page by itself, as on the kiosk in the shop (Kiosk.tsx): while nobody is ordering, the page
// asks now and then which bundle index.html names, and loads itself again when it is another one.
import { useEffect } from 'react'

const ASK_MS = 5 * 60_000

export function useFreshBuild(idle: boolean) {
  useEffect(() => {
    if (!idle) return
    const mine = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')
    if (!mine) return // dev server: no hashed bundle
    let live = true
    const iv = setInterval(() => {
      fetch(location.pathname, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((html) => {
        const next = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1]
        if (live && next && next !== mine) location.reload()
      }).catch(() => {}) // offline: next time
    }, ASK_MS)
    return () => { live = false; clearInterval(iv) }
  }, [idle])
}

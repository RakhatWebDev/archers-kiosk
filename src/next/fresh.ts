// A new build reaches an open page by itself, as on the kiosk in the shop (Kiosk.tsx): while nobody is ordering, the page
// asks now and then which bundle index.html names, and loads itself again when it is another one.
import { useEffect } from 'react'
import { build, published } from '../build'

const ASK_MS = 5 * 60_000

export function useFreshBuild(idle: boolean) {
  useEffect(() => {
    if (!idle) return
    const mine = build()
    if (mine === 'dev') return // dev server: no hashed bundle
    let live = true
    const iv = setInterval(() => void published().then((next) => { if (live && next && next !== mine) location.reload() }), ASK_MS)
    return () => { live = false; clearInterval(iv) }
  }, [idle])
}

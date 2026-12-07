// One rAF loop that sleeps while the page is hidden or `el` is off screen (a kiosk runs all day).
// tick(dt) gets seconds, clamped to 50 ms so a wake-up never jumps. `fps` caps the ambient rate: slow, soft motion
// at 30 fps looks the same and halves the all-day cost; boost(ms) lifts the cap for a reaction to a finger.

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export type Loop = { stop(): void; boost(ms: number): void }

export function loop(el: Element, tick: (dt: number) => void, fps = 0): Loop {
  const gap = fps ? 1000 / fps - 4 : 0 // ms between ticks, minus rAF jitter
  let raf = 0
  let last = 0
  let onScreen = true
  let dead = false
  let fastUntil = 0
  function frame(now: number) {
    raf = 0 // this id has fired: a stop() inside tick() finds nothing to cancel, and the check below sees it
    if (gap && now >= fastUntil && now - last < gap) {
      raf = requestAnimationFrame(frame)
      return
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    tick(dt)
    if (!dead && onScreen && !document.hidden) raf = requestAnimationFrame(frame)
  }
  function sync() {
    const run = !dead && onScreen && !document.hidden
    if (run && !raf) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    } else if (!run && raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
  const io = new IntersectionObserver((es) => {
    onScreen = es[es.length - 1].isIntersecting
    sync()
  })
  io.observe(el)
  document.addEventListener('visibilitychange', sync)
  sync()
  return {
    stop() {
      dead = true
      sync()
      io.disconnect()
      document.removeEventListener('visibilitychange', sync)
    },
    boost(ms) {
      fastUntil = performance.now() + ms
    },
  }
}

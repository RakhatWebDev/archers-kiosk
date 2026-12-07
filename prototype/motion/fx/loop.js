// Ported from the kiosk's src/fx/loop.ts. One rAF loop that sleeps while the page is hidden or `el` is off screen.
// tick(dt) gets seconds, clamped to 50 ms so a wake-up never jumps. `fps` caps the ambient rate; boost(ms) lifts the cap.
export { reduced } from '../core/motion.js';

export function loop(el, tick, fps = 0) {
  const gap = fps ? 1000 / fps - 4 : 0;
  let raf = 0, last = 0, onScreen = true, dead = false, fastUntil = 0;
  function frame(now) {
    if (dead) { raf = 0; return; }
    if (gap && now >= fastUntil && now - last < gap) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    tick(dt);
    raf = dead ? 0 : requestAnimationFrame(frame); // tick may have called stop()
  }
  function sync() {
    const run = !dead && onScreen && !document.hidden;
    if (run && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  const io = new IntersectionObserver((es) => {
    onScreen = es[es.length - 1].isIntersecting;
    sync();
  });
  io.observe(el);
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    stop() {
      dead = true;
      sync();
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
    },
    boost(ms) { fastUntil = performance.now() + ms; },
  };
}

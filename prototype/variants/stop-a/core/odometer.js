// Rolling number (ported from ../signature/fx/odometer.js): each digit is a strip 0-9,0-9 moved with translateY by a
// CSS transition, so a second change mid-roll retargets from where it is. A rising number rolls up, a falling one down,
// through the 9|0 seam when it has to. The ones roll first, each next digit 30 ms later (m4 spec: 420 ms, 30 ms stagger).
//   const price = odometer(el, { value: 1290, suffix: ' ₸' })
//   price.set(1440)                    // rolls (reduced motion: swaps with a 150 ms fade)
//   price.set(1440, { instant: true }) // the shell's default
// CSS: .odo* in styles.css. The format is the kiosk's tenge(): a narrow no-break space between thousands.
import { reduced } from './motion.js';

const NNBSP = ' ';
const mk = (cls, text) => {
  const e = document.createElement('span');
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export function odometer(el, { value = 0, suffix = '', min = 1 } = {}) {
  const cols = []; // index 0 = ones; { col, strip, p }: p is the cell the strip rests on, 0-19
  const seps = [];
  let cur = null;
  el.classList.add('odo');
  el.textContent = '';
  const digits = mk('odo-digits');
  digits.setAttribute('aria-hidden', 'true');
  el.append(digits);
  if (suffix) {
    const s = mk('odo-suffix', suffix);
    s.setAttribute('aria-hidden', 'true');
    el.append(s);
  }

  function place(c, p, instant) {
    c.p = p;
    if (instant) c.strip.classList.add('odo-now');
    c.strip.style.transform = `translateY(${-p * 5}%)`;
    if (instant) { void c.strip.offsetWidth; c.strip.classList.remove('odo-now'); }
  }
  function addCol() {
    const i = cols.length;
    if (i && i % 3 === 0) {
      const sep = mk('odo-sep is-off', NNBSP);
      digits.prepend(sep);
      seps.push(sep);
    }
    const c = { col: mk('odo-col is-off'), strip: mk('odo-strip'), p: 0 };
    for (let d = 0; d < 20; d++) c.strip.append(mk('', String(d % 10)));
    c.strip.style.transitionDelay = `${i * 30}ms`;
    // after a roll through the seam the strip rests in its second decade: step back to the same digit in the first
    c.strip.addEventListener('transitionend', () => { if (c.p > 9) place(c, c.p - 10, true); });
    c.col.append(c.strip);
    digits.prepend(c.col);
    cols.push(c);
  }
  function roll(c, d, up) {
    const now = c.p % 10;
    if (d === now) return;
    let p;
    if (up) {
      p = c.p - now + d + (d < now ? 10 : 0);
      if (p > 19) { place(c, c.p - 10, true); p -= 10; } // shortcut: a second seam inside one roll snaps; read the live matrix if it ever shows
    } else {
      p = c.p - now + d - (d > now ? 10 : 0);
      if (p < 0) { place(c, c.p + 10, true); p += 10; }
    }
    place(c, p, false);
  }

  function set(v, o = {}) {
    v = Math.max(0, Math.round(v));
    if (v === cur) return;
    const calm = reduced();
    const up = cur === null || v > cur;
    const instant = !!o.instant || calm;
    cur = v;
    let s = String(v);
    while (s.length < min) s = '0' + s;
    while (cols.length < s.length) addCol();
    for (let i = 0; i < cols.length; i++) {
      const on = i < s.length;
      const d = on ? Number(s[s.length - 1 - i]) : 0;
      cols[i].col.classList.toggle('is-off', !on);
      if (instant) place(cols[i], d, true);
      else roll(cols[i], d, up);
    }
    seps.forEach((sep, k) => sep.classList.toggle('is-off', s.length <= 3 * (k + 1)));
    el.setAttribute('aria-label', v.toLocaleString('ru-RU') + suffix);
    if (calm && !o.instant) el.animate({ opacity: [0.2, 1] }, { duration: 150, easing: 'ease-out' });
  }

  set(value, { instant: true });
  return { set, get value() { return cur; }, el };
}

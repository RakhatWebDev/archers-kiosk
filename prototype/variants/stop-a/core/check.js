// Self-check of the core maths: open /motion/?check and read the console (one line: «core check: ok» or the failures).
import { SPRING, spring } from './motion.js';
import { project, rubberband, band, snap } from './gesture.js';
import { odometer } from './odometer.js';
import * as D from '../data.js';

export function check() {
  const bad = [];
  const ok = (c, msg) => { if (!c) bad.push(msg); };
  const near = (a, b, e = 1) => Math.abs(a - b) <= e;
  ok(near(SPRING.touch.k, 632) && near(SPRING.touch.c, 50), 'касание k≈632 c≈50');
  ok(near(SPRING.settle.k, 247) && near(SPRING.settle.c, 25), 'посадка k≈247 c≈25');
  ok(near(SPRING.throw.k, 322) && near(SPRING.throw.c, 27), 'бросок k≈322 c≈27');
  for (const [name, sp] of Object.entries(SPRING)) {
    const s = { x: 0, v: 0 };
    let peak = 0;
    for (let i = 0; i < 240 * 2; i++) { spring(s, 1, sp.k, sp.c, 1 / 240); peak = Math.max(peak, s.x); }
    ok(near(s.x, 1, 0.001), `${name} settles in 2 s`);
    ok(name === 'touch' ? peak < 1.001 : peak > 1.001 && peak < 1.2, `${name} overshoot ${peak.toFixed(3)}`);
  }
  ok(near(project(1000), 499, 1), 'project(1000 px/s) ≈ 499 px');
  ok(rubberband(1e6, 300) < 300 && near(rubberband(1, 300), 0.55, 0.01), 'rubberband: c at first, never past dim');
  ok(band(50, 0, 100, 300) === 50 && band(-50, 0, 100, 300) < 0 && band(-50, 0, 100, 300) > -50, 'band passes inside, resists outside');
  ok(snap([0, 100, 200], 40, 0) === 0 && snap([0, 100, 200], 40, 400) === 200, 'snap uses the projected position');
  ok(D.unitPrice({ pid: 'latte', size: 1, mods: ['s-vanilla', 'm-oat'] }) === 1390 + 150 + 690, 'unit price');
  ok(D.toggleMod(['m-oat'], 'm-coco').join() === 'm-coco', 'milk is single choice');
  ok(D.toggleMod(['s-vanilla', 's-caramel'], 's-hazel').join() === 's-caramel,s-hazel', 'syrup: two, oldest drops');
  ok(D.drinks(1) === '1 напиток' && D.drinks(3) === '3 напитка' && D.drinks(11) === '11 напитков', 'drinks()');
  const el = document.createElement('span');
  const o = odometer(el, { value: 1980, suffix: ' ₸' });
  o.set(2080, { instant: true });
  ok(el.getAttribute('aria-label').replace(/\s/g, '') === '2080₸' && el.querySelectorAll('.odo-col:not(.is-off)').length === 4, 'odometer 1980 → 2080');
  console[bad.length ? 'error' : 'log'](bad.length ? `core check: FAILED ${bad.join(' · ')}` : 'core check: ok');
  return bad;
}

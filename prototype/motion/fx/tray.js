// tray · «Далее» grows into the panel «Как вас зовут?» (Benji Taylor's «Family Values» dynamic tray).
//
//   import { tray } from './tray.js'      (copied from archers-wow/lab/tray; motion's additions: button may be a getter,
//                                          open({ instant }), kill(), the .tray-scrim / .tray-skin classes for z-order)
//   const t = tray({ button: () => next, panel: details, behind: cart })   // button: an element, or a function returning
//   next.onclick = t.open;  back.onclick = t.close;   // both interrupt each other at any point   (the current one: the
//   t.open({ instant: true })                         // arrive open (no motion)                    cart is re-rendered)
//   t.kill()                                          // gone at once (the order left for the Show, a reset)
//   t.isOpen                                         // true from open() until close()
//
// panel: a direct child of a positioned container (the stage), placed where it rests when open (e.g. position:absolute;
// left:0; right:0; bottom:0), visibility:hidden in CSS, with its real background and corner radius in CSS: the tray
// reads them and paints them on its own skin. behind: what recedes (the cart screen). button: the «Далее» it grows from.
// Change the panel's content at any time: a ResizeObserver springs its height (content added above or below glides).
//
// How (reads at open() and in the ResizeObserver only; animation frames write only):
//   skin     one div over the container, the panel's colour, clip-path: inset(… round …) from the button's rect and
//            radius to the panel's rect and radii (exact corners at every size, no counter-scaling); colour lerped too.
//   label    a clone of the button's face rides the skin's top edge and fades out in the first fifth.
//   panel    the real content rides the skin's top edge (translateY) and fades in from ~30 % (transform/opacity).
//            The skin's sides and bottom reach the panel's by p = .4, so the (unclipped) content never shows past them.
//   behind   scale 1 → .96 from its top, under a night scrim 0 → .32 (opacity). behind is inert while open.
//   spring   one «посадка» runSpring p 0 ↔ 1 drives all of it; open/close re-seed it from the drawn value and its
//            velocity, so Back mid-expand turns the motion around without a jump. A second «посадка» spring moves the
//            panel's top edge when its content changes height. While it closes the (transparent) button takes taps
//            again, so «Далее» mid-collapse reopens it.
//   layers   behind, scrim, skin, label, panel: 5; will-change only while moving.
//   reduced  the skin takes the panel's rect at once, behind stays put; skin, scrim and panel crossfade 200 ms
//            (motion.js tween, interruptible).
import { SPRING, runSpring, reduced, clamp, lerp, tween } from '../core/motion.js';

const rgb = (s) => (s.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
const pos = (v) => Math.max(0, v);

export function tray({ button: btn, panel, behind, spring = SPRING.settle }) {
  const box = panel.parentElement;
  let button = null; // the «Далее» of this open (read at setup)
  const mk = (css, cls) => {
    const e = document.createElement('div');
    e.className = cls;
    e.setAttribute('aria-hidden', 'true');
    e.style.cssText = `position:absolute;inset:0;visibility:hidden;pointer-events:none;${css}`;
    return e;
  };
  const scrim = mk('background:rgb(26 15 18 / .32);opacity:0', 'tray-scrim');
  const skin = mk('', 'tray-skin');
  panel.before(scrim, skin);
  panel.inert = true;

  let want = 0, shown = false, rm = false;
  let pv = 0, p = null, tp = null; // drawn progress, its spring, the top edge's spring
  let A, B, W, H, rA, rT, rB, cA, cB, label = null, layoutTop = 0;

  function setup() {
    shown = true;
    button = typeof btn === 'function' ? btn() : btn;
    const k = box.getBoundingClientRect().width / box.offsetWidth || 1;
    const o = box.getBoundingClientRect(), r = button.getBoundingClientRect();
    const x = (v) => (v - o.left) / k - box.clientLeft, y = (v) => (v - o.top) / k - box.clientTop;
    A = { l: x(r.left), t: y(r.top), r: x(r.right), b: y(r.bottom) };
    W = box.clientWidth;
    H = box.clientHeight;
    const bs = getComputedStyle(button), ps = getComputedStyle(panel);
    rA = parseFloat(bs.borderTopLeftRadius);
    rT = parseFloat(ps.borderTopLeftRadius);
    rB = parseFloat(ps.borderBottomLeftRadius);
    cA = rgb(bs.backgroundColor);
    cB = rgb(ps.backgroundColor);
    skin.style.backgroundColor = ps.backgroundColor;
    layoutTop = panel.offsetTop;
    B = { l: panel.offsetLeft, r: panel.offsetLeft + panel.offsetWidth, b: layoutTop + panel.offsetHeight };

    label = button.cloneNode(true);
    label.removeAttribute('id');
    label.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    label.setAttribute('aria-hidden', 'true');
    label.inert = true;
    label.style.cssText += `;position:absolute;margin:0;left:${A.l}px;top:${A.t}px;width:${A.r - A.l}px;height:${A.b - A.t}px;min-height:0;` +
      'background:transparent;border-color:transparent;box-shadow:none;transition:none;pointer-events:none;visibility:visible;will-change:transform,opacity';
    skin.after(label);

    rm = reduced();
    for (const e of [skin, scrim, panel]) e.style.visibility = 'visible';
    skin.style.opacity = rm ? '0' : '1';
    scrim.style.opacity = panel.style.opacity = '0';
    panel.style.background = 'transparent'; // the skin paints it
    panel.style.willChange = behind.style.willChange = 'transform, opacity';
    behind.style.transformOrigin = '50% 0';
    button.style.opacity = '0'; // stays hit-testable: a tap mid-collapse reopens
  }

  function teardown() {
    shown = false;
    tp?.stop();
    tp = null;
    label?.remove();
    label = null;
    for (const e of [skin, scrim]) e.style.visibility = 'hidden';
    for (const pr of ['visibility', 'background', 'transform', 'opacity', 'willChange']) panel.style[pr] = '';
    for (const pr of ['transform', 'transformOrigin', 'willChange']) behind.style[pr] = '';
    panel.style.pointerEvents = '';
    button.style.opacity = '';
    if (panel.contains(document.activeElement) || document.activeElement === document.body) button.focus({ preventScroll: true });
  }

  function draw() {
    const P = pv, q = clamp(P, 0, 1), T = tp ? tp.value : layoutTop;
    const e = clamp(P / 0.4, 0, 1); // sides and bottom first: clipping the content instead costs frames
    const t = lerp(A.t, T, P), b = lerp(A.b, B.b, e), l = lerp(A.l, B.l, e), r = lerp(A.r, B.r, e);
    const rt = pos(lerp(rA, rT, q)), rb = pos(lerp(rA, rB, q));
    skin.style.clipPath = `inset(${pos(t)}px ${pos(W - r)}px ${pos(H - b)}px ${pos(l)}px round ${rt}px ${rt}px ${rb}px ${rb}px)`;
    if (cA.some((v, i) => v !== cB[i])) {
      const c = clamp(P * 1.6, 0, 1);
      skin.style.backgroundColor = `rgb(${cA.map((v, i) => Math.round(lerp(v, cB[i], c))).join(' ')})`;
    }
    panel.style.transform = `translateY(${t - layoutTop}px)`;
    if (label) label.style.transform = `translate(${(l + r - A.l - A.r) / 2}px,${t - A.t}px)`;
    if (rm) return; // reduced: nothing moves, the crossfade is all
    behind.style.transform = `scale(${1 - 0.04 * q})`;
    panel.style.opacity = clamp((P - 0.3) / 0.45, 0, 1);
    if (label) label.style.opacity = clamp(1 - P / 0.22, 0, 1);
    scrim.style.opacity = q;
  }

  /** Spring p toward `to`, seeded with the drawn value and velocity (so a reversal keeps its momentum). */
  function go(to) {
    rm = reduced();
    if (rm) {
      p?.stop();
      p = null;
      pv = to;
      if (to) draw();
      if (label) label.style.cssText += ';opacity:0;will-change:auto';
      panel.style.willChange = behind.style.willChange = '';
      const end = String(to);
      tween(skin, { opacity: end }, { duration: 200 });
      tween(scrim, { opacity: end }, { duration: 200 });
      const a = tween(panel, { opacity: end }, { duration: 200 });
      if (!to) (a ? a.finished : Promise.resolve()).then(() => want === 0 && shown && teardown(), () => {});
      return;
    }
    const v = p ? p.velocity : 0;
    p?.stop();
    p = runSpring({ from: pv, v, to, spring, onUpdate: (x) => { pv = x; draw(); }, onRest: rest });
  }

  function rest(x) {
    if (x === 0 && want === 0) teardown();
    else if (x === 1) { // crisp at rest
      panel.style.willChange = behind.style.willChange = '';
      if (label) label.style.willChange = '';
    }
  }

  function open({ instant = false } = {}) {
    if (want === 1) return;
    want = 1;
    if (!shown) setup();
    panel.style.willChange = behind.style.willChange = 'transform, opacity';
    panel.inert = false;
    panel.style.pointerEvents = '';
    behind.inert = true;
    if (instant) { // arrive open: the last frame of the open, drawn once
      p?.stop();
      p = null;
      pv = 1;
      rm = reduced();
      if (rm) for (const e of [skin, scrim, panel]) e.style.opacity = '1';
      draw();
      if (label) label.style.opacity = '0';
      rest(1);
    } else go(1);
    // the panel itself, not its first button: a laptop's Enter after typing must not press «Назад»
    if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
  }

  function close() {
    if (want === 0 || !shown) return;
    want = 0;
    panel.inert = true;
    panel.style.pointerEvents = 'none'; // taps fall through to the cart (and its «Далее»)
    behind.inert = false;
    panel.style.willChange = behind.style.willChange = 'transform, opacity';
    go(0);
  }

  /** Gone at once, nothing animates (the screen moved on). */
  function kill() {
    if (!shown) return;
    want = 0;
    p?.stop();
    p = null;
    pv = 0;
    for (const e of [skin, scrim, panel]) for (const a of e.getAnimations()) a.cancel(); // reduced's crossfades
    panel.inert = true;
    behind.inert = false;
    skin.style.clipPath = skin.style.opacity = scrim.style.opacity = '';
    teardown();
  }

  // the panel's height changed (content added/removed): its top edge springs to the new place
  new ResizeObserver(() => {
    const nt = panel.offsetTop;
    if (!shown) return;
    if (nt === layoutTop) return;
    const cur = tp ? tp.value : layoutTop;
    layoutTop = nt;
    B.b = nt + panel.offsetHeight;
    if (rm) { tp?.stop(); tp = null; }
    else if (tp) tp.to(nt);
    else tp = runSpring({ from: cur, to: nt, spring, onUpdate: draw });
    draw(); // now, before paint: the new layout must not show for a frame at the stale offset
  }).observe(panel);

  return { open, close, kill, get isOpen() { return want === 1; }, get shown() { return shown; } };
}

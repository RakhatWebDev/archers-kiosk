// bow v2 «Прицел» as one module (copied from archers-wow/bow/v2/aim.js; the motion prototype's additions: `reveal`, bind()).: grab the arrow, pull it back in any direction like a slingshot, let go.
// The string follows the finger (rubber band past 60% of the reach, 8 notches, a 0.7 px tremble near full), a dotted arc
// to the target re-solves every frame, the bow turns to aim. Release: the string twangs back, sparks fan off the grip,
// the arrow flies the arc (aim-assist: it always ends in the bullseye), hit-stop, shake, quiver, a close-up of the roundel.
//   after release (ms)  0 onShot · flight F = 450–650 (harder pull = faster) · F impact → onLand, 70 hit-stop ·
//   F+70 shake, quiver, ripples, camera punch-in to 1.6× · F+560 onDone: the guest ending takes over `world`.
// Short pull (< 40 px) snaps back, nothing sent. A plain tap on the confirm button draws and shoots by itself; a keyboard /
// VoiceOver activation of it (click with detail 0) does the same. A ghost finger shows the pull twice, then rests 6 s.
// Reduced motion: the string still follows the finger (it is the finger), but no tremble, sparks, march, ghost, flight or
// camera: the arrow is shown in the target and onDone comes at 700 ms with { calm: true }.
//
// API (replaces motion/fx/arrow.js in m8; one instance per details screen, or one reused through reset()):
//   const aim = createAim({
//     stage,     // the 820×1180 kiosk element (its only transform is scale): world + ghost are appended to it
//     surface,   // the details screen: pointer listeners and capture live here, so overlays above it (the ending, the
//                //   barista's confirmation, the idle dialog) never reach the bow. It gets .aim-surface (touch-action none).
//     confirm,   // «Подтвердить заказ»: a tap on it shoots by itself; while it is :disabled nothing can be drawn
//     dim: [],   // elements that step back (opacity) while the string is drawn: the form, the footer
//     hint,      // optional: gets .is-off after the shot, back on reset()
//     label,     // the chip under the target, e.g. 'Айгерим · 4 020 ₸' (aim.label(s) changes it)
//     texts,     // { pull, go, full } chip lines, for kk / en
//     logo,      // the roundel's url (motion: 'assets/logo-round.svg')
//     reduced,   // () => bool; also listens to the OS setting and window 'reducedchange' (motion/core/motion.js)
//     onShot({ calm }),                     // the release: the order is sent; nothing can cancel it now
//     onLand({ world, center, size }),      // the impact (F ms after release; at once when calm)
//     onDone({ world, center, size, calm }),// the close-up is done: show the guest ending; it may animate `world`
//   })
//   aim.reset()    the next order: clears the shot, hint back on, ghost re-armed. Until then the bow takes no input.
//   aim.fire()     the same as a tap on confirm (tours, keyboard)
//   aim.fit()      after the stage's scale changes (resize / rotation); re-allocates the canvas only if its size changed
//   aim.dispose()  removes listeners, timers, animations and the DOM it added
//   aim.world, aim.state ('idle' · 'aim' · 'auto' · 'cancel' · 'fly' · 'done'), aim.stats, aim.pull, aim.label(s)
//   aim.bind({ confirm, dim, hint, texts, label })   the details screen was re-rendered: the same bow, new nodes
//   reveal: true (motion's details screen, where the name keyboard fills the bow's area): at rest nothing is drawn, no
//     ghost; only a press on the confirm button brings the bow, arrow and target in (with the press's presence), and
//     dragging from the button takes the string over. Everything else is the sketch's behaviour.
// CSS: aim.css (classes .aim-*). z-order: --aim-z on .aim-world (default 4), ghost 5.

export const STAGE = { w: 820, h: 1180 };
export const C = { x: 490, y: 300 }, D = 300; // the target
export const G = { x: 330, y: 872 }; // the bow's grip
const L = 230, REST = 46, PULL = 190, MIN = 40, FAR = 0.8;
const BASE = Math.atan2(C.y - G.y, C.x - G.x);
const LOFT = -0.2; // the resting aim is a little above the line: the arrow falls into the target
const CLAMP = 0.95; // the aim never turns more than ±55° off the target: pull any way, it still goes up
const SEAM = Math.PI - 0.6; // a pull toward the target sits on the ±π seam: keep last frame's side there
const RANGE_TOP = 650, RANGE_BOT = 1040; // the grab zone round the bow
const STEP = 1 / 240;
const GP = 3000, GHOST_END = GP + 1850, GHOST_REST = 6000; // two pulls (the 2nd's fade ends at +1850), then 6 s of nothing
const OUT = 'cubic-bezier(.23,1,.32,1)';
const INK = '#F6EEE2', GOLD = '#C9A46A';
const TEXTS = { pull: 'Тяните дальше', go: 'Отпустите — заказ полетит', full: 'Отпустите!' };
const ARROW = '<svg viewBox="0 0 250 28"><path class="aim-vane" d="M17 14 L3 5.5 L27 5.5 L54 14 L27 22.5 L3 22.5 Z"/><path class="aim-edge" d="M14 14 H232"/><path class="aim-shaft" d="M14 14 H232"/><path class="aim-head" d="M250 14 L223 6 L229.5 14 L223 22 Z"/></svg>';

// ---- small maths ----
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const give = (u) => (u <= 0.6 ? u : 0.6 + 0.4 * Math.tanh(((u - 0.6) / 0.4) * 0.7)); // Bencho's rubber curve
const ungive = (g) => (g <= 0.6 ? g : 0.6 + (0.4 / 0.7) * Math.atanh(Math.min(0.999, (g - 0.6) / 0.4)));
const bez = (A, B, Cc, t) => { const m = 1 - t; return { x: m * m * A.x + 2 * m * t * B.x + t * t * Cc.x, y: m * m * A.y + 2 * m * t * B.y + t * t * Cc.y }; };
const bezD = (A, B, Cc, t) => ({ x: (1 - t) * (B.x - A.x) + t * (Cc.x - B.x), y: (1 - t) * (B.y - A.y) + t * (Cc.y - B.y) });
function spring(s, to, k, c, h) { s.v += (-k * (s.x - to) - c * s.v) * h; s.x += s.v * h; }
/** the arrow's place on its arc for flight time t (0..1): a kick, speed, then the last 4% is the head burying. */
const prog = (t) => (t < 0.9 ? (0.55 * (t / 0.9) + 0.45 * (t / 0.9) ** 2) * 0.96 : 0.96 + 0.04 * (1 - (1 - (t - 0.9) / 0.1) ** 2));
const mq = matchMedia('(prefers-reduced-motion: reduce)');

export function createAim({ stage, surface, confirm = null, dim = [], hint = null, label = '', texts = TEXTS, logo = 'logo-round.svg',
  reduced = () => mq.matches, reveal = false, onShot, onLand, onDone } = {}) {
  // ---- DOM ----
  const world = document.createElement('div');
  world.className = 'aim-world';
  world.setAttribute('aria-hidden', 'true');
  world.innerHTML = '<div class="aim-hit"><div class="aim-ripple"></div><div class="aim-ripple"></div><div class="aim-target">' +
    `<img class="aim-band" alt="" src="${logo}"><div class="aim-disc"></div><div class="aim-mid"></div><div class="aim-eye"></div>` +
    '<div class="aim-flash"></div><div class="aim-hole"></div></div></div><p class="aim-chip"><b></b><span></span></p>' +
    `<canvas class="aim-cv"></canvas><div class="aim-arrow"><div class="aim-q">${ARROW}</div></div>`;
  const ghostEl = document.createElement('div');
  ghostEl.className = 'aim-ghost';
  ghostEl.setAttribute('aria-hidden', 'true');
  stage.append(world, ghostEl);
  surface.classList.add('aim-surface');
  const q = (s) => world.querySelector(s);
  const hit = q('.aim-hit'), target = q('.aim-target'), chip = q('.aim-chip'), chipS = chip.lastChild, cv = q('.aim-cv');
  const arrow = q('.aim-arrow'), quiver = q('.aim-q'), head = q('.aim-head'), hole = q('.aim-hole');
  chip.firstChild.textContent = label;
  const ctx = cv.getContext('2d');

  // ---- state ----
  let state = 'idle';
  const pv = { x: 0, y: 0, vx: 0, vy: 0 }; // the drawn string (pull vector, stage px), sprung
  const tp = { x: 0, y: 0 }; // where the finger wants it
  const pr = { x: 0, v: 0 }; // presence: the target and the chip come in with the press
  let grab = null; // { id, x0, y0, t0, btn, dragged, moved }
  let box = { left: 0, top: 0 }, K = 1, dpr = 0;
  let autoD = 0, notch = 0, tickT = -1e9, glintT = -1e9, glinted = false, side = 1, tapped = false;
  let fly = null; // { t0, F, ang, d, snap, dots, calm }
  let sparks = [];
  let ghost = { on: false, t0: 0 }, ghostTimer = 0;
  let shotOnce = false, live = false;
  let raf = 0, last = 0, acc = 0;
  const anims = [], timers = [];
  const stats = { shots: 0, cancels: 0, taps: 0 };
  const T = (el, k, o) => { const a = el.animate(k, { fill: 'both', ...o }); anims.push(a); return a; };
  const later = (ms, f) => timers.push(setTimeout(f, ms));
  const toStage = (e) => ({ x: (e.clientX - box.left) / K, y: (e.clientY - box.top) / K });
  /** layers only while the string moves under a finger (off before the camera zooms: a 1× raster would go soft at 1.6×) */
  function setLive(on) {
    if (live === on) return;
    live = on;
    world.classList.toggle('is-live', on);
    // the dimmed form takes no touch while the string is drawn: a palm or a 2nd finger must not change the name or
    // «Здесь / С собой» of the order being sent (the pulling finger is captured on the surface, it keeps its moves)
    for (const n of dim) { n.style.willChange = on ? 'opacity' : ''; n.style.pointerEvents = on ? 'none' : ''; }
  }
  // ---- the canvas: each frame clears only the box the last one drew (a full clear repaints the whole 1640×2360
  // layer); in reveal mode nothing is drawn at rest, so the backing store exists only while the bow is out
  let bb = null, was = null; // this frame's drawn box, the last frame's (stage px)
  const ext = (x, y, r) => { bb[0] = Math.min(bb[0], x - r); bb[1] = Math.min(bb[1], y - r); bb[2] = Math.max(bb[2], x + r); bb[3] = Math.max(bb[3], y + r); };
  function alloc() { cv.width = Math.round(STAGE.w * dpr); cv.height = Math.round(STAGE.h * dpr); was = null; }
  function free() { if (reveal && cv.width) { cv.width = cv.height = 0; was = null; } }

  /** the aim angle for a pull vector: opposite the pull, clamped round the target, easing in from the resting aim. */
  function aimOf(v) {
    const m = Math.hypot(v.x, v.y);
    let d = LOFT;
    if (m >= 0.5) {
      const raw = angDiff(Math.atan2(-v.y, -v.x), BASE);
      if (Math.abs(raw) > SEAM) d = CLAMP * side; // finger noise on the seam must not swing the bow 109° a frame
      else { side = Math.sign(raw) || side; d = clamp(raw, -CLAMP, CLAMP); }
    }
    return BASE + LOFT + (d - LOFT) * Math.min(1, m / 30);
  }
  function pose(now, v = pv, drawn) {
    const ang = fly ? fly.ang : aimOf(v);
    const a = { x: Math.cos(ang), y: Math.sin(ang) };
    const d = drawn ?? Math.hypot(v.x, v.y);
    let nx = G.x - a.x * (REST + d), ny = G.y - a.y * (REST + d);
    const u = d / PULL;
    if (u > 0.9 && state === 'aim' && !reduced()) { const k = 0.7 * clamp((u - 0.9) / 0.1); nx += Math.sin(now * 0.06) * k; ny += Math.cos(now * 0.049) * k; }
    return { ang, a, d, u, nock: { x: nx, y: ny }, tip: { x: nx + a.x * L, y: ny + a.y * L } };
  }
  function arcFrom(p) {
    const P0 = p.tip, reach = Math.hypot(C.x - P0.x, C.y - P0.y) * 0.5;
    return { P0, P1: { x: P0.x + p.a.x * reach, y: P0.y + p.a.y * reach }, P2: C };
  }
  /** dots spaced evenly along the arc (arc length), each with its bezier parameter */
  function dotsOn(c, gap, phase) {
    const N = 64, pts = [{ t: 0, s: 0, ...c.P0 }];
    for (let i = 1; i <= N; i++) { const t = i / N, p = bez(c.P0, c.P1, c.P2, t), b = pts[i - 1]; pts.push({ t, s: b.s + Math.hypot(p.x - b.x, p.y - b.y), ...p }); }
    const len = pts[N].s, out = [];
    let j = 1;
    for (let s = 30 + phase; s < len - D / 2 + 20; s += gap) {
      while (pts[j].s < s) j++;
      const a = pts[j - 1], b = pts[j], f = (s - a.s) / (b.s - a.s || 1);
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, t: a.t + (b.t - a.t) * f, k: s / len });
    }
    return out;
  }

  // ---- the loop: runs only while something moves ----
  function run() { if (raf) return; if (!cv.width) alloc(); last = performance.now(); acc = 0; raf = requestAnimationFrame(frame); }
  function frame(now) {
    acc += Math.min(0.05, (now - last) / 1000); last = now;
    while (acc >= STEP) { step(STEP, now); acc -= STEP; }
    draw(now);
    raf = alive(now) ? requestAnimationFrame(frame) : 0;
    if (!raf && state === 'idle') free();
  }
  function alive(now) {
    if (state === 'done') return false;
    if (ghost.on) {
      if (now - ghost.t0 < GHOST_END) return true;
      ghostOff(); idleArm(GHOST_REST); // rests on a timer, not on rAF
    }
    if (state === 'aim' || state === 'auto') return true;
    if (state === 'fly') return !fly.calm && (now - fly.t0 < fly.F + 320 || sparks.length > 0 || Math.abs(fly.snap.x) > 0.05);
    const still = Math.hypot(pv.x, pv.y) < 0.05 && Math.hypot(pv.vx, pv.vy) < 0.5 && pr.x < 0.002 && Math.abs(pr.v) < 0.01;
    if (state === 'cancel' && still) {
      state = 'idle'; pv.x = pv.y = pv.vx = pv.vy = 0; pr.x = pr.v = 0; setLive(false); draw(now);
      idleArm(tapped ? 150 : 2000); // a plain tap on the bow: show how, now
    }
    return !still;
  }
  function step(h, now) {
    const following = state === 'aim' || state === 'auto' || (ghost.on && ghostPressed(now));
    if (state === 'fly') {
      spring(fly.snap, 0, 900, 19.2, h); // released: the string twangs past rest once and settles
    } else {
      if (state === 'auto' || (state === 'aim' && grab?.btn && !grab.dragged)) {
        autoD = Math.min(PULL * (state === 'auto' ? 0.78 : 0.86), autoD + PULL * 3.6 * h);
        const a = BASE + LOFT;
        tp.x = -Math.cos(a) * autoD; tp.y = -Math.sin(a) * autoD;
      } else if (ghost.on) ghostPull(now);
      else if (state !== 'aim') tp.x = tp.y = 0;
      const [k, c] = following ? [2000, 89] : [900, 19.2]; // under a finger: near 1:1; let go: the underdamped snap
      const sx = { x: pv.x, v: pv.vx }, sy = { x: pv.y, v: pv.vy };
      spring(sx, tp.x, k, c, h); spring(sy, tp.y, k, c, h);
      pv.x = sx.x; pv.vx = sx.v; pv.y = sy.x; pv.vy = sy.v;
      if (state === 'auto' && Math.hypot(pv.x, pv.y) >= PULL * 0.7) return loose();
    }
    spring(pr, state === 'aim' || state === 'auto' || state === 'fly' ? 1 : 0, 600, 49, h);
    for (const s of sparks) { s.age += h; s.x += s.vx * h; s.y += s.vy * h; s.vx *= 1 - 3.2 * h; s.vy *= 1 - 3.2 * h; }
    if (sparks.length) sparks = sparks.filter((s) => s.age < s.life);
  }

  // ---- drawing: the bow, the string, the notches, the dotted arc, the sparks on canvas; DOM for the arrow, target, chip ----
  function drawBow(p, d, alpha) {
    const a = p.a, n = { x: -a.y, y: a.x };
    const pt = (al, s) => [G.x + a.x * al + n.x * s, G.y + a.y * al + n.y * s];
    const bend = clamp(d / PULL), back = -(46 + 24 * bend), half = 150 * (1 - 0.1 * bend);
    for (const [al, s] of [[back, half], [back, -half], [34, 96], [34, -96], [8, 22], [8, -22]]) ext(...pt(al, s), 7); // curves stay inside their control points
    ext(p.nock.x, p.nock.y, 4);
    ctx.globalAlpha = alpha * 0.9; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(...pt(back, half)); ctx.lineTo(p.nock.x, p.nock.y); ctx.lineTo(...pt(back, -half)); ctx.stroke();
    ctx.globalAlpha = alpha; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(...pt(back, half)); ctx.quadraticCurveTo(...pt(34, 96), ...pt(8, 20)); ctx.lineTo(...pt(8, -20));
    ctx.quadraticCurveTo(...pt(34, -96), ...pt(back, -half)); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(...pt(8, 22)); ctx.lineTo(...pt(8, -22)); ctx.stroke();
  }
  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (was) ctx.clearRect(was[0], was[1], was[2] - was[0], was[3] - was[1]);
    bb = [Infinity, Infinity, -Infinity, -Infinity];
    ctx.lineCap = ctx.lineJoin = 'round';
    paint(now);
    was = bb[0] < bb[2] ? [Math.floor(bb[0]) - 2, Math.floor(bb[1]) - 2, Math.ceil(bb[2]) + 2, Math.ceil(bb[3]) + 2] : null;
  }
  function paint(now) {
    if (state === 'done') return;
    if (state === 'fly') return drawFly(now);
    const calm = reduced(), p = pose(now), show = pr.x;
    const rest = 1 - smooth(0, 30, p.d); // the grab ring at rest: a quiet «take me»
    if (rest > 0.01 && !reveal) {
      ext(p.nock.x, p.nock.y, 46);
      ctx.globalAlpha = 0.28 * rest; ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7]);
      ctx.beginPath(); ctx.arc(p.nock.x, p.nock.y, 44, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    const nv = Math.max(show, ghost.on ? 0.6 : 0); // the notches: 8 along the pull axis; the passed ones turn gold
    if (nv > 0.01) {
      for (let i = 1; i <= 8; i++) {
        const al = REST + (PULL * i) / 8, passed = p.d >= al - REST - 0.5;
        const pop = i === notch && now - tickT < 160 && !calm ? 1 + 0.8 * (1 - (now - tickT) / 160) : 1;
        ctx.globalAlpha = nv * (passed ? 0.95 : 0.3); ctx.fillStyle = passed ? GOLD : INK;
        ctx.beginPath(); ctx.arc(G.x - p.a.x * al, G.y - p.a.y * al, (passed ? 3.2 : 2.2) * pop, 0, Math.PI * 2); ctx.fill();
        ext(G.x - p.a.x * al, G.y - p.a.y * al, 7);
      }
    }
    const f = smooth(MIN - 18, MIN + 14, p.d) * show; // the dotted arc: grows out past the 40 px line, retracts below it
    if (f > 0.01) {
      const dots = dotsOn(arcFrom(p), 26, calm ? 0 : (now * 0.04) % 26), nShow = Math.ceil(dots.length * f);
      ctx.fillStyle = INK;
      for (let i = 0; i < nShow; i++) { const o = dots[i]; ctx.globalAlpha = f * (0.95 - 0.55 * o.k); ctx.beginPath(); ctx.arc(o.x, o.y, 3.6, 0, Math.PI * 2); ctx.fill(); ext(o.x, o.y, 5); }
      ext(C.x, C.y, D / 2 + 19);
      ctx.globalAlpha = 0.55 * f; ctx.strokeStyle = INK; ctx.lineWidth = 2; // the lock ring: the aim is good enough (it always is)
      ctx.beginPath(); ctx.arc(C.x, C.y, D / 2 + 12 + (calm ? 0 : 4 * Math.sin(now * 0.008)), 0, Math.PI * 2); ctx.stroke();
    }
    drawBow(p, p.d, reveal ? show : 1);
    if (reveal) arrow.style.opacity = show.toFixed(3); // at rest the keyboard is there: the bow comes with the press
    if (now - glintT < 140 && !calm) {
      const k = 1 - (now - glintT) / 140, r = ctx.createRadialGradient(p.tip.x, p.tip.y, 0, p.tip.x, p.tip.y, 34);
      r.addColorStop(0, 'rgba(255,250,240,.95)'); r.addColorStop(1, 'rgba(255,250,240,0)');
      ctx.globalAlpha = k; ctx.fillStyle = r; ctx.beginPath(); ctx.arc(p.tip.x, p.tip.y, 34, 0, Math.PI * 2); ctx.fill();
      ext(p.tip.x, p.tip.y, 35);
    }
    arrow.style.transform = `translate(${p.tip.x.toFixed(1)}px,${p.tip.y.toFixed(1)}px) rotate(${p.ang.toFixed(4)}rad)`;
    const o = (1 - 0.88 * show).toFixed(3);
    for (const n of dim) n.style.opacity = o;
    target.style.opacity = chip.style.opacity = show.toFixed(3);
    target.style.transform = calm ? '' : `scale(${(0.9 + 0.1 * show).toFixed(4)})`;
    const txt = p.d < MIN ? texts.pull : p.u > 0.95 ? texts.full : texts.go;
    if (chipS.textContent !== txt) chipS.textContent = txt;
    if (ghost.on) {
      const g = (now - ghost.t0) % GP;
      ghostEl.style.opacity = ((g < 250 ? g / 250 : g < 1500 ? 1 : g < 1800 ? 1 - (g - 1500) / 300 : 0) * 0.9).toFixed(3);
      ghostEl.style.transform = `translate(${p.nock.x.toFixed(1)}px,${p.nock.y.toFixed(1)}px) scale(${ghostPressed(now) ? 0.82 : 1})`;
    }
  }
  function drawFly(now) {
    if (fly.calm) return drawBow(pose(now, null, 0), 0, 1); // the canvas itself fades (calmShot)
    const t = now - fly.t0, F = fly.F, s = Math.max(-28, fly.snap.x);
    drawBow(pose(now, null, s), s, 1 - smooth(0.15 * F, 0.75 * F, t));
    const pa = prog(clamp(t / F)), out = t > F ? 1 - clamp((t - F) / 300) : 1; // the trail behind the arrow stays a beat
    ctx.fillStyle = INK;
    for (const o of fly.dots) {
      if (o.t > pa) break;
      const al = 0.8 * clamp(1 - (pa - o.t) * 2.2) * out;
      if (al <= 0.01) continue;
      ctx.globalAlpha = al; ctx.beginPath(); ctx.arc(o.x, o.y, 3.2, 0, Math.PI * 2); ctx.fill();
      ext(o.x, o.y, 5);
    }
    ctx.lineWidth = 2;
    for (const sp of sparks) {
      ext(sp.x, sp.y, 3); ext(sp.x - sp.vx * 0.035, sp.y - sp.vy * 0.035, 3);
      ctx.globalAlpha = 1 - sp.age / sp.life; ctx.strokeStyle = sp.col;
      ctx.beginPath(); ctx.moveTo(sp.x, sp.y); ctx.lineTo(sp.x - sp.vx * 0.035, sp.y - sp.vy * 0.035); ctx.stroke();
    }
  }

  // ---- the ghost: a finger that shows the pull twice, then rests; any touch on the screen puts it off ----
  const ghostPressed = (now) => { const g = (now - ghost.t0) % GP; return g > 300 && g < 1500; };
  function ghostPull(now) {
    const g = (now - ghost.t0) % GP;
    if (g > 300 && g < 1500) { const a = BASE + LOFT, m = PULL * give((smooth(380, 1150, g) * 150) / PULL); tp.x = -Math.cos(a) * m; tp.y = -Math.sin(a) * m; }
    else tp.x = tp.y = 0;
  }
  function ghostOff() { clearTimeout(ghostTimer); ghost.on = false; ghostEl.style.opacity = '0'; }
  function idleArm(delay = 2000) {
    clearTimeout(ghostTimer);
    if (reveal || shotOnce || reduced() || state !== 'idle') return;
    ghostTimer = setTimeout(() => { if (state !== 'idle' || reduced() || confirm?.disabled) return; ghost = { on: true, t0: performance.now() }; run(); }, delay);
  }
  const onRm = () => (reduced() ? ghostOff() : idleArm());

  // ---- input ----
  function down(e) {
    if (state !== 'idle' && state !== 'cancel') return; // a second finger, a shot in flight, the ending: ignored
    if (e.button > 0) return;
    const btn = !!confirm && confirm.contains(e.target);
    box = stage.getBoundingClientRect(); K = box.width / STAGE.w || 1;
    const pt = toStage(e);
    // the screen's own controls (the name keyboard, «Здесь / С собой») are not the bow; the touch only puts the ghost off
    const other = !btn && ((reveal && pr.x < 0.5) || !!e.target.closest('button, a, input, textarea, select, [data-act], [data-kb]') || pt.y < RANGE_TOP || pt.y > RANGE_BOT);
    if (other || confirm?.disabled) { if (ghost.on || ghostTimer) { ghostOff(); idleArm(GHOST_REST); } return; }
    e.preventDefault();
    try { surface.setPointerCapture(e.pointerId); } catch { /* a scripted pointer has nothing to capture */ }
    if (ghost.on || state === 'idle') { pv.x = pv.y = pv.vx = pv.vy = 0; side = 1; } // the ghost's pull is not the guest's
    ghostOff();
    grab = { id: e.pointerId, x0: 0, y0: 0, px: pt.x, py: pt.y, t0: performance.now(), btn, dragged: !btn, moved: 0 };
    regrab(pt);
    autoD = Math.hypot(pv.x, pv.y); // a press mid-snap draws on from where the string is
    state = 'aim'; tapped = false;
    setLive(true);
    if (!btn) setPull(pt);
    run();
  }
  /** grab offset in raw (pre-rubber) space, so a re-grab keeps the string exactly where it is */
  function regrab(pt) {
    const m = Math.hypot(pv.x, pv.y), r = m > 0.5 ? (PULL * ungive(m / PULL)) / m : 1;
    grab.x0 = pt.x - pv.x * r; grab.y0 = pt.y - pv.y * r;
  }
  function setPull(pt) {
    const rx = pt.x - grab.x0, ry = pt.y - grab.y0, m = Math.hypot(rx, ry), u = give(m / PULL);
    const g = m > 0 ? (PULL * u) / m : 0;
    tp.x = rx * g; tp.y = ry * g;
    const n = Math.floor(clamp(u) * 8 + 1e-6);
    if (n > notch) { tickT = performance.now(); navigator.vibrate?.(4); }
    notch = n;
    if (u > 0.97 && !glinted) { glinted = true; glintT = performance.now(); } else if (u < 0.9) glinted = false;
  }
  function move(e) {
    if (!grab || e.pointerId !== grab.id || state !== 'aim') return;
    const pt = toStage(e);
    grab.moved = Math.max(grab.moved, Math.hypot(pt.x - grab.px, pt.y - grab.py));
    if (grab.btn && !grab.dragged && grab.moved > 14) { grab.dragged = true; regrab(pt); } // the finger takes over from the button's own draw
    if (grab.dragged) setPull(pt);
  }
  function release(e, cancelled) {
    if (!grab || e.pointerId !== grab.id || state !== 'aim') return;
    const g = grab; grab = null;
    const d = Math.hypot(pv.x, pv.y);
    if (!cancelled && g.btn && !g.dragged) { stats.taps++; state = 'auto'; run(); return; } // a plain tap or hold on the button
    if (!cancelled && d >= MIN) return loose();
    stats.cancels++;
    state = 'cancel'; notch = 0; glinted = false; // nothing sent: the string snaps home, the dots retract
    tapped = !cancelled && g.moved < 12 && performance.now() - g.t0 < 400;
    run();
  }
  const up = (e) => release(e, false), cancel = (e) => release(e, true);
  /** a keyboard / VoiceOver / Switch Control activation of the confirm button: the same path as a plain tap */
  const key = (e) => { if (e.detail === 0) fire(); };
  function fire() {
    if (state !== 'idle' || confirm?.disabled) return;
    ghostOff();
    state = 'auto'; autoD = 0; tapped = false;
    setLive(true);
    run();
  }
  surface.addEventListener('pointerdown', down);
  surface.addEventListener('pointermove', move);
  surface.addEventListener('pointerup', up);
  surface.addEventListener('pointercancel', cancel);
  surface.addEventListener('lostpointercapture', cancel); // hidden, re-parented, a system gesture: let the string down
  confirm?.addEventListener('click', key);
  mq.addEventListener?.('change', onRm);
  addEventListener('reducedchange', onRm);

  // ---- the shot ----
  function loose() {
    const now = performance.now(), p = pose(now), u = clamp(p.d / PULL), c = arcFrom(p);
    const end = Math.atan2(C.y - c.P1.y, C.x - c.P1.x), F = Math.round(650 - 200 * u * u);
    fly = { t0: now, F, ang: p.ang, d: p.d, snap: { x: p.d, v: 0 }, dots: dotsOn(c, 26, 0), calm: reduced() };
    state = 'fly'; stats.shots++; shotOnce = true; notch = 0; glinted = false; grab = null;
    hint?.classList.add('is-off');
    pv.x = pv.y = pv.vx = pv.vy = tp.x = tp.y = 0; // the string is fly.snap now
    pr.x = 1; pr.v = 0;
    setLive(false);
    for (const n of dim) n.style.opacity = '0.12';
    target.style.opacity = '1'; target.style.transform = '';
    arrow.style.opacity = '';
    onShot?.({ calm: fly.calm });
    if (fly.calm) return calmShot(end);
    for (let i = 0; i < 24; i++) { // sparks: one fan off the grip, along the shot
      const ang = p.ang + (Math.random() - 0.5) * 1.75, sp = (380 + Math.random() * 520) * (0.6 + 0.6 * u);
      sparks.push({ x: G.x + p.a.x * 14, y: G.y + p.a.y * 14, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, age: 0, life: 0.35 + Math.random() * 0.35, col: Math.random() < 0.55 ? GOLD : INK });
    }
    // the arrow on the arc: squash-stretch along its speed, smaller as it goes further, a flex as it leaves the bow
    const N = 32, fr = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, pp = prog(t), pt = bez(c.P0, c.P1, c.P2, pp), dv = bezD(c.P0, c.P1, c.P2, pp);
      const ang = Math.atan2(dv.y, dv.x) + 0.04 * Math.sin(2 * Math.PI * 2.4 * t) * (1 - t);
      const s = 1 - (1 - FAR) * pp, st = Math.sin(Math.PI * Math.min(1, pp * 1.05));
      fr.push({ offset: t, transform: `translate(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px) rotate(${ang.toFixed(4)}rad) scale(${(s * (1 + 0.2 * st)).toFixed(3)},${(s * (1 - 0.12 * st)).toFixed(3)})` });
    }
    T(arrow, fr, { duration: F, easing: 'linear' });
    T(head, [{ opacity: 1 }, { opacity: 0 }], { delay: F * 0.9, duration: F * 0.1 });
    T(hole, [{ opacity: 0 }, { opacity: 1 }], { delay: F * 0.9, duration: F * 0.1 });
    T(chip, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: OUT });
    const TT = F + 560; // the camera: drifts in with the arrow, holds on the hit (70 ms), punches in to the close-up
    T(world, [
      { offset: 0, transform: 'scale(1)', easing: 'cubic-bezier(.45,0,.55,1)' },
      { offset: F / TT, transform: 'scale(1.12)' },
      { offset: (F + 70) / TT, transform: 'scale(1.12)', easing: OUT },
      { offset: (F + 340) / TT, transform: 'scale(1.6)' },
      { offset: 1, transform: 'scale(1.6)' },
    ], { duration: TT });
    const ex = Math.cos(end), ey = Math.sin(end), at = (k) => `translate(${(ex * k).toFixed(1)}px,${(ey * k).toFixed(1)}px)`;
    T(hit, [{ transform: at(0) }, { transform: at(6), offset: 0.18 }, { transform: at(-3), offset: 0.45 }, { transform: at(1.4), offset: 0.72 }, { transform: at(0) }], { delay: F + 70, duration: 220, easing: 'ease-out' });
    T(quiver, [0, 5, -4, 3, -2, 1, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })), { delay: F + 70, duration: 420, easing: 'ease-out' });
    T(q('.aim-flash'), [{ opacity: 0 }, { opacity: 0.9, offset: 0.2 }, { opacity: 0 }], { delay: F, duration: 300, easing: 'ease-out' });
    T(q('.aim-eye'), [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.3 }, { transform: 'scale(1)' }], { delay: F + 70, duration: 300, easing: 'ease-out' });
    hit.querySelectorAll('.aim-ripple').forEach((n, k) => T(n, [{ opacity: 0.6, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${1.42 + k * 0.16})` }], { delay: F + 70 + k * 110, duration: 620, easing: OUT, fill: 'forwards' }));
    later(F, () => { navigator.vibrate?.(12); onLand?.({ world, center: { ...C }, size: D }); });
    later(TT, () => done(false));
    run();
  }
  function calmShot(end) { // the arrow is simply in the target; the bow goes
    T(cv, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 });
    arrow.style.transform = `translate(${C.x}px,${C.y}px) rotate(${end.toFixed(4)}rad) scale(${FAR})`;
    head.style.opacity = '0'; hole.style.opacity = '1';
    T(chip, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 });
    onLand?.({ world, center: { ...C }, size: D });
    later(700, () => done(true));
  }
  function done(calm) {
    state = 'done';
    cancelAnimationFrame(raf); raf = 0;
    free();
    onDone?.({ world, center: { ...C }, size: D, calm });
  }

  /** the next order: no fades, everything back to the filled-in details screen */
  function reset() {
    timers.splice(0).forEach(clearTimeout);
    for (const a of anims.splice(0)) a.cancel();
    cancelAnimationFrame(raf); raf = 0;
    ghostOff();
    state = 'idle'; grab = null; fly = null; sparks = []; autoD = 0; notch = 0; glinted = false; side = 1;
    pv.x = pv.y = pv.vx = pv.vy = tp.x = tp.y = 0; pr.x = pr.v = 0;
    head.style.opacity = hole.style.opacity = '';
    for (const n of dim) n.style.opacity = '';
    setLive(false);
    shotOnce = false; hint?.classList.remove('is-off'); // every guest gets the hint and the ghost
    draw(performance.now());
    free();
    idleArm();
  }
  /** the details screen was re-rendered: the same bow on its new nodes */
  function bind(o = {}) {
    if ('confirm' in o && o.confirm !== confirm) { confirm?.removeEventListener('click', key); confirm = o.confirm; confirm?.addEventListener('click', key); }
    if (o.dim) {
      for (const n of dim) n.style.opacity = n.style.willChange = n.style.pointerEvents = '';
      dim = o.dim;
      if (live) for (const n of dim) { n.style.willChange = 'opacity'; n.style.pointerEvents = 'none'; }
    }
    if ('hint' in o) hint = o.hint;
    if (o.texts) texts = o.texts;
    if (o.label != null) chip.firstChild.textContent = o.label;
  }
  function fit() {
    K = stage.getBoundingClientRect().width / STAGE.w || 1;
    const r = Math.min(2, Math.ceil((devicePixelRatio || 1) * K * 4) / 4); // DPR cap 2 on what reaches the screen
    if (r !== dpr) { dpr = r; if (cv.width || !reveal) alloc(); } // iOS fires several resizes a rotation
    draw(performance.now());
  }
  function dispose() {
    reset(); ghostOff();
    surface.removeEventListener('pointerdown', down);
    surface.removeEventListener('pointermove', move);
    surface.removeEventListener('pointerup', up);
    surface.removeEventListener('pointercancel', cancel);
    surface.removeEventListener('lostpointercapture', cancel);
    confirm?.removeEventListener('click', key);
    mq.removeEventListener?.('change', onRm);
    removeEventListener('reducedchange', onRm);
    surface.classList.remove('aim-surface');
    cv.width = cv.height = 0;
    world.remove(); ghostEl.remove();
    state = 'dead';
  }

  fit();
  free();
  idleArm();
  return {
    world, reset, fire, fit, dispose, bind, stats,
    get state() { return state; },
    get pull() { return Math.hypot(pv.x, pv.y); },
    get rafOn() { return !!raf; },
    label(s) { chip.firstChild.textContent = s; },
  };
}

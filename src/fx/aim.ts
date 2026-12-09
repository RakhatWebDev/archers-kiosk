// «Прицел», the bow (port of prototype/motion/fx/aim.js, bow/v2): grab the arrow, pull it back in any direction like a
// slingshot, let go. The string follows the finger (rubber band past 60 % of the reach, 8 notches, a 0.7 px tremble near
// full), a dotted arc to the target re-solves every frame, the bow turns to aim. Release: the string twangs back, sparks
// fan off the grip, the arrow flies the arc (aim-assist: it always ends in the bullseye), hit-stop, shake, quiver, a
// close-up of the roundel.
//   after release (ms)  0 onShot · flight F = 450–650 (harder pull = faster) · F impact → onLand, 70 hit-stop ·
//   F+70 shake, quiver, ripples, camera punch-in to 1.6× · F+560 onDone: the guest ending takes over `world`.
// A short pull (< 40 px) snaps back, nothing sent. Held on the confirm button, the string draws itself to full over
// HOLD_DRAW_MS (elapsed ms, not frames; a stall counts 250 ms at most and never shoots on its own frame: notch ticks, a
// glint just before full) and looses at full draw, once, from the full string, with no release needed; a lift before that
// (by its event timeStamp) snaps back, nothing sent, and onHoldShort says so. A finger that moves > 14 px from the button
// takes the string over as the slingshot. A keyboard / VoiceOver activation of the button (click with detail 0) draws and
// shoots by itself at once. onDraw reports the button's draw as a share of HOLD_DRAW_MS from the same clock (the
// button's travelling border, fx/holdBorder.ts): rising while held, 1 at any shot (the hold's, a slingshot's, the
// keyboard's), 0 when the press ends without one; onLive says when the bow is out under a finger or drawing by itself
// (the border's idle comet steps aside). Without `reveal` a ghost finger shows the pull twice, then rests 6 s on a timer (no rAF).
// Reduced motion: the string still follows the finger and the hold still takes HOLD_DRAW_MS, but no tremble, sparks,
// march, ghost, flight or camera: the arrow is shown in the target and onDone comes at 700 ms with { calm: true }.
//
// The prototype drew on its fixed 820×1180 stage. Here the bow keeps that design box (all the numbers below are in it), and
// the box is fitted into `host`, a React-empty fixed layer: uniform scale k = min(w/820, h/1180), centred (fitBox). So the
// geometry comes from the host's rect on any viewport; pointer coordinates map back through the box's rect.
//
//   const a = createAim({ host, surface, confirm, dim, label, texts, logo, reduced, reveal, blocked, onShot, onLand, onDone,
//     onHoldShort })
//   a.reset() · a.fire() · a.fit() · a.dispose() · a.label(s) · a.bind({ dim, texts }) · a.state · a.world
// onLand / onDone get { world, center, size, k, calm }: center and size are the target in CLIENT px.
import { HELD_MAX } from './holdBorder'
import { reduced as osReduced } from './loop'

export const STAGE = { w: 820, h: 1180 } // the design box
export const C = { x: 490, y: 300 }, D = 300 // the target
export const G = { x: 330, y: 872 } // the bow's grip
const L = 230, REST = 46, MIN = 40, FAR = 0.8
export const PULL = 190
export const MIN_PULL = MIN
export const HOLD_DRAW_MS = 1000 // a press on the confirm button draws the string to full in this long, then it shoots
const GAP = 250 // ms: the most one frame adds to a held draw
const GLINT = 140 // ms the glint on the arrowhead plays: a held draw starts it this long before full
const BASE = Math.atan2(C.y - G.y, C.x - G.x)
const LOFT = -0.2 // the resting aim is a little above the line: the arrow falls into the target
const CLAMP = 0.95 // the aim never turns more than ±55° off the target: pull any way, it still goes up
const SEAM = Math.PI - 0.6 // a pull toward the target sits on the ±π seam: keep last frame's side there
const RANGE_TOP = 650, RANGE_BOT = 1040 // the grab zone round the bow
const STEP = 1 / 240
const GP = 3000, GHOST_END = GP + 1850, GHOST_REST = 6000 // two pulls (the 2nd's fade ends at +1850), then 6 s of nothing
const OUT = 'cubic-bezier(.23,1,.32,1)'
const INK = '#F6EEE2', GOLD = '#C9A46A'
export const TEXTS = { pull: 'Тяните дальше', go: 'Отпустите — заказ полетит', full: 'Отпустите!', hold: 'Держите…' }
const ARROW = '<svg viewBox="0 0 250 28"><path class="aim-vane" d="M17 14 L3 5.5 L27 5.5 L54 14 L27 22.5 L3 22.5 Z"/><path class="aim-edge" d="M14 14 H232"/><path class="aim-shaft" d="M14 14 H232"/><path class="aim-head" d="M250 14 L223 6 L229.5 14 L223 22 Z"/></svg>'

type P = { x: number; y: number }
type S1 = { x: number; v: number }
export type Texts = typeof TEXTS
export type Hit = { world: HTMLElement; center: P; size: number; k: number; calm: boolean }

// ---- pure maths (tested) ----
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
/** Bencho's rubber curve: 1:1 to 60 % of the reach, then it gives less and less. */
export const give = (u: number) => (u <= 0.6 ? u : 0.6 + 0.4 * Math.tanh(((u - 0.6) / 0.4) * 0.7))
export const ungive = (g: number) => (g <= 0.6 ? g : 0.6 + (0.4 / 0.7) * Math.atanh(Math.min(0.999, (g - 0.6) / 0.4)))
export const bez = (A: P, B: P, Cc: P, t: number): P => { const m = 1 - t; return { x: m * m * A.x + 2 * m * t * B.x + t * t * Cc.x, y: m * m * A.y + 2 * m * t * B.y + t * t * Cc.y } }
const bezD = (A: P, B: P, Cc: P, t: number): P => ({ x: (1 - t) * (B.x - A.x) + t * (Cc.x - B.x), y: (1 - t) * (B.y - A.y) + t * (Cc.y - B.y) })
function spring(s: S1, to: number, k: number, c: number, h: number) { s.v += (-k * (s.x - to) - c * s.v) * h; s.x += s.v * h }
/** the arrow's place on its arc for flight time t (0..1): a kick, speed, then the last 4 % is the head burying. */
export const prog = (t: number) => (t < 0.9 ? (0.55 * (t / 0.9) + 0.45 * (t / 0.9) ** 2) * 0.96 : 0.96 + 0.04 * (1 - (1 - (t - 0.9) / 0.1) ** 2))

/** The design box fitted into a w×h host: uniform scale, centred. */
export function fitBox(w: number, h: number) {
  const k = Math.min(w / STAGE.w, h / STAGE.h) || 1
  return { k, x: (w - STAGE.w * k) / 2, y: (h - STAGE.h * k) / 2 }
}

/** The aim angle for a pull vector: opposite the pull, clamped round the target, easing in from the resting aim.
 *  side: the last frame's side of the ±π seam (kept and returned). */
export function aimOf(v: P, side = 1) {
  const m = Math.hypot(v.x, v.y)
  let d = LOFT
  if (m >= 0.5) {
    const raw = angDiff(Math.atan2(-v.y, -v.x), BASE)
    if (Math.abs(raw) > SEAM) d = CLAMP * side // finger noise on the seam must not swing the bow 109° a frame
    else { side = Math.sign(raw) || side; d = clamp(raw, -CLAMP, CLAMP) }
  }
  return { ang: BASE + LOFT + (d - LOFT) * Math.min(1, m / 30), side }
}
/** The arrow's tip on the drawn string, for aim angle `ang` and drawn length d. */
export function tipOf(ang: number, d: number) {
  const a = { x: Math.cos(ang), y: Math.sin(ang) }
  const nock = { x: G.x - a.x * (REST + d), y: G.y - a.y * (REST + d) }
  return { a, nock, tip: { x: nock.x + a.x * L, y: nock.y + a.y * L } }
}
/** The flight arc from the tip: the control point lies along the aim, the end is always the bullseye (aim-assist). */
export function arcFrom(p: { tip: P; a: P }) {
  const P0 = p.tip, reach = Math.hypot(C.x - P0.x, C.y - P0.y) * 0.5
  return { P0, P1: { x: P0.x + p.a.x * reach, y: P0.y + p.a.y * reach }, P2: { ...C } }
}
/** Where a pull vector's shot ends (t = 1 on the flight). */
export function shotEnd(pull: P) {
  const { ang } = aimOf(pull)
  const c = arcFrom(tipOf(ang, Math.hypot(pull.x, pull.y)))
  return bez(c.P0, c.P1, c.P2, prog(1))
}
/** The string's length `ms` into a hold on the button that began with it at d0: linear to full at HOLD_DRAW_MS. */
export const holdDraw = (d0: number, ms: number) => d0 + (PULL - d0) * clamp(ms / HOLD_DRAW_MS)
/** The same draw as a share for the button's ring: linear to HELD_MAX, never 1 before the shot (a stalled frame waits). */
export const drawShare = (ms: number) => Math.min(HELD_MAX, clamp(ms / HOLD_DRAW_MS))
/** What a lift does: a press on the button shoots only at full draw (held ms ≥ HOLD_DRAW_MS: a lift in the frame that
 *  reaches it still shoots), so earlier it snaps back; a pull past 40 px looses; less snaps back. */
export function releaseKind(o: { cancelled: boolean; btn: boolean; dragged: boolean; d: number; held?: number }): 'loose' | 'cancel' {
  if (o.cancelled) return 'cancel'
  if (o.btn && !o.dragged) return (o.held ?? 0) >= HOLD_DRAW_MS ? 'loose' : 'cancel'
  return o.d >= MIN ? 'loose' : 'cancel'
}
/** The chip line under the name for drawn length d; «keep holding» while the button draws it. */
export const chipLine = (d: number, texts: Texts = TEXTS, hold = false) =>
  (hold ? texts.hold : d < MIN ? texts.pull : d / PULL > 0.95 ? texts.full : texts.go)
/** The chip's first line: «Айгерим · 4 020 ₸», or just the total. */
export const bowLabel = (name: string, total: string) => [name.trim(), total].filter(Boolean).join(' · ')

/** dots spaced evenly along the arc (arc length), each with its bezier parameter */
function dotsOn(c: { P0: P; P1: P; P2: P }, gap: number, phase: number) {
  const N = 64, pts = [{ t: 0, s: 0, ...c.P0 }]
  for (let i = 1; i <= N; i++) { const t = i / N, p = bez(c.P0, c.P1, c.P2, t), b = pts[i - 1]; pts.push({ t, s: b.s + Math.hypot(p.x - b.x, p.y - b.y), ...p }) }
  const len = pts[N].s, out: { x: number; y: number; t: number; k: number }[] = []
  let j = 1
  for (let s = 30 + phase; s < len - D / 2 + 20; s += gap) {
    while (pts[j].s < s) j++
    const a = pts[j - 1], b = pts[j], f = (s - a.s) / (b.s - a.s || 1)
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, t: a.t + (b.t - a.t) * f, k: s / len })
  }
  return out
}

export type AimOpts = {
  host: HTMLElement // React-empty fixed layer: the fitted box (world + ghost) goes in here
  surface: HTMLElement // pointer listeners and capture; gets .aim-surface
  confirm?: HTMLElement | null // held, it draws and shoots by itself; while it is (aria-)disabled nothing can be drawn
  dim?: HTMLElement[] // step back while the string is drawn
  label?: string
  texts?: Texts
  logo?: string
  reduced?: () => boolean
  reveal?: boolean // nothing drawn at rest, no ghost: only a press on confirm brings the bow in (the keyboard fills its area)
  blocked?: () => boolean // the kiosk's quiet window: a touch right after a screen change is not a press
  onShot?: (o: { calm: boolean }) => void
  onLand?: (o: Hit) => void
  onDone?: (o: Hit) => void
  onHoldShort?: () => void // a press on the confirm button let go before full draw: nothing sent
  onDraw?: (u: number) => void // the button's own draw: drawShare while held, 1 at a shot, 0 otherwise (on change only)
  onLive?: (on: boolean) => void // the string is being drawn (a finger, a hold or the keyboard's auto draw)
}
export type Aim = ReturnType<typeof createAim>

export function createAim(o: AimOpts) {
  const { host, surface, logo = '/brand/logo-round.svg', reduced = osReduced, reveal = false, blocked = () => false, onShot, onLand, onDone, onHoldShort, onDraw, onLive } = o
  let confirm = o.confirm ?? null
  let dim = o.dim ?? []
  let texts = o.texts ?? TEXTS
  const off = () => !!confirm && ((confirm as HTMLButtonElement).disabled || confirm.getAttribute('aria-disabled') === 'true')

  // ---- DOM: the fitted design box holds the world and the ghost ----
  const box = document.createElement('div')
  box.className = 'aim-box'
  const world = document.createElement('div')
  world.className = 'aim-world'
  world.setAttribute('aria-hidden', 'true')
  world.innerHTML = '<div class="aim-hit"><div class="aim-ripple"></div><div class="aim-ripple"></div><div class="aim-target">' +
    `<img class="aim-band" alt="" src="${logo}"><div class="aim-disc"></div><div class="aim-mid"></div><div class="aim-eye"></div>` +
    '<div class="aim-flash"></div><div class="aim-hole"></div></div></div><p class="aim-chip"><b></b><span></span></p>' +
    `<canvas class="aim-cv"></canvas><div class="aim-arrow"><div class="aim-q">${ARROW}</div></div>`
  const ghostEl = document.createElement('div')
  ghostEl.className = 'aim-ghost'
  ghostEl.setAttribute('aria-hidden', 'true')
  box.append(world, ghostEl)
  host.append(box)
  surface.classList.add('aim-surface')
  const q = <T extends Element = HTMLElement>(s: string) => world.querySelector(s) as T
  const hit = q('.aim-hit'), target = q('.aim-target'), chip = q('.aim-chip'), chipS = chip.lastChild as HTMLElement, cv = q<HTMLCanvasElement>('.aim-cv')
  const arrow = q('.aim-arrow'), quiver = q('.aim-q'), head = q<SVGElement>('.aim-head'), hole = q('.aim-hole')
  ;(chip.firstChild as HTMLElement).textContent = o.label ?? ''
  const ctx = cv.getContext('2d')!

  // ---- state ----
  let state: 'idle' | 'aim' | 'auto' | 'cancel' | 'fly' | 'done' | 'dead' = 'idle'
  const pv = { x: 0, y: 0, vx: 0, vy: 0 } // the drawn string (pull vector, box px), sprung
  const tp = { x: 0, y: 0 } // where the finger wants it
  const pr = { x: 0, v: 0 } // presence: the target and the chip come in with the press
  let grab: { id: number; x0: number; y0: number; px: number; py: number; ms: number; t0: number; te: number; d0: number; btn: boolean; dragged: boolean; moved: number } | null = null
  let K = 1, dpr = 0
  let autoD = 0, notch = 0, tickT = -1e9, glintT = -1e9, glinted = false, side = 1, tapped = false
  let fly: { t0: number; F: number; ang: number; d: number; snap: S1; dots: ReturnType<typeof dotsOn>; calm: boolean } | null = null
  let sparks: { x: number; y: number; vx: number; vy: number; age: number; life: number; col: string }[] = []
  let ghost = { on: false, t0: 0 }, ghostTimer = 0
  let shotOnce = false, live = false
  let raf = 0, last = 0, acc = 0, stalled = false, drawn = 0
  /** the button's draw, as onDraw sees it */
  function setDrawn(u: number) { if (u !== drawn) { drawn = u; onDraw?.(u) } }
  const anims: Animation[] = [], timers: number[] = []
  const T = (el: Element, k: Keyframe[], opt: KeyframeAnimationOptions) => { const a = el.animate(k, { fill: 'both', ...opt }); anims.push(a); return a }
  const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms))
  const toBox = (e: PointerEvent) => { const r = box.getBoundingClientRect(); K = r.width / STAGE.w || 1; return { x: (e.clientX - r.left) / K, y: (e.clientY - r.top) / K } }
  /** the target in client px, as drawn now (the camera scales about it, so it stays put) */
  const hitInfo = (calm: boolean): Hit => { const r = box.getBoundingClientRect(); return { world, center: { x: r.left + C.x * K, y: r.top + C.y * K }, size: D * K, k: K, calm } }
  /** layers only while the string moves under a finger (off before the camera zooms: a 1× raster would go soft at 1.6×) */
  function setLive(on: boolean) {
    if (live === on) return
    live = on
    world.classList.toggle('is-live', on)
    onLive?.(on)
    // the dimmed form takes no touch while the string is drawn: a palm or a 2nd finger must not change the order being sent
    for (const n of dim) { n.style.willChange = on ? 'opacity' : ''; n.style.pointerEvents = on ? 'none' : '' }
  }
  // ---- the canvas: each frame clears only the box the last one drew; in reveal mode nothing is drawn at rest, so the
  // backing store exists only while the bow is out
  let bb: number[] = [], was: number[] | null = null
  const ext = (x: number, y: number, r: number) => { bb[0] = Math.min(bb[0], x - r); bb[1] = Math.min(bb[1], y - r); bb[2] = Math.max(bb[2], x + r); bb[3] = Math.max(bb[3], y + r) }
  function alloc() { cv.width = Math.round(STAGE.w * dpr); cv.height = Math.round(STAGE.h * dpr); was = null }
  function free() { if (reveal && cv.width) { cv.width = cv.height = 0; was = null } }

  function pose(now: number, v: P | null = pv, drawn?: number) {
    let ang: number
    if (fly) ang = fly.ang
    else { const r = aimOf(v!, side); side = r.side; ang = r.ang }
    const d = drawn ?? Math.hypot(v!.x, v!.y)
    const { a, nock } = tipOf(ang, d)
    const u = d / PULL
    if (u > 0.9 && state === 'aim' && !reduced()) { const k = 0.7 * clamp((u - 0.9) / 0.1); nock.x += Math.sin(now * 0.06) * k; nock.y += Math.cos(now * 0.049) * k }
    return { ang, a, d, u, nock, tip: { x: nock.x + a.x * L, y: nock.y + a.y * L } }
  }

  // ---- the loop: runs only while something moves ----
  function run() { if (raf || state === 'dead') return; if (!cv.width) alloc(); last = performance.now(); acc = 0; raf = requestAnimationFrame(frame) }
  function frame(now: number) {
    raf = 0
    const dt = Math.max(0, now - last)
    acc += Math.min(0.05, dt / 1000); last = now
    // a held draw counts elapsed ms, so slow frames do not slow it; a stall (a busy page, a hidden tab) counts as GAP at
    // most, so a lift that came during it, handled late, still finds the bow unshot (the lift is timed by its timeStamp)
    if (grab) grab.ms += Math.min(GAP, dt)
    stalled = dt > GAP // a lift may be queued behind this frame: the self-shot waits a frame for it
    while (acc >= STEP) { step(STEP, now); acc -= STEP }
    if (state === 'aim' && grab?.btn && !grab.dragged) setDrawn(drawShare(grab.ms))
    draw(now)
    if (alive(now) && !raf && state !== 'dead') raf = requestAnimationFrame(frame)
    if (!raf && state === 'idle') free()
  }
  function alive(now: number) {
    if (state === 'done' || state === 'dead') return false
    if (ghost.on) {
      if (now - ghost.t0 < GHOST_END) return true
      ghostOff(); idleArm(GHOST_REST) // rests on a timer, not on rAF
    }
    if (state === 'aim' || state === 'auto') return true
    if (state === 'fly') return !fly!.calm && (now - fly!.t0 < fly!.F + 320 || sparks.length > 0 || Math.abs(fly!.snap.x) > 0.05)
    const still = Math.hypot(pv.x, pv.y) < 0.05 && Math.hypot(pv.vx, pv.vy) < 0.5 && pr.x < 0.002 && Math.abs(pr.v) < 0.01
    if (state === 'cancel' && still) {
      state = 'idle'; pv.x = pv.y = pv.vx = pv.vy = 0; pr.x = pr.v = 0; setLive(false); draw(now)
      idleArm(tapped ? 150 : 2000) // a plain tap on the bow: show how, now
    }
    return !still
  }
  function step(h: number, now: number) {
    const following = state === 'aim' || state === 'auto' || (ghost.on && ghostPressed(now))
    if (state === 'fly') {
      spring(fly!.snap, 0, 900, 19.2, h) // released: the string twangs past rest once and settles
    } else {
      const held = state === 'aim' && grab?.btn && !grab.dragged ? grab.ms : -1 // the button's own draw (frame())
      if (held >= 0) {
        const d = holdDraw(grab!.d0, held), a = BASE + LOFT
        tp.x = -Math.cos(a) * d; tp.y = -Math.sin(a) * d
        tick(d / PULL, 1 - GLINT / HOLD_DRAW_MS)
      } else if (state === 'auto') {
        autoD = Math.min(PULL * 0.78, autoD + PULL * 3.6 * h)
        const a = BASE + LOFT
        tp.x = -Math.cos(a) * autoD; tp.y = -Math.sin(a) * autoD
      } else if (ghost.on) ghostPull(now)
      else if (state !== 'aim') tp.x = tp.y = 0
      const [k, c] = following ? [2000, 89] : [900, 19.2] // under a finger: near 1:1; let go: the underdamped snap
      const sx = { x: pv.x, v: pv.vx }, sy = { x: pv.y, v: pv.vy }
      spring(sx, tp.x, k, c, h); spring(sy, tp.y, k, c, h)
      pv.x = sx.x; pv.vx = sx.v; pv.y = sy.x; pv.vy = sy.v
      if (state === 'auto' && Math.hypot(pv.x, pv.y) >= PULL * 0.7) return loose()
      if (held >= HOLD_DRAW_MS && !stalled) return fullDraw() // it shoots by itself; the lift after it lands on 'fly'
    }
    spring(pr, state === 'aim' || state === 'auto' || state === 'fly' ? 1 : 0, 600, 49, h)
    for (const s of sparks) { s.age += h; s.x += s.vx * h; s.y += s.vy * h; s.vx *= 1 - 3.2 * h; s.vy *= 1 - 3.2 * h }
    if (sparks.length) sparks = sparks.filter((s) => s.age < s.life)
  }

  // ---- drawing: the bow, the string, the notches, the dotted arc, the sparks on canvas; DOM for the arrow, target, chip ----
  function drawBow(p: { a: P; nock: P }, d: number, alpha: number) {
    const a = p.a, n = { x: -a.y, y: a.x }
    const pt = (al: number, s: number): [number, number] => [G.x + a.x * al + n.x * s, G.y + a.y * al + n.y * s]
    const bend = clamp(d / PULL), back = -(46 + 24 * bend), half = 150 * (1 - 0.1 * bend)
    for (const [al, s] of [[back, half], [back, -half], [34, 96], [34, -96], [8, 22], [8, -22]]) ext(...pt(al, s), 7) // curves stay inside their control points
    ext(p.nock.x, p.nock.y, 4)
    ctx.globalAlpha = alpha * 0.9; ctx.strokeStyle = INK; ctx.lineWidth = 1.8
    ctx.beginPath(); ctx.moveTo(...pt(back, half)); ctx.lineTo(p.nock.x, p.nock.y); ctx.lineTo(...pt(back, -half)); ctx.stroke()
    ctx.globalAlpha = alpha; ctx.lineWidth = 5
    ctx.beginPath(); ctx.moveTo(...pt(back, half)); ctx.quadraticCurveTo(...pt(34, 96), ...pt(8, 20)); ctx.lineTo(...pt(8, -20))
    ctx.quadraticCurveTo(...pt(34, -96), ...pt(back, -half)); ctx.stroke()
    ctx.strokeStyle = GOLD; ctx.lineWidth = 11
    ctx.beginPath(); ctx.moveTo(...pt(8, 22)); ctx.lineTo(...pt(8, -22)); ctx.stroke()
  }
  function draw(now: number) {
    if (!cv.width) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (was) ctx.clearRect(was[0], was[1], was[2] - was[0], was[3] - was[1])
    bb = [Infinity, Infinity, -Infinity, -Infinity]
    ctx.lineCap = ctx.lineJoin = 'round'
    paint(now)
    was = bb[0] < bb[2] ? [Math.floor(bb[0]) - 2, Math.floor(bb[1]) - 2, Math.ceil(bb[2]) + 2, Math.ceil(bb[3]) + 2] : null
  }
  function paint(now: number) {
    if (state === 'done' || state === 'dead') return
    if (state === 'fly') return drawFly(now)
    const calm = reduced(), p = pose(now), show = pr.x
    const rest = 1 - smooth(0, 30, p.d) // the grab ring at rest: a quiet «take me»
    if (rest > 0.01 && !reveal) {
      ext(p.nock.x, p.nock.y, 46)
      ctx.globalAlpha = 0.28 * rest; ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.setLineDash([3, 7])
      ctx.beginPath(); ctx.arc(p.nock.x, p.nock.y, 44, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
    }
    const nv = Math.max(show, ghost.on ? 0.6 : 0) // the notches: 8 along the pull axis; the passed ones turn gold
    if (nv > 0.01) {
      for (let i = 1; i <= 8; i++) {
        const al = REST + (PULL * i) / 8, passed = p.d >= al - REST - 0.5
        const pop = i === notch && now - tickT < 160 && !calm ? 1 + 0.8 * (1 - (now - tickT) / 160) : 1
        ctx.globalAlpha = nv * (passed ? 0.95 : 0.3); ctx.fillStyle = passed ? GOLD : INK
        ctx.beginPath(); ctx.arc(G.x - p.a.x * al, G.y - p.a.y * al, (passed ? 3.2 : 2.2) * pop, 0, Math.PI * 2); ctx.fill()
        ext(G.x - p.a.x * al, G.y - p.a.y * al, 7)
      }
    }
    const f = smooth(MIN - 18, MIN + 14, p.d) * show // the dotted arc: grows out past the 40 px line, retracts below it
    if (f > 0.01) {
      const dots = dotsOn(arcFrom(p), 26, calm ? 0 : (now * 0.04) % 26), nShow = Math.ceil(dots.length * f)
      ctx.fillStyle = INK
      for (let i = 0; i < nShow; i++) { const d = dots[i]; ctx.globalAlpha = f * (0.95 - 0.55 * d.k); ctx.beginPath(); ctx.arc(d.x, d.y, 3.6, 0, Math.PI * 2); ctx.fill(); ext(d.x, d.y, 5) }
      ext(C.x, C.y, D / 2 + 19)
      ctx.globalAlpha = 0.55 * f; ctx.strokeStyle = INK; ctx.lineWidth = 2 // the lock ring: the aim is good enough (it always is)
      ctx.beginPath(); ctx.arc(C.x, C.y, D / 2 + 12 + (calm ? 0 : 4 * Math.sin(now * 0.008)), 0, Math.PI * 2); ctx.stroke()
    }
    drawBow(p, p.d, reveal ? show : 1)
    if (reveal) arrow.style.opacity = show.toFixed(3) // at rest the keyboard is there: the bow comes with the press
    if (now - glintT < GLINT && !calm) {
      const k = 1 - (now - glintT) / GLINT, r = ctx.createRadialGradient(p.tip.x, p.tip.y, 0, p.tip.x, p.tip.y, 34)
      r.addColorStop(0, 'rgba(255,250,240,.95)'); r.addColorStop(1, 'rgba(255,250,240,0)')
      ctx.globalAlpha = k; ctx.fillStyle = r; ctx.beginPath(); ctx.arc(p.tip.x, p.tip.y, 34, 0, Math.PI * 2); ctx.fill()
      ext(p.tip.x, p.tip.y, 35)
    }
    arrow.style.transform = `translate(${p.tip.x.toFixed(1)}px,${p.tip.y.toFixed(1)}px) rotate(${p.ang.toFixed(4)}rad)`
    const op = (1 - 0.88 * show).toFixed(3)
    for (const n of dim) n.style.opacity = op
    target.style.opacity = chip.style.opacity = show.toFixed(3)
    target.style.transform = calm ? '' : `scale(${(0.9 + 0.1 * show).toFixed(4)})`
    const txt = chipLine(p.d, texts, !!grab?.btn && !grab.dragged)
    if (chipS.textContent !== txt) chipS.textContent = txt
    if (ghost.on) {
      const g = (now - ghost.t0) % GP
      ghostEl.style.opacity = ((g < 250 ? g / 250 : g < 1500 ? 1 : g < 1800 ? 1 - (g - 1500) / 300 : 0) * 0.9).toFixed(3)
      ghostEl.style.transform = `translate(${p.nock.x.toFixed(1)}px,${p.nock.y.toFixed(1)}px) scale(${ghostPressed(now) ? 0.82 : 1})`
    }
  }
  function drawFly(now: number) {
    const fl = fly!
    if (fl.calm) return drawBow(pose(now, null, 0), 0, 1) // the canvas itself fades (calmShot)
    const t = now - fl.t0, F = fl.F, s = Math.max(-28, fl.snap.x)
    drawBow(pose(now, null, s), s, 1 - smooth(0.15 * F, 0.75 * F, t))
    const pa = prog(clamp(t / F)), out = t > F ? 1 - clamp((t - F) / 300) : 1 // the trail behind the arrow stays a beat
    ctx.fillStyle = INK
    for (const d of fl.dots) {
      if (d.t > pa) break
      const al = 0.8 * clamp(1 - (pa - d.t) * 2.2) * out
      if (al <= 0.01) continue
      ctx.globalAlpha = al; ctx.beginPath(); ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2); ctx.fill()
      ext(d.x, d.y, 5)
    }
    ctx.lineWidth = 2
    for (const sp of sparks) {
      ext(sp.x, sp.y, 3); ext(sp.x - sp.vx * 0.035, sp.y - sp.vy * 0.035, 3)
      ctx.globalAlpha = 1 - sp.age / sp.life; ctx.strokeStyle = sp.col
      ctx.beginPath(); ctx.moveTo(sp.x, sp.y); ctx.lineTo(sp.x - sp.vx * 0.035, sp.y - sp.vy * 0.035); ctx.stroke()
    }
  }

  // ---- the ghost: a finger that shows the pull twice, then rests; any touch on the screen puts it off ----
  const ghostPressed = (now: number) => { const g = (now - ghost.t0) % GP; return g > 300 && g < 1500 }
  function ghostPull(now: number) {
    const g = (now - ghost.t0) % GP
    if (g > 300 && g < 1500) { const a = BASE + LOFT, m = PULL * give((smooth(380, 1150, g) * 150) / PULL); tp.x = -Math.cos(a) * m; tp.y = -Math.sin(a) * m }
    else tp.x = tp.y = 0
  }
  function ghostOff() { clearTimeout(ghostTimer); ghostTimer = 0; ghost.on = false; ghostEl.style.opacity = '0' }
  function idleArm(delay = 2000) {
    clearTimeout(ghostTimer)
    ghostTimer = 0
    if (reveal || shotOnce || reduced() || state !== 'idle') return
    ghostTimer = window.setTimeout(() => { if (state !== 'idle' || reduced() || off()) return; ghost = { on: true, t0: performance.now() }; run() }, delay)
  }
  const onRm = () => (reduced() ? ghostOff() : idleArm())

  // ---- input ----
  function down(e: PointerEvent) {
    if (state !== 'idle' && state !== 'cancel') return // a second finger, a shot in flight, the ending: ignored
    if (e.button > 0) return
    const el = e.target as Element
    const btn = !!confirm && confirm.contains(el)
    const pt = toBox(e)
    // the screen's own controls (the name keyboard, «Здесь / С собой») are not the bow; the touch only puts the ghost off
    const other = !btn && ((reveal && pr.x < 0.5) || !!el.closest('button, a, input, textarea, select, [data-act], [data-kb]') || pt.y < RANGE_TOP || pt.y > RANGE_BOT)
    if (other || off() || blocked()) { if (ghost.on || ghostTimer) { ghostOff(); idleArm(GHOST_REST) } return }
    e.preventDefault()
    try { surface.setPointerCapture(e.pointerId) } catch { /* a scripted pointer has nothing to capture */ }
    if (ghost.on || state === 'idle') { pv.x = pv.y = pv.vx = pv.vy = 0; side = 1 } // the ghost's pull is not the guest's
    ghostOff()
    // a press mid-snap draws on from where the string is
    // ms: the draw's time so far (frame()); te / t0: when the finger came down by the events' clock / by this page's
    grab = { id: e.pointerId, x0: 0, y0: 0, px: pt.x, py: pt.y, ms: 0, t0: performance.now(), te: e.timeStamp, d0: Math.hypot(pv.x, pv.y), btn, dragged: !btn, moved: 0 }
    regrab(pt)
    state = 'aim'; tapped = false
    setLive(true)
    if (!btn) setPull(pt)
    run()
  }
  /** grab offset in raw (pre-rubber) space, so a re-grab keeps the string exactly where it is */
  function regrab(pt: P) {
    const m = Math.hypot(pv.x, pv.y), r = m > 0.5 ? (PULL * ungive(m / PULL)) / m : 1
    grab!.x0 = pt.x - pv.x * r; grab!.y0 = pt.y - pv.y * r
  }
  function setPull(pt: P) {
    const rx = pt.x - grab!.x0, ry = pt.y - grab!.y0, m = Math.hypot(rx, ry), u = give(m / PULL)
    const g = m > 0 ? (PULL * u) / m : 0
    tp.x = rx * g; tp.y = ry * g
    tick(u)
  }
  /** the drawn share u passes a notch: a pop and a 4 ms buzz; near full, the glint on the head */
  function tick(u: number, glintAt = 0.97) {
    const n = Math.floor(clamp(u) * 8 + 1e-6)
    if (n > notch) { tickT = performance.now(); navigator.vibrate?.(4) }
    notch = n
    if (u > glintAt && !glinted) { glinted = true; glintT = performance.now() } else if (u < Math.min(0.9, glintAt - 0.05)) glinted = false
  }
  function move(e: PointerEvent) {
    if (!grab || e.pointerId !== grab.id || state !== 'aim') return
    const pt = toBox(e)
    grab.moved = Math.max(grab.moved, Math.hypot(pt.x - grab.px, pt.y - grab.py))
    if (grab.btn && !grab.dragged && grab.moved > 14) { grab.dragged = true; regrab(pt); setDrawn(0) } // the finger takes over from the button's own draw
    if (grab.dragged) setPull(pt)
  }
  function release(e: PointerEvent, cancelled: boolean) {
    if (!grab || e.pointerId !== grab.id || state !== 'aim') return
    const g = grab
    grab = null
    const short = g.btn && !g.dragged
    // when the finger lifted: a stalled page must not turn a short press into a shot (and an odd timeStamp origin can only
    // make the press shorter)
    const held = Math.min(e.timeStamp - g.te, performance.now() - g.t0)
    const kind = releaseKind({ cancelled, btn: g.btn, dragged: g.dragged, d: Math.hypot(pv.x, pv.y), held })
    if (kind === 'loose') return short ? fullDraw() : loose() // a hold whose full draw came with the lift, before its frame
    stats.cancels++
    state = 'cancel'; notch = 0; glinted = false // nothing sent: the string snaps home, the dots retract
    setDrawn(0)
    tapped = !cancelled && g.moved < 12 && held < 400
    run()
    if (short && !cancelled) onHoldShort?.()
  }
  const stats = { shots: 0, cancels: 0 }
  const up = (e: PointerEvent) => release(e, false), cancel = (e: PointerEvent) => release(e, true)
  /** a keyboard / VoiceOver / Switch Control activation of the confirm button: it draws and shoots at once (no hold) */
  const key = (e: MouseEvent) => { if (e.detail === 0) fire() }
  function fire() {
    // also mid-snap: an assistive tap may arrive as a short press (snapping back) and then its click
    if ((state !== 'idle' && state !== 'cancel') || off() || blocked()) return
    ghostOff()
    state = 'auto'; autoD = Math.hypot(pv.x, pv.y); tapped = false
    setLive(true)
    run()
  }
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  surface.addEventListener('pointerdown', down)
  surface.addEventListener('pointermove', move)
  surface.addEventListener('pointerup', up)
  surface.addEventListener('pointercancel', cancel)
  surface.addEventListener('lostpointercapture', cancel) // hidden, re-parented, a system gesture: let the string down
  confirm?.addEventListener('click', key)
  mq.addEventListener?.('change', onRm)
  addEventListener('resize', fit)

  // ---- the shot ----
  /** a button hold at full draw: the arrow leaves from the full string, however far the sprung one got (a stalled frame) */
  function fullDraw() {
    const a = BASE + LOFT
    pv.x = -Math.cos(a) * PULL; pv.y = -Math.sin(a) * PULL; pv.vx = pv.vy = 0
    loose()
  }
  function loose() {
    const now = performance.now(), p = pose(now), u = clamp(p.d / PULL), c = arcFrom(p)
    const end = Math.atan2(C.y - c.P1.y, C.x - c.P1.x), F = Math.round(650 - 200 * u * u)
    const fl = (fly = { t0: now, F, ang: p.ang, d: p.d, snap: { x: p.d, v: 0 }, dots: dotsOn(c, 26, 0), calm: reduced() })
    state = 'fly'; stats.shots++; shotOnce = true; notch = 0; glinted = false; grab = null
    setDrawn(1) // every loose is a shot: the border closes with it, however the string was drawn
    pv.x = pv.y = pv.vx = pv.vy = tp.x = tp.y = 0 // the string is fly.snap now
    pr.x = 1; pr.v = 0
    setLive(false)
    for (const n of dim) n.style.opacity = '0.12'
    target.style.opacity = '1'; target.style.transform = ''
    arrow.style.opacity = ''
    onShot?.({ calm: fl.calm })
    if (fl.calm) return calmShot(end)
    for (let i = 0; i < 24; i++) { // sparks: one fan off the grip, along the shot
      const ang = p.ang + (Math.random() - 0.5) * 1.75, sp = (380 + Math.random() * 520) * (0.6 + 0.6 * u)
      sparks.push({ x: G.x + p.a.x * 14, y: G.y + p.a.y * 14, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, age: 0, life: 0.35 + Math.random() * 0.35, col: Math.random() < 0.55 ? GOLD : INK })
    }
    // the arrow on the arc: squash-stretch along its speed, smaller as it goes further, a flex as it leaves the bow
    const N = 32, fr: Keyframe[] = []
    for (let i = 0; i <= N; i++) {
      const t = i / N, pp = prog(t), pt = bez(c.P0, c.P1, c.P2, pp), dv = bezD(c.P0, c.P1, c.P2, pp)
      const ang = Math.atan2(dv.y, dv.x) + 0.04 * Math.sin(2 * Math.PI * 2.4 * t) * (1 - t)
      const s = 1 - (1 - FAR) * pp, st = Math.sin(Math.PI * Math.min(1, pp * 1.05))
      fr.push({ offset: t, transform: `translate(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px) rotate(${ang.toFixed(4)}rad) scale(${(s * (1 + 0.2 * st)).toFixed(3)},${(s * (1 - 0.12 * st)).toFixed(3)})` })
    }
    T(arrow, fr, { duration: F, easing: 'linear' })
    T(head, [{ opacity: 1 }, { opacity: 0 }], { delay: F * 0.9, duration: F * 0.1 })
    T(hole, [{ opacity: 0 }, { opacity: 1 }], { delay: F * 0.9, duration: F * 0.1 })
    T(chip, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: OUT })
    const TT = F + 560 // the camera: drifts in with the arrow, holds on the hit (70 ms), punches in to the close-up
    T(world, [
      { offset: 0, transform: 'scale(1)', easing: 'cubic-bezier(.45,0,.55,1)' },
      { offset: F / TT, transform: 'scale(1.12)' },
      { offset: (F + 70) / TT, transform: 'scale(1.12)', easing: OUT },
      { offset: (F + 340) / TT, transform: 'scale(1.6)' },
      { offset: 1, transform: 'scale(1.6)' },
    ], { duration: TT })
    const ex = Math.cos(end), ey = Math.sin(end), at = (k: number) => `translate(${(ex * k).toFixed(1)}px,${(ey * k).toFixed(1)}px)`
    T(hit, [{ transform: at(0) }, { transform: at(6), offset: 0.18 }, { transform: at(-3), offset: 0.45 }, { transform: at(1.4), offset: 0.72 }, { transform: at(0) }], { delay: F + 70, duration: 220, easing: 'ease-out' })
    T(quiver, [0, 5, -4, 3, -2, 1, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })), { delay: F + 70, duration: 420, easing: 'ease-out' })
    T(q('.aim-flash'), [{ opacity: 0 }, { opacity: 0.9, offset: 0.2 }, { opacity: 0 }], { delay: F, duration: 300, easing: 'ease-out' })
    T(q('.aim-eye'), [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.3 }, { transform: 'scale(1)' }], { delay: F + 70, duration: 300, easing: 'ease-out' })
    hit.querySelectorAll('.aim-ripple').forEach((n, k) => T(n, [{ opacity: 0.6, transform: 'scale(1)' }, { opacity: 0, transform: `scale(${1.42 + k * 0.16})` }], { delay: F + 70 + k * 110, duration: 620, easing: OUT, fill: 'forwards' }))
    later(F, () => { navigator.vibrate?.(12); onLand?.(hitInfo(false)) })
    later(TT, () => done(false))
    run()
  }
  function calmShot(end: number) { // the arrow is simply in the target; the bow goes
    T(cv, [{ opacity: 1 }, { opacity: 0 }], { duration: 220 })
    arrow.style.transform = `translate(${C.x}px,${C.y}px) rotate(${end.toFixed(4)}rad) scale(${FAR})`
    head.style.opacity = '0'; hole.style.opacity = '1'
    T(chip, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 })
    onLand?.(hitInfo(true))
    later(700, () => done(true))
  }
  function done(calm: boolean) {
    state = 'done'
    cancelAnimationFrame(raf); raf = 0
    free()
    onDone?.(hitInfo(calm))
  }

  /** the next order: no fades, everything back to the filled-in details screen */
  function reset() {
    timers.splice(0).forEach(clearTimeout)
    for (const a of world.getAnimations({ subtree: true })) a.cancel() // also what the ending played on world
    anims.length = 0
    cancelAnimationFrame(raf); raf = 0
    ghostOff()
    state = 'idle'; grab = null; fly = null; sparks = []; autoD = 0; notch = 0; glinted = false; side = 1
    pv.x = pv.y = pv.vx = pv.vy = tp.x = tp.y = 0; pr.x = pr.v = 0
    setDrawn(0)
    head.style.opacity = hole.style.opacity = ''
    world.style.visibility = ''
    for (const n of dim) n.style.opacity = ''
    setLive(false)
    shotOnce = false
    draw(performance.now())
    free()
    idleArm()
  }
  /** new nodes or words on the same bow */
  function bind(b: { dim?: HTMLElement[]; texts?: Texts; confirm?: HTMLElement | null }) {
    if ('confirm' in b && b.confirm !== confirm) { confirm?.removeEventListener('click', key); confirm = b.confirm ?? null; confirm?.addEventListener('click', key) }
    if (b.dim) {
      for (const n of dim) n.style.opacity = n.style.willChange = n.style.pointerEvents = ''
      dim = b.dim
      if (live) for (const n of dim) { n.style.willChange = 'opacity'; n.style.pointerEvents = 'none' }
    }
    if (b.texts) texts = b.texts
  }
  /** the host's size changed (resize, rotation): the box is fitted again; the canvas re-allocates only if its size changed */
  function fit() {
    if (state === 'dead') return
    const r = host.getBoundingClientRect()
    const f = fitBox(r.width, r.height)
    K = f.k
    box.style.transform = `translate(${f.x.toFixed(2)}px,${f.y.toFixed(2)}px) scale(${f.k.toFixed(5)})`
    const nd = Math.min(2, Math.ceil((devicePixelRatio || 1) * K * 4) / 4) // DPR cap 2 on what reaches the screen
    if (nd !== dpr) { dpr = nd; if (cv.width || !reveal) alloc() } // iOS fires several resizes a rotation
    draw(performance.now())
  }
  function dispose() {
    if (state === 'dead') return
    reset(); ghostOff()
    surface.removeEventListener('pointerdown', down)
    surface.removeEventListener('pointermove', move)
    surface.removeEventListener('pointerup', up)
    surface.removeEventListener('pointercancel', cancel)
    surface.removeEventListener('lostpointercapture', cancel)
    confirm?.removeEventListener('click', key)
    mq.removeEventListener?.('change', onRm)
    removeEventListener('resize', fit)
    surface.classList.remove('aim-surface')
    for (const n of dim) n.style.opacity = n.style.willChange = n.style.pointerEvents = ''
    cv.width = cv.height = 0
    box.remove()
    state = 'dead'
  }

  fit()
  free()
  idleArm()
  return {
    world, reset, fire, fit, dispose, bind, stats,
    get state() { return state },
    get pull() { return Math.hypot(pv.x, pv.y) },
    get rafOn() { return !!raf },
    label(s: string) { (chip.firstChild as HTMLElement).textContent = s },
  }
}

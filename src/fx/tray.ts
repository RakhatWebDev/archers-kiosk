// The tray (from prototype/motion/fx/tray.js, Benji Taylor's «Family Values» dynamic tray), client px: the cart's
// «Далее» grows into the details panel «Здесь или с собой?», which rests 56 px below the top over the cart.
//
//   const t = tray({ box, panel, behind, button, skin, scrim, label, onClosed })   (getters for what React mounts)
//   t.open({ instant })   grow (or arrive open)          t.close()   collapse back into «Далее»; onClosed() at rest
//   t.kill()              gone at once (a reset, the Show's paper is out, a re-read bounce)      t.dispose()
// onClosed() means «no collapse is running any more»: at rest, and also when a collapse is reversed (open) or killed,
// so the owner's «closing» state never outlives it.
// Both open and close interrupt each other at any point: a reversal keeps the drawn value and its velocity.
//
// React renders every layer: the panel (positioned where it rests, its real background and top radius in CSS, hidden
// until the tray shows it), the skin and the scrim (empty divs over the box), the label host (empty; the module puts
// a clone of the button's face in it). The module only writes their inline styles. React owns `inert`.
//   skin     the panel's colour, clip-path: inset(… round …) from the button's rect and radius to the panel's rect and
//            radii (exact corners at every size); the colour lerps too.
//   label    the clone of «Далее» rides the skin's top edge and fades out in the first fifth.
//   panel    the content rides the skin's top edge (translateY) and fades in from p ≈ .3. The skin's sides and bottom
//            reach the panel's by p = .4, so the (unclipped) content never shows past them.
//   behind   the cart: scale 1 → .96 from its top, under a night scrim 0 → .32.
//   spring   one «посадка» runSpring p 0 ↔ 1; a second one moves the panel's top edge when its content changes height
//            (a ResizeObserver: the note field opening). While it closes the panel takes no taps and the (transparent)
//            button does, so «Далее» mid-collapse reopens it.
//   rest     at p = 1 the panel has no transform at all (its fixed bow layer must not get a containing block).
//   reduced  the skin takes the panel's rect at once, the cart stays put; skin, scrim and panel crossfade 200 ms.
import { SPRING, runSpring, reduced, clamp, lerp, tween, type Spring, type SpringRun } from './motion'

export type Rect = { l: number; t: number; r: number; b: number }
const pos = (v: number) => Math.max(0, v)
const rgb = (s: string) => (s.match(/[\d.]+/g) || ['0', '0', '0']).slice(0, 3).map(Number)

/**
 * The skin at progress P (pure): A = the button's box, B = the panel's (its top `T` springs on its own), radii from rA
 * (the button's) to rT/rB (the panel's top and bottom), in a W×H box. Sides and bottom arrive by P = .4.
 */
export function frame(A: Rect, B: Rect, T: number, rA: number, rT: number, rB: number, P: number, W: number, H: number) {
  const q = clamp(P, 0, 1)
  const e = clamp(P / 0.4, 0, 1)
  const t = lerp(A.t, T, P), b = lerp(A.b, B.b, e), l = lerp(A.l, B.l, e), r = lerp(A.r, B.r, e)
  const rt = pos(lerp(rA, rT, q)), rb = pos(lerp(rA, rB, q))
  return { t, b, l, r, rt, rb, clip: `inset(${pos(t)}px ${pos(W - r)}px ${pos(H - b)}px ${pos(l)}px round ${rt}px ${rt}px ${rb}px ${rb}px)` }
}

type Get = () => HTMLElement | null
export type Tray = { open(o?: { instant?: boolean }): void; close(): void; kill(): void; dispose(): void; readonly isOpen: boolean; readonly shown: boolean }

export function tray(o: { box: Get; panel: Get; behind: Get; button: Get; skin: HTMLElement; scrim: HTMLElement; label: HTMLElement; onClosed?: () => void; spring?: Spring }): Tray {
  const { skin, scrim, label: host, spring = SPRING.settle } = o
  let panel: HTMLElement | null = null, behind: HTMLElement | null = null, button: HTMLElement | null = null
  let want = 0, shown = false, rm = false
  let pv = 0
  let p: SpringRun | null = null, tp: SpringRun | null = null // the progress, the top edge
  let A: Rect = { l: 0, t: 0, r: 0, b: 0 }, B: Rect = { l: 0, t: 0, r: 0, b: 0 }
  let W = 0, H = 0, rA = 0, rT = 0, rB = 0, cA = [0, 0, 0], cB = [0, 0, 0], layoutTop = 0
  let label: HTMLElement | null = null

  // the panel's height changed (content added or removed): its top edge springs to the new place
  const ro = new ResizeObserver(() => {
    if (!shown || !panel) return
    const nt = panel.offsetTop
    if (nt === layoutTop) return
    const cur = tp ? tp.value : layoutTop
    layoutTop = nt
    B.b = nt + panel.offsetHeight
    if (rm || want === 0) {
      tp?.stop()
      tp = null
    } else if (tp) tp.to(nt)
    else tp = runSpring({ from: cur, to: nt, spring, onUpdate: draw, onRest: () => void (tp = null) })
    draw() // now, before paint: the new layout must not show for a frame at the stale offset
  })

  function setup() {
    const box = o.box()
    panel = o.panel()
    behind = o.behind()
    button = o.button()
    if (!box || !panel) return false
    shown = true
    const br = box.getBoundingClientRect()
    const x = (v: number) => v - br.left - box.clientLeft, y = (v: number) => v - br.top - box.clientTop
    const r = button?.getBoundingClientRect()
    W = box.clientWidth
    H = box.clientHeight
    const ps = getComputedStyle(panel)
    layoutTop = panel.offsetTop
    B = { l: panel.offsetLeft, t: layoutTop, r: panel.offsetLeft + panel.offsetWidth, b: layoutTop + panel.offsetHeight }
    // no button on screen (it scrolled away, or a re-entry): grow from a strip at the bottom
    A = r && r.width ? { l: x(r.left), t: y(r.top), r: x(r.right), b: y(r.bottom) } : { l: B.l + 16, t: H - 72, r: B.r - 16, b: H - 16 }
    const bs = button ? getComputedStyle(button) : ps
    rA = parseFloat(bs.borderTopLeftRadius) || 0
    rT = parseFloat(ps.borderTopLeftRadius) || 0
    rB = parseFloat(ps.borderBottomLeftRadius) || 0
    cA = rgb(bs.backgroundColor)
    cB = rgb(ps.backgroundColor)
    skin.style.backgroundColor = ps.backgroundColor

    if (button && r?.width) {
      label = button.cloneNode(true) as HTMLElement
      label.removeAttribute('id')
      label.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'))
      label.setAttribute('aria-hidden', 'true')
      label.removeAttribute('data-tray-next')
      label.inert = true
      label.style.cssText += `;position:absolute;margin:0;left:${A.l}px;top:${A.t}px;width:${A.r - A.l}px;height:${A.b - A.t}px;min-height:0;` +
        'background:transparent;border-color:transparent;box-shadow:none;transition:none;pointer-events:none;will-change:transform,opacity'
      host.append(label)
    }

    rm = reduced()
    for (const e of [skin, scrim, panel]) e.style.visibility = 'visible'
    skin.style.opacity = rm ? '0' : '1'
    scrim.style.opacity = panel.style.opacity = '0'
    panel.style.background = 'transparent' // the skin paints it
    panel.style.willChange = 'transform, opacity'
    if (behind) {
      behind.style.willChange = 'transform'
      behind.style.transformOrigin = '50% 0'
    }
    if (button) button.style.opacity = '0' // stays hit-testable: a tap mid-collapse reopens
    ro.observe(panel)
    return true
  }

  function teardown(focus: boolean) {
    shown = false
    tp?.stop()
    tp = null
    label?.remove()
    label = null
    for (const e of [skin, scrim]) {
      for (const a of e.getAnimations()) a.cancel()
      e.style.visibility = 'hidden'
      e.style.clipPath = e.style.opacity = ''
    }
    if (panel) {
      ro.unobserve(panel)
      for (const a of panel.getAnimations()) a.cancel()
      for (const pr of ['visibility', 'background', 'transform', 'opacity', 'willChange', 'pointerEvents'] as const) panel.style[pr] = ''
    }
    if (behind) for (const pr of ['transform', 'transformOrigin', 'willChange'] as const) behind.style[pr] = ''
    if (button) {
      button.style.opacity = ''
      // focus back to «Далее» when it was in the panel (or nowhere)
      const a = document.activeElement
      if (focus && button.isConnected && (!a || a === document.body || !a.isConnected || panel?.contains(a))) button.focus({ preventScroll: true })
    }
    panel = behind = button = null
  }

  function draw() {
    if (!panel) return
    const P = pv, q = clamp(P, 0, 1), T = tp ? tp.value : layoutTop
    const f = frame(A, B, T, rA, rT, rB, P, W, H)
    skin.style.clipPath = f.clip
    if (cA.some((v, i) => v !== cB[i])) {
      const c = clamp(P * 1.6, 0, 1)
      skin.style.backgroundColor = `rgb(${cA.map((v, i) => Math.round(lerp(v, cB[i], c))).join(' ')})`
    }
    const dy = f.t - layoutTop
    panel.style.transform = Math.abs(dy) < 0.01 ? '' : `translateY(${dy}px)`
    if (label) label.style.transform = `translate(${(f.l + f.r - A.l - A.r) / 2}px,${f.t - A.t}px)`
    if (rm) return // reduced: nothing moves, the crossfade is all
    if (behind) behind.style.transform = q ? `scale(${1 - 0.04 * q})` : ''
    panel.style.opacity = String(clamp((P - 0.3) / 0.45, 0, 1))
    if (label) label.style.opacity = String(clamp(1 - P / 0.22, 0, 1))
    scrim.style.opacity = String(q)
  }

  function rest(x: number) {
    p = null
    if (x === 0 && want === 0) {
      teardown(true)
      o.onClosed?.()
    } else if (x === 1) { // crisp at rest
      if (panel) panel.style.willChange = ''
      if (behind) behind.style.willChange = ''
      if (label) label.style.willChange = ''
    }
  }

  /** Spring p toward `to`, seeded with the drawn value and velocity (a reversal keeps its momentum). */
  function go(to: number) {
    rm = reduced()
    if (rm) {
      p?.stop()
      p = null
      pv = to
      if (to) draw()
      if (label) label.style.opacity = '0'
      const end = String(to)
      tween(skin, { opacity: end }, { duration: 200 })
      tween(scrim, { opacity: end }, { duration: 200 })
      const a = panel && tween(panel, { opacity: end }, { duration: 200 })
      if (!to) (a ? a.finished : Promise.resolve()).then(() => want === 0 && shown && rest(0), () => {})
      return
    }
    const v = p ? p.velocity : 0
    p?.stop()
    p = runSpring({ from: pv, v, to, spring, onUpdate: (x) => { pv = x; draw() }, onRest: rest })
  }

  return {
    get isOpen() { return want === 1 },
    get shown() { return shown },
    open({ instant = false } = {}) {
      if (want === 1) return
      const reversed = shown // shown with want 0: «Далее» mid-collapse, so the collapse is over
      if (!shown && !setup()) return
      want = 1
      if (panel) panel.style.pointerEvents = ''
      if (panel) panel.style.willChange = 'transform, opacity'
      if (instant) { // arrive open: the last frame of the open, drawn once
        p?.stop()
        p = null
        pv = 1
        rm = reduced()
        for (const e of [skin, scrim, panel!]) e.style.opacity = '1'
        draw()
        if (label) label.style.opacity = '0'
        rest(1)
      } else go(1)
      panel?.querySelector<HTMLElement>('.btn-back')?.focus({ preventScroll: true })
      if (reversed) o.onClosed?.()
    },
    close() {
      if (want === 0 || !shown) return
      want = 0
      if (panel) {
        panel.style.pointerEvents = 'none' // taps fall through to the cart (and its «Далее»)
        panel.style.willChange = 'transform, opacity'
      }
      if (behind) behind.style.willChange = 'transform'
      go(0)
    },
    kill() {
      if (!shown) return
      const collapsing = want === 0
      want = 0
      p?.stop()
      p = null
      pv = 0
      teardown(false)
      if (collapsing) o.onClosed?.() // a collapse cut short ends too
    },
    dispose() {
      this.kill()
      ro.disconnect()
    },
  }
}

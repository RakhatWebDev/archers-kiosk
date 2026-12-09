# Hold gestures (barista accept, hold-to-shoot bow) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make both confirm gestures on the kiosk deliberate holds: the barista holds «Бариста» for 1 s to accept; the guest holds «Показать бариста» and the bow draws and shoots by itself at full draw.

**Architecture:** The barista button gets a 1 s press-and-hold (fill bar inside the button) that replaces the 15 s `ARM_MS` arming. The bow (`src/fx/aim.ts`) stops shooting on a plain tap: a hold on the confirm button draws the string over ~1 s and looses at full draw; an early lift snaps back. The slingshot drag and the keyboard/VoiceOver path stay.

**Tech Stack:** Vite 8, React 19, TS, Tailwind v4, Vitest, Playwright (e2e in CI).

**Spec:** the owner's decisions of 2026-12-09 (below are the exact rules). Background: `docs/superpowers/specs/2026-12-08-menu-editor-hours-ops-design.md`.

## Owner decisions (verbatim intent)

- Barista button, «вариант Б»: accept is a **1 second hold**; the button fills while held; an early lift does nothing to the order (the «только бариста» line nudges as a locked tap does today). The 15 s arming (`ARM_MS`) goes away.
- Checkout bow: the guest did not understand the bow. Under «Показать бариста · N ₸» a caption **«Удерживайте, чтобы заказать»**. While the guest holds, the bow draws; at full draw it **shoots by itself** and the order goes to the barista screen, no release needed.

## Global Constraints

- Strings (RU / KK / EN), add to `src/data.ts` with `l(ru, kk, en)`:
  - `holdToOrder`: «Удерживайте, чтобы заказать» / «Тапсырыс беру үшін басып тұрыңыз» / «Press and hold to order»
  - `holdOn`: «Держите до выстрела» / «Атылғанша ұстап тұрыңыз» / «Hold until it shoots»
  - `aimHold` (chip line during a button hold): «Держите…» / «Ұстап тұрыңыз…» / «Keep holding…»
  - Barista button text (Russian only, as today, `lang="ru"`): «Бариста: удерживайте»; its accessible name stays exactly that.
- `HOLD_ACCEPT_MS = 1000` (barista) and `HOLD_DRAW_MS = 1000` (bow), exported constants.
- A11y: keyboard / VoiceOver activation (`click` with `detail === 0`) stays an immediate action on both buttons (bow: `fire()` as today; barista: accept at once). Holding is a pointer gesture only.
- Reduced motion: holds still take their full time; the bow then shows its calm shot as today.
- No new dependencies. No SQL / migration changes. Do not touch money, discounts, outbox, sync.
- Kazakh strings above go into the RESULT's proofreader table.

## Review Focus

1. A guest tapping «Бариста: удерживайте» repeatedly (fast taps, two fingers) must never accept; a 1 s hold by one finger must accept exactly once (no double queue on the lift's click).
2. A finger that slides off the barista button or is cancelled (`pointercancel`, `lostpointercapture`) mid-hold cancels; nothing is queued.
3. Bow: a plain tap on «Показать бариста» no longer shoots; it shows `holdOn` (nudge) and nothing is sent. A hold shoots exactly once, at full draw, even if the finger lifts in the same frame.
4. Bow: a drag that starts on the button (finger moves > 14 px) still becomes the slingshot, and its release still looses / cancels by distance as today.
5. While the thank-you or flight plays, new presses on either button do nothing.

---

### Task 1: Barista accept is a 1 s hold

**Files:**
- Modify: `src/orderFlow.ts` (remove `ARM_MS`, change `tapAction`), `src/orderFlow.test.ts` (or the existing test file covering `tapAction`)
- Modify: `src/Kiosk.tsx` (`armed` state and its timer, the button at ~line 975, `accepted()`), CSS for the fill (reuse the existing `--arm` fill styles in `src/index.css`, now driven by the hold)
- Modify: `e2e/order.spec.ts` `acceptAsBarista` (the one place that knows the gesture), `e2e/review.spec.ts` if it uses it
- Modify: `docs/guides/barista.md`, `docs/guides/owner.md` (wherever «15 секунд» / «принято» tapping is described)

**Interfaces:**
- Produces: `export const HOLD_ACCEPT_MS = 1000` in `src/orderFlow.ts`; `holdAction(s: { accepting: boolean; heldMs: number }): 'nudge' | 'accept' | 'ignore'` replacing `tapAction` (`accepting` → `ignore`; `heldMs >= HOLD_ACCEPT_MS` → `accept`; else `nudge`).

- [ ] Step 1: tests for `holdAction`: `{accepting:true, heldMs:5000}` → `ignore`; `{false, 999}` → `nudge`; `{false, 1000}` → `accept`. Run, see them fail.
- [ ] Step 2: implement `holdAction`, delete `ARM_MS`/`tapAction` and every use (grep). Tests pass.
- [ ] Step 3: Kiosk: the button accepts after a 1 s pointer hold (timer started on `pointerdown` with pointer capture; cancelled by lift before 1 s, moving > 10 px, `pointercancel`, `lostpointercapture`, a second pointer). On completion call the accept path once; swallow the lift's click. Early lift → `nudge(onlyBarista.current, …)` as a locked tap does today. A click with `detail === 0` accepts immediately. The fill bar inside the button runs only while held (CSS transition over `HOLD_ACCEPT_MS`, snaps back on cancel). Text «Бариста: удерживайте». Remove `armed` and its effect; the button is no longer `aria-disabled`.
- [ ] Step 4: thank-you origin: use the pointer position of the hold (or the button centre for keyboard), as `accepted()` does now.
- [ ] Step 5: e2e `acceptAsBarista`: drop the clock jump; press with `page.mouse.down()` over the button, wait 1.1 s, `page.mouse.up()`. Add an e2e case: a plain click does not accept (thank-you absent, outbox has no `place_order`).
- [ ] Step 6: update the guides; tsc, oxlint, vitest, build, e2e green; commit «feat(kiosk): «Бариста» accepts on a 1 s hold, no 15 s arming».

### Task 2: Hold to shoot the bow

**Files:**
- Modify: `src/fx/aim.ts` (`releaseKind`, `down`, `step` auto-draw, `release`, header comment, `TEXTS`/`chipLine`), `src/fx/aim.test.ts`
- Modify: `src/Kiosk.tsx` (confirm button ~line 1455 and `aimTexts`; the caption under it), `src/data.ts` (strings above)
- Modify: `e2e/order.spec.ts` (the tap on «Показать бариста» becomes a hold helper `holdToOrder(page)`), `e2e/review.spec.ts` if it reaches the Show

**Interfaces:**
- Produces: `export const HOLD_DRAW_MS = 1000` in `src/fx/aim.ts`; `releaseKind(o: { cancelled; btn; dragged; d }): 'loose' | 'cancel'` (no `'auto'` from a lift any more: a button hold that has not shot by lift time is `'cancel'`); `Texts` gains `hold` (from `aimHold`).
- Consumes: nothing from Task 1.

- [ ] Step 1: tests in `aim.test.ts`: `releaseKind({cancelled:false, btn:true, dragged:false, d:150})` → `'cancel'`; `({false, false, true, 50})` → `'loose'`; `({false, false, true, 20})` → `'cancel'`; `chipLine` with a `hold` flag returns `texts.hold`. Fail first.
- [ ] Step 2: aim.ts: while a button press holds (`grab.btn && !grab.dragged`), `autoD` grows linearly to `PULL` over `HOLD_DRAW_MS` (with the existing notch ticks + `navigator.vibrate?.(4)` per notch, and the glint near full); when it reaches `PULL` call `loose()` (exactly once; the following lift is ignored because state is `'fly'`). An early lift → cancel: string snaps back, nothing sent, and the confirm caption nudges to `holdOn` (expose a callback `onHoldShort?: () => void` in `AimOpts`; Kiosk shows `holdOn` in the caption for ~1.6 s). The chip line during a button hold reads `texts.hold`. Drag (> 14 px) still hands over to the slingshot as today. The `'auto'` state stays only for `fire()` (keyboard/VoiceOver). Update the header comment.
- [ ] Step 3: Kiosk: caption `holdToOrder` under the «Показать бариста · N ₸» button (small, muted, same width, visible only when the button is the bow's — i.e. when `said`); `holdOn` replaces it briefly after a short press. `aimTexts` gains `hold: t('aimHold')`.
- [ ] Step 4: reduced motion: the draw still takes `HOLD_DRAW_MS`, then the calm shot.
- [ ] Step 5: e2e: `holdToOrder(page)` = mouse down on the confirm button, wait `HOLD_DRAW_MS + 300`, mouse up; then expect the Show. Add a case: a plain click on the confirm button leaves the details screen up and shows «Держите до выстрела».
- [ ] Step 6: tsc, oxlint, vitest, build, e2e green; browser check at 820×1180 on `#/dev-kiosk` (caption visible on three languages without wrapping badly; hold shoots; tap does not); commit «feat(kiosk): hold to shoot the bow, caption «Удерживайте, чтобы заказать»».

### Whole-branch review

One fresh reviewer over `git diff app..ops4`: the Review Focus list above, touch behaviour on iPad Safari (pointer capture, `touch-action`, long-press callout / text selection must not appear on either button: `-webkit-touch-callout: none; user-select: none`), a11y (accessible names, keyboard path), no dead code from `ARM_MS`. Fix blockers and should-fix.

### Task 3: RESULT

Write `docs/superpowers/plans/2026-12-09-hold-gestures.RESULT.md` in Russian: `Status: DONE`, what changed, checks with counts, the Kazakh proofreader table, open issues, owner steps (merge → deploy → reload the iPad → try both holds; no migration).

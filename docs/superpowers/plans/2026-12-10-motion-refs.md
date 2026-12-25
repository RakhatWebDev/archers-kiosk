# Motion references (Aceternity ideas, our own code) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Five touches the owner picked from ui.aceternity.com, rebuilt in the kiosk's own motion code: a travelling border that shows hold progress, a split-flap order number, a «Хиты / Сезон» ribbon on the menu, a living splash ground, drag-and-drop photo upload in the admin.

**Architecture:** Ideas only. No Aceternity code, **no new dependencies** (no framer-motion / motion, no shadcn). CSS, WAAPI and the existing `src/fx/*` helpers (`motion.ts` play/ease/reduced, `loop.ts`), the same way `odometer.ts`, `tabs.ts`, `sheet.ts` are written. Each effect has a reduced-motion form.

**Tech Stack:** Vite 8, React 19, TS, Tailwind v4, Vitest, Playwright (e2e in CI).

**Spec:** the owner's picks of 2026-12-10 (this section). References, for the look only:
- Hold buttons ← https://ui.aceternity.com/components/moving-border
- Order number ← https://ui.aceternity.com/components/text-flipping-board
- Hits ribbon ← https://ui.aceternity.com/components/apple-cards-carousel
- Splash ground ← https://ui.aceternity.com/components/background-gradient-animation and https://ui.aceternity.com/components/noise-background
- Admin upload ← https://ui.aceternity.com/components/file-upload

Already in the kiosk, **not part of this work** (the owner also liked them; they exist): rolling cart sum (`fx/odometer.ts`), sliding category pill (`fx/tabs.ts`), card → drink sheet flight (`fx/sheet.ts`). Rejected by the owner: Sparkles, Paper Plane Send.

## Global Constraints

- The iPad has no hover: nothing may depend on hover or a cursor. Touch first; 820×1180 portrait is the target viewport.
- Brand: wine `#650103` family, cream `#FBF6EC`, night `#1A0F12`, gold accents already in `index.css`; serif display type as today. Calm and warm, not techy: no neon, no glow blobs, no rainbow gradients.
- Performance: animate only `transform`, `opacity`, `clip-path`, `stroke-dashoffset`, CSS custom properties driving those. No per-frame layout reads in loops, no WebGL/shaders, no full-screen canvas added. The splash runs all day in heat: idle CPU must not rise noticeably (measure: Chrome performance panel, 10 s idle splash, before/after, record in PROGRESS).
- `prefers-reduced-motion`: every new loop stops; progress indicators still show progress (static fill instead of motion).
- The night splash (`vitrina` `rest(true)`) stays frozen: no new loop runs there.
- Hold timings stay as they are: `HOLD_ACCEPT_MS` (barista, 1000) and `HOLD_DRAW_MS` (bow, 1000). The new visuals read them, never redefine them.
- No SQL, no migrations, no money/discount/outbox/sync changes.
- New guest strings (if any) in RU/KK/EN via `l()`; Kazakh ones go to the RESULT's proofreader table.

## Review Focus

1. The border progress on both buttons must match the real hold: it completes exactly when the bow shoots / the order is accepted, resets on an early lift, and never shows «complete» without the action.
2. The ribbon must not push the menu so far down at 820×1180 that the category tabs or the first grid row leave the screen; with 0–1 hit/season drinks it does not render at all.
3. A drink in the stop-list or archived never shows in the ribbon; admin changes to badges appear after the menu re-reads, like the rest of the menu.
4. The flip board shows the right number in every case `showNo` gives one, and nothing (no «№ –») when there is none.
5. Splash idle CPU and the night freeze (Global Constraints).

---

### Task 1: Travelling border shows hold progress (both hold buttons)

**Files:** `src/Kiosk.tsx` (bow confirm button «Удерживайте, чтобы заказать · N ₸»; barista button `hold-accept`), `src/index.css`, a small helper if needed (`src/fx/holdBorder.ts`), tests.

- [ ] A thin stroke (SVG `rect` with `rx` matching the button's radius, `pathLength=1`, `stroke-dasharray`) traces the button's perimeter from top-centre, clockwise. **At rest** (button active, nothing held): a short bright segment (~12 % of the perimeter) slowly circulates (one lap ≈ 3.5 s) — the «moving border» that invites a press. **While held:** the stroke grows from 0 to the full perimeter in exactly the hold time, then the action fires. **Early lift / cancel:** the stroke retracts in 200 ms and the idle comet resumes.
- [ ] Bow button: progress follows the bow's own draw (expose the hold start/end from `createAim` via a callback or read its state; do not start a second independent timer that could drift from `HOLD_DRAW_MS`). Locked button (no «Здесь / С собой» yet): no comet, dim stroke.
- [ ] Barista button: replaces or sits on top of the existing `--hold` fill (keep whichever reads better at arm's length; record the choice). Colour on the receipt (light paper): wine; on the dark details footer: cream/gold.
- [ ] Reduced motion: no idle comet; progress shown as a static fill step at press, full at action.
- [ ] Tests: unit test for any progress math helper; e2e: during a hold the border's progress attribute/variable rises, after an early lift it is back to 0.

### Task 2: Split-flap order number on the barista screen

**Files:** `src/Kiosk.tsx` / `src/Receipt.tsx` (where the Show renders «№ N»), new `src/fx/flipboard.ts`, `src/index.css`, tests.

- [ ] When the Show opens, each digit of the number flips like a station board: 2–4 intermediate characters per digit, ~60 ms per flap, digits settling left to right, total ≤ 700 ms; upper and lower half-cards with a hinge shadow; colours matching the receipt. The final text is the real number from the start for screen readers (`aria-label`), the flaps are `aria-hidden`.
- [ ] No number (`showNo` none): nothing rendered, as today.
- [ ] Reduced motion: the number appears with a 150 ms fade.
- [ ] Tests: the helper's flap sequence for «7», «12», «105» ends on the right digits and has the right length; e2e: the Show's number reads «№ 1» for the first order of the day on the fake DB.

### Task 3: «Хиты / Сезон» ribbon on the menu

**Files:** `src/Kiosk.tsx` (menu screen), maybe `src/fx/ribbon.ts`, `src/index.css`, `src/data.ts` (strings), tests.

- [ ] Above the menu grid (under the category tabs, or above them if that reads better — decide at 820×1180 and record it), a horizontally swipeable row of large cards (photo, name, price, badge) for every **available, non-archived** drink with `badge` `hit` or `season`, hits first. Native horizontal scroll with `scroll-snap` and momentum, no custom drag engine. Cards about 70 % of the grid card height so the first grid row stays visible.
- [ ] Rendered only when there are ≥ 2 such drinks. Shown on every category or only the first — pick the one that keeps the menu calm, record it.
- [ ] A tap on a ribbon card opens that drink exactly like a grid card (same `sheet.ts` flight from the ribbon card's photo, same quick-add rules for single-size drinks).
- [ ] Section label in three languages: RU «Хиты и сезонное», KK «Хиттер мен маусымдық», EN «Hits and seasonal» (add to `data.ts`; Kazakh to the proofreader table).
- [ ] Reduced motion: no entrance animation; scrolling stays.
- [ ] Tests: unit test for the selection (badge, available, archived, order, ≥ 2 rule); e2e: on the fake DB the ribbon shows the hit drinks and a tap opens the sheet.

### Task 4: A living splash ground

**Files:** `src/fx/vitrina.ts`, `src/index.css`, tests if logic is added.

- [ ] Over the existing per-drink ground: a very slow drift of the radial layers (one cycle ≥ 40 s, transform only) and a fine film grain (a small tiled SVG `feTurbulence` image generated once as a data URI, opacity ≈ 0.05–0.08, static or position stepped at ≤ 8 fps). Tones from the current chapter's colour, never a new palette.
- [ ] Night splash (`rest(true)`) and reduced motion: grain static, no drift.
- [ ] Record the idle CPU before/after (Global Constraints). If it rises noticeably, drop the drift and keep the grain.

### Task 5: Drag-and-drop photo upload in the admin

**Files:** `src/admin/DrinkPanel.tsx`, `src/admin/admin.css`, tests.

- [ ] The photo area accepts a dropped image file: dashed outline and «Отпустите, чтобы загрузить фото» while a file is dragged over it; the drop goes through the same `pick()` path as «Загрузить фото» (same checks, compression, errors). The «Загрузить фото» button stays (the iPad has no drag).
- [ ] Non-image drops: the same error text `pick()` gives today. A drop elsewhere on the panel does not navigate the browser to the file (prevent default on the panel).
- [ ] Tests: a component or unit test that a drop with a PNG goes through the pick path and one with a text file shows the error.

### Whole-branch review

A fresh reviewer over `git diff app..ops5`: the Review Focus list, Global Constraints (no new deps, no hover reliance, reduced motion, night freeze, idle CPU numbers recorded), touch behaviour at 820×1180, accessibility (names, `aria-hidden` on decoration), visual consistency with the brand. Fix blockers and should-fix.

### Task 6: RESULT

`docs/superpowers/plans/2026-12-10-motion-refs.RESULT.md` in Russian: `Status: DONE`, what changed per item, the CPU numbers, checks with counts, the Kazakh proofreader table, open issues, owner steps (merge → deploy → reload the iPad → what to look at; no migration).

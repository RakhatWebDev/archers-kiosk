# Kiosk design pass (Taste + Apple Design) — 2026-12-03

Two read-only audits of the kiosk screens produced two plans. This file is the merged, authoritative plan for the design pass. The detailed steps (selectors, values, code shapes) live in the two plan files; this file decides which of them are built and how the overlaps are resolved.

- **Taste plan + critique:** `C:/Users/rzhus/AppData/Local/Temp/ak-design/plans/taste-plan.json` — steps S1–S16, photo swaps, owner questions; `critique` overrides `plan` where they differ (its `cut`, `change` and `missing`).
- **Apple Design plan:** `C:/Users/rzhus/AppData/Local/Temp/ak-design/plans/apple-plan.json` — steps by id (press-feedback, opt-no-replay, upsell-reserve, …), `do_not`, `device_checks`.
- **Audit screenshots and photo candidates:** `C:/Users/rzhus/AppData/Local/Temp/ak-design/` (`photos-candidates/` with `candidates-credits.json`).

The showcase plan (`2026-12-02-archers-kiosk-showcase.md`) stays authoritative for logic, flows, timers, storage, the outbox and the guest texts.

## Decisions (user, 2026-12-03)

1. **Brand red is the logo's `#650103`.** One token (`--color-primary`), plus `theme-color` in `index.html` and `public/manifest.webmanifest`, and every literal derived from the old `#6B1E2E` / `rgb(107 30 46 …)`. Admin and Login inherit it.
2. **Primary buttons on dark grounds are cream with a wine label** (Taste S4, option A). The raspberry `#B8324A` / white pair in `[data-theme='c']` is deleted: one red in the kiosk. If «Добавить» on the drink sheet reads like the chosen size tile, set it in weight 700 (critique S4).
3. **Splash: calm crossfade** (Apple `splash-calm`): the next photo fades in over the current one (no dip to dark), only the visible photo drifts, once. Pager dots and `.glow` go (Taste S3). **Under Reduce Motion the splash holds the first photo still** (the 6 s interval does not advance while `prefers-reduced-motion: reduce`).
4. **Display face is Prata** (one weight, 400), self-hosted like Golos Text (`public/fonts/prata.woff2`, OFL kept in the name table); no Google Fonts left. Decided 2026-12-04 after a comparison; it replaced Cormorant Garamond, which this pass first kept. Prata has no … or №: Georgia draws them.
5. **Apple input changes approved:** `fresh-screen-guard` (350 ms), `stepper-trash`, `keyboard-typing` part (b) only (⌫ repeats while held; part (a), per-pointer letters, is NOT built), `swipe-down` on the drink photo.
6. **Taste S15 is cut** (critique). Its no-copy half is built: `document.documentElement.lang = lang` (receipt keeps `lang="ru"`), the menu's category heading becomes the screen's h1, LangSwitch's `aria-label` comes from the existing `CHOOSE[lang]`.

## How the overlaps are resolved

- **Press feedback — one layer** for every control family: press-in 60–90 ms, release 220 ms `cubic-bezier(.23,1,.32,1)` (Apple: instant in, soft out); `scale(.97)` on small controls and tiles, `scale(.985)` on wide bars (cart bar, primary buttons); the `--press` tone overlay (Taste) on filled controls; tone only under Reduce Motion. Written as a plain selector list, not `:where()` (critique S1). `.card-name` gets no tint: pressing the name zooms the card photo inside its frame (`scale(1.03)` on the img), like pressing the photo.
- **Option tiles:** no stagger and no pop (Taste S1/S7 + Apple `opt-no-replay`); the panel enters as one surface. Never a `both`/`forwards` fill on a transform of something tappable.
- **Option panel:** Taste S7's solid card anchored just above the controls (`bg-sheet`, border, `--r-lg`), animated with Apple `panel-popover` (rises from below, origin bottom, ~.28 s ease-out, `backwards` fill) and closed by a tap outside it. Its blur and the Apple glass-contrast step go away with the glass.
- **Upsell:** a quiet text row (critique S7), with its height reserved at the largest size so the photo and the title never move (Apple `upsell-reserve`).
- **Group tile:** `aria-expanded` + gold ring for "open"; keep the `+` sub-label (critique S7).
- **Back control:** one `Back` component (Taste S4) everywhere; it replaces `.glass-btn`, `.pill-light` and the text backs.
- **Countdown:** `transform: scaleX` with `--d` from `SHOW_MS`, kept running under Reduce Motion, track drawn in `--line-ctl` (Taste S10 + Apple `countdown` + critique S10).
- **Focus:** ring colour `--focus`, 3 px (Taste S13), hidden inside `.kiosk` on `(hover: none) and (pointer: coarse)` (Apple `focus-ring`).
- **Tabs:** tap sizes from S11, but keep `md:flex-wrap` (critique S11).
- **Menu heading:** the category title becomes a visually hidden h1 (critique "missing"), so the photo grid starts higher.
- **Quick-add count:** Taste S12's «− n» pill on the photo (fixes the chip shift on the first quick add).
- **Cart bar:** no bump on count change; it answers when the flying photo lands; large ghosts travel semi-transparent (Apple `cart-bump-on-land`).
- **Toast:** 16 px clear of the cart bar, rises from below (Apple `toast-clear`); the `role="status"` wrapper stays.
- **Dialogs:** brand-dark scrim fading in, card `dialog-in` (Apple `dialog-in`).
- **Drink sheet transitions:** Apple `sheet-fade` (every «Добавить», and open/close without View Transitions) and `vt-close-faster`.
- **Screen crossfade** (Apple `screen-crossfade`, iPadOS 18) for guest-initiated screen changes only — never «Принято», resets, the idle reset or pruning (Apple `do_not`).
- **«Принято» arming fill** (Apple `accept-arming`), duration from `ARM_MS` through a CSS variable.
- **Details keyboard:** Taste S9 (docks above the confirm button, equal key widths, phone fit) + Apple `keyboard-hit` (the gap lives inside each key) + ⌫ repeat.
- **Cart:** Taste S8 (composed for the iPad) + Apple `stepper-trash`.
- **Show screen:** Taste S10 centring; receipt colours as tokens, the note stays yellow (critique S1).
- **Type:** Taste S6 scale and reading sizes with `line-clamp-3 md:line-clamp-2` (critique S6); `text-wrap: balance` on h1/h2.
- **Edges and contrast:** Taste S13 (`--line-ctl`, placeholder in `text-muted`, readable stop-listed names).
- **Photos:** Taste S2/S3 as revised by the critique:
  - swaps: cappuccino, tea-pineapple, tea-fruit, espresso (the `-alt` candidate), matchalatte, berry-target, frappe, americano (use the `americano-alt` frame for the 1600 file unless the maker's mark is unreadable at 100%), hero-4 (`hero-alt`);
  - lem-cherry only if the lemonade row holds together (else search a light-ground cherry lemonade);
  - hero-2 only if a crop puts the pour below the roundel with a calm top (else drop it from `HEROES`);
  - search Pexels for darker latte and raf stand-ins (dark wood, soft side light) before the dimming filter goes;
  - WebP 480×600 for cards, 1600×2000 `-big` for the 15 sheet drinks, heroes under 350 KB, JPEGs removed, `credits.json` updated (author, licence, page URL for every file);
  - no grade filter on any photo (the stop-list greyscale stays), scrims only behind words.

## Not in this pass

Apple `cart-halo`; Apple `keyboard-typing` (a); the Taste website rules; any new npm dependency, haptics, sound, animation library, `will-change` sprinkling, a transform on the screen root; any change to timers other than decision 3, storage keys, the outbox and sync, the barista card's content and its Russian-only rule, and the plan's guest texts (no new UI keys).

## Order

1. **Foundation** — tokens (decisions 1–2), radius scale, button pair + `Back`, press layer, focus, type scale and reading sizes, edges and contrast, tap sizes, `text-wrap`, no-copy a11y (decision 6), Golos self-hosted.
2. **Photos and splash** — files prepared outside `src/` (can start alongside step 1), then the `Photo` component, filters and scrims, Admin's `.webp`, the splash (decision 3).
3. **Screens and motion** — drink sheet, menu (count pill, cart bar, toast, heading), cart, details and keyboard, show, dialogs, transitions, the approved input changes (decision 5).
4. **Final review and QA.**

Every step ends green: `npx tsc -b`, `npm test`, `npx vite build`, and `grep -rl dev-kiosk dist` finds nothing. New non-trivial logic gets a small test: the swipe-down maths (projection, rubber band, dismiss rule) as pure functions, and the fresh-screen guard.

## Checks

Headless at 820×1180 and 390×844, in ru and kk: Taste S16 plus the critique's added checks. Real iPad: Apple `device_checks`.

# Port plan: motion prototype + discounts + admin → real kiosk

Written for the cloud session that continues this work. Everything you need is in this repo:
`prototype/` (the approved prototype), `docs/port/reports/*.json` (exact specs from earlier rounds), and this file.

## Resumable runs (read before anything else)
This work runs as a recurring cloud scheduled task: a fresh session starts every 3 hours and may stop at any moment (usage limits). Nobody answers questions mid-run: decide within this plan's rules, and record each decision in PROGRESS.md under «Decisions taken».
1. `git fetch origin && git checkout port && git pull --ff-only origin port`.
2. If `docs/port/RESULT.md` exists and contains the line `Status: DONE`, stop at once. Change nothing.
3. Read `docs/port/PROGRESS.md` (create it from the stage list below if missing). Its `Lock:` line holds a UTC ISO time. If that time is less than 90 minutes old, another session is working: stop at once and change nothing.
4. Take the lock: set `Lock:` to the current UTC time, commit «chore(port): lock», push. If the push is rejected, pull, go back to step 2.
5. Continue from the first stage not marked `done`. Uncommitted work from an interrupted session is lost; committed WIP is kept. Inspect it with `git log` and `git diff` and build on it.
6. **Commit and push at least every 30–40 minutes, even unfinished.** Use a message starting «wip(port): <stage>» and refresh `Lock:` in the same commit. That way a usage limit costs at most ~40 minutes of work. A stage is `done` only when tsc, oxlint, vitest and build are green and it is committed.
7. After each stage, update PROGRESS.md: status, commit hash, checks, open issues.
8. At the very end: write `docs/port/RESULT.md` with `Status: DONE` and the summary required below, clear `Lock:` to `none`, commit, push.

PROGRESS.md stages: S1, S2, S3, S4m, S4a, S4b, review, fix, qa. Each one is `todo`, `in progress` or `done`.

## Cloud environment (read first)
- **No Supabase credentials exist here, and none may be added.** Tests and `vite build` do not need them. For the dev server pass placeholders:
  `VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_ANON_KEY=dev-placeholder npx vite --host 127.0.0.1 --port <port> --strictPort`
  (vite.config has `host: true`, so always pass `--host 127.0.0.1`).
- **Make the dev routes work offline.** Without a menu read the splash shows the closed state, so the guest path cannot be checked. As part of S1/S2 (the plan already adds `src/dev/seedRows.ts` and `src/dev/fakeDb.ts`), wire the DEV-only `#/dev-kiosk` and `#/dev-admin` to that in-memory fake. The kiosk must be ready with the seed menu, sample discounts (cold drinks and lemonades −20% every day 20:00–22:00; Раф −15% always) and a DEV-only way to stop-list a drink and to set the clock, so discount boundaries can be checked. All of it is gated on `import.meta.env.DEV` and absent from `dist/` (grep it). Dev pages must make no network requests other than 127.0.0.1.
- **Visual references** (the approved look, as frame strips): `docs/port/refs/`
  - `motion/strip-m1..m7.png`: moments 1–7 as approved. `motion/strip-m8.png` and `strip-m9.png` show the OLD arrow; they are superseded by the round-4 strips.
  - `round4/strip-bow.png`, `strip-accept.png`, `strip-dust.png`, `strip-morph.png`, `strip-tray-keyboard.png` plus the round-4 QA shots: bow, printer, accept, tray, keyboard, dust, morph.
  - `variants/disc-a-strip.png`, `stop-a-strip.png`: the chosen discount and «Сегодня нет» displays. Drop stop-a's «будет завтра».
  - `admin/final-*.png`: the admin prototype at 1440, 820 and 390.
- **Live prototype:** `cd prototype && python3 -m http.server <port> --bind 127.0.0.1`, then open `/motion/` (the main prototype; «▶ Показать» runs the tour), `/admin/`, `/variants/disc-a/`, `/variants/stop-a/`, `/bow/v2/`. It is static and needs no keys.
- Tools named in old reports (gstack browse, PowerShell, Windows paths) were the owner's laptop. Use what this environment has.

## Owner decisions made after the plan (2026-12-08) — they override the plan text below
- «Сегодня нет» stays MANUAL (no auto-return at 05:00). Guest text is only «Сегодня нет» / «Бүгін жоқ» / «Sold out today»; nothing promises a return.
- Grace: see rule 3 below — drinks added after the window ends (and «+» on a discounted line) go to a separate full-price line.
- Price mismatch between kiosk and server: keep the order with the kiosk's total, mark `price_mismatch`, log it; never drop or silently reprice (as the plan proposes).
- Keyboard: name max 16, Kazakh letters instead of digits in the Cyrillic layout, the note field stays (as the plan proposes).
- Rounding (down to 10 ₸ per cup, size price only, modifiers full) is provisional until the owner checks 3 Quick Resto receipts.

## Context, decisions and hard rules

CONTEXT. Archer's Coffee (Kazakhstan, Almaty, fixed UTC+5) self-order kiosk on an iPad Home Screen web app. The guest orders, turns the iPad to the barista, the barista enters it in Quick Resto (payment at the till) and taps «Бариста: принято».
REAL APP (what you change): this repo (branch `port`, based on `app`), git branch `app`. Vite 8, React 19, TS 7, Tailwind v4, Vitest, oxlint, Supabase (RLS by app_metadata.role; RPCs place_order, set_price, set_available, set_paused; tables incl. admin_events). Files: src/Kiosk.tsx (1088 lines, the kiosk), src/Drink.tsx, src/Keyboard.tsx, src/data.ts (menu + UI strings ru/kk/en), src/menuRows.ts, src/sync.ts, src/outbox.ts (outbox key ak.outbox.v1), src/Admin.tsx, src/adminMath.ts, src/fx/* (arrow.ts, loop.ts, steam.ts, cold.ts, anchors.ts), supabase/migrations/*.sql, scripts/gen-menu-seed.ts. Routes: / kiosk (role kiosk), #/login, #/admin (role admin), DEV-only #/dev-kiosk (no session; for headless checks).
PROTOTYPE (the approved source of truth for look and behaviour, plain ES modules, read-only for you): prototype/
- motion/ (the main prototype: app.js shell, data.js, styles.css, core/{motion,gesture,keyboard,textmorph,orders}.js, fx/{aim,tray,dust,printer}.js, moments/m1..m9 + moments/CONTRACT.md which documents hooks, DOM and timings),
- admin/ (admin prototype: admin.js, discount.js + discount.test.js = the discount rule with 90 passing checks, data.js, admin.css),
- prototype/variants/disc-a/ (chosen discount display «Тихая цена»), variants/stop-a/ (chosen «Сегодня нет» display «На своём месте»), bow/v2/ (aim.js reference), lab/ (orders, keyboard, tray, dust, printer labs).
Reports with exact specs and measured details (JSON, UTF-8; paths inside that start with C:/Users/... were the owner's machine: map C:/Users/rzhus/archers-wow/X → prototype/X):
- docs/port/reports/round3.json → fix (round-3 approved fixes as built), result.concepts.disc[0].spec (disc-a full spec), result.concepts.stop[0] (stop-a), result.concepts.admin, result.qa.
- docs/port/reports/round4.json → bow.api (aim module API + porting notes), result.kb, result.fa, result.fb, result.ord (lab modules), result.integrate, result.fix, result.qa.
- docs/port/reports/admin.json → audit (audit of the current Admin.tsx with bugs), result.build, result.reviews[1].real_impl_plan (the end-to-end discount implementation plan: schema, SQL rules, pitfalls), result.qa.

OWNER DECISIONS (final):
1. Discount display = disc-a «Тихая цена»: only the number changes; small struck old price over the new wine-coloured price; «до 22:00» line for timed discounts; % shown only on the drink sheet; cart «Вы экономите N ₸»; barista card shows «1 390 → 1 110 ₸ · скидка 20%» per line and Без скидки / Скидка / Итого. A stop-listed drink shows no discount.
2. «Сегодня нет» = stop-a «На своём месте»: the card stays in place, photo greys, a cream ticket «Сегодня нет» slides up; card not openable; unavailable modifiers shown pale with «сегодня нет»; a cart line that became unavailable shows «Сегодня нет» + «Убрать», «Далее» blocked with «Часть заказа закончилась — уберите отмеченное». Fix the prototype bug where the cart bar counted the unavailable drink but not its price: count and sum must agree. Any text promising a return time («будет завтра», «вернётся в 05:00») must be TRUE for the real system: check whether the DB actually resets availability; if not, use wording that promises nothing (e.g. just «Сегодня нет»).
3. Grace: a discount already in the cart is KEPT after the window ends (each cart line keeps the price snapshot from when it was added). OWNER DECISION 2026-12-08, overriding the plan's merge rule: a drink added AFTER the window ended — including «+» on a discounted line — goes into a SEPARATE line at the current (full) price; lines merge only when their price snapshot (pct) is equal. Kiosk, outbox, server and report must agree.
4. One discount per drink, applied to all its sizes. Integer 1–90 %. Mode «всегда» or «по расписанию» (days of week + from–to in Almaty time; over midnight allowed only up to 05:00, the business-day cutoff). Discounted cup price = floor(size_price*(100-pct)/100/10)*10 (down to 10 ₸, guest's favour), size price only; modifiers full price; then × qty. Keep this rule in ONE TS function and ONE SQL function so it can be changed if Quick Resto rounds differently (owner will check 3 till receipts later).
5. Round-3 approved fixes (already in motion/): over the accept button «Эту кнопку нажимает бариста» (kk «Бұл түймені бариста басады», en «For the barista only»), button «Бариста: принято»; details confirm «Показать бариста · N ₸» (kk «Баристаға көрсету», en «Show the barista»); «Вы ещё здесь?» idle dialog also at the 120 s Show timeout instead of a silent reset; Show has «Изменить заказ» (was «Назад») and «Новый заказ»; language switch Қаз/Рус/Eng in the menu header (splash arch still opens Russian by default); teas and lemonades (no modifier groups) go straight to the cart with the undo toast; header reads «Archer's Coffee» (Kiosk.tsx ~line 311 says only «Archer's»).
6. «Бариста: принято» is locked for 15 s after the Show appears (aria-disabled, slow fill, tap while locked records nothing and nudges the «Эту кнопку нажимает бариста» line). Real kiosk has ARM_MS 1500 today.
7. Hidden «Последние заказы» for the barista: 1.5 s hold on the logo (splash / menu header) opens today's orders (max 30, newest first) with statuses принят / изменён / не принят and «Принять» to recover a missed order. In the real kiosk «Принять» must go through the real accept path (outbox), exactly once.
8. Round-4 motion, chosen by the owner: «Прицел» bow (replaces the current arrow: slingshot pull, dotted arc, aim-assist always hits, plain tap/Enter/VoiceOver auto-shoots), «Далее» grows into the details tray, coffee-dust delete of a cart line, thermal-printer receipt on the Show, letter-by-letter text morph on labels, the new name keyboard (big keys, pop-up letter, two-thumb rollover, Kazakh letters Ә І Ң Ғ Ү Ұ Қ Ө Һ on the top row instead of digits in the Cyrillic layout, Cyrillic↔ENG key, hold ⌫ repeat, max 16 chars). Reduced motion must be honoured everywhere. Must be well optimized and bug-free on an iPad.
10. THE WHOLE MOTION PROTOTYPE GOES INTO THE REAL KIOSK. The owner expects https://archers-motion.vercel.app (prototype/motion) to BE the real kiosk's look and motion, not only the round-3/4 items. So all nine moments of motion/PLAN.json + moments/m1..m9 (+ .css) and core/motion.js springs («касание», «посадка», «бросок»), core/gesture.js, odometer.js (rolling numbers), fx/loop.js must be ported where the real kiosk lacks them: m1 «Витрина» splash chapters, m2 menu entry circle + tab pill/ghost labels, m3 card lift/sheet from the card, m4 size pill, m5 extras, m6 add-to-cart flight with landing squash and odometer count, m7 cart (swipe with hint after 5 s, lines), m8 bow + Show, m9 accept + beans. Keep what the real kiosk already does equally well or better (the design pass, steam, cold, Prata font, gestures, safe area): compare, and where the prototype is the newer approved design, the prototype wins. Prototype-only demo chrome is NOT ported: the «▶ Показать» tour, moment picker 1–9, top toolbar, ?check/?slow/?stop params, tour hooks.
9. Also: log a Show timeout / idle reset of an unaccepted order so the admin report can count them (kiosk-only data path, no PII beyond what orders already store); fix src/fx/loop.ts (a stop() called inside a tick callback is lost / the loop keeps running — read it and fix the root cause with a test); scripts/gen-menu-seed.ts must not overwrite admin-edited price/availability on conflict.

HARD RULES:
- Commit your work in small commits on branch `port` and push `port` (never push `app` or `main`, never force-push, never merge). Never deploy, or run `supabase db push` / any supabase CLI against a remote; the owner applies migrations. Add NEW migration files only (never edit applied ones).
- BACKWARD COMPATIBILITY IS MANDATORY: the new client will be deployed possibly BEFORE the owner applies the migration. With the old DB the kiosk must still load the menu and place orders (no discounts shown). E.g. put new per-line data inside the existing p_lines JSON (old place_order ignores unknown keys) instead of a new RPC parameter; treat a missing discount table/column as «no discounts». And the new SQL must keep accepting orders from an old cached client.
- Never print .env* files, never sign in anywhere, never type passwords, never read tokens/cookies/localStorage auth values. Do not place real orders against production Supabase.
- No new npm dependencies.
- Browser checks: use the headless browser available in this environment (e.g. Playwright/Chromium). Dev server: `npx vite --host 127.0.0.1 --port <port> --strictPort` (vite.config has host: true, so ALWAYS pass --host 127.0.0.1). Open http://127.0.0.1:<port>/#/dev-kiosk. Serve the prototype for side-by-side comparison with `python3 -m http.server <port2> --bind 127.0.0.1` from prototype/ (open /motion/). Headless rAF may be throttled: judge timing from code + measurements, not one sluggish run. Stop servers when done.
- Every stage must end with `npx tsc -b`, `npx oxlint`, `npx vitest run` and `npx vite build` passing (report the exact counts). New non-trivial logic gets tests. Keep the codebase's structure and style; smallest complete change; no speculative options.
- Port behaviour and look faithfully from the prototype, but in the real app's idioms (React components/hooks, Tailwind/index.css, existing fx/ and gesture.ts patterns). Imperative animation modules may be ported as TS modules under src/fx driven from React effects with proper cleanup (StrictMode double-mount safe).
- Write all user-visible text in ru/kk/en through data.ts UI like the existing strings. Barista-facing text stays Russian.
- Report in English, plain and concrete.

## How to run the work
Stages run in this order; each must end green (`npx tsc -b`, `npx oxlint`, `npx vitest run`, `npx vite build`) and be committed before the next:
1. **S1** data + server → 2. **S2** admin and **S3** kiosk logic (disjoint files; may run in parallel) → 3. **S4m** moments m1–m7 → 4. **S4a** bow + printer + accept → 5. **S4b** tray, keyboard, dust, text morph.
Then **review** with four independent lenses (money/time/SQL incl. a vitest table mirroring the SQL formula and backward compatibility both ways; guest/barista logic holes; motion/perf/a11y incl. rAF at rest = 0 and cleanup; admin UX + security incl. no DEV code in dist/), **fix** every blocker/should, and **final QA**: side-by-side with prototype/motion moment by moment m1–m9, full guest path ru/kk/en at 820×1180 with a discount and a stop-listed drink, reduced motion, admin at 1440×900 and 390×844, screenshots into `docs/port/qa/`.
If the Workflow tool is available, orchestrate these as agents; otherwise do them in sequence yourself.
Finish by writing `docs/port/RESULT.md`: what was done per stage, check results, open issues, and the exact owner steps (which migration file to apply, in what order relative to deploying, reload the iPad app afterwards).

## What the real kiosk already has (from the plan)
Baseline right now: branch `app`, `npx vitest run` gives 7 files and 46 tests passing. I did not run tsc, oxlint or vite build, because they write build output. Nothing was changed.

ALREADY IN THE REAL KIOSK (keep it; only restyle or extend it):
- Design pass: the tokens in src/index.css (one red #650103, cream/night/paper grounds, radii, --tap and --h-btn, the press layer with :active scale and tone, --ease-out, --m-in and --m-out), self-hosted Prata and Golos with their type scale, and the safe-area padding on .kiosk/.safe.
- Living drink on the sheet: src/fx/steam.ts, cold.ts, anchors.ts and loop.ts run on the DrinkView canvas, with tap() making a ripple. MISSING: m1's finger API (steam.touch(x,y|null) and cold.push(x,y,vx) in the prototype's fx/steam.js line 254 and fx/cold.js lines 87 and 269).
- Gestures: src/gesture.ts has project, rubberband, shouldDismiss and tooFresh. There is swipe-down to dismiss the sheet (Kiosk.tsx 960-1006), the 350 ms quiet window (hush and onClickCapture), and the slid-off-press guard.
- Quick add already exists. isQuick (data.ts 132) sends teas, lemonades and smoothies straight to the cart with the 4 s undo toast «+ name ml · Отменить» (Kiosk.tsx 240-247, 349-361). Espresso has the «extra» group, so it opens its sheet, as in the prototype. MISSING: only m6's quickAdd token flight.
- Language switch Қаз/Рус/Eng in the menu header (LangSwitch, Kiosk.tsx 778). The splash has three language buttons.
- Idle dialog «Вы ещё здесь?» after 60 s, then a 15 s count, on menu, cart and details. The Show is not covered: it silently resets after SHOW_MS 120 s (Kiosk.tsx 198-208).
- Basic stop-list display: a grey photo with a centred ink pill «Сегодня нет» (.sold-out, .sold-out-label). In the cart an unavailable line shows «Сегодня нет» + «Убрать», the offNote, and «Далее» disabled.
- Show screen: the barista card (.receipt, Russian), a countdown bar, and a «Принято» button that is disabled for ARM_MS 1500 with a CSS fill. It records once (armedNow ref).
- Motion already there, but older than the prototype: the card→sheet photo morph by View Transition (Kiosk.tsx 250-284, CSS ::view-transition-group(drink)); fadeSheet; flyToCart (a ghost on a straight path plus a 1.03 bump on the bar); the splash heroes crossfading every 6 s with a drift; the go() crossfade by View Transition; and the «signature» arrow (src/fx/arrow.ts, 343 lines) that the «Прицел» bow replaces.

MISSING (to port):
- Round-3 fixes:
  - the «Эту кнопку нажимает бариста» line and «Бариста: принято»;
  - the confirm button «Показать бариста · N ₸»;
  - the idle dialog at the Show's 120 s;
  - «Изменить заказ» and «Новый заказ»;
  - «Archer's Coffee» (Kiosk.tsx 311 says «Archer's»);
  - the 15 s aria-disabled lock.
- Discounts, end to end: there is no table, no SQL, no TS and no UI.
- The stop-a display, plus the cart-bar count/total bug, which exists here too: count = cartCount(lines) but total leaves out unavailable lines (Kiosk.tsx 218 vs 222).
- «Последние заказы».
- The Show-timeout log.
- The loop.ts fix and the seed fix.
- All motion moments m1-m9.
- The core modules: springs, odometer, drag.
- The bow, the tray, the new keyboard, coffee dust, the printer and textmorph.

Stop-list facts: products.available and modifiers.available are plain booleans (schema.sql). set_available (ops.sql) only flips them. Nothing resets them at 05:00: the only cron job, expire-unpaid, was removed in 20261202125427. So the kiosk may say only «Сегодня нет» / «Бүгін жоқ» / «Sold out today». Drop stop-a's «будет завтра / ертең болады / back tomorrow», and use no admin text that promises a return.

Realtime: the client has no subscription (no `channel` or `postgres_changes` in src). The menu is re-read every 5 min and on every return to the splash, so the new table does not need to join the supabase_realtime publication.

Server clock: server_now() exists (ops.sql 248), but the kiosk never calls it. S1 adds the offset.

## Risks (from the plan)
- OWNER: Quick Resto rounding. discounted() rounds DOWN to 10 ₸ per cup, size price only, modifiers at full price. The owner must ring 3 test receipts. If Quick Resto differs, change only src/discount.ts discounted() and public.discounted() in one new migration, plus src/discount.vectors.json.
- OWNER: «Сегодня нет» never auto-returns. products.available and modifiers.available are plain booleans with no 05:00 reset, and the expire job was unscheduled. So the guest text is only «Сегодня нет», with no «будет завтра», and the admin promises nothing. An automatic return at 05:00 would need a new column or a pg_cron job, which is a separate decision.
- OWNER: the grace rule's side effect. A line keeps the price it had when it was added (CartLine.at). Adding the same drink again after the window ends merges into that line and keeps the discounted price, and the stepper's +1 does too. The server accepts priced_at up to 24 h old, so a missed order recovered from «Последние заказы» keeps its discount. Owner to confirm.
- OWNER: price mismatch policy. For new clients a server/kiosk total mismatch is stored with the kiosk's total, price_mismatch=true and a kiosk_events row, so the order is not dropped or repriced. Old cached clients keep the old price_changed flow. The report's «Сумма» is therefore the kiosk's figure; Quick Resto stays the exact one.
- OWNER: the prototype has no note field. The real kiosk's «Добавить пожелание» (80 characters, comma key) is kept on the new keyboard. Also NAME_MAX drops from 24 to 16, and the Cyrillic layout loses its digit row (digits only on ENG).
- Migration order and backward compatibility:
  - Before the owner applies the migration: product_discounts is missing (PGRST205 → no discounts), old place_order ignores priced_at, and not_accepted events are refused with 22023 and dropped. Those logs are lost until the migration lands.
  - After it, an old cached Home Screen build shows no discounts, and the server charges it full price on purpose (no priced_at means pct 0). The owner should reload the iPad app after deploying.
- PostgreSQL time pitfalls are designed out but cannot be run here:
  - use (ts at time zone 'UTC') + interval '5 hours'; never 'UTC+5' or '+05', which are POSIX signs;
  - use isodow−1, not dow;
  - biz_day() is switched to the same fixed offset.
  The SQL is verified only by review plus the new db-check section, which the owner runs. db-check signs in with test accounts and writes test orders to whatever database .env points at.
- place_order is replaced with CREATE OR REPLACE and the exact 6-argument signature (no new parameter, no PGRST203 overload). The whole body must be copied from 20261201131044_review_fixes.sql, keeping both advisory locks, the rate limit and the guarded casts. Copying from the older 20261201121719 file would silently drop the per-user lock fix.
- Old outbox jobs must survive the update: wellFormed() requires exactly 6 argument keys, so nothing may be added at the top level of PlaceArgs. Per-line priced_at is not validated by wellFormed, by design.
- gen-menu-seed.ts: npm run db:seed writes into the already applied 20261201120338 migration. The fix changes only the script (prices and availability are no longer overwritten). It must not be run; a future menu change needs a new migration file.
- React vs imperative DOM. The prototype modules re-wrap or insert DOM: printer wraps .receipt, tray inserts a skin and scrim, textmorph rewrites labels, keyboard renders keys, and m1 renders chapters.
  - Ported naively into React-owned nodes, they cause removeChild errors and stale UI.
  - Rule: React renders the structure, or React-empty containers; the modules only animate them; and every module has a dispose for StrictMode double mount.
- The prototype is a fixed 820×1180 stage with stage-px maths (toStage, STAGE, aim's C and G). The real kiosk is responsive (phones via max-sm classes) and uses safe-area padding. Every port must use client px and viewport sizes; phones need their own headless pass.
- Performance on the iPad is unmeasured. Headless rAF is throttled and the earlier lab numbers were taken on a loaded machine.
  - m1 now runs steam or drops on the splash all day at 30 fps, where before it ran only on the opened sheet. The loop sleeps only when the page is hidden.
  - The dust's 220 ms clip-path sweep repaints in Safari.
  Needs an on-device check: frame timing, temperature, battery or charger, and the idle rAF count.
- The View Transition card→sheet morph is replaced by m3's hand-built morph. That is the newer approved design and also works on iPadOS 16-17, but it is the riskiest Kiosk.tsx rewrite: sheet open/close, swipe-down, the steam start delay and the double-tap quiet window must all keep working.
- Gesture conflicts on the drink photo: m4's horizontal size drag against the existing vertical swipe-down to dismiss against the steam tap ripple. They must be arbitrated by the dominant axis at the 10 px hysteresis.
- Wording: stop-a's «{name} только что закончился» is gendered and wrong for «Красная стрела» or «Латте». Use the neutral «Только что закончилось» / «Жаңа ғана таусылды» / «Just ran out». The Kazakh and English drafts still need a native speaker's review, as data.ts already notes.
- The not_accepted count may include orders staff accepted later from «Последние заказы» (a different event, the same order id). The S2 report subtracts the ids found in that day's orders. The «Изменить заказ» exits are not logged.
- Parallel stages S2 and S3: their file sets are disjoint. S2 must put any CSS in src/admin/admin.css, and S3 owns index.css, data.ts and Kiosk.tsx. S1 must leave seedRows (src/dev/seedRows.ts), discount.ts and the sync APIs final before both start.
- Skipped on purpose: realtime publication for product_discounts (the client does not subscribe); the prototype's demo chrome (tour, moment picker, toolbar, ?check/?slow/?stop, «Меньше движения» override); the admin demo clock, «Сбросить демо» and till-choice banner; date ranges and multiple windows per discount; the m1 WebGL crema swirl.

## Stage specs (from the plan)

### S1

S1: data + server. Runs first, alone.

FILES IT MAY TOUCH:
- NEW supabase/migrations/20261208000000_discounts.sql
- NEW src/discount.ts and src/discount.test.ts
- NEW src/discount.vectors.json
- NEW src/dev/seedRows.ts
- src/data.ts and data.test.ts
- src/menuRows.ts and menuRows.test.ts
- src/sync.ts
- src/outbox.ts and outbox.test.ts
- src/fx/loop.ts and NEW src/fx/loop.test.ts
- scripts/gen-menu-seed.ts
- scripts/db-check.ts (only an added discount section)

It must NOT touch Kiosk.tsx, Admin.tsx, App.tsx or index.css. The plan is built so that S1 compiles without any Kiosk.tsx edits; see the clock item under DATA.

MIGRATION (a new file only; never edit applied ones):
1. Table public.product_discounts:
   - product_id text primary key references products(id)
   - enabled boolean not null default true
   - pct smallint not null check (pct between 1 and 90)
   - mode text not null check (mode in ('always','schedule'))
   - days smallint[] not null default '{}' check (days <@ '{0,1,2,3,4,5,6}' and (mode='always' or cardinality(days)>0))
   - from_min smallint not null default 1200 check (from_min between 0 and 1439)
   - to_min smallint not null default 1320 check (to_min between 0 and 1439)
   - updated_at timestamptz not null default now()
   - check (mode='always' or (from_min<>to_min and (from_min<to_min or to_min<=300)))
   Days are Monday=0. One row per drink, applied to all its sizes.
   Enable RLS, with the policy "roles read" for select to authenticated using app_role() in ('kiosk','barista','admin').
   `revoke all on public.product_discounts from anon, authenticated; grant select on public.product_discounts to anon, authenticated`. Supabase's default privileges would otherwise grant writes.
   Not added to the realtime publication (the client does not subscribe).
2. Constraints:
   - `alter table public.admin_events drop constraint admin_events_kind_check, add constraint admin_events_kind_check check (kind in ('price','available','pause','discount'))`
   - the same for kiosk_events_kind_check, adding 'not_accepted'
   - create or replace log_kiosk_event, with the same signature, accepting 'not_accepted'
3. New columns:
   - orders.price_mismatch boolean not null default false
   - order_items.base_price int (null for old rows)
   - order_items.discount_pct smallint not null default 0
4. public.discounted(p_price int, p_pct int) returns int, immutable, set search_path ''. Body: `case when p_pct between 1 and 90 then (p_price*(100-p_pct))/1000*10 else p_price end`. This is integer division on a price ≥ 0, so it equals Math.floor.
5. public.discount_pct(p_product text, p_at timestamptz) returns int, stable, set search_path ''.
   - Local time: `v_l := (p_at at time zone 'UTC') + interval '5 hours'`. Never write 'UTC+5' or '+05': Postgres reads POSIX signs.
   - dow = extract(isodow from v_l)::int - 1. Use isodow, NOT dow.
   - min = extract(hour)*60 + extract(minute).
   - It returns pct only when the row is enabled and one of these holds:
     - mode = 'always';
     - from<to, the day is in days, and min>=from and min<to;
     - from>to and either (the day is in days and min>=from) or ((dow+6)%7 is in days and min<to).
   - Otherwise it returns 0.
6. Create or replace public.biz_day(ts, cutoff_hour) with `((ts at time zone 'UTC') + interval '5 hours' - make_interval(hours => cutoff_hour))::date`, keeping it immutable. This makes it independent of the tzdata version.
7. public.set_discount(p_product_ids text[], p_rule jsonb).
   - Admin only (app_role() <> 'admin' → 42501), SECURITY DEFINER, set search_path ''.
   - p_rule = {on, pct, mode, days, from, to}, with from/to in minutes, or null to delete.
   - Strict jsonb_typeof checks with guarded casts: pct is an integer 1-90; days are distinct integers 0-6; from and to are 0-1439; the over-midnight rule allows to_min ≤ 300 only. Ids: cardinality 1-100, and every id must exist. Any failure → 22023 'invalid_input: <what>'.
   - Upsert, or delete when p_rule is null, in one transaction. Insert one admin_events row per product: kind 'discount', ref 'product:'||id, before and after as jsonb in the same {on,pct,mode,days,from,to} shape, or null.
8. Grants:
   - revoke execute on set_discount, discounted and discount_pct from public, anon;
   - grant execute on them to authenticated (db-check calls the two pure ones).
9. place_order: CREATE OR REPLACE with the IDENTICAL 6-argument signature. Copy the whole body from 20261201131044_review_fixes.sql; do not add a parameter, so there is no PGRST203 overload. Per line:
   - When p_lines[i] has no 'priced_at' key (an old cached client), pct = 0, so the full price matches what that client showed.
   - When it has the key, v_at = the cast inside a BEGIN … EXCEPTION WHEN others block; unparsable → now(). Then clamp: least(greatest(v_at, now()-interval '24 hours'), now()+interval '5 minutes').
   - pct = discount_pct(product, v_at). v_unit = discounted(size.price, pct) + mods. Modifiers stay at full price.
   - Store base_price = size.price and discount_pct in the items jsonb and the insert.
   - biz_day stays at now().
10. Price mismatch (v_total ≠ p_expected_total):
   - If any line carried priced_at and p_expected_total is between 0 and 100000000: insert the order with total = p_expected_total and price_mismatch = true, insert kiosk_events('price_changed', p_id, {server: v_total, kiosk: p_expected_total, kept: true}), and return status 'ok' plus 'mismatch': true. The order was already paid at the till, so it must not be dropped or repriced.
   - Otherwise return 'price_changed' exactly as today (old clients).
   - The order is kept: availability first, then this rule.

TS:
1. src/discount.ts: a port of admin/discount.js, the single rule.
   - Constants: ALMATY_OFFSET_MIN = 300, ROUND_STEP, PCT_MIN, PCT_MAX, DAY_CUTOFF_HOUR = 5.
   - type Rule = {on:boolean; pct:number; mode:'always'|'schedule'; days:number[]; from:number; to:number}, with from/to in minutes so it matches the DB.
   - Functions: almaty(ms), bizDay(ms), discounted(price,pct), validateRule, isActive(rule,ms), ruleStatus(rule,ms), describeWhen, parsePct, parseTime, fmtTime, defaultRule, cleanRule. Validation messages are in Russian for the admin.
   - ruleFromRow(row) and ruleToRow(rule) map {enabled,pct,mode,days,from_min,to_min}.
   - Port all 90 checks of discount.test.js. Put the shared vectors in discount.vectors.json, e.g. 1290/20→1030, 1390/20→1110, 1190/15→1010, 650/33→430, 1290/90→120, and the windows 19:59/20:00/21:59/22:00, Fri 22:00-02:00 at Sat 01:59/02:00, Sun→Mon, and bizDay at 04:59/05:00.
2. data.ts:
   - Product.disc?: Rule; CartLine.at: number (server ms when the line was added).
   - A clock in the setMenu pattern: `export let clockOffset = 0; export const serverNow = () => Date.now()+clockOffset; export function setClockOffset(ms)`.
   - addLine(lines,pid,size,mods,qty=1,at=serverNow()). A merge keeps the existing line's at (the price is fixed when the line is added).
   - pctAt(p,at) = p.off||!p.disc ? 0 : isActive(p.disc,at) ? p.disc.pct : 0. A stop-listed drink never shows a discount.
   - sizePrice(p,i,at); unitPrice(l) uses l.at ?? serverNow(); listPrice(l) is undiscounted; cartSaving(lines).
   - Existing call sites in Kiosk.tsx keep compiling unchanged.
3. menuRows.ts:
   - MenuRows.discounts?: DiscountRow[] | null, where null means the table is missing (old DB).
   - rowsToMenu attaches the valid rules (validateRule) as p.disc, drops a bad one without throwing, and returns canDiscount = discounts != null. An old cache without the key still parses.
   - A pure discountRows({data,error}): codes PGRST205 or 42P01 → null; any other error → throw, so the old menu and cache stay.
4. sync.ts:
   - fetchMenuRows(db = supabase) gets a sixth query, product_discounts.select('product_id, enabled, pct, mode, days, from_min, to_min'), passed through discountRows.
   - refresh() also calls rpc('server_now') and sets setClockOffset(Date.parse(srv) - (t0+t1)/2), but only if the round trip is under 3 s; failures are ignored.
   - accept({id?,lines,name,here,note}) uses id ?? uuid(), so the history replays the same p_id, and returns the id.
   - New logEvent(p_kind,p_order,p_detail) pushes a log_kiosk_event job and flushes.
5. outbox.ts:
   - rpcArgs adds priced_at: new Date(l.at).toISOString() to each p_lines item.
   - EventArgs.p_kind and KINDS get 'not_accepted'.
   - wellFormed is unchanged: a job queued before the update, with 6 keys and no priced_at, must stay valid.
   - settle is unchanged: a 22023 on an unknown kind from an old DB is dropped.
6. loop.ts, root cause: in frame() the `raf = requestAnimationFrame(frame)` after tick() reschedules even after tick called stop(). stop() → sync() cancelled the id that had already fired and set raf = 0, so the loop runs forever with dead = true and its IntersectionObserver disconnected. Fix: frame sets raf = 0 first, and after tick does `if (!dead) raf = requestAnimationFrame(frame)`; the gap-skip path stays. loop.test.ts stubs rAF, cAF, IntersectionObserver and document and checks:
   - stop() inside tick → no further tick and no pending rAF;
   - stop() outside tick;
   - hidden or off-screen sleeps, then resumes.
7. gen-menu-seed.ts: drop `price` from the do-update lists of modifiers and product_sizes, and fix the header comment. Do NOT run npm run db:seed: it writes the applied migration file.
8. src/dev/seedRows.ts: seedRows(): MenuRows built from SEED (the inverse of rowsToMenu, with sequential size ids). It is used by S2's fake and S3's headless cache injection. Add a round-trip test.
9. db-check.ts: add an owner-run section that is not run here: set_discount validation and the admin_events row; discounted and discount_pct against discount.vectors.json; old-shape lines → no discount; new-shape lines with priced_at → discounted; a mismatch stored with price_mismatch.

ACCEPTANCE:
- All four gates pass (tsc -b, oxlint, vitest, vite build); report the counts (baseline 7 files / 46 tests).
- discount.test has ≥ 90 checks, including a TZ-independence check (vi.stubEnv TZ or a fixed ms).
- data.test: a discounted line is priced at its at, not at now; stop-listed → full price and no saving; a merge keeps the first at; cartSaving.
- menuRows.test: discounts null, discounts missing, a bad rule dropped, PGRST205 → null, other error → throws.
- outbox.test: rpcArgs carries ISO priced_at; an old 6-key job parses; a not_accepted job is well-formed.
- loop.test passes.
- `git diff --stat supabase/migrations` lists only the new file.
- grep of the migration: no 'UTC+5' or "'+05'"; isodow is present; every new function has `security definer` (where it writes) and `set search_path = ''`; revoke and grant blocks are present; place_order keeps exactly 6 parameters.
- #/dev-kiosk still loads the menu with no session (headless screenshot), and no request is sent.


### S2

S2: admin. Runs in parallel with S3; the file sets are disjoint.

FILES IT MAY TOUCH:
- src/Admin.tsx
- NEW src/admin/*: DiscountPanel.tsx, Journal.tsx, GuestView.tsx, ui.tsx (Toast, Confirm), optional admin.css imported by Admin.tsx
- src/adminMath.ts and adminMath.test.ts
- src/App.tsx (the dev route only)
- NEW src/dev/fakeDb.ts and src/dev/DevAdmin.tsx

It must NOT touch Kiosk.tsx, data.ts, index.css, sync.ts, menuRows.ts or discount.ts. It reads them only.

WHAT TO BUILD (port admin/admin.js in React; strings in Russian):
1. Admin({ db = supabase }). Every from and rpc goes through db; fetchMenuRows(db). The header note «Планшет увидит изменения при возврате на заставку или в течение 5 минут» stays.
2. Pause: the switch label reads «Принимает заказы» or «На паузе». Turning pause ON opens a Confirm («Киоск перестанет принимать заказы…»), with «Отмена» focused by default. Turning it OFF needs no confirm.
3. Drinks tab, per row:
   - photo, name;
   - a price field per size, showing «1 290» with spaces;
   - after a successful RPC, a «Сохранено ✓» mark by the field for 2 s; the control is disabled while saving;
   - the availability switch «В наличии / Сегодня нет». No text promises a return; keep «В стоп-листе: гости видят «Сегодня нет»».
   - a discount status chip from ruleStatus, re-evaluated every 15 s: «Действует сейчас · до 22:00», «Сегодня с 20:00», «Пт с 20:00», «Выключена»;
   - a one-tap discount on/off;
   - «+ Скидка», or the chip, opens the panel.
4. DiscountPanel, for one drink or many:
   - a % field (parsePct) plus quick chips;
   - a live «1 290 → 1 030 ₸» for every size, using discounted();
   - «Всегда / По расписанию», day chips Пн…Вс plus «Каждый день», from–to in Almaty time (validateRule: over midnight only up to 05:00);
   - on/off, a «Сейчас:» status line, a «Как видит гость» card preview, «Удалить скидку» (set_discount(ids, null));
   - the rounding explained once with a worked example;
   - a static one-line note in place of the till-choice banner: «Настройте такую же скидку в Quick Resto: киоск не передаёт её на кассу».
   - Saving calls set_discount(ids, cleanRule(rule)) once for all ids.
   - pct > 50 asks a Confirm.
5. Bulk:
   - row checkboxes and a per-category checkbox (only the rows shown by the filter);
   - a bulk bar «Скидка для выбранных · Сегодня нет · В наличии · Снять выбор»;
   - a summary before applying: what changes, which existing discounts get replaced, which drinks are out today;
   - availability in bulk = sequential set_available calls.
6. Filters: «Все / Скидка идёт сейчас / Со скидкой / Сегодня нет», with counts, plus a search box.
7. «Как видит гость»: a modal grid of guest cards at the current time, using the disc-a chip look (the .chip classes from index.css): the old price struck, the new price in wine, −% only here.
8. Toast: after every change, «…· Отменить». It stays 7 s with undo and 3.5 s without. Undo calls the inverse RPC.
9. Journal: db.from('admin_events').select('id, at, kind, ref, before, after').order('id',{ascending:false}).limit(30).
   - Each entry is shown in Russian («Латте 350 мл: 1 290 → 1 350 ₸», «Эспрессо: сегодня нет», «Пауза: вкл», «Раф: −15% всегда → без скидки»).
   - «Вернуть» is safe. A pure revertPlan(entry, current) in adminMath returns the RPC and its args: price → before; available and pause → !after; discount → before or null.
   - It returns needsConfirm when the current value ≠ entry.after («После этого меняли ещё раз…»).
   - It returns null when it is not revertible.
10. Price >50% confirm: replace window.confirm with the Confirm dialog, «Отмена» focused. Enter in the price field preventDefaults, so it cannot click the dialog.
11. Errors in plain Russian: 42501 «Нет прав: войдите как администратор»; 22023 «Сервер не принял значение»; network «Нет связи с сервером». No raw Postgres text.
12. Report:
   - Select orders with `select('*, order_items(*)')`. This works before and after the migration.
   - Keep «Сумма» = Σ total. Add «Скидки: −X ₸» = Σ (base_price − discounted(base_price, discount_pct))·qty, the count of discounted cups, and «Расхождения цены: N» (price_mismatch).
   - Add «Не приняты на экране: N» from kiosk_events kind 'not_accepted' with at in [day 00:00Z, day+1 00:00Z). That interval is exactly 05:00-05:00 Almaty. Leave out order_ids that exist in the day's orders (accepted later).
   - The math goes in adminMath.report().
13. adminMath.bizDay becomes discount.bizDay (fixed +5, not Intl). DAY_CUTOFF_HOUR comes from discount.ts.
14. Old DB (canDiscount false): hide all discount UI and show one line, «Скидки появятся после обновления базы». The journal and report still work.
15. Skip: the demo clock, «Сбросить демо», the till-choice banner.
16. Dev route. In App.tsx: `if (import.meta.env.DEV && route === '#/dev-admin') return <Suspense><DevAdmin/></Suspense>`, with DevAdmin = lazy(() => import('./dev/DevAdmin')) declared inside an `import.meta.env.DEV ?` ternary.
   - fakeDb.ts is an in-memory fake of exactly the calls Admin makes. Seed it from seedRows() plus a few orders, kiosk_events and admin_events.
   - from(t).select(cols) with eq, gte, lt, order and limit, thenable to {data,error}; product_discounts included.
   - rpc('set_price'|'set_available'|'set_paused'|'set_discount', args), applying the same validation errors (22023) and writing admin_events.
   - Typed as `Db = Pick<SupabaseClient,'from'|'rpc'>` via one cast.

ACCEPTANCE:
- All four gates pass; report the counts.
- adminMath.test covers: report() with discounts, mismatch and not_accepted (excluding ones accepted later); revertPlan for all 4 kinds, including needsConfirm; the fixed-offset bizDay at 23:59Z and 00:00Z.
- After `npx vite build`, grep dist for a unique marker string from fakeDb.ts (e.g. 'fake-db-dev-only'): 0 hits. DevAdmin is not emitted.
- Headless at 820×1180 and 390×844 on #/dev-admin:
  - set 20% on «Американо» every day 20:00-22:00 → the row shows 1 190 → 950 and 1 290 → 1 030, plus the chip;
  - 22:00-06:00 is refused;
  - bulk «Холодные напитки» → the summary, then apply → the chips;
  - a price 1 290 → 12 900 + Enter → Confirm with Отмена focused, and Enter cancels;
  - «Сохранено ✓» appears;
  - the toast's «Отменить» restores;
  - Journal «Вернуть» restores; with a later change it asks first;
  - pause ON asks;
  - the filters and counts;
  - «Как видит гость»;
  - zero console errors.


### S3

S3: kiosk logic. Runs in parallel with S2.

FILES IT MAY TOUCH:
- src/Kiosk.tsx
- src/data.ts (UI strings + small helpers only)
- src/data.test.ts
- src/index.css
- NEW src/orders.ts and src/orders.test.ts
- NEW src/Orders.tsx

It must NOT touch Admin, App.tsx, src/admin, src/dev, sync.ts, outbox.ts, menuRows.ts or discount.ts. It calls their S1 APIs.

1. Round-3 fixes:
   - Kiosk.tsx 311: «Archer's Coffee».
   - UI.confirm → ru «Показать бариста», kk «Баристаға көрсету», en «Show the barista». The button shows `${t('confirm')} · ${tenge(total)}`.
   - Show: Back label → UI.editOrder («Изменить заказ» / «Тапсырысты өзгерту» / «Change order»), which goes to the cart.
   - Show: a new ghost button UI.newOrder («Новый заказ» / «Жаңа тапсырыс» / «New order») opens a Dialog UI.restartAsk («Начать заново?» / «Қайта бастайсыз ба?» / «Start over?»), yes = restart → reset.
   - Above the button: p.barista-only in the guest's language, UI.baristaOnly («Эту кнопку нажимает бариста» / «Бұл түймені бариста басады» / «For the barista only»). The button reads «Бариста: принято» (Russian, lang=ru).
2. Lock:
   - ARM_MS = 15_000. The button is never `disabled`: it uses aria-disabled={!armed}.
   - CSS: the .receipt .btn-primary:disabled rules (index.css 321-328) become [aria-disabled="true"]. The --arm slow fill is kept, and the reduced-motion keep-time rule too.
   - A click while locked records nothing and nudges .barista-only: WAAPI 900 ms, colour muted→primary→muted plus scale 1.08 (colour only under reduced motion).
   - The armedNow ref keeps «records once».
3. Show timeout: setTimeout(reset, SHOW_MS) becomes setTimeout(() => setIdle(IDLE_COUNT), SHOW_MS).
   - «Продолжить» on the Show bumps a showRound state: the timer re-runs and the countdown <span key={showRound}> restarts.
   - The arm effect stays keyed on [screen] only, so it is not re-locked.
   - «Начать заново» or the count reaching 0 → reset.
4. disc-a «Тихая цена» (read every price through S1's sizePrice, pctAt, unitPrice and cartSaving with serverNow()):
   - Card chip: when discounted, the small row is «350 мл · 1 390», with the old price at .45 opacity and a 1.5 px wine strike (an <i> with transform scaleX). The price row is «1 110 ₸» in --color-primary, weight 600.
   - Under the description of a timed rule: UI.until «до {t}» / «{t}-ге дейін» / «until {t}» (fmtTime(rule.to)). Nothing for 'always'.
   - Sheet: the size tiles get the same two rows. Under the description: UI.pctUntil «−{p}% до {t}» or UI.pctToday «−{p}% сегодня» / «Бүгін −{p}%» / «−{p}% today». This is the only % on the guest's screens.
   - The upsell delta and the Add total use discounted prices. Option prices are unchanged.
   - Cart line: the struck list price ×qty, then the new price ×qty.
   - Footer: a reserved slot (visibility hidden when 0) with UI.youSave «Вы экономите {n}» / «Үнемдеуіңіз: {n}» / «You save {n}».
   - Barista card: under each discounted line, «1 390 → 1 110 ₸ · скидка 20%» (per cup, size price only). If anything is discounted, the total block becomes «Без скидки», «Скидка −N ₸», «Итого». Russian.
   - Boundary re-render: one 15 s interval while not on the splash bumps a state only when the signature of the active pcts changes. Lines keep their at, so a discount ending never reprices the cart (grace).
   - Do not port «Цена со скидкой сохранена до 22:10» (no expiry exists).
5. stop-a «На своём месте»:
   - The card stays in place, with the grey photo as a second <img> (static grayscale filter) over the colour one.
   - A cream ticket «Сегодня нет» at the photo's bottom: inset 8 px, 48 px tall, --r-sm, #FBF6EC, hairline. No second line.
   - The badge is hidden, the chips at .35, the name and description muted. The card cannot be opened.
   - On pointerdown the ticket answers with WAAPI scale 1→1.04→1 (about 250 ms) and nothing opens.
   - The count pill stays.
   - Live change while the card is mounted (track the previous off in a ref): the grey layer fades in, 600 ms ease-out (opacity only); the ticket clip-path inset(100% 0 0 0)→inset(0), 360 ms cubic-bezier(.32,.72,0,1), from +200 ms. On mount it simply shows.
   - Option panel: off modifiers stay pale (.4) in their slots, with «+690 ₸» replaced by UI.notToday («сегодня нет» / «бүгін жоқ» / «not today»), aria-disabled. Today they are hidden (Kiosk.tsx 934 filters them out).
   - An open sheet whose drink goes off: Add becomes the disabled «Сегодня нет» (exists), plus a neutral line UI.justOut, «Только что закончилось» / «Жаңа ғана таусылды» / «Just ran out». No gendered «{name} закончился».
   - Cart: the grey photo on unavailable lines.
   - Bar fix: count AND total both over available lines. The bar is visible while lines.length > 0; when anyOff, append a light « · Сегодня нет» after the total.
   - Reduced motion: 200 ms crossfades, no clip and no spring.
6. «Последние заказы»:
   - src/orders.ts ports the storage half of core/orders.js (pure + localStorage).
     - KEY 'ak.orders.v1'. Entries: {id: uuid (= the place_order p_id), at, day: bizDay(serverNow()), name, here, note, total, status: 'shown'|'accepted'|'missed'|'changed', lines: display snapshot incl. discount text, cart: CartLine[] incl. at}.
     - Today's business day only, newest first, MAX 30.
     - The NEXT transition table, with accepted final.
     - Strict validation (a trust boundary); a full storage retries with the newest 10; nothing else is touched.
     - Functions: record, mark, list, settle.
   - src/Orders.tsx: the staff screen, Russian, z-55 below the idle Dialog (z-50 → raise the Dialog to z-60).
     - The list shows time, name or «Без имени», the first 2 drinks, the total, and a status chip (accepted/missed/changed as «принят / не принят / изменён»).
     - A row opens the receipt markup; «Принять» for non-accepted entries; «Все заказы»; «Закрыть».
   - Hold to open, a useHold hook on the splash logo and the menu header brand: 1.5 s; a ring under the finger after 120 ms; >10 px, lift, cancel or a second finger cancels; the following click is swallowed.
   - Wiring:
     - The Show appears → entryId = record(snapshot).
     - «Бариста: принято» → mark(id,'accepted') and accept({id, lines, name, here, note}).
     - Leaving the Show for the cart → 'changed'.
     - Any other exit → 'missed'.
     - Page load → settle().
     - Staff «Принять» → `if (mark(id,'accepted')) accept({id, lines: e.cart, name, here, note})`. This is exactly once: there is the local final state, and the server's p_id idempotency. accept() throwing (a drink gone from the menu) → «Не удалось: напитка нет в меню».
     - The idle timer treats the open staff screen as a non-splash screen; reset() closes it.
7. Show-timeout log: when mark moves an entry shown→missed, call logEvent('not_accepted', id, {reason: 'timeout'|'new_order', total, cups, shown_s}). No name and no note.
8. Small details-footer strings: UI.pickWhere «Выберите: здесь или с собой» / «Таңдаңыз: осында ма, өзіңізбен бе» / «Choose: for here or to go». It shows while «Здесь/С собой» is unset, and a tap on the disabled confirm nudges it.
9. Guard the pruning effect (Kiosk.tsx 225-229) so it never bounces a Show that is being accepted. That is a later S4a state; add the hook point now.

ACCEPTANCE:
- All four gates pass; report the counts.
- orders.test:
  - the transitions, including accepted final;
  - mark returns false on a repeat;
  - corrupt JSON, a foreign value and a bad entry read as [];
  - 31 entries → 30; yesterday's business day is dropped;
  - cart validation.
- data.test: the bar count/total agreement helper.
- Headless, #/dev-kiosk, port 127.0.0.1 only:
  - Before load, inject localStorage 'ak.menu.v1' = seedRows() (via `node --input-type=module -e` printing JSON) with: an 'always' 15% on raf, a schedule rule covering now on iced-latte, raf available=false in a second run, and m-oat off.
  - Check the chip strike and wine price; «до HH:MM»; the sheet «−15% сегодня»; the cart «Вы экономите»; the barista lines and the three total rows.
  - Check a stop-listed raf: the ticket shows, no discount, the card does not open, the cart line shows «Убрать», «Далее» is blocked, and the bar count matches its sum.
  - Check pale oat with «сегодня нет».
  - Check the 15 s lock: a tap at 3 s and at 12 s records nothing (outbox length unchanged) and nudges; after 15 s, one tap → exactly one place_order job in ak.outbox.v1 and status 'accepted'.
  - With timers shortened from the console only: the Show idle dialog appears; «Продолжить» restarts the bar.
  - «Новый заказ» → the dialog → splash, and one not_accepted job.
  - Hold the logo 1.5 s → the list; «Принять» a missed order → one job with the same p_id; a second «Принять» → none.
  - «Archer's Coffee» shows.
  - Russian, Kazakh and English strings render.
  - Zero console errors.
  - No network calls reach the real Supabase: there is no session, so all of them return 'no_session'.


### S4m

S4m: core motion and moments m1-m7. Runs after S2 and S3, before S4a.

FILES IT MAY TOUCH:
- src/Kiosk.tsx; components may be split out: src/Splash.tsx, src/Menu bits
- src/index.css (port m1-m7 .css, the odometer CSS and the m2 tints)
- src/data.ts (strings: swipeHint «Свайпните влево, чтобы убрать» / «Өшіру үшін солға сырғытыңыз» / «Swipe left to remove»; added «Добавлено» / «Қосылды» / «Added»; the «Коснитесь» ring stays Russian, like the arch that opens Russian)
- src/gesture.ts and gesture.test.ts
- NEW src/fx/motion.ts, odometer.ts, drag.ts, vitrina.ts (m1), tabs.ts (m2), sheet.ts (m3), size.ts (m4), extras.ts (m5), toCart.ts (m6), cartFx.ts (m7), each with focused tests where pure
- src/fx/anchors.ts (add TINT by product id and MOD_COLOR by modifier id as design data, plus base and surface points for cupPoint)
- src/fx/steam.ts and cold.ts (additive touch and push only)

PORTING RULES:
- Client px everywhere. Drop STAGE, toStage and stageRect: they become getBoundingClientRect, innerWidth and innerHeight.
- Phones (the max-sm layouts) must still work.
- React owns structure. Imperative modules only animate nodes React rendered, or fill React-empty containers (refs). Every module returns a dispose, called from effect cleanup (StrictMode-safe).
- reduced() comes from fx/loop.ts and is read when a motion starts.
- Animate transform, opacity and clip-path only; ≤10 moving layers; DPR cap 2; every loop sleeps when hidden or off its screen.

CORE:
- motion.ts = core/motion.js minus the stage: ease {out (.23,1,.32,1), inOut (.77,0,.175,1), drawer (.32,.72,0,1)}, springOf, SPRING.touch «касание» (1, .25), SPRING.settle «посадка» (.8, .4), SPRING.throw «бросок» (.75, .35), spring step h = 1/240, runSpring, freeze, tween, play, clamp, lerp.
- odometer.ts = core/odometer.js plus a React <Odo value suffix roll/> wrapper (React-empty span; set() in useLayoutEffect; an sr-only text keeps the number readable).
- gesture.ts gains band() and snap().
- drag.ts = core/gesture.js drag() in client px.

WHAT EACH MOMENT CHANGES (the real kiosk has X → it gains Y):
- m1 «Витрина». Today: 3 hero photos crossfade every 6 s with a drift. The prototype wins: vitrina(el, {closed, onTap}) fills a React-empty layer in Splash.
  - Chapters every 7.2 s: latte, iced-latte, raf, matchalatte from the live menu, skipping off or missing ones.
  - Each chapter: a stacked radial ground crossfading 900 ms inOut; the arch photo entering at translateY 24 + scale .96, 700 ms out; the Russian name rising word by word out of a mask (520 ms, 60 ms stagger); the description.
  - A ticker (CSS linear, 40 s) of live Russian names, and a «Коснитесь» ring breathing over 2.4 s.
  - A finger tilts the arch (max 8°) on «посадка», with the gloss following; steam.touch parts the steam and cold.push pushes the drops.
  - Do not change the drink under a finger.
  - A tap on the arch → onTap: the Russian menu through m2. When `closed` it calls sync() instead.
  - The logo, the 3 language buttons and the «на кассе» closed state stay.
  - Reduced: an opacity crossfade, a still list, no tilt, the steam frozen.
- m2. Today: a View Transition crossfade, then a plain tab colour swap and key={cat} remount. Gains:
  - the language tap opens the menu as clip-path circle(0→R at finger), 620 ms inOut, while Splash stays mounted underneath (a `held` state) and leans back (scale 1.04, opacity .3);
  - the first 9 visible cards dealt (24 px, 360 ms, 40 ms stagger, +260 ms);
  - one wine pill rendered in JSX inside nav, as a clip-path inset over cream ghost labels, stretching via a 0.4 keyframe (300 ms), retargeted with freeze();
  - old cards sink 8 px and fade over 140 ms, new ones rise 16 px over 300 ms with a 30 ms stagger;
  - warm and cool tint layers crossfading over 400 ms.
  - Reduced: a 240 ms crossfade.
- m3. Today: the drink View Transition, CSS :active lean, fadeSheet. Replace the View Transition with the hand-built morph, which also works on iPadOS 16-17:
  - pointerdown lifts the photo (−6 px, ×1.05, critically damped spring with response .12); a slide-off drops it on «касание»;
  - open: one flyer layer from the card to the sheet photo, 460 ms drawer;
  - a colour field circle in TINT mixed with wine, 600 ms inOut + 60 ms;
  - visible neighbours step back (scale .94, opacity .4, 240 ms);
  - the sheet's parts rise (shade, back, head, then the controls at +120 ms);
  - «Меню» plays it in reverse into the card (420 ms), then a «посадка» settle at 1.03.
  - The steam start delay of 340 ms stays.
  - Reduced: crossfades.
- m4. Today: tiles, upsell and static prices. Gains:
  - an inner .sheet-cup wrapper around the photo and canvas, scaled about the cup's foot (SCALE0 1.025, GROW .085) on «посадка»;
  - a glass silhouette SVG gauge with a wave while settling;
  - a cream pill behind the tiles;
  - ml and price odometers;
  - a horizontal drag on the photo: STEP 240 px, rubber band, momentum, then snap with «бросок». Arbitrate with the existing swipe-down by the dominant axis at the 10 px hysteresis.
  - Reduced: no scale; the level and numbers swap with a 150 ms fade.
- m5. Today: panel-in and an instant pressed state. Gains:
  - each option gets a wine fill as a clip circle from the touch point (260 ms); unselected options close it, flowing toward the new pick;
  - a picked syrup or milk sends a 12 px drop in MOD_COLOR along an arc into the cup surface, then a ripple (520 ms);
  - an option can be dragged onto the cup: a ghost at 1:1 with a lag tilt; dropped elsewhere it springs home on «касание»;
  - the state commits on lift or after 180 ms.
  - Off options stay pale (from S3) and take no fill.
- m6. Today: the flyToCart ghost and a bar bump. Replace with:
  - «Добавить» shows «Добавлено» (a plain swap now; S4b morphs it);
  - a cup-holder clip (U shape, 300 ms);
  - the photo cut into a round TOKEN of 78 px that drops into the holder, then arcs to the bar's count (x inOut; y out up, then FALL; scale to .2; 620 ms);
  - the landing: the bar squashes (scaleY .96 back on «посадка»), 8 wine rays and 3 rings flash (380 ms), the count and total odometers roll, the label bumps 1.03.
  - The first bar rises from the edge.
  - Numbers are held at their old values until landing (a `held` state).
  - quickAdd: the same arc from the card photo.
  - Reduced: the sheet fades, the numbers swap.
- m7. Today: a plain list and a stepper with a trash icon. Gains:
  - lines dealt with a CSS animation, 12 px, 280 ms, 40 ms stagger, on mount only;
  - qty, line price and total odometers;
  - swipe-left: a front plate over a wine «Убрать» layer, 1:1 after 10 px, rubber band, momentum projection, commit or «бросок» back. The commit removes the line with a 200 ms fade and the rows below rise on «посадка»; S4b swaps in the coffee dust.
  - a hint after 5 s with no touch on a line, once per order: «← {swipeHint}» plus the first line peeking 56 px.
  - Reduced: no stagger; a delete fades.

ACCEPTANCE:
- All four gates pass; report the counts.
- New tests:
  - springOf values k≈632/c≈50, k≈247/c≈25, k≈322/c≈27;
  - runSpring rests on its target, with fake rAF;
  - the odometer's digit plan (direction and the 9|0 seam);
  - band and snap;
  - cupPoint math.
- Headless at 820×1180 and 390×844, sampled with $B js at fixed delays:
  - the m1 chapter changes in about 7.2 s, and a tap on the arch → the menu;
  - a closed splash does not open the menu;
  - the m2 circle and pill, rapid tab taps end on the right tab;
  - m3 open and close leave no .m3-fly or field node;
  - m4 drag snaps to a size and the price rolls;
  - m5 drop and ripple;
  - m6 token lands and the count and total equal the cart;
  - m7 swipe removes a line and the hint shows once.
- At rest on every screen: document.getAnimations() holds only the countdown and arm, and an rAF counter reads 0 over 2 s on the menu and cart.
- Under prefers-reduced-motion emulation: no transform motion and the same end states.
- No canvas leaks after leaving: count document.querySelectorAll('canvas').
- Zero console errors, also after StrictMode's double mount.


### S4a

S4a: the «Прицел» bow, the printer receipt, and the Show and accept sequence (m8/m9). Runs after S4m.

FILES IT MAY TOUCH:
- src/Kiosk.tsx
- src/index.css (port aim.css, m8.css, m9.css, the printer's style into index.css; delete the .ar* rules)
- src/data.ts (strings: aimPull «Тяните дальше» / «Әрі қарай тартыңыз» / «Pull further»; aimGo «Отпустите — заказ полетит» / «Жіберіңіз — тапсырыс ұшады» / «Let go — the order flies»; aimFull «Отпустите!» / «Жіберіңіз!» / «Let go!»; thanks «Спасибо!» / «Рахмет!» / «Thank you!»; thanksName «Спасибо, {n}!» / «Рахмет, {n}!» / «Thank you, {n}!»)
- NEW src/fx/aim.ts and aim.test.ts
- NEW src/fx/printer.ts, reveal.ts (m8), beans.ts (m9)
- DELETE src/fx/arrow.ts and arrow.test.ts

WHAT TO BUILD:
1. aim.ts, a port of motion/fx/aim.js (bow/v2):
   - createAim({host, surface, confirm, dim, label, texts, logo: '/brand/logo-round.svg', reduced, onShot, onLand, onDone}) → {reset, fire, fit, dispose, label(s), state, world}.
   - host is a React-empty fixed layer; geometry comes from its rect, not STAGE.
   - Slingshot pull from the button, a dotted arc, aim-assist that always hits, 8 notches, rubber band past 60%.
   - A plain tap, Enter or VoiceOver (click with detail 0) auto-shoots.
   - A short pull (<40 px) snaps back.
   - The ghost finger shows 2 pulls, then rests 6 s with no rAF.
   - lostpointercapture → cancel; a second finger is ignored.
   - will-change only while held. Reduced: the arrow shown in the target, onDone at 700 ms with calm.
   - In Details: `useEffect(() => { const a = createAim(...); return a.dispose }, [])`. a.label(`${name} · ${tenge(total)}`) runs on change.
   - onShot → the form is inert: no back, no typing, no second shot. It records NOTHING.
   - onDone → flushSync setScreen('show') if still on details, and hands the world snapshot to reveal.ts.
   - Remove aim(), shot and arrowShot from Kiosk.tsx (113-125, 728-758).
2. The Show layout, as in renderShow:
   - .show-top («Изменить заказ», «Новый заказ»);
   - an .m8-emblem slot;
   - h1.t-display.show-thanks: thanksName with the trimmed name, or thanks;
   - p.show-sub showBarista, p.show-pay payAtBar;
   - .prn > .prn-slot + .prn-feed > .receipt.prn-paper, RENDERED IN JSX. printer.ts only animates it and never re-wraps React nodes.
   - the countdown.
   - S3's disc lines, lock and barista-only line are kept.
3. m8 reveal.ts, from shotLanded:
   - a still copy of world (each node's drawn transform and opacity, read once) goes into the emblem slot and flies 520 ms inOut to its place (170 px, above the title);
   - a paper circle, scaled by transform, opens from the bullseye over the details, which stay mounted under it until the paper is out;
   - the words rise at 280 ms, 70 ms apart (opacity, 18 px, 440 ms);
   - at 420 ms printReceipt: a 160 ms slot, then 4-12 feed steps over about 1 s, the zigzag edge last.
   - Nothing moves after that. Reduced: a 320 ms crossfade, the card fading in over 150 ms.
4. m9 on an unlocked «Бариста: принято»:
   - FIRST, at once: mark plus accept() (exactly once, S3's path).
   - Then a `thanking` state that disables idle, the Show timer and S3's pruning bounce. It swallows taps:
     - 0 ms: a cream dot grows from the finger (260 ms);
     - 140 ms: the ending steps back;
     - 300 ms: the wine disc, scale .6→1;
     - 520 ms: the check draws (400 ms);
     - 920 ms: a pop 1→1.08→1 on «посадка»;
     - 420 ms: «Заказ {Имя} принят» / «Заказ принят» in Russian Prata;
     - 700 ms: 40 beans on two rings, one canvas, 1.4 s each with 0-300 ms delays; the canvas loop stops when the last lands;
     - 3300 ms: clone the Show DOM into a fixed layer and move the live beans canvas into it; reset(); then close the clone with a circle into the tap point (520 ms inOut) over the splash, whose m1 chapter 1 has begun; remove the clone.
   - Reduced: no dot and no beans; fades.
5. The bow reset on leaving the Show and on reset(). Cancel the world's animations first.

ACCEPTANCE:
- All four gates pass; report the counts.
- aim.test: geometry from any viewport (820×1180, 390×844, landscape); aim-assist always ends in the bullseye for random pulls; a short pull cancels; the label format.
- Headless:
  - a press and drag of 120 px, then release → impact → the Show with the emblem and the printed card. A plain tap and keyboard Enter also shoot.
  - Sliding off below 40 px sends nothing.
  - The details are inert during flight.
  - No order job exists before «Бариста: принято».
  - After 15 s one tap → exactly 1 place_order job, then a ~3.3 s thank-you, then the splash. Double-tapping during the thank-you adds no job.
  - The canvas count returns to baseline; getAnimations() is empty at rest; 0 app rAF on the static Show.
  - Reduced-motion run.
  - 390×844 run.
- Zero console errors.


### S4b

S4b: the tray, the name keyboard, the coffee-dust delete and textmorph. Runs after S4a.

FILES IT MAY TOUCH:
- src/Kiosk.tsx
- src/index.css (port tray, keyboard.css and the dust rules; remove the old .kb*, .typed and .caret rules that are no longer used)
- src/Keyboard.tsx (replaced)
- src/data.ts (NAME_MAX 24 → 16; place_order still allows 24) and data.test.ts
- NEW src/fx/tray.ts, dust.ts, textmorph.ts (+ a useMorph hook) and their tests

WHAT TO BUILD:
1. tray.ts, a port of motion/fx/tray.js:
   - The details screen becomes a panel resting 56 px below the top over the cart. The cart stays mounted behind it, scaled .96 from its top under a night scrim at .32, and inert.
   - «Далее» grows into the panel on «посадка». The skin is clip-path inset from the button's rect and radius to the panel's 28/0, and it is a React-rendered div, not one inserted by the module.
   - The content rides the top edge and fades in from p ≈ .3.
   - «Назад» collapses it back into «Далее», and the cart is not re-rendered. «Далее» mid-collapse reopens it.
   - A ResizeObserver springs the height when the note field opens.
   - Any other way in arrives open. Leaving for the Show keeps it under the S4a reveal, and reveal calls dropTray() once the paper is out. Any other exit drops it at once.
   - Focus moves to «Назад» on open and back to «Далее» after close.
   - Keep the aim binding on the panel (surface and confirm).
   - Reduced: the skin snaps, a 200 ms crossfade.
2. The keyboard (Keyboard.tsx, replaced), a port of core/keyboard.js as a React component:
   - Keys are rendered in JSX with data-kb.
   - A letter commits on pointerdown, in landing order, so a two-thumb rollover never swaps or drops letters. The following click is ignored; a click with detail 0 (a hardware key) types.
   - Each key's hit area is its whole pitch.
   - A cream callout bubble per finger from a pool, shown at least 90 ms.
   - Rows:
     - Cyrillic: ӘІҢҒҮҰҚӨҺ / ЙЦУКЕНГШЩЗХЪ / ФЫВАПРОЛДЖЭ / ЯЧСМИТЬБЮЁ, with the Kazakh row tinted gold.
     - ENG: 1234567890 / QWERTYUIOP / ASDFGHJKL / ZXCVBNM.
     - All are four rows tall.
   - The layout key flips Cyrillic ↔ ENG.
   - Space labelled пробел / бос орын / space, a hyphen key, and keycaps that show the next case.
   - ⌫ erases on down; held 450 ms it repeats every 90 ms; a slide of 16 px past it stops the repeat.
   - Name: max 16; at max the keys dim and the field shakes.
   - KEEP the real kiosk's note field: «Добавить пожелание», NOTE_MAX 80, sentence caps via the existing typeChar 'sentence', with the comma key kept for the note.
   - The name field: Prata 44 px, 34 px after 11 characters; a caret; a × clear (60 px); each new letter as span.ch rising 4 px over 120 ms (m7 letterTyped); «Придумать имя» lays its letters 22 ms apart.
   - The laptop's physical keyboard still types.
   - Export typeChar(value, ch, max, caps); update data.test (the 16-character limit).
3. dust.ts, a port of fx/dust.js:
   - crumble(row, {done, layer}): about 360 grains, a 220 ms left→right clip sweep, gone by about 690 ms; one canvas at DPR ≤ 2, freed at the end; up to 8 rows below rise on «посадка».
   - done() must remove the row synchronously (flushSync setCart).
   - It is used by the trash «−» at qty 1 and by m7's swipe commit.
   - clearDust() runs on reset and on any screen change.
   - Reduced: a 200 ms fade.
4. textmorph.ts and useMorph(ref, text), ports of core/textmorph.js: letters keyed by character plus occurrence on «посадка», the width springing, an sr-only full text. React renders an empty label span; the hook sets the text.
   - It is used for: m6 «Добавить» → «Добавлено»; the tray's «Далее» → «Показать бариста · N ₸» at 200 ms; the menu language switch, batched with morphAll (tabs and pill ghosts, «Начать заново», the cart-bar word, «Оформить»); the cart-bar word «1 напиток → 2 напитка» next to the rolling odometers.
   - finish() runs on a screen change. Reduced: an instant swap.

ACCEPTANCE:
- All four gates pass; report the counts.
- Tests:
  - typeChar: caps at the start and after a space or «-»; no leading or doubled separators; 16 and 80 limits; sentence mode.
  - textmorph pairing by character plus occurrence (a pure helper).
  - dust grain sampling counts (pure).
  - tray interpolation (rect and radius lerp, pure).
- Headless:
  - Two-finger rollover: scripted pointerdowns 40 ms apart with overlapping holds typing АЙГЕРИМ → «Айгерим»; fast АННА → «Анна».
  - Holding ⌫ for 1.2 s erases about 9.
  - Layout flip mid-word.
  - A 19-letter name stops at 16.
  - The note still accepts a comma and 80 characters.
  - «Далее» opens the tray and «Назад» closes it with the cart unchanged; a tap mid-collapse reopens.
  - Bow → Show → the tray dropped.
  - Trash and swipe crumble a line; the canvas is gone by about 800 ms.
  - The language switch morphs labels and leaves no spans: after 1 s the labels' innerHTML is plain text.
  - The reduced-motion run, and runs at 390×844 and 820×1180.
  - Zero console errors.
  - getAnimations() and rAF are idle at rest.

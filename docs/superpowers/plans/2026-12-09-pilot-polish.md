# Pilot polish (8 items) Implementation Plan

> **For agentic workers:** executed in the cloud per `docs/ops/RUN.md` (implementer → independent refuting reviewer
> per task). Steps use checkbox (`- [ ]`) syntax.

**Goal:** close what the second independent review (2026-12-09: code 8, UX 8, reliability 8, launch 6) found, before
the pilot week.

**Architecture:** same stack and layers. One new SQL migration `20261209000400_pilot.sql` ("migration E"). One new
dev dependency is approved by the owner: `@playwright/test` (Task 6 only).

**Context:** spec `docs/superpowers/specs/2026-12-08-menu-editor-hours-ops-design.md`; earlier decisions in
`git show 3617dd0:docs/ops/PROGRESS.md` and `git show 5e19548:docs/ops/PROGRESS.md`. Migrations up to
`20261209000300_quality.sql` are **applied in production**: never edit them; redefine functions in migration E.
Out of scope: the «Бариста: принято» button (the owner is still deciding; do not change who may tap it or how).

## Global Constraints

- Old cached clients keep working against migration E; this client keeps working against the DB without E until the
  owner applies it (feature-detect, as `fetchMenuRows` does with 42703 / `OLD_SELECTS`).
- Every new guest-facing string in RU, KK, EN (`src/data.ts` style); KK never puts a suffix after a time, number or
  name. Staff/admin strings are Russian.
- Money in integer tenge; time logic only in `src/hours.ts` / `src/discount.ts` and their SQL twins with shared vectors.
- No order may be lost or double-counted by any change; `npm run test:sql` and vitest cover every SQL change.

## Review Focus

1. A sign-out mid-order: the guest finishes, the order is queued, nothing is sent until staff sign in, then it is.
2. An order accepted offline at 04:50 and sent at 06:00 lands in the previous business day; a forged far time does not.
3. A closed date in the schedule: kiosk closed text, `hours_open`, `next_opening`, opening alert and day summary agree.
4. Editing a cart line keeps the quantity and never duplicates or drops the line.
5. The healthcheck ping never blocks or fails `ops_tick`, with or without a URL set.

---

### Task 1: a sign-out never takes the kiosk away (item 1)

**Files:** `src/App.tsx` (~33), `src/session.ts`, `src/Kiosk.tsx`, `src/sync.ts`; tests for pure parts.

- [ ] Once this page has run as the kiosk, a later `SIGNED_OUT` (or a refresh failure) keeps `<Kiosk />` mounted: the
  guest's cart and screen stay, accepted orders queue in the outbox as offline does.
- [ ] The splash and the staff screen show a clear staff notice «Киоск вышел из аккаунта — войдите (Вход для
  персонала)» linking to `#/login`; after signing in as the kiosk the app returns to the kiosk and the outbox flushes.
- [ ] A page opened with no session at all still shows `NotConnected`, as today.

### Task 2: the business day comes from the moment of acceptance (item 2)

**Files:** migration E; `src/outbox.ts` (`rpcArgs`/`PlaceArgs`), `src/dev/fakeDb.ts`, SQL tests, vitest.

- [ ] `place_order` gains optional `p_accepted_at timestamptz default null` (keep every old signature callable; drop
  and recreate carefully, as migration A did for `p_kiosk_no`). Clamp it to `[now() - 48 h, now() + 5 min]`, else use
  `now()`. `biz_day` comes from it; a new `orders.accepted_at` column stores it (`created_at` stays the arrival time).
- [ ] The client sends the acceptance time it already has (the moment the order was marked accepted); a job queued by
  an older build has none and keeps today's behaviour.
- [ ] Reports and `day_summary` use `biz_day` as today. Note in RESULT: a late order can change a day whose summary was
  already sent (no re-send).

### Task 3: the staff screen cannot close the kiosk by mistake (item 3)

**Files:** `src/Staff.tsx` (~111, ~168, ~254).

- [ ] The staff screen's exit button reads «Выйти» (no other «Закрыть» left on it).
- [ ] Every «Закрыть сейчас» needs the confirming second tap (today only the no-end case does), with the text saying
  until when guests cannot order.

### Task 4: barista screen and guest polish (item 4)

**Files:** `src/StaffOrders.tsx` (`Receipt`), the Show screen in `src/Kiosk.tsx`, the drink screen, `src/data.ts`.

- [ ] Every line on the barista receipt shows its price (discounted lines keep today's «было → стало»), so the barista
  can check the sum line by line.
- [ ] The chosen milk / add-on is visibly different from the others (fill or border colour, not only a check mark),
  contrast ≥ 3:1 against the unchosen ones.
- [ ] The thank-you no longer inflects the name: e.g. «{n}, заказ принят» / «{n}, тапсырыс қабылданды» / «{n}, your
  order is in».
- [ ] EN name of `shake-plombir`: «Ice cream», desc «Milkshake with vanilla ice cream» (RU/KK unchanged).
- [ ] While the drink sheet is open, the menu behind it is `inert` (screen reader and focus cannot reach it).
- [ ] The «Показать бариста» label never renders split («Пока зать») while it appears: check the animation in the
  browser at 820×1180 and fix the cause.

### Task 5: edit a cart line (item 5)

**Files:** cart in `src/Kiosk.tsx`, the drink screen, `src/orders.ts` or a new pure helper with tests.

- [ ] Tapping a cart line opens the drink screen preset to that line (size, add-ons); «Сохранить» replaces the line in
  place, keeping its quantity; «Отмена» changes nothing. The edited line is priced like a fresh add (current price and
  discount), and merges with an identical existing line the same way a fresh add would.
- [ ] A stop-listed or archived drink in the cart can still only be removed («Сегодня нет» as today).

### Task 6: one end-to-end browser test in CI (item 6)

**Files:** `package.json` (devDependency `@playwright/test`), `playwright.config.ts`, `e2e/order.spec.ts`,
`.github/workflows/ci.yml`; keep vitest from picking up `e2e/`.

- [ ] Against `vite` dev on `#/dev-kiosk` at 820×1180: splash → size chip → cart → «Оформить» → … → «Показать
  бариста» → accept (the 15 s arming made fast through a test-only hook or clock control, not a 15 s wait) → thank-you
  → splash; the fake DB holds the order once.
- [ ] Offline variant (`context.setOffline(true)`): the order stays in the outbox; back online it is sent once.
- [ ] Put the accept gesture in one helper so a later change of the button touches one place.
- [ ] CI job installs Chromium (`npx playwright install --with-deps chromium`) and runs the spec.

### Task 7: owner guide and closed dates (item 7)

**Files:** `docs/guides/owner.md`; migration E; `src/hours.ts` + vectors; `src/admin/Settings.tsx`; SQL tests.

- [ ] owner.md: Telegram is already connected by the developer (to change the group or bot: ask the developer, who runs
  `npm run tg:setup`); explain «Не сохранены сервером» (report tile and Telegram alert) and «Выходные дни» below.
- [ ] Closed dates: the schedule JSON gains an optional `closed: ["YYYY-MM-DD", …]` (business days, ≤ 60 entries,
  sorted, unique) — no new setting and no signature change. `validateHours`/`hours_valid`, `hoursOpen`/`hours_open`,
  `nextOpening`/`next_opening`, `closedText`, the opening alert and the day summary all treat a listed business day
  as closed. Old clients ignore the key. Shared vectors cover it.
- [ ] Admin «Настройки → Режим работы»: a «Выходные дни» list (add a date, remove it); past dates drop off on save.

### Task 8: an outside watchdog (item 8)

**Files:** migration E; `src/admin/Settings.tsx`; owner.md.

- [ ] Setting `healthcheck_url` (admin-only RPC `set_healthcheck_url(text)`, only `https://hc-ping.com/…` or empty).
  Each `ops_tick` pings it via `pg_net` (GET, fire and forget) when set; a failure never affects the tick.
- [ ] Admin «Настройки → Сторож»: the field, a short explanation and «Сохранить».
- [ ] owner.md: create a free healthchecks.io check (period 5 min, grace 15 min), connect its Telegram integration to
  the same group, paste the ping URL. If Supabase or its cron stops, healthchecks.io alerts.

### Whole-branch review, then Task 9: verification and RESULT

- [x] Whole-branch review per RUN.md (four lenses); fix blockers and should-fixes.
- [x] Task 9: tsc, oxlint, vitest, vite build, `npm run test:sql`, the Playwright spec; a browser pass over every
  changed screen. Write `docs/superpowers/plans/2026-12-09-pilot-polish.RESULT.md` with `Status: DONE`, what changed
  per item, KK strings for the proofreader, open issues, and owner steps: apply migration E (`--dry-run` first) →
  `npm run db:check` → deploy → healthchecks.io setup → what to look at on the iPad.

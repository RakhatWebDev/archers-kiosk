# Quality pass (11 items) Implementation Plan

> **For agentic workers:** executed in the cloud per `docs/ops/RUN.md` (implementer → independent refuting reviewer
> per task). Steps use checkbox (`- [ ]`) syntax.

**Goal:** close the weaknesses two independent reviews found on 2026-12-09 (scores: code 7, UX 8, reliability 7,
launch 6) without changing what the product does for the owner.

**Architecture:** same stack and layers as today (Vite + React 19 + TS, Supabase RPCs, localStorage outbox, fake DB for
DEV routes). One new SQL migration (`20261209000300_quality.sql`, "migration D"). A PostgreSQL-16 SQL test suite runs in
GitHub Actions. No new npm dependencies.

**Context the executor needs:** the approved spec `docs/superpowers/specs/2026-12-08-menu-editor-hours-ops-design.md`
and the decisions in `docs/ops/PROGRESS.md` as of commit 3617dd0 (`git show 3617dd0:docs/ops/PROGRESS.md`) still hold.
Migrations up to `20261209000200_review_fixes.sql` are **applied in production**: never edit them.

## Global Constraints

- No new npm dependencies (no testing-library either): test pure modules with Vitest.
- Old cached clients keep working against the new DB, and the new client keeps working against the DB without
  migration D until the owner applies it (feature-detect, as `fetchMenuRows` does with 42703 / `OLD_SELECTS`).
- Every new user-facing string exists in RU, KK, EN (`src/data.ts` style). KK must not put case suffixes after a
  time or number ("{t}-ге" is wrong for 10:00): rephrase so the time stands alone (e.g. «Жабылу уақыты: {t}»).
- Money stays integer tenge; time logic stays in `src/hours.ts` (Almaty UTC+5, business day from 05:00).
- `place_order` jobs are the most valuable data on the iPad: no change may drop one silently.

## Review Focus

1. localStorage full / `setItem` throwing at any write (outbox, history, number): the guest must never see a fake
   «принято» for an order that was not queued.
2. Days offline with hundreds of jobs: no `place_order` is evicted; events go first.
3. Telegram returning 429/5xx or timing out: the message is retried; a delivered one is never sent twice.
4. An old cached client (before this branch) running against migration D, and this client against the DB without D.
5. Midnight closing (`to: 0`) shown consistently as «24:00» in admin and kiosk texts.

---

### Task 1: «Бариста: принято» never loses an order (items 1 + 6)

**Files:** create `src/orderFlow.ts` + `src/orderFlow.test.ts`; modify `src/Kiosk.tsx` (`accepted`, `staffAccept`,
~650–690), `src/sync.ts` (`accept`, `writeOutbox` ~41).

- [ ] Test first: `acceptOrder` with an injected storage whose `setItem` throws → returns `{ ok: false }` and history
  is NOT marked `accepted`; with working storage → job queued first, then marked, returns `{ ok: true, id }`.
- [ ] Implement `acceptOrder(o, deps): { ok: true; id: string } | { ok: false }` in `src/orderFlow.ts`: queue the
  `place_order` job (sync.ts `accept` must surface the write error instead of throwing out of an event handler) and
  only after a successful write `mark(id, 'accepted')`. One function for the Show screen and «Последние заказы».
- [ ] On `{ ok: false }` the Show screen stays (no thank-you animation) and shows, in 3 languages, «Не удалось
  сохранить заказ. Позовите бариста» (the barista still enters it in Quick Resto from the screen); one `client_error`
  with reason `storage_full` is reported, best effort. «Последние заказы» shows «Не сохранено: память iPad заполнена».
- [ ] Move the Show → accept → thank-you decision logic out of `Kiosk.tsx` into `orderFlow.ts` as pure functions with
  tests (accept armed after 15 s, `entryId` reuse on «Изменить заказ», kiosk number kept). `Kiosk.tsx` keeps wiring and
  rendering; remove any `exhaustive-deps` suppression the move makes unnecessary.

### Task 2: the outbox never evicts an order (item 3)

**Files:** `src/outbox.ts` (`OUTBOX_MAX` ~5, `pushJob` ~85), `src/outbox.test.ts`.

- [ ] Test first: 200 `log_kiosk_event` jobs + a new `place_order` → the oldest event is dropped, the order kept;
  250 orders + 1 event → all 250 orders kept.
- [ ] Implement: the cap applies to non-order jobs only (oldest first); `place_order` jobs and `send_failed` events
  carrying an order are never evicted. Update the `shortcut:` comment.

### Task 3: migration D — refused orders visible, Telegram retried, dead barista RPCs gone (items 2, 4, part of 7)

**Files:** create `supabase/migrations/20261209000300_quality.sql`; same behaviour in `src/dev/fakeDb.ts`; admin
report in `src/admin/`; `scripts/db-check.ts` for removed RPCs.

- [ ] `day_summary` gains «Не сохранены сервером: N» (distinct `p_order` of the day's `send_failed` events), shown only
  when N > 0; the admin report shows the same count next to «Не приняты».
- [ ] `ops_tick` sends «⚠️ Заказ не сохранён сервером: №{kiosk_no}, {сумма}» once per refused order (dedupe by
  `p_order`, state in `ops_state`), any time of day.
- [ ] Telegram retry: `tg_send` records each message (text, `net` request id, tries) in a new table (RLS on, no
  grants); each `ops_tick` checks `net._http_response` for those requests: non-2xx, timed out or error → resend, at most
  3 tries, then give up and keep the record. A 2xx is never resent. Prune records older than 24 h.
- [ ] Drop `set_status`, `mark_seen`, `expire_unpaid` (no client calls them since the barista screen was removed);
  first `cron.unschedule` any job that calls them. Leave order status values and data untouched. Remove their
  db-check checks.
- [ ] Verify on local PG16 with stubs (RUN.md): old client calls still work, alerts deduped, retry counts, 2xx not resent.

### Task 4: SQL suite in CI; db:check stops writing to production by default (item 5)

**Files:** create `supabase/tests/stubs.sql` and the suite (`supabase/tests/*.sql` run by `scripts/sql-test.ts` via
`psql`); modify `.github/workflows/ci.yml`, `scripts/db-check.ts`, `package.json`, README.

- [ ] CI job with a `postgres:16` service: apply the stubs (auth.jwt/uid, roles anon/authenticated/service_role,
  storage, cron, net, vault, pgcrypto), then every migration in order; fail on any error.
- [ ] Port every *writing* db-check scenario to the suite (place_order idempotency and numbering, price/discount
  vectors, kept stop-listed/archived orders, save_product/sizes/modifiers, hours set/override, PIN lockout, ops_tick dry
  run, rate limit, migration D), acting as kiosk/admin/anon via `set role` + `request.jwt.claims`.
- [ ] `npm run db:check` becomes read-only by default: env, role/RLS refusals, read access, pure-function vectors,
  settings sane. The old full suite stays as `npm run db:check -- --write` (self-cleaning, as today). README documents
  both.
- [ ] `npm run test:sql` runs the suite locally when `DATABASE_URL` points at a throwaway PG, and refuses any
  `supabase.co` / `pooler.supabase.com` host.

### Task 5: CI builds; the kiosk does not load the admin (item 7, rest)

**Files:** `.github/workflows/ci.yml`, `src/App.tsx`.

- [ ] CI runs `npx vite build` after the tests (placeholder `VITE_SUPABASE_*`).
- [ ] `Admin` and the DEV screens load with `React.lazy` + `Suspense`; record kiosk bundle size before/after in
  PROGRESS. `public/sw.js` still starts the kiosk offline with split chunks: verify an offline reload in the browser.

### Task 6: one tap fewer for a latte (item 8)

**Files:** `src/Kiosk.tsx` (menu card size chips); pure logic gets tests.

- [ ] Tapping a size chip on a menu card adds that drink in that size with default add-ons straight to the cart, with
  the same «added» feedback as the drink screen; tapping the photo/name still opens the drink screen. A stop-listed
  drink or size cannot be added this way. Latte from the splash: 6 taps (was 7), counted in the browser.

### Task 7: Kazakh and labels (item 9)

**Files:** `src/data.ts` (`until`, `pctUntil` ~360 and the closed-screen texts), `src/hours.ts` (`closedText`), the
splash «Коснитесь» ring, the syrup control.

- [ ] No KK string puts a suffix after a time or number (grep `}-` in KK strings); rephrase per Global Constraints.
- [ ] The splash «Коснитесь» ring is trilingual (cycles RU/KK/EN or shows all three).
- [ ] The syrup control says what is chosen («Без сиропа» / the syrup name, 3 languages) instead of a bare «+».
- [ ] List every KK string touched in RESULT for the owner's proofreader.

### Task 8: night, empty report, 24:00 (item 10)

- [ ] Closed splash: after 10 minutes closed, motion stops on a static frame (reuse the reduced-motion path); it
  resumes on opening or touch. Measure CPU idle in the browser before/after.
- [ ] Admin report with no orders shows «Заказов пока нет» instead of an empty «Топ-5».
- [ ] Midnight closing (`to: 0`) reads «24:00» everywhere (admin schedule, «Открыто до …», kiosk closed text);
  opening at midnight stays «00:00». Add tests.
- [ ] «Не приняты» in the report: a reviewer saw 0 in `#/dev-admin` after a not-accepted order. Check that the fake DB
  and the real query count the same `not_accepted` events; fix whichever is wrong.

### Task 9: one-command rollback (item 11)

**Files:** create `scripts/rollback.ts`; `package.json` (`"rollback"`); README «Откат».

- [ ] `npm run rollback` reads `devices` (service role) and refuses when any device has `pending > 0` or a last
  heartbeat older than 15 min (state unknown), saying why; otherwise runs `npx wrangler@4 rollback` (the previous
  Worker version). The decision is a pure function with tests; the cloud cannot run the real command.
- [ ] README «Откат»: when to use it, that it rolls back only the client (not migrations), and the pending = 0 rule.

### Whole-branch review, then Task 10: verification and RESULT

- [ ] Whole-branch review per RUN.md (four lenses); fix blockers and should-fixes.
- [ ] Task 10: tsc, oxlint, vitest, vite build, the SQL suite; a browser pass of the kiosk 820×1180 and the admin
  1440/390 over every changed screen. Write `docs/superpowers/plans/2026-12-09-quality-pass.RESULT.md` with
  `Status: DONE`, what changed per item, open issues, and the owner steps in order: apply migration D (`--dry-run`
  first) → `npm run db:check` (now read-only) → the developer deploys → what to look at on the iPad.

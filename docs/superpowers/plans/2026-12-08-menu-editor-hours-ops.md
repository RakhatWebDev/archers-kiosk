# Menu editor, opening hours and operations — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The coffee shop runs the kiosk without a developer: the owner edits drinks, add-ons, badges and opening hours in the admin; accepted orders are never lost; failures reach a Telegram group; baristas use a PIN mode on the kiosk; the kiosk starts offline.

**Architecture:** Same model as today. Tables are read-only under RLS, and every write goes through `SECURITY DEFINER` RPCs that check `app_role()` and log `admin_events`. Pure TS modules hold the rules (`src/hours.ts`, `src/data.ts`, `src/outbox.ts`) and share JSON vectors with their SQL twins, which `db:check` runs. The database itself does Telegram: `pg_cron` → `ops_tick()` → `pg_net` → Bot API, with the token in Vault. Photos go to Supabase Storage. A hand-written service worker gives the offline start.

**Tech Stack:** Vite 8, React 19, TypeScript 7, Tailwind v4, Vitest, oxlint, Supabase (Postgres, pgcrypto, pg_cron, pg_net, Vault, Storage), Cloudflare Workers static assets.

**Spec:** `docs/superpowers/specs/2026-12-08-menu-editor-hours-ops-design.md` (approved 2026-12-08). Read it first; this plan argues from it.

## Global Constraints

- **Branch, deploy, migrations:**
  - Branch `app`. Deploy only with `npm run deploy`, and only after both migrations are applied in production. A new client needs the new columns.
  - Agents never run `supabase db push`, `npm run db:check`, `db:clean`, `db:users` or `deploy`. These touch production, and the owner runs them.
  - Agents never open or print `.env.local`.
  - SQL is verified on a throwaway local PostgreSQL 16. Stub `auth.*`, `storage`, `cron`, `net` and `vault`.
- **Writes and permissions:**
  - Every write RPC: `security definer`, `set search_path = ''`, role check first (`42501`), input errors `raise ... using errcode = '22023'` with message `invalid_input: <field>`.
  - Every write logs one `admin_events` row (`actor = auth.uid()`). New kinds: `product`, `modifier`, `group`, `hours`, `pin`, `telegram`.
- **Time:** fixed Almaty offset +5 h (`ALMATY_OFFSET_MIN`). The business day turns at 05:00 (`DAY_CUTOFF_HOUR`). Monday = day index 0 (`DAYS` in `src/discount.ts`).
- **Limits:**
  - Prices: whole tenge, 1..`PRICE_MAX` (100000).
  - Sizes per drink: 1..3. `ml`: null or 1..2000.
  - Drink name RU: 1..40 chars. Description RU: 1..200 chars. KK/EN may be empty.
  - Add-on name RU: 1..30. Group «сколько можно выбрать»: 1..5.
  - PIN: 4–6 digits.
- **Data that must survive:**
  - A place_order job is never dropped once accepted, except on `22023`. That case logs `send_failed` with the full order in `detail`.
  - Products, sizes and modifiers are archived, never deleted. Editing keeps their ids.
- **Copy:** admin UI in Russian; guest screens in ru/kk/en. An empty kk/en name or description shows the ru text.
- **Kiosk behaviour:**
  - Closing (schedule or button) acts only on the splash; a guest mid-order finishes.
  - The idle auto-update (Kiosk.tsx, `UPDATE_MS`) stays as it is.
- **Comments:** the codebase's style. Comment only the why; shortcuts as `// shortcut: <limit>, <when to upgrade>`.

## Review Focus

1. **Business-day boundary.**
   - A Saturday `12:00–03:00` rule is open at Sun 02:59 and closed at Sun 03:00.
   - 04:59 vs 05:00 picks the right weekday.
   - The Sunday→Monday wrap works.
   - Pinned by vectors in Task 1.
2. **«Закрыть сейчас» when every day is 24h.** `nextOpening` is null, so the override is `{kind:'closed', until:null}` and holds until «Отменить». Pinned in Task 1 and Task 10.
3. **An order in the outbox for a drink the owner just archived or put on the stop-list.** The server stores it anyway: no `unavailable`, no `paused`. Pinned in Task 2 (db-check) and Task 5 (outbox test).
4. **A stuck job at the head of the outbox.** For example `42501`, or a status this build does not know. Later jobs still go out. Pinned in Task 5.
5. **A photo that is not an image, or is >15 MB, or HEIC on a non-Safari browser.** The form shows «Не удалось прочитать фото» and saves nothing. Pinned in Task 8.

---

## File map

| File | Change |
|---|---|
| `src/hours.ts` + `src/hours.vectors.json` + `src/hours.test.ts` | New. Pure opening-hours rules (Task 1). |
| `supabase/migrations/20261209000000_menu_editor.sql` | New (Task 2). |
| `supabase/migrations/20261209000100_hours_ops.sql` | New (Task 3). |
| `scripts/db-check.ts`, `scripts/clean-test-data.ts` | New checks + cleanup of what they create (Tasks 2, 3). |
| `src/menuRows.ts`, `src/sync.ts`, `src/data.ts`, `src/dev/fakeDb.ts`, `src/dev/seedRows.ts`, `src/admin/ui.tsx` | Menu rows → menu, heartbeat, fake RPCs (Task 4). |
| `src/outbox.ts`, `src/orders.ts`, `src/sync.ts`, `src/ErrorBoundary.tsx`, `src/main.tsx` | Outbox rules, kiosk number, client errors (Task 5). |
| `src/data.ts` | Cart line snapshot (Task 6). |
| `src/Kiosk.tsx`, `src/StaffOrders.tsx`, new `src/Staff.tsx`, new `src/pin.ts` | Closed screen, photos, number, PIN staff mode (Task 7). |
| `src/Admin.tsx`, new `src/admin/DrinkPanel.tsx`, new `src/admin/photo.ts` | Drink editor (Task 8). |
| `src/Admin.tsx` (`Mods`) | Add-on editor (Task 9). |
| new `src/admin/Settings.tsx`, `src/Admin.tsx`, `src/admin/Journal.tsx` | Hours, override, PIN, Telegram; journal kinds (Task 10). |
| `public/sw.js`, `src/main.tsx` | Service worker (Task 11). |
| `.github/workflows/ci.yml`, `docs/guides/*.md`, lint fixes | Task 12. |

---

### Task 1: Opening-hours rules (pure TS + shared vectors)

**Files:**
- Create: `src/hours.ts`, `src/hours.vectors.json`, `src/hours.test.ts`

**Interfaces:**
- Consumes: `almaty()`, `ALMATY_OFFSET_MIN`, `DAY_CUTOFF_HOUR`, `DAYS`, `parseTime`, `fmtTime` from `src/discount.ts`; `Lang` from `src/data.ts`.
- Produces:
  ```ts
  export type DayMode = 'closed' | 'open' | '24h'
  export type Day = { mode: DayMode; from: number; to: number }        // minutes 0..1440; used only when mode = 'open'
  export type Hours = { days: Day[] }                                    // length 7, index 0 = Monday
  export type Override = { kind: 'closed' | 'open_until'; until: string | null } | null   // until: ISO timestamptz
  export const ALWAYS_OPEN: Hours                                        // 7 × {mode:'24h', from:0, to:0}
  export function validateHours(h: unknown): { ok: boolean; errors: Record<number, string> }   // key = day index
  export function isOpen(h: Hours | null, o: Override, t: number | Date): boolean  // h null = ALWAYS_OPEN (old DB)
  export function nextOpening(h: Hours | null, t: number | Date): number | null    // ms; null = never closes
  export function overrideActive(o: Override, t: number | Date): boolean           // until null = until cancelled
  export function closedText(h: Hours | null, t: number | Date, lang: Lang): string // «Откроемся сегодня в 12:00» etc.
  ```

Rules (the spec fixes them; write them as the module's doc comment):
- **Day attribution.** Local time `L` in minutes. If `L < 300` (before 05:00), the time belongs to the previous weekday's rule, with `L += 1440`.
- **`open` mode.** Valid when `from ∈ [300, 1440)` and either `to ∈ (from, 1440]`, or `to ∈ [0, 300]` (closing after midnight, `to' = to + 1440`). Open when `from ≤ L < to'`. Error text for a bad day: `Закрытие — после открытия и не позже 05:00`.
- **`24h` mode.** Open for the whole business day.
- **Override.**
  - `closed` while active → closed.
  - `open_until` while active → open.
  - Inactive (`until` passed) → schedule.

- [ ] **Step 1: Write `src/hours.vectors.json`.** It holds `{ open: [{name, hours, override, at, open}], next: [{name, hours, at, next}] }`. Cover at least:
  - Sat 12:00–03:00 at Sun 02:59 → true, at Sun 03:00 → false;
  - Mon 08:00–24:00 at Mon 04:59 → uses Sunday's rule;
  - Sun closed + Mon 08:00 at Sun 23:00 → `next` = Mon 08:00;
  - all 24h → `next` null;
  - `open_until` 04:00 on a day that closed at 24:00 → open at 01:00, closed at 04:00;
  - `closed` with `until: null` → closed;
  - `closed` with a past `until` → schedule.

  Times as ISO strings with `+05:00`.
- [ ] **Step 2: Write `src/hours.test.ts`.**
  - It runs every vector through `isOpen` and `nextOpening`.
  - `validateHours` cases: from 04:00 rejected; from 08:00 to 22:00 accepted; from 12:00 to 03:00 accepted; to 05:30 after midnight rejected; length ≠ 7 rejected.
  - `closedText` for ru/kk/en: «сегодня», «завтра», a weekday name.
- [ ] **Step 3:** `npx vitest run src/hours.test.ts` → FAIL (module missing).
- [ ] **Step 4: Implement `src/hours.ts`** to the interfaces above. `nextOpening` checks the opening moments of the next 8 business days' rules, so no loop over minutes.
- [ ] **Step 5:** `npx vitest run src/hours.test.ts` → PASS. Then `npx tsc -b` → no errors.
- [ ] **Step 6: Commit.** `git add src/hours.ts src/hours.vectors.json src/hours.test.ts && git commit -m "feat(hours): opening-hours rules with shared vectors"`

### Task 2: Migration A — menu editor, photo storage, «accepted is stored»

**Files:**
- Create: `supabase/migrations/20261209000000_menu_editor.sql`
- Modify: `scripts/db-check.ts`, `scripts/clean-test-data.ts`

**Interfaces:**
- Produces (SQL):
  - **Columns.** `products.archived`, `product_sizes.archived` and `modifiers.archived`, all `boolean not null default false`. `products.photo` becomes nullable (set existing rows to null — bundled photos are found by id). `orders.kiosk_no int`.
  - **`save_product(p jsonb) returns text`** (admin). Input: `{id?, category_id, name:{ru,kk,en}, description:{ru,kk,en}, badge: null|'hit'|'season', ticket_name?: string, photo?: string|null, sizes:[{id?, ml: int|null, price: int}], groups: text[]}`.
    - Returns the product id. A new id is `'p-' || substr(md5(gen_random_uuid()::text), 1, 8)`.
    - A new product gets `sort = max(sort)+1` in its category.
    - `art` is copied from the first product of the category; fallback `{"v":"cup"}`.
    - `ticket_name` defaults to the category prefix + `name.ru` (copy `TICKET_PREFIX` from `src/data.ts` into a SQL `case`).
    - Sizes with an id are updated. New ones are inserted. Existing sizes missing from the input are archived.
    - `product_modifier_groups` is replaced by `groups` (each must exist).
    - One `admin_events` row `kind='product'`, `ref='product:<id>'`, `before`/`after` = the product as jsonb incl. sizes and groups.
  - **`set_archived(p_kind text, p_id text, p_archived boolean)`** (admin). `p_kind ∈ {'product','modifier'}`; journal kind = `p_kind`.
  - **`move_product(p_id text, p_dir int)`** (admin). `p_dir ∈ {-1, 1}`: swaps `sort` with the neighbour in the same category among non-archived products. No neighbour → no-op, no journal row.
  - **`save_modifier(m jsonb) returns text`** (admin). Input: `{id?, group_id, name:{ru,kk,en}, price}`. New id: `'m-' || 8 hex`. Journal `kind='modifier'`.
  - **`set_group_max(p_group text, p_max int)`** (admin). `p_max` 1..5. Journal `kind='group'`.
  - **`place_order`** (add `p_kiosk_no int default null`; drop the 6-arg function first so PostgREST resolves old 6-arg calls to the new one):
    - no `paused` return;
    - archived or unavailable products/modifiers are stored, not refused, and log one `kiosk_events` `unavailable` with `detail.kept = true`;
    - stores `kiosk_no`;
    - everything else unchanged (idempotency, rate limit, 22023 shape checks, `price_mismatch`).
  - **`log_kiosk_event`** and the `kiosk_events.kind` check: add `client_error`.
  - **`admin_events.kind`** check: add `product`, `modifier`, `group`, `hours`, `pin`, `telegram`.
  - **Storage bucket `menu-photos`:**
    - public read;
    - `storage.objects` insert/update policies only when `public.app_role() = 'admin'` and `bucket_id = 'menu-photos'`;
    - `file_size_limit` 2 MB;
    - `allowed_mime_types` `{image/webp, image/jpeg}`.
- Produces (db-check names): `menu editor: save, archive, move, modifiers, group max`, `menu editor: non-admin refused`, `accepted order is stored while paused, stop-listed or archived`, `place_order stores kiosk_no`.

- [ ] **Step 1: Write the db-check checks first** (named above).
  - They create a product and a modifier through the RPCs.
  - They assert validation errors: `invalid_input: name` for an empty ru name, `invalid_input: sizes` for 0 or 4 sizes, `invalid_input: price` for 0 and 100001.
  - They assert that sizes keep their ids on re-save and that an omitted size becomes `archived`.
  - As testkiosk, they place an order:
    - while `kiosk_paused = true`;
    - for a stop-listed drink;
    - for an archived drink.

    Each answer must be `status: 'ok'`. Restore the settings in `finally`.
- [ ] **Step 2: Extend `cleanTestData(since)`.** Hard-delete (service role) products, their sizes and groups, and modifiers whose `admin_events` row (`kind` product/modifier) is by the admin actor at or after `since`. Delete those journal rows too, plus `group` rows. Without `since` (the whole-history `db:clean`), touch none of the new kinds: they are the owner's real edits.
- [ ] **Step 3: Write the migration.** Reuse the validation and `admin_events` insert patterns of `set_discount` in `20261208000000_discounts.sql`.
- [ ] **Step 4: Run the migration's SQL against a throwaway local PostgreSQL 16.**
  - Run all earlier migrations first.
  - Stub `auth.jwt()`, `auth.uid()` and the `storage` schema.
  - Exercise each RPC once, plus the three place_order cases.
  - Expected: no errors; the rows as described.
- [ ] **Step 5:** `npx tsc -b` → no errors (db-check compiles).
- [ ] **Step 6: Commit.** `git add supabase/migrations/20261209000000_menu_editor.sql scripts/db-check.ts scripts/clean-test-data.ts && git commit -m "feat(db): menu editor RPCs, photo bucket, accepted orders always stored"`

### Task 3: Migration B — opening hours, staff PIN, heartbeat, Telegram

**Files:**
- Create: `supabase/migrations/20261209000100_hours_ops.sql`
- Modify: `scripts/db-check.ts`, `scripts/clean-test-data.ts`

**Interfaces:**
- Consumes: Task 1 vectors (`src/hours.vectors.json`).
- Produces (SQL):
  - **Settings.** `hours` (default = `ALWAYS_OPEN` json), `hours_override` (default `null`) and `telegram_chat_id` (default `null`). Migrate `kiosk_paused = true` → `hours_override = {"kind":"closed","until":null}`, then set `kiosk_paused = false`. The row stays for old clients.
  - **`public.hours_open(p_hours jsonb, p_override jsonb, p_at timestamptz) returns boolean`** — same rules as `isOpen`.
  - **`public.next_opening(p_hours jsonb, p_at timestamptz) returns timestamptz`** — same as `nextOpening`.
  - **`set_hours(p_hours jsonb)`** (admin). Validates exactly like `validateHours`; journal `kind='hours'`, ref `hours`.
  - **`set_override(p_override jsonb)`** (admin). Kind `closed` or `open_until`, or null to cancel. Journal `kind='hours'`, ref `override`.
  - **Table `public.staff_pin`:**
    - columns `(id boolean primary key default true check (id), bcrypt text not null, local jsonb not null)`;
    - `local = {salt: base64, iterations: int, hash: base64}` (PBKDF2-SHA256, computed by the admin client);
    - RLS on, no policies, no grants.
  - **`set_staff_pin(p_pin text, p_local jsonb)`** (admin):
    - `p_pin ~ '^\d{4,6}$'`;
    - stores `extensions.crypt(p_pin, extensions.gen_salt('bf', 8))`;
    - journal `kind='pin'`, `before`/`after` = null, never the PIN.
  - **`staff_pin_local() returns jsonb`** (kiosk). Returns `local` or null.
  - **Table `public.staff_attempts`** `(kiosk_user uuid primary key, fails int not null, last timestamptz not null)`. A helper `staff_check(p_pin text)` raises `42501` message `pin` on a wrong PIN, and `pin_locked` after 5 fails within 1 minute (reset on success).
  - **`staff_set_available(p_pin text, p_kind text, p_id text, p_available boolean)`** and **`staff_set_override(p_pin text, p_override jsonb)`** (kiosk): `staff_check`, then the same effect as `set_available` / `set_override`. Journal actor = the kiosk user, `after` includes `"via":"pin"`.
  - **`heartbeat`.** Drop the 2-arg version and recreate with `p_pending int default null`, `p_error timestamptz default null`. New columns:
    - `devices.pending int`;
    - `devices.pending_since timestamptz` — set when pending goes 0→>0, cleared at 0;
    - `devices.last_error timestamptz`.
  - **Table `public.ops_state`** `(key text primary key, value jsonb, at timestamptz)`.
  - **`public.ops_tick(p_now timestamptz default now(), p_dry boolean default false) returns jsonb`** (revoke from `anon`, `authenticated`; cron runs as postgres). Returns `{messages: [{key, text}]}`. Unless `p_dry`, it sends each text via `public.tg_send(text)` and writes `ops_state`. Messages:

    | Key | When | Text |
    |---|---|---|
    | `offline` | hours open and the kiosk device `last_seen` < now−15 min; once until it recovers | `⚠️ Киоск не на связи с HH:MM` |
    | `online` | the recovery | `✅ Киоск снова на связи` |
    | `pending` | `pending > 0` and `pending_since` < now−10 min; once per episode | `⚠️ Неотправленные заказы: N` |
    | `opening` | the first tick of a business day when `hours_open` becomes true and some product or modifier is unavailable | `☕ Открылись. Сегодня нет: Раф, Глинтвейн` |
    | `summary` | the first tick when closed after having been open that business day, or the first tick after 05:00 for a 24h day; once per business day | orders count, kiosk total, saving total, `price_mismatch` count, `not_accepted` count, `client_error` count |

  - **`public.tg_send(p_text text)`:**
    - reads `vault.decrypted_secrets` (`name = 'telegram_bot_token'`) and the `telegram_chat_id` setting;
    - if either is missing → returns without error;
    - else `net.http_post(url := 'https://api.telegram.org/bot'||token||'/sendMessage', body := jsonb_build_object('chat_id', chat, 'text', p_text))`.
  - **`set_telegram_chat(p_chat text)`** (admin). `p_chat ~ '^-?\d{5,20}$'`. Journal `kind='telegram'`.
  - **`tg_test()`** (admin). Calls `tg_send('Тест: киоск Archer''s Coffee подключён')` and returns `{token: boolean, chat: boolean}` so the admin shows what is missing.
  - **Extensions and schedule.** `create extension if not exists pg_cron;` and `create extension if not exists pg_net with schema extensions;`. Then `select cron.schedule('ops_tick', '*/5 * * * *', 'select public.ops_tick()')`.
- Produces (db-check names): `hours: hours_open() and next_opening() match the vectors`, `hours: set_hours validates and is admin-only`, `pin: set, wrong pin refused, lock after 5, staff RPCs`, `ops_tick dry run: offline, pending, opening, summary`.

- [ ] **Step 1: db-check checks first.**
  - The vector check calls `hours_open` and `next_opening` for every vector in `src/hours.vectors.json`.
  - The PIN check sets PIN `4321` as admin (save and restore any existing `staff_pin` row with the service role). As testkiosk: a wrong PIN ×5 → `pin_locked`; then reset `staff_attempts` with the service role; the right PIN → `staff_set_available` works.
  - `ops_tick(p_now, true)` with crafted `devices` rows (service role, device id `db-check-kiosk`) returns the expected message keys.
  - Every check restores the settings it touched.
- [ ] **Step 2: Extend `cleanTestData(since)`** for kinds `hours`, `pin`, `telegram` and `via: pin` rows by the run's actors, same rule as Task 2: only with `since`. Delete the `db-check-kiosk` device.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Local PostgreSQL 16 run.** Stub `cron.schedule`, `net.http_post` and `vault.decrypted_secrets`. Expected: vectors match; the PIN flow works with pgcrypto; `ops_tick(dry)` returns the right keys.
- [ ] **Step 5:** `npx tsc -b` → no errors.
- [ ] **Step 6: Commit.** `git add supabase/migrations/20261209000100_hours_ops.sql scripts/db-check.ts scripts/clean-test-data.ts && git commit -m "feat(db): opening hours, staff PIN, heartbeat pending, Telegram ops_tick"`

### Task 4: Client data layer — archived, photos, ru fallback, hours, fake DB

**Files:**
- Modify: `src/menuRows.ts`, `src/menuRows.test.ts`, `src/sync.ts`, `src/data.ts`, `src/dev/fakeDb.ts`, `src/dev/seedRows.ts`, `src/admin/ui.tsx`

**Interfaces:**
- Consumes: Task 1 types; Task 2/3 columns and RPC names.
- Produces:
  - `MenuRows.products[]` gains `archived: boolean`, `photo: string | null`, `ticket_name: string`. Its `product_sizes[]` gains `archived`. `modifiers[]` gains `archived`.
  - `Product` gains `photo?: string` (Storage URL) and `ticket?: string`.
  - `rowsToMenu()` returns `{ menu, paused, canDiscount, hours: Hours | null, override: Override }`:
    - drops archived products, sizes and modifiers;
    - fills empty `kk`/`en` from `ru` (`export const fillL = (l: L): L`);
    - `paused` = `kiosk_paused === true` (old setting) OR the closed override active.
  - `fetchMenuRows()` selects the new columns. Settings use `.in('key', ['kiosk_paused','hours','hours_override'])`.
  - `KioskStatus` gains `hours: Hours | null; override: Override`.
  - `start()` also calls `rpc('heartbeat', {p_device:'kiosk-1', p_version: BUILD, p_pending, p_error})` every `SYNC_MS`. `BUILD` = the bundle file name from `document.querySelector('script[type="module"][src*="/assets/"]')`, or `'dev'`. `p_pending` = `getStatus().pending`. `p_error` comes from Task 5 (pass `null` until then).
  - `Db` type: `Pick<SupabaseClient, 'from' | 'rpc' | 'storage'>`.
  - `createFakeDb()` answers every new RPC from Tasks 2–3 with the same 22023 checks, and `storage.from('menu-photos').upload/getPublicUrl` (object URLs).

- [ ] **Step 1: Failing tests in `src/menuRows.test.ts`:**
  - an archived product is dropped;
  - an archived size is dropped, and a product with no live sizes is dropped;
  - `name.kk = ''` → the ru text;
  - a `photo` URL is passed through;
  - `hours`/`override` are parsed (invalid json → `hours: null`);
  - `paused` is true when the closed override is active.
- [ ] **Step 2:** `npx vitest run src/menuRows.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Update the fake DB and its seed (`seedRows.ts`: `archived:false`, `photo:null`, sample `hours` = Mon–Fri 08:00–24:00, Sat 12:00–03:00, Sun closed).
- [ ] **Step 4:** `npx vitest run` → all PASS. `npx tsc -b` → clean.
- [ ] **Step 5: Commit.** `git commit -m "feat(menu): archived, photo, ru fallback, hours in the menu rows; fake DB RPCs"`

### Task 5: Outbox never drops accepted orders; kiosk number; client errors; heartbeat data

**Files:**
- Modify: `src/outbox.ts`, `src/outbox.test.ts`, `src/sync.ts`, `src/orders.ts`, `src/orders.test.ts`, `src/ErrorBoundary.tsx`, `src/main.tsx`, `src/Kiosk.tsx` (the existing mount `settle()` effect only)

**Interfaces:**
- Produces:
  - **`settle(job, answer)`:**
    - `paused`, `unavailable` and unknown statuses → `{keep: {...job, attempts: n+1}, log: null, stop: false}`. A new `Job.attempts?: number`; when it reaches 5, it logs `send_failed` once with `{reason}`.
    - `22023` → drop, with `send_failed` and `detail.order` = the job args.
    - Network `no_session`/`timeout` → `stop: true` as now.
  - **`flush()`** walks the whole list once per run: a kept job does not stop later jobs.
  - **`EventArgs.p_kind`** adds `'client_error'`; `KINDS` likewise.
  - **`PlaceArgs`** adds `p_kiosk_no?: number`. `rpcArgs()` takes `no?: number` and passes it. `ARG_KEYS.place_order` adds `p_kiosk_no`.
  - **`orders.ts`:**
    - `nextKioskNo(day: string): number` — localStorage `ak.kioskno.v1` = `{day, last}`, starts at 1 each business day;
    - `Entry.no?: number` (old entries without it stay valid).
    - `settle(now)` returns `string[]`, the ids it turned from `shown` to `missed`.
  - **`sync.accept()`** takes `no?: number`.
  - **Kiosk reload mid-Show.** Kiosk.tsx logs `logEvent('not_accepted', id, {reason:'reload'})` for each id the mount `settle()` returns.
  - **`reportError(e: unknown, where: string)`** exported from `src/sync.ts`:
    - sends `logEvent('client_error', null, {where, msg: String(e).slice(0, 200)})`, at most 5 per page load;
    - is wired to `window` `error`, `unhandledrejection` and `ErrorBoundary.componentDidCatch`;
    - keeps the last error time for heartbeat `p_error`.
- [ ] **Step 1: Failing tests:**
  - `outbox.test.ts`:
    - a `paused` answer keeps the job;
    - two jobs where the first answers `42501` and the second `ok` → the second is sent and the first kept;
    - `attempts` reaching 5 → exactly one `send_failed`;
    - `22023` drops with `detail.order`.
  - `orders.test.ts`:
    - `nextKioskNo` 1, 2, 3, then 1 on a new day;
    - an old entry without `no` passes `isEntry`;
    - `settle` returns the missed ids.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` → PASS; `npx tsc -b` clean.
- [ ] **Step 5: Commit.** `git commit -m "fix(outbox): accepted orders are never dropped, a stuck job no longer blocks; kiosk number; client errors"`

### Task 6: Cart line keeps its price and discount

**Files:** Modify `src/data.ts`, `src/data.test.ts`, `src/orders.ts` (`isCartLine` accepts the new optional fields)

**Interfaces:**
- `CartLine` gains `pct?: number; base?: number` — the size's discount % and list price when the line was added.
- `unitPrice(l)`: when `l.base !== undefined` → `discounted(l.base, l.pct ?? 0) + modsPrice(l.mods)`; else as today.
- `addLine` sets both from `pctAt(p, at)` and `p.sizes[size].price`. `stepLine` keeps them.
- `mergeTarget` merges only lines with an equal `pct` and `base`.
- `listPrice(l)` uses `l.base` when present.

- [ ] **Step 1: Failing tests:**
  - a line added at −20 % keeps 1 030 ₸ after the product's rule is switched off;
  - a size price raised in the menu does not change an existing line;
  - an add after the change gets the new price as a separate line.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** `npx vitest run` PASS.
- [ ] **Step 5: Commit.** `git commit -m "fix(cart): a line keeps the price and discount it was added at"`

### Task 7: Kiosk — closed screen, Storage photos, order number, PIN staff mode

**Files:**
- Modify: `src/Kiosk.tsx`, `src/StaffOrders.tsx`, `src/sync.ts`, `src/data.ts` (UI strings)
- Create: `src/pin.ts`, `src/pin.test.ts`, `src/Staff.tsx`

**Interfaces:**
- Consumes: `KioskStatus.hours/override` (Task 4), `isOpen`, `closedText` (Task 1), `nextKioskNo` (Task 5), `Product.photo` (Task 4).
- Produces:
  - `src/pin.ts`:
    - `hashPin(pin: string, salt?: Uint8Array): Promise<{salt: string; iterations: number; hash: string}>` (WebCrypto PBKDF2-SHA256, `iterations = 210_000`, base64 strings);
    - `checkPin(pin: string, local: {salt: string; iterations: number; hash: string}): Promise<boolean>`;
    - `noteFail(now: number): void` and `lockLeft(now: number): number` — ms left; 5 fails within 1 min → a 60 s lock; kept in sessionStorage `ak.pinlock.v1`.
  - `sync.ts`: during `refresh()`, call `rpc('staff_pin_local')` and cache the result in localStorage `ak.pin.v1`. Export `getPinLocal(): {salt, iterations, hash} | null`.
- **Closed screen.** On the splash, when `!isOpen(hours, override, serverNow())` or `paused`, the splash shows the existing «не принимаем» layout with `closedText(...)` in all three languages. Taps do not open the menu. The staff gesture still works.
- **Photos.** A card and the details screen use `p.photo` when set (both sizes). Otherwise the bundled `photos/<id>.webp` / `<id>-big.webp`. Otherwise the vector `Drink`.
- **Number.** When the Show opens for an order id with no number yet, take `nextKioskNo(bizDay(serverNow()))` and keep it for that id (re-Show after «Изменить заказ» reuses it). The barista card shows `№ 12` beside the name. «Последние заказы» shows it. `accept()` sends it.
- **Staff mode.** Holding the logo for `HOLD_MS` opens a PIN pad (the kiosk's own keyboard styling, digits only).
  - The local check passes → `<Staff>` with three tabs: «Последние заказы» (the existing `Orders` component), «Сегодня нет» (drinks and add-ons with switches) and «Режим работы» («Закрыть сейчас», «Работать дольше: до …», «Отменить»).
  - Switches and buttons call the `staff_*` RPCs with the PIN kept in component state while the staff screen is open. Offline they show «Нет сети — не сохранено».
  - No PIN set yet (`getPinLocal()` null) → the pad says «PIN не задан. Задайте его в админке» and nothing opens.
- [ ] **Step 1: Failing tests** in `src/pin.test.ts`: `checkPin` true for the right PIN, false otherwise; `lockLeft` after 5 `noteFail` > 0 and 0 after 60 s.
- [ ] **Step 2:** FAIL. **Step 3:** implement `pin.ts`, then the Kiosk/Staff UI.
- [ ] **Step 4:** `npx vitest run` PASS. `npx tsc -b` clean.
- [ ] **Step 5: Check on `#/dev-kiosk`.**
  - Dev server: `npx vite --host 127.0.0.1 --port 5199`, gstack browse at 820×1180.
  - Walk: closed screen on a Sunday (fake clock via `devOffset`), number on the Show, PIN 4321 (fake DB seed) → staff tabs, a stop-list switch reflected in the menu.
  - Screenshots to the scratchpad. No console errors. Stop the server.
- [ ] **Step 6: Commit.** `git commit -m "feat(kiosk): closed screen, Storage photos, order number, PIN staff mode"`

### Task 8: Admin — drink editor with photo upload

**Files:**
- Create: `src/admin/DrinkPanel.tsx`, `src/admin/photo.ts`, `src/admin/photo.test.ts`
- Modify: `src/Admin.tsx` (`Drinks` list), `src/admin/admin.css`

**Interfaces:**
- Consumes: `save_product`, `set_archived`, `move_product` (Task 2); `Db.storage` (Task 4).
- Produces:
  - `photo.ts`: `toWebp(file: File, max = 800): Promise<Blob>` — canvas resize, `image/webp` quality 0.82, falls back to `image/jpeg` when WebP encoding is unsupported. It throws `Error('photo')` on a decode failure, a non-image `file.type`, or > 15 MB.
  - Upload path: `<productId or 'new'>-<Date.now()>.webp` in bucket `menu-photos`. The public URL goes into `save_product.photo`.
- **UI** (same side-panel pattern as `DiscountPanel`):
  - Each category gets «+ Добавить напиток».
  - Each drink gets «Изменить», ↑ / ↓ and «В архив» (confirm dialog).
  - The panel fields:
    - photo (preview, «Загрузить фото», «Убрать фото»);
    - name ru* / kk / en;
    - description ru* / kk / en;
    - sizes 1–3 rows (мл, цена; «+ размер», «×»);
    - значок (Нет / Хит / Сезон);
    - добавки (checkboxes Молоко / Сироп / Дополнительно);
    - название для бариста (placeholder = the default).
  - Field errors come from the RPC `invalid_input: <field>` mapped to the field.
  - Saving shows «Сохранено ✓» like prices.
  - At the end of the drinks list: «Архив (N)», collapsed, with «Вернуть».
- [ ] **Step 1: Failing tests** in `photo.test.ts`: a 20 MB file → rejects with `photo`; a `text/plain` file → rejects with `photo`.
- [ ] **Step 2:** FAIL. **Step 3:** implement.
- [ ] **Step 4:** `npx vitest run` PASS, `npx tsc -b` clean. Check on `#/dev-admin` at 1440×900 and 390×844: add a drink with 2 sizes and a photo, edit it, archive it, restore it, move it. It appears on `#/dev-kiosk` after a menu re-read. Screenshots; no console errors.
- [ ] **Step 5: Commit.** `git commit -m "feat(admin): drink editor with photo upload, archive and order"`

### Task 9: Admin — add-on editor

**Files:** Modify `src/Admin.tsx` (`Mods`), `src/admin/admin.css`

**Interfaces:** Consumes `save_modifier`, `set_archived('modifier', …)`, `set_group_max` (Task 2).

- [ ] **Step 1: Implement.**
  - Each group gets «+ Добавить», a row editor (name ru* / kk / en, price) and «В архив» / «Архив (N)» → «Вернуть».
  - The group header gets «Можно выбрать: [1–5]».
  - Price editing stays as today.
- [ ] **Step 2: Check on `#/dev-admin`.** Add a syrup → it shows on `#/dev-kiosk` in every drink with «Сироп». Archive it → it disappears. Max 1 → the kiosk allows one. `npx vitest run`, `npx tsc -b` clean.
- [ ] **Step 3: Commit.** `git commit -m "feat(admin): add-on editor and group limits"`

### Task 10: Admin — «Настройки»: hours, override, PIN, Telegram; journal kinds

**Files:**
- Create: `src/admin/Settings.tsx`
- Modify: `src/Admin.tsx`, `src/admin/Journal.tsx`, `src/admin/admin.css`

**Interfaces:**
- Consumes: `set_hours`, `set_override`, `set_staff_pin`, `set_telegram_chat`, `tg_test` (Task 3); `validateHours`, `nextOpening`, `isOpen`, `fmtTime` (Task 1); `hashPin` (Task 7).
- `Admin.tsx`:
  - a new tab `settings` «Настройки»;
  - the top «Пауза» switch becomes a status pill «Открыто» / «Закрыто» plus «Закрыть сейчас», which calls `set_override({kind:'closed', until: nextOpening ?? null})`.

- [ ] **Step 1: Implement the «Настройки» tab:**
  - **«Режим работы».** 7 rows (day; Выходной / С–до / Круглосуточно; time inputs), «Круглосуточно все дни» and «Сохранить». Errors come from `validateHours`.
  - **«Сегодня».** Status line «Открыто до 24:00» / «Закрыто, откроемся завтра в 08:00», plus buttons:
    - «Закрыть сейчас»;
    - «Работать дольше: до [__:__]» → `{kind:'open_until', until: the next occurrence of that time}`;
    - «Отменить» when an override is active.
  - **«PIN бариста».** Two inputs + «Сохранить» → `hashPin(pin)`, then `set_staff_pin(pin, local)`. Text: «PIN нужен, чтобы открыть экран персонала на киоске».
  - **«Telegram».** Chat id input + «Сохранить» + «Отправить тест». The test result names what is missing: «Нет токена бота — добавьте по инструкции» / «Нет chat id».
- [ ] **Step 2: Journal** shows the new kinds in Russian (Напиток / Добавка / Группа / Режим работы / PIN / Telegram; «через PIN» for `via: pin`). «Вернуть» for `product` (re-save `before`, or archive when `before` is null), `modifier`, `group` and `hours`. Not for `pin` or `telegram`.
- [ ] **Step 3: Check on `#/dev-admin`.** Set Sunday closed → `#/dev-kiosk` on a Sunday shows the closed screen. «Закрыть сейчас», then «Отменить». PIN set → works on the kiosk. Journal entries + «Вернуть». `npx vitest run`, `npx tsc -b` clean.
- [ ] **Step 4: Commit.** `git commit -m "feat(admin): settings — opening hours, close/extend today, staff PIN, Telegram; journal kinds"`

### Task 11: Service worker — offline start

**Files:** Create `public/sw.js`; modify `src/main.tsx`, `index.html` (the comment that promises offline must match the truth)

**Interfaces:**
- `public/sw.js`, cache name `ak-v1`:
  - navigations: network-first with a 4 s timeout, fallback to the cached `/`;
  - `/assets/*`: cache-first (hashed names);
  - `/photos/*`, `/fonts/*`, `/brand/*`, `/manifest.webmanifest`, icons and `*.supabase.co/storage/v1/object/public/menu-photos/*`: stale-while-revalidate;
  - every other request (REST, RPC, auth) is passed through untouched;
  - `install` pre-caches `/`; `activate` deletes other caches and claims clients.
- `main.tsx`: register `/sw.js` only when `import.meta.env.PROD && 'serviceWorker' in navigator`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Check.**
  - `npx vite build && npx vite preview --host 127.0.0.1 --port 5198`.
  - In gstack browse: load `/`, wait for the worker, stop the preview server, reload. The app shell renders (cached menu or the «не подключён» screen), not a browser error page.
  - Restart with a rebuilt bundle: the idle auto-update fetch (`cache:'no-store'`) still sees the new bundle name.
- [ ] **Step 3: Commit.** `git commit -m "feat(kiosk): service worker for an offline start"`

### Task 12: Lint, CI, guides, stale docs

**Files:**
- Create: `.github/workflows/ci.yml`, `docs/guides/owner.md`, `docs/guides/ipad-setup.md`, `docs/guides/barista.md`
- Modify: files with the oxlint warnings; docs that name Vercel as the live host

- [ ] **Step 1: Fix all oxlint warnings.** `npx oxlint` → 0 warnings, 0 errors. Behaviour unchanged: `npx vitest run` passes.
- [ ] **Step 2: Add `ci.yml`.** On push and PR to `app`: Node 24, `npm ci`, `npx tsc -b`, `npx oxlint`, `npx vitest run`.
- [ ] **Step 3: Write the guides** in Russian, plain language:
  - **owner.md:** menu editor, add-ons, badges, prices, stop-list, discounts, hours and the today buttons, PIN, journal and «Вернуть», reports. It also covers Telegram setup:
    1. @BotFather → `/newbot` → token.
    2. Supabase → Project Settings → Vault → new secret named `telegram_bot_token`.
    3. Add the bot to the group, send a message, open `https://api.telegram.org/bot<TOKEN>/getUpdates` → `chat.id`.
    4. Admin → Настройки → chat id → «Отправить тест».
  - **ipad-setup.md:** open `https://archers-app.archers-coffee.workers.dev`, «На экран „Домой“», sign in as the kiosk from that icon, Guided Access, auto-lock «Никогда», brightness, charging, night updates, a first-week checklist (smoothness of the splash steam, bow, dust and printer; heat after an hour on the splash; one order's time in a rush; what to report), and what to do if the iPad is stolen (Supabase → Authentication → the kiosk user → sign out / change the password + `npm run db:users -- --sync`).
  - **barista.md:** the flow, the PIN mode, «Последние заказы», «Сегодня нет», «Закрыть сейчас», what to do if a guest walks away, and that a guest can press «принято» after 15 s.
- [ ] **Step 4: Grep `README.md` and `docs/` (except `docs/superpowers/plans/` history) for `vercel.app` and «Vercel».** Fix live-host mentions. Replace the Vite template README with a short project README: what it is, scripts, deploy, links to the guides.
- [ ] **Step 5: Commit.** `git commit -m "chore: zero lint warnings, CI, guides for owner, iPad and barista"`

### Task 13: Whole-branch verification and owner hand-off

- [ ] **Step 1:** `npx tsc -b && npx oxlint && npx vitest run && npx vite build` → all clean. `dist/` has no DEV code (`dev-kiosk`, `fake-db-dev-only`) and no secret value from `.env.local` (scan by value without printing).
- [ ] **Step 2: Guest path on `#/dev-kiosk`** in ru/kk/en at 820×1180:
  - a new drink with an uploaded photo;
  - the closed screen;
  - the number;
  - staff mode;
  - offline start (preview build).

  Admin at 1440×900 and 390×844. Screenshots stay in the scratchpad; list them in the result.
- [ ] **Step 3: Write `docs/superpowers/plans/2026-12-08-menu-editor-hours-ops.RESULT.md`:**
  - what was done per task;
  - the checks;
  - the owner's steps in order:
    1. migrations A then B (`npm run sb -- db push --remote --dry-run`, then without `--dry-run`);
    2. `npm run db:check`;
    3. `npm run deploy`;
    4. the iPad picks it up on the splash;
    5. Telegram per owner.md;
    6. set the PIN and the hours;
    7. in Supabase → Authentication → Sign In / Providers, check that «Allow new users to sign up» is off;
    8. the iPad checklist from ipad-setup.md: smoothness of the splash steam, bow, dust and printer, heat after an
       hour, one order's time in a rush;
  - open issues.
- [ ] **Step 4: Commit.** `git commit -m "docs: menu editor and ops — result and owner steps"`

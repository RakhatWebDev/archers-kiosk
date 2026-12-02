# Archer's Kiosk — Tablet Showcase Implementation Plan (plan 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tablet at the counter shows the menu from Supabase (cached, works offline), builds the guest's order and ends on a big «Покажите заказ бариста» screen; the barista types it into Quick Resto and taps «Принято», which records the order through `place_order` in the background; the owner manages stop-list, prices and pause and reads a business-day report at `#/admin`.

**Architecture:** One build, three routes: `/` kiosk (session gate, role `kiosk`), `#/login` staff sign-in, `#/admin` (role `admin`). `src/sync.ts` is the only kiosk module that talks to Supabase: it re-reads the menu (on start, on every return to the splash, every 5 minutes), caches the rows in localStorage, and flushes a localStorage outbox of `place_order` / `log_kiosk_event` jobs one at a time. Every decision (rows → menu, what to do with each RPC answer, report maths, price checks) lives in pure, unit-tested modules; `sync.ts`, `Admin.tsx` and `Kiosk.tsx` are glue and UI.

**Tech Stack:** Vite 8 + React 19 + TS 7 + Tailwind v4, `@supabase/supabase-js` 2.120 (PostgREST + Auth only, no Realtime), Vitest 5 (node, pure tests).

**Spec:** `docs/superpowers/specs/2026-11-30-archers-kiosk-pilot-design.md`, section «Изменение 2026-12-02: планшет-витрина» (overrides everything older); audit list in «Пункты аудита, которые входят». Server contract: `supabase/migrations/*.sql`, how each RPC is called: `scripts/db-check.ts`. Supersedes `docs/superpowers/plans/2026-12-01-archers-kiosk-kiosk-on-server.md` (its Task 1 is done, commit f97c1b4).

## Global Constraints

- Prices are whole tenge. Tablet caps equal the `place_order` limits, because a `22023` answer drops the record: qty 1–20 (`MAX_QTY`), ≤ 30 lines (`MAX_LINES`), name ≤ 24 (`NAME_MAX`), note ≤ 80 (`NOTE_MAX`).
- One build. No demo build, no `VITE_DEMO`, no Realtime, no heartbeat, no service worker, no order number anywhere.
- Every new guest text is a `UI` key in `src/data.ts` in ru, kk and en, copied from «Texts»; Kazakh lines are drafts for the proofread noted at the top of `data.ts`. Staff screens (`#/login`, `#/admin`, the barista card, «Вход для персонала») are Russian only, inline.
- localStorage keys: `ak.menu.v1` (cached menu rows), `ak.outbox.v1` (jobs). Every read in `try/catch`, malformed → empty. Code never clears the outbox as a whole: jobs leave only one by one through `settle()`.
- Kiosk event kinds used: `send_failed`, `price_changed`, `unavailable` (all allowed by the `kiosk_events.kind` check; no schema change).
- Session lessons from plan 2, binding for every kiosk request: (1) with no session supabase-js sends the anon key; every policy is `to authenticated`, so selects answer `200 []` and RPCs `42501` → each request first checks `supabase.auth.getSession()` and treats no session as no connection; an empty menu answer never replaces the live menu or the cache; (2) the auth step before a request has no time limit → each request is raced with `within(REQUEST_MS)`; (3) never call Supabase synchronously inside an `onAuthStateChange` callback (auth-js deadlock) — defer with `setTimeout(fn, 0)`.
- No new dependencies. `tsconfig` has `erasableSyntaxOnly` (no enums, namespaces, parameter properties). Database changes only through `npm run sb -- migration new <name>` + `npm run sb -- db push`.
- Vitest only from `C:\Users\rzhus\archers-kiosk` with a capital `C` (Bash `cd C:/Users/rzhus/archers-kiosk`; PowerShell `Set-Location C:\Users\rzhus\archers-kiosk`); from `c:\…` or `/c/…` it fails with "Vitest failed to find the current suite".
- Every task ends green: `npx tsc -b` (no output), `npm test` (count given per task, all passed), `npx vite build` (`✓ built`).
- Headless checks use the `gstack-browse` skill (`$B …`), never `mcp__claude-in-chrome__*`. Server: `npx vite build && npx vite preview` (background). Kiosk at `http://localhost:4173/`, admin at `http://127.0.0.1:4173/#/admin` (another origin = separate storage, so both stay signed in). Viewports: `$B viewport 390x844` and `$B viewport 820x1180`; no horizontal scroll at either. The kiosk signs in as **`testkiosk`**, never the pilot `kiosk` account.
- Secrets: credentials go from `.env.local` into the browser without appearing in a command or its output, in one Bash call: `P=$(sed -n 's/^TESTKIOSK_PASSWORD=//p' .env.local | tr -d '\r'); $B fill <ref> "$P"` (same for `TESTKIOSK_EMAIL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`). Never run `$B storage` (it prints the session token); read one key with `$B js "localStorage.getItem('ak.outbox.v1')"`.
- DB peek (service role, prints no secret), used by checks: `node --input-type=module -e "import { createClient } from '@supabase/supabase-js'; process.loadEnvFile('.env.local'); const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }); const { data, error } = await sb.from('kiosk_events').select('at, kind, order_id, detail').order('id', { ascending: false }).limit(5); console.log(JSON.stringify(error ?? data, null, 1))"`.
- Every change a check makes in the database is put back; `npm run db:check` (34 PASS from Task 4 on) after Tasks 7 and 9 proves the menu and settings are at launch values again.
- Commits: stage only the task's files; message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No `git push`, no `vercel` commands in any task.

## Texts

New `UI` keys (ru / kk / en):

| key | ru | kk | en |
|---|---|---|---|
| `optional` | по желанию | міндетті емес | optional |
| `atCounter` | Сейчас заказ только на кассе | Қазір тапсырыс тек кассада қабылданады | Please order at the counter for now |
| `showBarista` | Покажите заказ бариста | Тапсырысты баристаға көрсетіңіз | Show this order to the barista |
| `undo` | Отменить | Болдырмау | Undo |
| `crash` | Что-то пошло не так. Перезапускаем… | Бірдеңе дұрыс болмады. Қайта іске қосамыз… | Something went wrong. Restarting… |
| `notConnected` | Киоск не подключён. Закажите, пожалуйста, на кассе. | Киоск қосылмаған. Тапсырысты кассада беріңіз. | The kiosk isn't connected. Please order at the counter. |

Reused: `back`, `payAtBar`, `restart`, `clearAsk`, `yesClear`, `no`, `upToTwo`, `here`, `togo`, `soldOut`, `remove`, `offNote`. Removed (Task 9): `accepted`, `yourNumber`, `toPay`, `doneText`, `newOrder`, `close` (unused).

## Review Focus

1. **Wi-Fi or the session lapses between «Принято» and the record** — the order waits in `ak.outbox.v1`, goes out later exactly once (same id), the barista never waits, an anon `[]` never replaces the menu or its cache. → Task 3 `keeps the order on network, session, timeout, rate-limit, auth and unknown answers`; Task 2 `refuses an empty menu`; Task 9 check 4 (token removed → one job → restored → report +1, not +2); db-check `same id returns the original order`.
2. **Price or stop-list changed after the tablet's last re-read** — the record lands at the server's price after one resend, or is dropped with an `unavailable` event; it never loops and never blocks later orders. → Task 3 `resends once with the server total`, `drops sold-out, paused and invalid orders and logs why`; Task 9 checks 5–6.
3. **Input past the server limits** (25-letter name, 81-char note, 21 cups, 31st line) — capped on the tablet. → Task 1 keyboard test with `NAME_MAX`; existing `addLine stops at 20 cups and 30 lines`; Task 3 (a `22023` is at least logged as `send_failed`).
4. **Admin price typo** (empty, letters, `13900` for 1390, `-5`, `100001`) — refused locally, or a confirm when the change is over 50%; the server range 0–100000 stays the gate. → Task 7 `parsePrice …`, `bigChange …`; Task 7 check 3.
5. **Business-day edges** (04:59 vs 05:00 Almaty; the report opened after midnight) — the report's default date equals the server's `biz_day`. → Task 8 `bizDay switches at 05:00 Almaty` (same instants as db-check `biz_day switches at 05:00 Almaty`).
6. **Corrupt or stale local storage** (cached rows of an older schema, a hand-edited outbox, a render crash) — cache ignored, bad jobs skipped, the crash screen clears only the menu cache. → Task 2 `menu: bad rows`; Task 3 `reads only well-formed jobs`; Task 5 check 6; Task 9 check 8.

Audit items: 1 → done (f97c1b4); 13, 23, 25 → T1; 9 → T5; 15, 16 → T7; 5, 20, 21, 24 → T10. Salvaged from plan 2: Task 2 → T1, Task 3 → T2, Task 4 → T3 (without `sendWithRetry`, `orderKey`, `SendFailed`, `isTransient`, `KioskApi`: the background outbox replaces them), Task 5 → only «Здесь / С собой» unselected (T1; cart persistence dropped), Task 7 → error boundary only (T5), Task 9 → «Начать заново» (T10; the receipt is gone), Task 10 → T10, Task 12 → T6 (no Realtime, no heartbeat), Task 13 → T5.

---

## File Structure

```
src/data.ts            menu types, SEED, live menu + setMenu, pricing, caps, NAME_MAX/NOTE_MAX, ticketName/ticketMod, UI texts
src/Keyboard.tsx       Ё, «-», «,» keys; capitals after a hyphen
src/menuRows.ts        rowsToMenu(): menu rows → Menu + paused; MENU_KEY (pure)
src/outbox.ts          jobs, settle(), parseOutbox/pushJob, rpcArgs, parsePlaceResult, uuid, within (pure)
src/sync.ts            Supabase glue: menu fetch + cache, single-flight refresh and flush, status store, accept()
src/adminMath.ts       parsePrice, bigChange, bizDay, report (pure)
src/Login.tsx          #/login (Russian) + useSession()
src/ErrorBoundary.tsx  branded crash screen, reload after 5 s
src/App.tsx            routes and gates; NotConnected
src/Admin.tsx          report, stop-list, prices, pause on the server
src/Kiosk.tsx          guest flow + barista order screen
src/main.tsx           App inside ErrorBoundary
src/index.css          typed-full, toast, safe area; minus receipt-number and ticket styles
scripts/gen-menu-seed.ts   imports ticketName from src/data.ts
scripts/db-check.ts    + 'unpaid orders no longer expire'
supabase/migrations/<ts>_unschedule_expiry.sql
deleted: src/Bar.tsx, src/store.ts
tests: src/data.test.ts, src/menuRows.test.ts, src/outbox.test.ts, src/adminMath.test.ts
```

Report needs no SQL function or view: admin reads `orders` with embedded `order_items` by `biz_day` under the existing `"staff read"` policies; a day is a few hundred rows.

---

### Task 1: Details screen — keyboard, optional name, here/to-go unselected (audit 13, 23, 25)

**Files:**
- Modify: `src/Keyboard.tsx`, `src/Kiosk.tsx` (`Kiosk` state, `Details`, `TypedField`), `src/data.ts`, `src/index.css`
- Test: `src/data.test.ts`

**Interfaces:**
- Consumes: `place_order` limits (`20261201131044_review_fixes.sql`): `if char_length(p_name) > 24 then raise exception 'invalid_input: name' using errcode = '22023'`, same for `p_comment` > 80 (`'invalid_input: comment'`), `if p_here is null then raise exception 'invalid_input: here'`.
- Produces: `NAME_MAX = 24`, `NOTE_MAX = 80` in `data.ts`; `typeChar(value, ch, max, caps)` (same signature) also capitalises after a hyphen in `'words'` mode and ignores a leading space, `-` or `,`. `Kiosk` state `here: boolean | null`, `null` at start and after `reset()`.

- [ ] **Step 1: Failing test** in `src/data.test.ts`:
```ts
it('keyboard capitalises after a hyphen and skips leading punctuation', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max: number) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(typeAll('АННА-МАРИЯ', 'words', NAME_MAX)).toBe('Анна-Мария')
  expect(typeAll('-,Ё', 'words', NAME_MAX)).toBe('Ё')
  expect(typeAll('ЁЛКА, ЁЖ', 'sentence', NOTE_MAX)).toBe('Ёлка, ёж')
  expect(typeAll('А'.repeat(30), 'words', NAME_MAX)).toHaveLength(24)
})
```
- [ ] **Step 2:** `npm test` — FAIL (`NAME_MAX` not exported).
- [ ] **Step 3:** `Keyboard.tsx`: last letter row of `ru` and `kk` becomes `'ЯЧСМИТЬБЮЁ'`; bottom row is layout · `,` · space · `-` · backspace. `Details`: name max `NAME_MAX` (was 20), note max `NOTE_MAX`; physical-key regex `/[\p{L}\d ,-]/u`; «Как вас зовут?» followed by a muted `UI.optional`; `TypedField` gets `full` (value length ≥ its max) → class `typed-full` (border `--color-accent`). `here` starts `null`: both choices `aria-pressed={here === true}` / `{here === false}`, «Подтвердить заказ» `disabled` while `here === null`. Add the `optional` text.
- [ ] **Step 4:** green — `npm test`: 14 passed (1 file).
- [ ] **Step 5: Headless check** (`npx vite build && npx vite preview`, still the prototype, no sign-in; 390×844 and 820×1180): a drink → cart → «Далее»: both choices unpressed, «Подтвердить заказ» greyed; tap «С собой» → active. Type «АННА-МАРИЯ» on the on-screen keys → «Анна-Мария»; the Ё, «,» and «-» keys are there and the rows fit at 390; 24 letters then one more → nothing added, the field border lights; «по желанию» next to the question. Needs a real iPad: key size and feel.
- [ ] **Step 6: Commit** — `feat(kiosk): Ё, hyphen and comma keys, 24-char names, here/to-go unselected`

### Task 2: Menu from database rows

**Files:**
- Create: `src/menuRows.ts`, `src/menuRows.test.ts`

**Interfaces:**
- Consumes: `Menu`, `L`, `Art`, `SEED` (`data.ts`). Tables from `20261201115221_schema.sql` (RLS `"roles read"` lets kiosk/barista/admin select them): `categories(id text, sort int, name jsonb)`, `products(id text, category_id text, name jsonb, description jsonb, photo text, badge text, art jsonb, sort int, available boolean, ticket_name text)`, `product_sizes(id bigint, product_id text, ml int, price int, sort int)`, `modifier_groups(id text, name jsonb, max_select int, sort int)`, `modifiers(id text, group_id text, name jsonb, price int, available boolean, sort int)`, `product_modifier_groups(product_id text, group_id text)`, `settings(key text, value jsonb)` with `('kiosk_paused', 'false')`.
- Produces:
```ts
export const MENU_KEY = 'ak.menu.v1'
export type MenuRows = {
  categories: { id: string; sort: number; name: L }[]
  products: { id: string; category_id: string; name: L; description: L; badge: string | null; art: Art; sort: number; available: boolean
              product_sizes: { id: number; ml: number | null; price: number; sort: number }[]
              product_modifier_groups: { group_id: string }[] }[]
  groups: { id: string; name: L; max_select: number; sort: number }[]
  modifiers: { id: string; group_id: string; name: L; price: number; available: boolean; sort: number }[]
  settings: { key: string; value: unknown }[]
}
export function rowsToMenu(rows: MenuRows): { menu: Menu; paused: boolean }
```
  Rules: everything ordered by `sort`; `cat = category_id`, `desc = description`; sizes `{ id, ml: ml ?? undefined, price }`; `mods` = the product's group ids in group `sort` order, omitted when none (so `isQuick` holds); `badge` kept only if `'hit' | 'season'`; `off = !available` on products and modifiers; products without sizes and modifiers of unknown groups are dropped; `paused = value === true` for `kiosk_paused`; throws `Error('menu: bad rows')` if any list is not an array (corrupt cache); throws `Error('menu: empty')` when `categories` or the kept `products` are empty or there is no `kiosk_paused` row — the seed always has all three, so an empty answer means a request without a kiosk session and must never replace the menu or the cache. `photo` and `ticket_name` are not read (the kiosk uses the product id for photos and `ticketName()` for tickets).

- [ ] **Step 1: Failing tests:** `turns menu rows into the kiosk menu` (one category; latte with sizes given as sort 1 then 0 and groups `syrup` then `milk`, badge `hit`; iced-latte `ml: null`, badge `weird`, `available: false`; `ghost` with no sizes; `m-oat` unavailable; `kiosk_paused` true → sorted sizes with ids, `mods: ['milk', 'syrup']`, iced-latte `ml: undefined`, `badge: undefined`, `off: true`, no `ghost`, `m-oat.off === true`, `groups.milk` = `{ name, max: 1 }`, `paused: true`); `round-trips the prototype menu` (rows built from `SEED` the way `gen-menu-seed.ts` writes them, size ids from a counter, `kiosk_paused` false → `menu` equals `SEED` with those ids and `off: false`, `paused: false`); `refuses an empty menu` (round-trip rows with `products: []`, with `categories: []`, with `settings: []`, and all five lists empty → each throws `menu: empty`; `products: 'x'` → `menu: bad rows`).
- [ ] **Step 2:** `npm test` — FAIL (module missing).
- [ ] **Step 3:** Implement `rowsToMenu` and `MENU_KEY`.
- [ ] **Step 4:** green — 17 passed (2 files).
- [ ] **Step 5: Headless check:** none (pure module; used from Task 6).
- [ ] **Step 6: Commit** — `feat(kiosk): build the menu from database rows`

### Task 3: Outbox contract

**Files:**
- Create: `src/outbox.ts`, `src/outbox.test.ts`

**Interfaces:**
- Consumes: `CartLine`, `cartTotal`, `productById` (live menu, size `id` from Task 2), `SEED`, `setMenu`. From the migrations: `place_order(p_id uuid, p_lines jsonb, p_name text, p_here boolean, p_comment text, p_expected_total int) returns jsonb`, `p_lines = [{product_id text, size_id bigint, modifier_ids text[], qty int}]`; order of checks: role (`42501 'forbidden'`) → an existing `p_id` returns `{status:'ok', id, number, total, biz_day}` even while paused or rate limited → `{status:'paused'}` → `{status:'rate_limited'}` (`max_orders_per_min` = 6) → shape (`22023 'invalid_input: …'`) → `{status:'unavailable', product_ids, modifier_ids}` → `{status:'price_changed', total, lines:[{index, unit_price}]}` → insert → `ok`. `log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void` (kiosk only; kind in `'send_failed', 'offline_screen', 'price_changed', 'unavailable'`; detail ≤ 2000 bytes; else `22023`). postgrest-js 2.120 reports a failed or aborted fetch as `{ data: null, error: { code: '', message: 'TypeError: …' }, status: 0 }`.
- Produces (no Supabase import):
```ts
export const OUTBOX_KEY = 'ak.outbox.v1'
export const OUTBOX_MAX = 200   // shortcut: days offline evict the oldest jobs; raise if the pilot ever gets near it
export type PlaceArgs = { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number }[]
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number }
export type EventArgs = { p_kind: 'send_failed' | 'price_changed' | 'unavailable'; p_order: string | null; p_detail: Record<string, unknown> }
export type Job = { id: string; fn: 'place_order'; args: PlaceArgs; repriced?: true }
                | { id: string; fn: 'log_kiosk_event'; args: EventArgs }
export type PlaceResult = { status: 'ok'; id: string; number: number; total: number; biz_day: string }
  | { status: 'price_changed'; total: number; lines: { index: number; unit_price: number }[] }
  | { status: 'unavailable'; product_ids: string[]; modifier_ids: string[] } | { status: 'paused' } | { status: 'rate_limited' }
export type Answer = 'no_session' | 'timeout' | { data: unknown; error: { code?: string; message: string } | null }
export type Settled = { keep: Job | null; log: EventArgs | null; stop: boolean }
export function uuid(): string            // v4 from crypto.getRandomValues: randomUUID needs https
export function rpcArgs(o: { id: string; lines: CartLine[]; name: string; here: boolean; note: string }): PlaceArgs
export function parsePlaceResult(data: unknown): PlaceResult        // other shapes → throws Error('bad_response')
export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'>
export function parseOutbox(json: string | null): Job[]             // never throws
export function pushJob(list: Job[], job: Job, max?: number): Job[] // keeps the newest `max`
export function settle(job: Job, a: Answer): Settled
```
  `rpcArgs`: name/note trimmed, empty → `null`; `size_id` from the live menu, throws when a size has no `id`; `p_expected_total = cartTotal(lines)`. `parseOutbox`: not an array → `[]`; keeps items with string `id`, `fn` one of the two names and an object `args`. `settle` — `keep` is the job to leave at its place (`null` = remove it), `log` an event to append, `stop` ends this flush:

| job / answer | keep | log | stop |
|---|---|---|---|
| any job: `'no_session'`, `'timeout'` | same job | — | yes |
| place: error `22023` | null | `send_failed` `{ reason: '<code> <message>' }` | no |
| place: any other error, or `parsePlaceResult` throws | same job | — | yes |
| place: `ok` | null | — | no |
| place: `rate_limited` | same job | — | yes |
| place: `paused` | null | `send_failed` `{ reason: 'paused' }` | no |
| place: `unavailable` | null | `unavailable` `{ product_ids, modifier_ids }` | no |
| place: `price_changed`, not `repriced` | `{ ...job, repriced: true, args: { ...args, p_expected_total: total } }` | `price_changed` `{ was, now }` | no |
| place: `price_changed`, `repriced` | null | `price_changed` `{ was, now, dropped: true }` | no |
| event: no error, or error `22023` | null | — | no |
| event: any other error | same job | — | yes |

  Every `log` has `p_order` = the place job's `p_id`. A kept-unchanged job always stops, so a flush cannot loop.

- [ ] **Step 1: Failing tests** (`afterEach(() => setMenu(SEED))`; `ARGS` = `rpcArgs` of one latte line on a menu clone whose sizes have ids `1000 + index`; `job = { id: 'A', fn: 'place_order', args: { ...ARGS, p_id: 'A', p_expected_total: 2230 } }`):
  - `makes v4 uuids` — matches `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`, two calls differ.
  - `builds place_order arguments` — latte 450 + `['s-caramel', 'm-oat']` × 2, name `' Анна '`, note `''`, here false → `{ p_id: 'X', p_lines: [{ product_id: 'latte', size_id: 1001, modifier_ids: ['s-caramel', 'm-oat'], qty: 2 }], p_name: 'Анна', p_here: false, p_comment: null, p_expected_total: 4460 }`; with `SEED` it throws.
  - `parses every place_order answer` — the five shapes, e.g. `{ status: 'ok', id: '7d4b…', number: 7, total: 2230, biz_day: '2026-12-02' }`, come back equal.
  - `rejects answers it does not know` — `null`, `{ status: 'weird' }`, `{ status: 'ok', number: '7' }` throw `bad_response`.
  - `within gives up on a call that hangs` — fake timers: `within(3000, new Promise(() => {}))` after `vi.advanceTimersByTime(3000)` resolves `'timeout'`; `within(3000, Promise.resolve(1))` resolves `1`.
  - `reads only well-formed jobs` — `null`, `''`, `'{'`, `'{}'` → `[]`; `[job, { id: 1, fn: 'place_order', args: {} }, { id: 'x', fn: 'drop_table', args: {} }, null, { id: 'y', fn: 'log_kiosk_event' }]` → `[job]`.
  - `keeps the newest 200 jobs` — 201 pushes → length 200, first is the 2nd pushed.
  - `a recorded order leaves the outbox` — `ok` → `{ keep: null, log: null, stop: false }`.
  - `keeps the order on network, session, timeout, rate-limit, auth and unknown answers` — `'no_session'`, `'timeout'`, `{ code: '', message: 'TypeError: Failed to fetch' }`, `{ code: '42501', message: 'permission denied for function place_order' }`, `{ code: 'PGRST301', message: 'JWT expired' }`, `{ status: 'rate_limited' }`, `{ status: 'weird' }` → each `{ keep: job (toBe), log: null, stop: true }`.
  - `resends once with the server total` — `{ status: 'price_changed', total: 2300, lines: [{ index: 0, unit_price: 2300 }] }` → keep `repriced` with `p_expected_total: 2300`, log `{ p_kind: 'price_changed', p_order: 'A', p_detail: { was: 2230, now: 2300 } }`, `stop: false`; that kept job + `price_changed` 2400 → `keep: null`, log `{ was: 2300, now: 2400, dropped: true }`.
  - `drops sold-out, paused and invalid orders and logs why` — `unavailable` `['latte']`/`['m-oat']` → log `unavailable` with both lists; `paused` → `send_failed` `{ reason: 'paused' }`; error `{ code: '22023', message: 'invalid_input: name' }` → `send_failed` `{ reason: '22023 invalid_input: name' }`; all `keep: null, stop: false`.
  - `event jobs leave on success or bad input, stay otherwise` — `{ data: null, error: null }` and a `22023` → `keep: null`, no log; `'no_session'` and a fetch error → keep, `stop: true`.
- [ ] **Step 2:** `npm test` — FAIL (module missing).
- [ ] **Step 3:** Implement `src/outbox.ts`.
- [ ] **Step 4:** green — 29 passed (3 files).
- [ ] **Step 5: Headless check:** none (pure module).
- [ ] **Step 6: Commit** — `feat(kiosk): outbox contract for recording accepted orders`

### Task 4: Stop expiring orders (migration)

**Files:**
- Create: `supabase/migrations/<ts>_unschedule_expiry.sql` (via the CLI)
- Modify: `scripts/db-check.ts`

**Interfaces:**
- Consumes: from `20261201123724_ops.sql`: `create function public.expire_unpaid() returns int` (sets `status = 'expired'` on `unpaid` orders with `status_at` older than `unpaid_expire_min` = 15), scheduled by `select cron.schedule('expire-unpaid', '* * * * *', $$select public.expire_unpaid()$$);`. db-check helpers `service()`, `as()`, `call()`, `expectEq()`, `finalCheck()`; the existing `orderCheck('expiry')` calls `expire_unpaid` directly through the service role and must keep passing (the function stays).
- Produces: the job `expire-unpaid` no longer exists; every function and table stays. db-check gains `finalCheck('unpaid orders no longer expire')`, registered just above `finalCheck('settings back at launch values')` → 34 checks.

- [ ] **Step 1: Failing check** in `scripts/db-check.ts`: upsert with the service role `{ id: '00000000-0000-4000-8000-000000000002', biz_day: '2000-01-01', number: -2, here: true, total: 0, status: 'unpaid', status_at: <now − 30 min> }` (fixed id: a crashed run's leftover is reused); read `server_now` as barista and wait until 5 s past the next whole minute (`60_000 - now % 60_000 + 5_000` ms), when pg_cron would run; expect `status` `'unpaid'`; delete the row in `finally`. Comment: the showcase records orders already paid in Quick Resto.
- [ ] **Step 2:** `npm run db:check` — `FAIL unpaid orders no longer expire: status: expected "unpaid", got "expired"`; the other 33 PASS.
- [ ] **Step 3:** `npm run sb -- migration new unschedule_expiry` → `Created new migration at supabase/migrations/<ts>_unschedule_expiry.sql`. Its whole body, with a one-line why-comment above: `select cron.unschedule(jobid) from cron.job where jobname = 'expire-unpaid';` (a no-op on a re-run). `npm run sb -- db push` (answer Y) → `Applying migration <ts>_unschedule_expiry.sql...`, `Finished supabase db push.`
- [ ] **Step 4:** `npm run db:check` — 34 PASS (incl. `expiry`), exit 0; `npm run sb -- migration list` — the new migration is in both Local and Remote; `npx tsc -b`, `npm test` (29), `npx vite build` green.
- [ ] **Step 5: Headless check:** none (database only).
- [ ] **Step 6: Commit** — `feat(db): stop expiring unpaid orders`

### Task 5: Staff login, session gate, error boundary; drop the barista screen and the demo (audit 9)

**Files:**
- Create: `src/Login.tsx`, `src/ErrorBoundary.tsx`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/data.ts`, `src/index.css`
- Delete: `src/Bar.tsx`

**Interfaces:**
- Consumes: `supabase` (`src/lib/supabase.ts`), `MENU_KEY` (Task 2), `Mark` (`Drink.tsx`). Users from the backend plan: role in `app_metadata.role` (`kiosk`, `barista`, `admin`); `testkiosk` has role `kiosk`.
- Produces: `export function useSession(): Session | null | 'offline' | undefined` and default `Login` (`Login.tsx`). `useSession`: `undefined` while loading; `getSession()` → `'offline'` when its `error` passes `isAuthRetryableFetchError` (exported by supabase-js: an expired stored session that could not refresh without network), else `data.session`; `onAuthStateChange`: `SIGNED_OUT` → `null`; `SIGNED_IN` / `TOKEN_REFRESHED` / `USER_UPDATED` → the session; `INITIAL_SESSION` ignored. `Login` (Russian): email + password, «Войти» → `signInWithPassword` → `location.hash = { kiosk: '#/', admin: '#/admin' }[role] ?? '#/login'`; failure → «Не получилось войти» + message; `'offline'` → «Нет связи с сервером»; signed in → «Вы вошли как {email} ({role})», «Открыть» (kiosk/admin only), «Выйти» → `supabase.auth.signOut({ scope: 'local' })` (the default `'global'` would also sign the tablet out at its next refresh); hints «На iPad входите из той иконки «Домой», с которой будет работать киоск: у неё своё хранилище.» and «На планшете-витрине входите только под аккаунтом киоска.» `App.tsx` routes: `#/login` → `Login`; `undefined` → blank `bg-bg`; `#/admin` → role `admin` ? the current `Admin` : `Login`; anything else (incl. old `#/bar`, `#/demo`) → `'offline'` or role `kiosk` ? `Kiosk` (one branch, so the kiosk keeps its state through `TOKEN_REFRESHED`) : `NotConnected` (`Mark`, the three `notConnected` lines kk/ru/en, small link «Вход для персонала» → `#/login`). `ErrorBoundary` (class): on error renders `Mark` + the three `crash` lines, removes `MENU_KEY` in `try/catch` (never `ak.outbox.v1`), reloads after 5 s. `main.tsx`: `<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>`.

- [ ] **Step 1:** Implement; delete `Bar.tsx`, the `Demo` component, `DEVICES` and their routes; delete CSS only `Bar` used: `.ticket`, `.ticket-new`, `.timer` (+ `.warn`/`.late`), keyframes `ticket-in`, `ticket-new` (keep `.pill`, `.pill-togo`, `.note` — Task 9 reuses them). Add `crash`, `notConnected`.
- [ ] **Step 2:** green — 29 passed.
- [ ] **Step 3: Headless check** (390×844 and 820×1180):
  1. Fresh `http://localhost:4173/` → «Киоск не подключён…» in three languages + «Вход для персонала».
  2. `#/login` → testkiosk credentials (Global Constraints) → lands on `#/`, splash with languages (prototype kiosk).
  3. `#/bar`, `#/demo` → the kiosk, not a barista screen.
  4. `#/login` → «Вы вошли как testkiosk@… (kiosk)»; `#/admin` → the login screen, not the admin.
  5. `http://127.0.0.1:4173/#/admin` → login → admin credentials → the (still prototype) admin.
  6. Temporarily `throw` inside `Splash`; `$B js "localStorage.setItem('ak.menu.v1','x'); localStorage.setItem('ak.outbox.v1','[]'); 'set'"`, reload → crash screen in three languages, reload after ~5 s; `localStorage.getItem('ak.menu.v1')` → `null`, `ak.outbox.v1` → `'[]'`. Remove the throw (not committed).
  Needs a real iPad: sign-in from the Home Screen icon survives closing and reopening the app.
- [ ] **Step 4: Commit** — `feat: staff login, session gate and error boundary; drop barista screen and demo`

### Task 6: Supabase sync — cached menu and background outbox

**Files:**
- Create: `src/sync.ts`

**Interfaces:**
- Consumes: `supabase`; `rowsToMenu`, `MenuRows`, `MENU_KEY` (Task 2); `setMenu`, `CartLine` (`data.ts`); `Job`, `Answer`, `settle`, `parseOutbox`, `pushJob`, `rpcArgs`, `uuid`, `within`, `OUTBOX_KEY` (Task 3). RPCs and tables as quoted in Tasks 2–3.
- Produces:
```ts
export type KioskStatus = { ready: boolean; paused: boolean; pending: number }   // pending = place_order jobs in the outbox
export const SYNC_MS = 300_000
export function subscribe(cb: () => void): () => void
export function getStatus(): KioskStatus        // same object until something changes
export function fetchMenuRows(): Promise<MenuRows>   // the five selects; throws Error(message) on any select error
export function sync(): void                    // refresh the menu and flush the outbox
export function start(): () => void             // returns the cleanup
export function accept(o: { lines: CartLine[]; name: string; here: boolean; note: string }): void
```
  - Selects: `categories` `'id, sort, name'`; `products` `'id, category_id, name, description, badge, art, sort, available, product_sizes(id, ml, price, sort), product_modifier_groups(group_id)'`; `modifier_groups` `'id, name, max_select, sort'`; `modifiers` `'id, group_id, name, price, available, sort'`; `settings` `'key, value'` `.eq('key', 'kiosk_paused')`; in parallel, as `MenuRows` (`groups` = the `modifier_groups` rows).
  - Module load: `MENU_KEY` → `JSON.parse` → `rowsToMenu` → `setMenu`, status `ready: true, paused`; any throw → nothing (SEED stays, `ready: false`). `pending` from the outbox.
  - Guard for every kiosk request (local `REQUEST_MS = 10_000`): `within(REQUEST_MS, (async () => (await supabase.auth.getSession()).data.session ? run() : 'no_session')())`; a throw counts as `'timeout'`.
  - Refresh and flush are each single-flight: one run in flight, a call during it schedules exactly one more.
  - Refresh: guarded `fetchMenuRows()` → `rowsToMenu` → `setMenu`, cache the rows (`try/catch`), new status object `{ ready: true, paused, pending }`. `'no_session'`, `'timeout'`, a select error or a `rowsToMenu` throw change nothing.
  - Flush: loop on the head job of a fresh `parseOutbox(localStorage)`: guarded `supabase.rpc(job.fn, job.args)` → `{ data, error }` → `settle`; from a fresh read, replace the job by `id` with `keep` or remove it, append `{ id: uuid(), fn: 'log_kiosk_event', args: log }` through `pushJob` when `log`, write, update `pending`; `stop` ends the loop. (A `keep` that changed is the head again: the resend goes at once.)
  - `accept`: `args = rpcArgs({ id: uuid(), ...o })`, push `{ id: args.p_id, fn: 'place_order', args }`, update `pending`, flush. Returns at once.
  - `start()`: `sync()`; `setInterval(sync, SYNC_MS)`; `online` → `sync`; `visibilitychange` to visible → `sync`; `onAuthStateChange` `TOKEN_REFRESHED` / `SIGNED_IN` → `setTimeout(sync, 0)`. Cleanup removes all of them (StrictMode mounts twice in dev).

- [ ] **Step 1:** Implement. Glue only: its decisions are the tested functions of Tasks 2–3.
- [ ] **Step 2:** green — 29 passed.
- [ ] **Step 3: Headless check:** none here; `fetchMenuRows` is exercised in Task 7, the rest in Task 9.
- [ ] **Step 4: Commit** — `feat(kiosk): Supabase sync — cached menu and background outbox`

### Task 7: Admin — stop-list, prices, pause (admin audit 15, 16)

**Files:**
- Create: `src/adminMath.ts`, `src/adminMath.test.ts`
- Modify: `src/Admin.tsx` (rewritten on the server; keeps the `Switch` and `PriceInput` look)

**Interfaces:**
- Consumes: `supabase`; `fetchMenuRows` (Task 6); `rowsToMenu`, `Menu` (Task 2); `tenge`. From `20261201123724_ops.sql`: `set_available(p_kind text, p_id text, p_available boolean) returns void` (barista, admin; `p_kind` `'product' | 'modifier'`), `set_price(p_kind text, p_id text, p_price int) returns void` (admin only; `p_kind` `'size'` with `p_id` = `product_sizes.id` as text, or `'modifier'`; `p_price` 0–100000 else `22023 'invalid_input: price'`), `set_paused(p_paused boolean) returns void` (barista, admin). Each writes `admin_events`.
- Produces: `parsePrice(s: string): number | null` — after removing spaces, no-break spaces and `₸`, must be 1–6 digits and ≤ 100000, else `null`; `bigChange(before: number, after: number): boolean` — `after > before * 1.5 || after < before * 0.5` (so any change from 0 is big).

- [ ] **Step 1: Failing tests:** `parsePrice accepts whole tenge 0–100000` — `'1390'` → 1390, `'1 390 ₸'` → 1390, `'0'` → 0, `'100000'` → 100000; `''`, `'12a'`, `'-5'`, `'13.5'`, `'100001'` → `null`. `bigChange flags more than 50%` — `(1000, 1500)` false, `(1000, 1501)` true, `(1000, 500)` false, `(1000, 499)` true, `(1390, 13900)` true, `(0, 0)` false, `(0, 150)` true.
- [ ] **Step 2:** `npm test` — FAIL (module missing).
- [ ] **Step 3:** `adminMath.ts`; `Admin.tsx` (Russian): its own menu state from `rowsToMenu(await fetchMenuRows())` (never `setMenu`); header: «Админка», switch «Планшет принимает заказы» (= `!paused` → `set_paused`), tabs «Напитки» / «Добавки», link «Аккаунт» → `#/login`; «Напитки»: per category, each product with a price input per size (`set_price('size', String(size.id), n)`) and an availability switch (`set_available('product', …)`); «Добавки»: per group, price input (`'modifier'`) and switch. A price input commits on blur/Enter: `parsePrice` null → revert + «Цена — целое число от 0 до 100 000 ₸»; unchanged → nothing; `bigChange` → `confirm(\`Цена меняется больше чем на 50%: было ${tenge(before)}, станет ${tenge(after)}. Сохранить?\`)`, no → revert. After every RPC: an error shows «Не сохранилось: {message}», and the menu is re-read either way. A load error shows «Не удалось загрузить меню: {message}» + «Повторить». Note under the header: «Планшет увидит изменения при возврате на заставку или в течение 5 минут.» No «Сбросить демо»; `Admin.tsx` no longer imports `store.ts`.
- [ ] **Step 4:** green — 31 passed (4 files).
- [ ] **Step 5: Headless check** (admin at `http://127.0.0.1:4173/#/admin`, 390×844 and 820×1180):
  1. Drinks by category with DB prices (Латте 350 мл 1 290 ₸, 450 мл 1 390 ₸); «Добавки» shows Молоко / Сироп / Дополнительно with prices (Овсяное 690 ₸).
  2. Латте off → reload → still off → on.
  3. Латте 350 → `1300` → reload shows 1 300 ₸ → back to `1290`. `$B dialog-dismiss`, then `13900` → `$B dialog` shows «Цена меняется больше чем на 50%…», the field returns to 1 290 ₸. `abc` → the error line, field reverts. Овсяное `700` → `690`.
  4. Pause on → reload shows it on → off.
  5. `npm run db:check` — 34 PASS (menu and settings back at launch values).
  Needs a real device: the owner's phone in portrait, switches and inputs reachable with a thumb.
- [ ] **Step 6: Commit** — `feat(admin): stop-list, prices and pause on the server`

### Task 8: Admin — accepted-orders report for a business day

**Files:**
- Modify: `src/adminMath.ts`, `src/adminMath.test.ts`, `src/Admin.tsx`

**Interfaces:**
- Consumes: RLS `"staff read"` (admin) on `orders(id uuid, biz_day date, number int, status text, here boolean, name text, comment text, total int, created_at timestamptz, …)` and `order_items(order_id uuid, product_id text, qty int, unit_price int, title text /* products.ticket_name snapshot */, size_ml int, mods jsonb)`. `place_order` stamps `biz_day = public.biz_day(now(), day_cutoff_hour)`, where `biz_day(ts timestamptz, cutoff_hour int) returns date` is `((ts at time zone 'Asia/Almaty') - make_interval(hours => cutoff_hour))::date`; `day_cutoff_hour` = 5.
- Produces (`adminMath.ts`):
```ts
export const DAY_CUTOFF_HOUR = 5   // shortcut: mirrors settings.day_cutoff_hour; read the setting if the owner changes it
export function bizDay(now: Date, cutoffHour?: number): string      // 'YYYY-MM-DD'
export type ReportRow = { total: number; order_items: { product_id: string; title: string; qty: number }[] }
export function report(rows: ReportRow[]): { count: number; sum: number; avg: number | null; top: { title: string; qty: number }[] }
```
  `bizDay`: `new Date(now.getTime() - cutoffHour * 3_600_000).toLocaleDateString('sv', { timeZone: 'Asia/Almaty' })`. `report`: `avg = Math.round(sum / count)`, `null` when no orders; `top`: qty summed per `product_id`, title of its first item, five largest by qty, ties by `title.localeCompare(…, 'ru')`. Query: `supabase.from('orders').select('total, order_items(product_id, title, qty)').eq('biz_day', day)` — all statuses count (nothing changes status any more); shortcut comment: PostgREST returns at most 1000 orders.

- [ ] **Step 1: Failing tests:** `bizDay switches at 05:00 Almaty` — `2026-12-01T04:59:00+05:00` → `'2026-11-30'`, `2026-12-01T05:00:00+05:00` → `'2026-12-01'`, `2026-12-01T23:30:00+05:00` → `'2026-12-01'`. `report counts, sums, averages and ranks the top five` — with `o(total, ...[product_id, title, qty])`: `o(2230, ['latte','Латте',1])`, `o(5450, ['latte','Латте',2], ['tea-kazakh','Чай Казахский',1])`, `o(7000, ['raf','Раф',1], ['mocha','Мокко',1], ['cocoa','Какао',1], ['bumble','Бамбл кофе',1], ['espresso','Эспрессо',3])` → `{ count: 3, sum: 14680, avg: 4893, top: [Латте 3, Эспрессо 3, Бамбл кофе 1, Какао 1, Мокко 1] }`. `an empty day reports zeros` — `report([])` → `{ count: 0, sum: 0, avg: null, top: [] }`.
- [ ] **Step 2:** `npm test` — FAIL.
- [ ] **Step 3:** Implement; `Admin.tsx` gets a first, default tab «Отчёт»: `<input type="date">` (default `bizDay(new Date())`), tiles «Принято заказов», «Сумма», «Средний чек» (`—` when `null`), list «Топ-5 напитков» («Латте — 3»), and the note «Это заказы, собранные на планшете. Точные продажи — в Quick Resto». Error → «Не удалось загрузить отчёт: {message}».
- [ ] **Step 4:** green — 34 passed (4 files).
- [ ] **Step 5: Headless check** (admin, 390×844 and 820×1180): today → the db-check orders of Task 4/7 (count > 0, «Латте» first in the top-5); `2026-01-01` → 0, 0 ₸, «—», empty list; the Quick Resto note is visible at both widths.
- [ ] **Step 6: Commit** — `feat(admin): accepted-orders report for a business day`

### Task 9: Kiosk on the server — barista order screen with «Принято»

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/data.test.ts`, `src/index.css`, `src/Drink.tsx`, `scripts/gen-menu-seed.ts`
- Delete: `src/store.ts`

**Interfaces:**
- Consumes: `start`, `sync`, `accept`, `subscribe`, `getStatus`, `KioskStatus` (Task 6); `pruneCart`, `lineOff` (existing); `here: boolean | null` (Task 1).
- Produces: in `data.ts`, moved from `gen-menu-seed.ts`: `TICKET_PREFIX` and `export const ticketName = (p: Product) => (TICKET_PREFIX[p.cat] ?? '') + p.name.ru`; new `export const ticketMod = (m: Mod) => m.name.ru + (m.group === 'milk' ? ' молоко' : '')`. Kiosk screens `'splash' | 'menu' | 'cart' | 'details' | 'show'`; `SHOW_MS = 120_000`.

- [ ] **Step 1: Failing test** `barista sees the drink type and the milk`: `ticketName(productById['tea-kazakh'])` → `'Чай Казахский'`, `latte` → `'Латте'`, `shake-choc` → `'Милкшейк Шоколадный'`; `ticketMod(modById['m-oat'])` → `'Овсяное молоко'`, `s-caramel` → `'Карамель'`. Delete the `orderNo` test.
- [ ] **Step 2:** `npm test` — FAIL (`ticketName` not exported).
- [ ] **Step 3:** Move `ticketName`; `gen-menu-seed.ts` imports it. `npm run db:seed && git diff --exit-code supabase/migrations/20261201120338_menu_seed.sql` → `wrote …`, exit 0 (the seed is unchanged).
- [ ] **Step 4:** `Kiosk.tsx`:
  - drop `menu.use()` and the `store` import; `const status = useSyncExternalStore(subscribe, getStatus)`; `useEffect(() => start(), [])`; `reset()` also calls `sync()` (re-read on every return to the splash);
  - render-time prune: `const lines = pruneCart(cart)` feeds count, total, `inCart`, `decLast`, the cart list, details and the barista screen; `useEffect(() => { if (lines !== cart) setCart(lines) })`; on `details` or `show`, a line with `lineOff` sends the guest back to the cart;
  - `Splash` gets `closed = !status.ready || status.paused` → the three `atCounter` lines (kk, ru, en) instead of the language buttons;
  - «Подтвердить заказ» → `show`. The idle «Вы ещё здесь?» does not run on `show`; `setTimeout(reset, SHOW_MS)` does (nothing recorded);
  - `show` screen, top (guest's language): «‹ {back}» → cart, large `showBarista`, `payAtBar`; then a `.receipt` card for the barista (Russian, left-aligned, ≥ 24 px lines at 820): the name if any (large display font), `.pill` «Здесь» or `.pill .pill-togo` «С собой», each line `{qty}× {ticketName(p)}` + `{ml} мл` when there is a volume, one `+ {ticketMod(m)}` row per modifier, the note in `.note`, «Итого {tenge(total)}»; a large «Принято» button → `accept({ lines, name, here, note })` (`here` is never `null` on `show`: «Подтвердить» needs it), then `reset()`; a `.countdown` of `SHOW_MS`; when `status.pending > 0`, a small «Не отправлено в отчёт: {pending}».
  - delete the receipt and `placed`, `DONE_MS`, `orderNo`, the texts `accepted`, `yourNumber`, `toPay`, `doneText`, `newOrder`, `close`; `Target` in `Drink.tsx`; CSS `.order-no`, `.divider-label`, `.num-in`, `.hit-fly`, `.target-hit` and their keyframes; `src/store.ts`. Add `atCounter`, `showBarista`. `grep -rn "from './store'\|orderNo\|Target" src` → nothing.
- [ ] **Step 5:** green — 34 passed (4 files).
- [ ] **Step 6: Headless check** (kiosk signed in as testkiosk at `localhost`, admin at `127.0.0.1`; 390×844 and 820×1180):
  1. Splash with languages. Латте 450 + Овсяное + Карамель, «Здесь», name «Анна» → «Подтвердить заказ» → «Покажите заказ бариста»; card: «Анна», «Здесь», «1× Латте 450 мл», «+ Овсяное молоко», «+ Карамель», «Итого 2 230 ₸»; no number anywhere; at 820×1180 card and «Принято» fit without scrolling.
  2. «Назад» → the cart with the same line; again to the barista screen → «Принято» → splash at once; within seconds `localStorage.getItem('ak.outbox.v1')` → `'[]'`; admin report (today): +1 order, +2 230 ₸.
  3. Barista screen left alone → splash after 2 min (poll `$B text`, ≤ 130 s); report unchanged.
  4. No session (stands in for Wi-Fi loss): `$B js "(() => { const k = 'sb-cbckipwgxzyiycgabmcf-auth-token'; window.__t = localStorage.getItem(k); localStorage.removeItem(k); return 'removed' })()"`; accept a Раф → splash at once; outbox holds one `place_order` job; the next barista screen shows «Не отправлено в отчёт: 1» («Назад» out of it). Restore: `$B js "(() => { localStorage.setItem('sb-cbckipwgxzyiycgabmcf-auth-token', window.__t); dispatchEvent(new Event('online')); return 'restored' })()"` → outbox `'[]'`; report +1 (not +2).
  5. Price changed after the last re-read: Латте 450 in the cart; admin sets Латте 450 to 1 450; finish without passing the splash → «Принято» → report sum +1 450; DB peek shows `price_changed` `{ was: 1390, now: 1450 }` for that order. Admin back to 1 390.
  6. Stop-list after the last re-read: Капучино in the cart; admin switches Капучино off; «Принято» → report unchanged; DB peek shows `unavailable` `{ product_ids: ['cappuccino'] }`; back on the splash the card reads «Сегодня нет». Switch it on.
  7. Pause: admin pause on → any return to the splash → «Сейчас заказ только на кассе» ×3, no languages; off → next splash shows languages.
  8. `$B js "localStorage.setItem('ak.menu.v1', '{\"categories\":\"x\"}'); 'set'"`, reload → kiosk works (cache ignored, menu from the server).
  9. `npm run db:check` — 34 PASS.
  Needs a real iPad: airplane mode, accept two orders → «Не отправлено в отчёт: 2» on the next barista screen; airplane off → both in the report once (next splash return or ≤ 5 min); restart the iPad offline → kiosk opens on the cached menu, not «Киоск не подключён»; the card readable at arm's length after turning the tablet.
- [ ] **Step 7: Commit** — `feat(kiosk): barista order screen with «Принято»; menu from the server`

### Task 10: Start over, quick-add undo, syrup hint, gestures and safe area (audit 5, 20, 21, 24)

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/index.css`

**Interfaces:**
- Consumes: `lineKey`, `isQuick`, `GROUPS[g].max`; texts `restart`, `clearAsk`, `yesClear`, `no`, `upToTwo`.

- [ ] **Step 1:** Menu header: while the cart has drinks, a `restart` button → `clearAsk` dialog → `yesClear` → `reset()` (splash), `no` closes. Quick add (`isQuick`) shows a toast for 4 s above the cart bar: `` `+ ${p.name[lang]}${ml ? ` ${ml} ${UI.ml[lang]}` : ''} · ${UI.undo[lang]}` ``; tapping it removes the cup just added (`inc(lineKey(p.id, size, []), -1)`). The options panel shows the group name and, when `GROUPS[g].max === 2`, `· {upToTwo}`. A kiosk effect cancels `gesturestart` (pinch) and `contextmenu` (long press); `.kiosk` gets `-webkit-touch-callout: none` and `overscroll-behavior: none`, its images `-webkit-user-drag: none`; the kiosk root and every fixed layer (cart bar, drink screen, dialogs, toast) keep content inside `env(safe-area-inset-*)` (`viewport-fit=cover` is already on). Add `undo`.
- [ ] **Step 2:** green — 34 passed.
- [ ] **Step 3: Headless check** (kiosk, 390×844 and 820×1180): one tap on «Казахский» → «+ Казахский 350 мл · Отменить» → tap → count back to 0; in English «Bumble coffee» → «+ Bumble coffee · Undo»; Латте → «Сироп» panel says «можно два»; «Начать заново» asks, «Нет» keeps the cart, «Да, очистить» → splash; the header stays on one line at 390; `$B js "document.querySelector('img').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))"` → `false`. Needs a real iPad: pinch does not zoom, long press on a photo shows no callout, nothing under the camera or the home indicator in portrait.
- [ ] **Step 4: Commit** — `feat(kiosk): start over, quick-add undo, syrup hint, gestures and safe area`

---

## Execution order

Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10. Tasks 1–4 do not depend on each other (any order). Task 5 needs 2 (`MENU_KEY`); 6 needs 2 and 3; 7 needs 5 and 6; 8 needs 7; 9 needs 1, 5, 6 and uses 7–8 for its checks; 10 follows 9 (same file). Each task ends green and committed; nothing is pushed.

## Known limits (accepted)

- An order sent after an outage gets the business day of its arrival, not of «Принято» (`place_order` stamps `biz_day` at insert).
- Anyone at the tablet can tap «Принято»; the report counts accepted orders, not payments — Quick Resto has the real sales.
- `paused` drops an order accepted before the tablet re-read the pause (spec); the event is in `kiosk_events`.
- The outbox keeps the newest 200 jobs; the report reads up to 1000 orders a day; the cart does not survive a reload; fonts still come from Google Fonts (existing shortcut in `index.html`).

## Ready to deploy (for the lead; not a task)

- [ ] `npx tsc -b`, `npm test` (34), `npx vite build`, `npm run db:check` (34 PASS) green on `app`; `npm run sb -- migration list` shows `<ts>_unschedule_expiry` in Local and Remote.
- [ ] New Vercel project `archers-app` (never the prototype `archers-kiosk`), env vars for Production and Preview: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — both public by design (RLS protects the data). Nothing else: no `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` or passwords.
- [ ] `.vercelignore` still excludes `.env*` and `supabase/.temp`; `node -e "process.loadEnvFile('.env.local'); const fs = require('fs'); const k = process.env.SUPABASE_SERVICE_ROLE_KEY; console.log(fs.readdirSync('dist/assets').some((f) => fs.readFileSync('dist/assets/' + f, 'utf8').includes(k)) ? 'LEAK' : 'clean')"` → `clean`.
- [ ] Live URL: `/` shows «Киоск не подключён…», `#/login` works, `#/admin` asks for sign-in.
- [ ] Before the pilot: clear the test orders and `kiosk_events` left by db:check and these checks (the «чистый старт» script is not written — the lead decides how); db:check is never run against the database during the pilot.
- [ ] iPad: sign in at `#/login` as `kiosk` from the Home Screen icon; Guided Access; auto-lock «никогда». Kazakh texts proofread.

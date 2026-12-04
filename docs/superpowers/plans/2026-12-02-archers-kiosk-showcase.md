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
- Session lessons from plan 2, binding for every kiosk request: (1) with no session supabase-js sends the anon key; every policy is `to authenticated`, so selects answer `200 []` and RPCs `42501` → each request first checks `supabase.auth.getSession()` and treats no session as no connection; an empty menu answer never replaces the live menu or the cache; (2) the auth step before a request has no time limit → each request, and the session gate's first `getSession()`, is raced with `within(REQUEST_MS)`; (3) `useSession` is the only `onAuthStateChange` listener and only sets state there — never call Supabase inside that callback (auth-js deadlock).
- No new dependencies. `tsconfig` has `erasableSyntaxOnly` (no enums, namespaces, parameter properties). Database changes only through `npm run sb -- migration new <name>` + `npm run sb -- db push`.
- Vitest only from `C:\Users\rzhus\archers-kiosk` with a capital `C` (Bash `cd C:/Users/rzhus/archers-kiosk`; PowerShell `Set-Location C:\Users\rzhus\archers-kiosk`); from `c:\…` or `/c/…` it fails with "Vitest failed to find the current suite".
- Every task ends green: `npx tsc -b` (no output), `npm test` (count given per task, all passed), `npx vite build` (`✓ built`).
- Headless checks use the `gstack-browse` skill (`$B …`), never `mcp__claude-in-chrome__*`. Server: `npx vite build && npx vite preview` (background). Kiosk at `http://localhost:4173/`, admin at `http://127.0.0.1:4173/#/admin` (another origin = separate storage, so both stay signed in). Viewports: `$B viewport 390x844` and `$B viewport 820x1180`; no horizontal scroll at either. The kiosk signs in as **`testkiosk`**, never the pilot `kiosk` account.
- Sign-in is the one human step: gstack-browse never types passwords, and its daemon writes every command's arguments to `.gstack/browse-audit.jsonl`. Kiosk: `$B goto http://localhost:4173/#/login`, `$B handoff "Sign in as testkiosk"`, the user signs in, `$B resume`; admin: the same at `http://127.0.0.1:4173/#/login`. The daemon keeps both origins' storage for later tasks; if a later task finds «Киоск не подключён» or the admin sign-in, hand off again. gstack-browse rule 4: never `$B storage`, never read localStorage, cookies or tokens with `$B js` (writing an app key such as `ak.menu.v1` is fine) — prove outbox state by what the screens show («Не отправлено в отчёт: N», the admin report).
- Network loss is simulated inside the kiosk page (supabase-js 2.120 looks up the global `fetch` on every call): cut `$B js "window.__f = fetch; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); 'cut'"`; restore `$B js "window.fetch = window.__f; 'restored'"`, or with `dispatchEvent(new Event('online'));` before `'restored'` to also trigger a sync.
- DB peek (service role, prints no secret), used by checks: `node --input-type=module -e "import { createClient } from '@supabase/supabase-js'; process.loadEnvFile('.env.local'); const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }); const { data, error } = await sb.from('kiosk_events').select('at, kind, order_id, detail').order('id', { ascending: false }).limit(5); console.log(JSON.stringify(error ?? data, null, 1))"`.
- Every change a check makes in the database is put back; `npm run db:check` (33 PASS) after Tasks 7 and 9 proves it: latte and oat/caramel prices, no product or modifier on the stop-list (from Task 4), settings at launch values.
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

1. **Wi-Fi or the session lapses between «Принято» and the record** — the order waits in `ak.outbox.v1`, goes out later exactly once (same id), the barista never waits, an anon `[]` never replaces the menu or its cache. → Task 3 `keeps the order on network, session, timeout, rate-limit, auth and unknown answers`; Task 2 `refuses an empty menu`; Task 9 check 4 (fetch cut in the page → one job → restored → report +1, not +2); db-check `same id returns the original order`.
2. **Price or stop-list changed after the tablet's last re-read** — the record lands at the server's price after one resend, or is dropped with an `unavailable` event; it never loops and never blocks later orders. → Task 3 `resends once with the server total`, `drops sold-out, paused and invalid orders and logs why`; Task 9 checks 5–6.
3. **Input past the server limits** (25-letter name, 81-char note, 21 cups, 31st line) — capped on the tablet. → Task 1 keyboard test with `NAME_MAX`; existing `addLine stops at 20 cups and 30 lines`; Task 3 (a `22023` is at least logged as `send_failed`).
4. **Admin price typo** (empty, letters, `13900` for 1390, `-5`, `100001`) — refused locally, or a confirm when the change is over 50%; the server range 0–100000 stays the gate. → Task 7 `parsePrice …`, `bigChange …`; Task 7 check 3.
5. **Business-day edges** (04:59 vs 05:00 Almaty; the report opened after midnight) — the report's default date equals the server's `biz_day`. → Task 8 `bizDay switches at 05:00 Almaty` (same instants as db-check `biz_day switches at 05:00 Almaty`).
6. **Corrupt or stale local storage** (cached rows of an older schema, a hand-edited outbox, a render crash) — cache ignored, a malformed job dropped on read (so none can sit at the head and block later orders), the crash screen clears only the menu cache and reloads only once the page is reachable. → Task 2 `menu: bad rows`; Task 3 `reads only well-formed jobs`; Task 5 check 6; Task 9 check 8.

Audit items: 1 → done (f97c1b4); 13, 23, 25 → T1; 9 → T5; 15, 16 → T7; 5, 20, 21, 24 → T10. Salvaged from plan 2: Task 2 → T1, Task 3 → T2, Task 4 → T3 (without `sendWithRetry`, `orderKey`, `SendFailed`, `isTransient`, `KioskApi`, `parsePlaceResult`: the background outbox replaces them, and nothing reads the order number), Task 5 → only «Здесь / С собой» unselected (T1; cart persistence dropped), Task 7 → error boundary only (T5), Task 9 → «Начать заново» (T10; the receipt is gone), Task 10 → T10, Task 12 → T6 (no Realtime, no heartbeat), Task 13 → T5.

---

## File Structure

```
src/data.ts            menu types, SEED, live menu + setMenu, pricing, caps, NAME_MAX/NOTE_MAX, ticketName/ticketMod, UI texts
src/Keyboard.tsx       Ё, «-», «,» keys; capitals after a hyphen
src/menuRows.ts        rowsToMenu(): menu rows → Menu + paused; MENU_KEY (pure)
src/outbox.ts          jobs, settle(), parseOutbox/pushJob, rpcArgs, uuid, within, REQUEST_MS (pure)
src/sync.ts            Supabase glue: menu fetch + cache, single-flight refresh and flush, status store, accept()
src/adminMath.ts       parsePrice, bigChange, bizDay, report (pure)
src/Login.tsx          #/login (Russian) + useSession()
src/ErrorBoundary.tsx  branded crash screen, reload once the page is reachable
src/App.tsx            routes and gates; NotConnected
src/Admin.tsx          report, stop-list, prices, pause on the server
src/Kiosk.tsx          guest flow + barista order screen
src/main.tsx           App inside ErrorBoundary
src/index.css          typed-full, toast, safe area; minus receipt-number and ticket styles
scripts/gen-menu-seed.ts   imports ticketName from src/data.ts
scripts/db-check.ts    'menu is seeded' also fails on any stop-listed product or modifier
supabase/migrations/<ts>_unschedule_expiry.sql
.vercelignore          + .gstack/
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

- [x] **Step 1: Failing test** in `src/data.test.ts`:
```ts
it('keyboard capitalises after a hyphen and skips leading punctuation', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max: number) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(typeAll('АННА-МАРИЯ', 'words', NAME_MAX)).toBe('Анна-Мария')
  expect(typeAll('-,Ё', 'words', NAME_MAX)).toBe('Ё')
  expect(typeAll('ЁЛКА, ЁЖ', 'sentence', NOTE_MAX)).toBe('Ёлка, ёж')
  expect(typeAll('А'.repeat(30), 'words', NAME_MAX)).toHaveLength(24)
})
```
- [x] **Step 2:** `npm test` — FAIL (`NAME_MAX` not exported).
- [x] **Step 3:** `Keyboard.tsx`: last letter row of `ru` and `kk` becomes `'ЯЧСМИТЬБЮЁ'`; bottom row is layout · `,` · space · `-` · backspace. `Details`: name max `NAME_MAX` (was 20), note max `NOTE_MAX`; physical-key regex `/[\p{L}\d ,-]/u`; «Как вас зовут?» followed by a muted `UI.optional`; `TypedField` gets `full` (value length ≥ its max) → class `typed-full` (border `--color-accent`). `here` starts `null`: both choices `aria-pressed={here === true}` / `{here === false}`, «Подтвердить заказ» `disabled` while `here === null`. Add the `optional` text.
- [x] **Step 4:** green — `npm test`: 14 passed (1 file).
- [x] **Step 5: Headless check** (`npx vite build && npx vite preview`, still the prototype, no sign-in; 390×844 and 820×1180): a drink → cart → «Далее»: both choices unpressed, «Подтвердить заказ» greyed; tap «С собой» → active. Type «АННА-МАРИЯ» on the on-screen keys → «Анна-Мария»; the Ё, «,» and «-» keys are there and the rows fit at 390; 24 letters then one more → nothing added, the field border lights; «по желанию» next to the question. Needs a real iPad: key size and feel.
- [x] **Step 6: Commit** — `feat(kiosk): Ё, hyphen and comma keys, 24-char names, here/to-go unselected`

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

- [x] **Step 1: Failing tests:** `turns menu rows into the kiosk menu` (one category; latte with sizes given as sort 1 then 0 and groups `syrup` then `milk`, badge `hit`; iced-latte `ml: null`, badge `weird`, `available: false`; `ghost` with no sizes; `m-oat` unavailable; `kiosk_paused` true → sorted sizes with ids, `mods: ['milk', 'syrup']`, iced-latte `ml: undefined`, `badge: undefined`, `off: true`, no `ghost`, `m-oat.off === true`, `groups.milk` = `{ name, max: 1 }`, `paused: true`); `round-trips the prototype menu` (rows built from `SEED` the way `gen-menu-seed.ts` writes them, size ids from a counter, `kiosk_paused` false → `menu` equals `SEED` with those ids and `off: false`, `paused: false`); `refuses an empty menu` (round-trip rows with `products: []`, with `categories: []`, with `settings: []`, and all five lists empty → each throws `menu: empty`; `products: 'x'` → `menu: bad rows`).
- [x] **Step 2:** `npm test` — FAIL (module missing).
- [x] **Step 3:** Implement `rowsToMenu` and `MENU_KEY`.
- [x] **Step 4:** green — 17 passed (2 files).
- [x] **Step 5: Headless check:** none (pure module; used from Task 6).
- [x] **Step 6: Commit** — `feat(kiosk): build the menu from database rows`

### Task 3: Outbox contract

**Files:**
- Create: `src/outbox.ts`, `src/outbox.test.ts`

**Interfaces:**
- Consumes: `CartLine`, `cartTotal`, `productById` (live menu, size `id` from Task 2), `SEED`, `setMenu`. From the migrations: `place_order(p_id uuid, p_lines jsonb, p_name text, p_here boolean, p_comment text, p_expected_total int) returns jsonb`, `p_lines = [{product_id text, size_id bigint, modifier_ids text[], qty int}]`; order of checks: role (`42501 'forbidden'`) → an existing `p_id` returns `{status:'ok', id, number, total, biz_day}` even while paused or rate limited → `{status:'paused'}` → `{status:'rate_limited'}` (`max_orders_per_min` = 6) → shape (`22023 'invalid_input: …'`) → `{status:'unavailable', product_ids, modifier_ids}` → `{status:'price_changed', total, lines:[{index, unit_price}]}` → insert → `ok`. `log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void` (kiosk only; kind in `'send_failed', 'offline_screen', 'price_changed', 'unavailable'`; detail ≤ 2000 bytes; else `22023`). postgrest-js 2.120 reports a failed or aborted fetch as `{ data: null, error: { code: '', message: 'TypeError: …' }, status: 0 }`.
- Produces (no Supabase import):
```ts
export const OUTBOX_KEY = 'ak.outbox.v1'
export const OUTBOX_MAX = 200   // shortcut: days offline evict the oldest jobs; raise if the pilot ever gets near it
export const REQUEST_MS = 10_000   // one Supabase call, auth step included (sync.ts and the session gate)
export type PlaceArgs = { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number }[]
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number }
export type EventArgs = { p_kind: 'send_failed' | 'price_changed' | 'unavailable'; p_order: string | null; p_detail: Record<string, unknown> }
export type Job = { id: string; fn: 'place_order'; args: PlaceArgs; repriced?: true }
                | { id: string; fn: 'log_kiosk_event'; args: EventArgs }
export type Answer = 'no_session' | 'timeout' | { data: unknown; error: { code?: string; message: string } | null }
export type Settled = { keep: Job | null; log: EventArgs | null; stop: boolean }
export function uuid(): string            // v4 from crypto.getRandomValues: randomUUID needs https
export function rpcArgs(o: { id: string; lines: CartLine[]; name: string; here: boolean; note: string }): PlaceArgs
export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'>
export function parseOutbox(json: string | null): Job[]             // never throws
export function pushJob(list: Job[], job: Job, max?: number): Job[] // keeps the newest `max`
export function settle(job: Job, a: Answer): Settled
```
  `rpcArgs`: name/note trimmed, empty → `null`; `size_id` from the live menu, throws when a size has no `id`; `p_expected_total = cartTotal(lines)`. `parseOutbox`: not an array → `[]`; keeps only jobs the server can answer with something `settle` moves past (a call PostgREST cannot match, `PGRST202`, or a non-uuid, `22P02`, would be kept and stop every flush, blocking all later orders): `id` a uuid (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`) and `args` an object holding exactly its function's keys; `place_order` also needs `args.p_id === id` and an array `p_lines`; `log_kiosk_event` also needs `p_kind` one of the three kinds, `p_order` `null` or a uuid, `p_detail` an object. `settle` switches on `(data as { status?: unknown })?.status` and reads only the fields its branch uses (`total`; `product_ids`, `modifier_ids`) — `keep` is the job to leave at its place (`null` = remove it), `log` an event to append, `stop` ends this flush:

| job / answer | keep | log | stop |
|---|---|---|---|
| any job: `'no_session'`, `'timeout'` | same job | — | yes |
| place: error `22023` | null | `send_failed` `{ reason: '<code> <message>' }` | no |
| place: any other error, or a `status` it does not know | same job | — | yes |
| place: `ok` | null | — | no |
| place: `rate_limited` | same job | — | yes |
| place: `paused` | null | `send_failed` `{ reason: 'paused' }` | no |
| place: `unavailable` | null | `unavailable` `{ product_ids, modifier_ids }` | no |
| place: `price_changed`, not `repriced` | `{ ...job, repriced: true, args: { ...args, p_expected_total: total } }` | `price_changed` `{ was, now }` | no |
| place: `price_changed`, `repriced` | null | `price_changed` `{ was, now, dropped: true }` | no |
| event: no error, or error `22023` | null | — | no |
| event: any other error | same job | — | yes |

  Every `log` has `p_order` = the place job's `p_id`. A kept-unchanged job always stops, so a flush cannot loop.

- [x] **Step 1: Failing tests** (`afterEach(() => setMenu(SEED))`; `ARGS` = `rpcArgs` of one latte line on a menu clone whose sizes have ids `1000 + index`; `A = '00000000-0000-4000-8000-00000000000a'`; `job = { id: A, fn: 'place_order', args: { ...ARGS, p_id: A, p_expected_total: 2230 } }`; every expected `p_order` below is `A`):
  - `makes v4 uuids` — matches `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`, two calls differ.
  - `builds place_order arguments` — latte 450 + `['s-caramel', 'm-oat']` × 2, name `' Анна '`, note `''`, here false → `{ p_id: 'X', p_lines: [{ product_id: 'latte', size_id: 1001, modifier_ids: ['s-caramel', 'm-oat'], qty: 2 }], p_name: 'Анна', p_here: false, p_comment: null, p_expected_total: 4460 }`; with `SEED` it throws.
  - `within gives up on a call that hangs` — fake timers: `within(3000, new Promise(() => {}))` after `vi.advanceTimersByTime(3000)` resolves `'timeout'`; `within(3000, Promise.resolve(1))` resolves `1`.
  - `reads only well-formed jobs` — `null`, `''`, `'{'`, `'{}'` → `[]`; with `ev = { id: uuid(), fn: 'log_kiosk_event', args: { p_kind: 'unavailable', p_order: A, p_detail: {} } }`: `[job, { id: 1, fn: 'place_order', args: {} }, { id: 'x', fn: 'drop_table', args: {} }, null, { id: 'y', fn: 'log_kiosk_event' }, { id: 'x', fn: 'place_order', args: {} }, { ...job, id: uuid() }, { id: uuid(), fn: 'log_kiosk_event', args: {} }, ev]` → `[job, ev]`.
  - `keeps the newest 200 jobs` — 201 pushes → length 200, first is the 2nd pushed.
  - `a recorded order leaves the outbox` — `ok` → `{ keep: null, log: null, stop: false }`.
  - `keeps the order on network, session, timeout, rate-limit, auth and unknown answers` — `'no_session'`, `'timeout'`, `{ code: '', message: 'TypeError: Failed to fetch' }`, `{ code: '42501', message: 'permission denied for function place_order' }`, `{ code: 'PGRST301', message: 'JWT expired' }`, `{ status: 'rate_limited' }`, `{ status: 'weird' }`, `null` → each `{ keep: job (toBe), log: null, stop: true }`.
  - `resends once with the server total` — `{ status: 'price_changed', total: 2300, lines: [{ index: 0, unit_price: 2300 }] }` → keep `repriced` with `p_expected_total: 2300`, log `{ p_kind: 'price_changed', p_order: 'A', p_detail: { was: 2230, now: 2300 } }`, `stop: false`; that kept job + `price_changed` 2400 → `keep: null`, log `{ was: 2300, now: 2400, dropped: true }`.
  - `drops sold-out, paused and invalid orders and logs why` — `unavailable` `['latte']`/`['m-oat']` → log `unavailable` with both lists; `paused` → `send_failed` `{ reason: 'paused' }`; error `{ code: '22023', message: 'invalid_input: name' }` → `send_failed` `{ reason: '22023 invalid_input: name' }`; all `keep: null, stop: false`.
  - `event jobs leave on success or bad input, stay otherwise` — `{ data: null, error: null }` and a `22023` → `keep: null`, no log; `'no_session'` and a fetch error → keep, `stop: true`.
- [x] **Step 2:** `npm test` — FAIL (module missing).
- [x] **Step 3:** Implement `src/outbox.ts`.
- [x] **Step 4:** green — 27 passed (3 files).
- [x] **Step 5: Headless check:** none (pure module).
- [x] **Step 6: Commit** — `feat(kiosk): outbox contract for recording accepted orders`

### Task 4: Stop expiring orders (migration); db:check catches a stop-list leftover

**Files:**
- Create: `supabase/migrations/<ts>_unschedule_expiry.sql` (via the CLI)
- Modify: `scripts/db-check.ts` (`check('menu is seeded')` only)

**Interfaces:**
- Consumes: from `20261201123724_ops.sql`: `create function public.expire_unpaid() returns int`, scheduled by `select cron.schedule('expire-unpaid', '* * * * *', $$select public.expire_unpaid()$$);`. The existing `orderCheck('expiry')` calls `expire_unpaid` directly through the service role and must keep passing (the function stays). db-check `check('menu is seeded')` (reads as `kiosk`: products, categories, modifiers, latte sizes and groups, the `extra` group).
- Produces: the job `expire-unpaid` no longer exists; every function and table stays. `menu is seeded` also fails when any product or modifier is unavailable. No new check: db:check stays at 33. (No check for the cron job itself: it would wait up to a minute for pg_cron on every run and guards nothing the showcase shows — the report counts every status. The proof is the applied migration.)

- [x] **Step 1:** `scripts/db-check.ts`, `check('menu is seeded')`: products select `'id, ticket_name, available'`, modifiers `'id, available'`; add `expectEq(products.data?.filter((p) => !p.available).map((p) => p.id), [], 'stop-listed products')` and the same for modifiers (`'stop-listed modifiers'`), with the comment: a check that stop-lists a drink and dies before switching it back must not reach the pilot.
- [ ] **Step 2:** `npm run sb -- migration new unschedule_expiry` → `Created new migration at supabase/migrations/<ts>_unschedule_expiry.sql`. Its whole body, with a one-line why-comment above (the showcase records orders already paid in Quick Resto): `select cron.unschedule(jobid) from cron.job where jobname = 'expire-unpaid';` (a no-op on a re-run). `npm run sb -- db push` (answer Y) → `Applying migration <ts>_unschedule_expiry.sql...`, `Finished supabase db push.`
- [ ] **Step 3:** `npm run sb -- migration list` — the new migration is in both Local and Remote; `npm run db:check` — 33 PASS (incl. `menu is seeded`, `expiry`), exit 0; `npx tsc -b`, `npm test` (27), `npx vite build` green.
- [x] **Step 4: Headless check:** none (database only).
- [ ] **Step 5: Commit** — `feat(db): stop expiring unpaid orders; db:check fails on a stop-list leftover`

### Task 5: Staff login, session gate, error boundary; drop the barista screen and the demo (audit 9)

**Files:**
- Create: `src/Login.tsx`, `src/ErrorBoundary.tsx`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/data.ts`, `src/index.css`, `.vercelignore` (add `.gstack/`: the browse daemon's logs and token files must never reach a CLI deploy)
- Delete: `src/Bar.tsx`

**Interfaces:**
- Consumes: `supabase` (`src/lib/supabase.ts`), `MENU_KEY` (Task 2), `within`, `REQUEST_MS` (Task 3), `Mark` (`Drink.tsx`). Users from the backend plan: role in `app_metadata.role` (`kiosk`, `barista`, `admin`); `testkiosk` has role `kiosk`.
- Produces: `export function useSession(): Session | null | 'offline' | undefined` and default `Login` (`Login.tsx`). `useSession`: `undefined` while loading; `within(REQUEST_MS, supabase.auth.getSession())` → `'timeout'` is `'offline'` (it only happens when a stored session needs a refresh: auth-js retries that for ~30 s and its fetch has no time limit, so the gate would stay blank), `'offline'` too when its `error` passes `isAuthRetryableFetchError` (exported by supabase-js: an expired stored session that could not refresh without network), else `data.session`; `onAuthStateChange`: `SIGNED_OUT` → `null`; `SIGNED_IN` / `TOKEN_REFRESHED` / `USER_UPDATED` → the session; `INITIAL_SESSION` ignored. `Login` (Russian): email + password, «Войти» → `signInWithPassword` → `location.hash = { kiosk: '#/', admin: '#/admin' }[role] ?? '#/login'`; failure → «Не получилось войти» + message; `'offline'` → «Нет связи с сервером»; signed in → «Вы вошли как {email} ({role})», «Открыть» (kiosk/admin only), «Выйти» → `supabase.auth.signOut({ scope: 'local' })` (the default `'global'` would also sign the tablet out at its next refresh); hints «На iPad входите из той иконки «Домой», с которой будет работать киоск: у неё своё хранилище.» and «На планшете-витрине входите только под аккаунтом киоска.» `App.tsx` routes: `#/login` → `Login`; `undefined` → blank `bg-bg`; `#/admin` → role `admin` ? the current `Admin` : `Login`; anything else (incl. old `#/bar`, `#/demo`) → `'offline'` or role `kiosk` ? `Kiosk` (one branch, so the kiosk keeps its state through `TOKEN_REFRESHED`) : `NotConnected` (`Mark`, the three `notConnected` lines kk/ru/en, small link «Вход для персонала» → `#/login`). `ErrorBoundary` (class): on error renders `Mark` + the three `crash` lines, removes `MENU_KEY` in `try/catch` (its only storage call: never `ak.outbox.v1`), then every 5 s `fetch(location.pathname, { cache: 'no-store' }).then((r) => r.ok && location.reload()).catch(() => {})` — it reloads only once the page is reachable, because with no service worker a reload offline lands on Safari's offline page, which nobody can leave under Guided Access. `main.tsx`: `<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>`.

- [x] **Step 1:** Implement; add `.gstack/` to `.vercelignore`; delete `Bar.tsx`, the `Demo` component, `DEVICES` and their routes; delete CSS only `Bar` used: `.ticket`, `.ticket-new`, `.timer` (+ `.warn`/`.late`), keyframes `ticket-in`, `ticket-new` (keep `.pill`, `.pill-togo`, `.note` — Task 9 reuses them). Add `crash`, `notConnected`.
- [x] **Step 2:** green — 27 passed.
- [ ] **Step 3: Headless check** (390×844 and 820×1180):
  1. Fresh `http://localhost:4173/` → «Киоск не подключён…» in three languages + «Вход для персонала».
  2. `#/login` → handoff sign-in as testkiosk (Global Constraints) → lands on `#/`, splash with languages (prototype kiosk).
  3. `#/bar`, `#/demo` → the kiosk, not a barista screen.
  4. `#/login` → «Вы вошли как testkiosk@… (kiosk)»; `#/admin` → the login screen, not the admin.
  5. `http://127.0.0.1:4173/#/login` → handoff sign-in as admin → `#/admin` → the (still prototype) admin.
  6. Temporarily `throw` inside `Splash`; `$B js "localStorage.setItem('ak.menu.v1','x'); 'set'"`, reload → crash screen in three languages, reloads after ~5 s (and crashes again: the throw is still there). That only `ak.menu.v1` is cleared is judged from the code (`removeItem(MENU_KEY)` is the boundary's only storage call), since rule 4 forbids reading localStorage. Remove the throw (not committed).
  Needs a real iPad: sign-in from the Home Screen icon survives closing and reopening the app.
  Run without sign-in: 1, 3 without a session (not-connected screen), 6 on the dev server at `#/dev-kiosk`; roles → routes checked by a node sign-in. Left for a session with the user: 2, 3 signed in, 4, 5.
- [x] **Step 4: Commit** — `feat: staff login, session gate and error boundary; drop barista screen and demo`

### Task 6: Supabase sync — cached menu and background outbox

**Files:**
- Create: `src/sync.ts`

**Interfaces:**
- Consumes: `supabase`; `rowsToMenu`, `MenuRows`, `MENU_KEY` (Task 2); `setMenu`, `CartLine` (`data.ts`); `Job`, `Answer`, `settle`, `parseOutbox`, `pushJob`, `rpcArgs`, `uuid`, `within`, `REQUEST_MS`, `OUTBOX_KEY` (Task 3). RPCs and tables as quoted in Tasks 2–3.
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
  - Guard for every kiosk request: `within(REQUEST_MS, (async () => (await supabase.auth.getSession()).data.session ? run() : 'no_session')())`; a throw counts as `'timeout'`.
  - Refresh and flush are each single-flight: one run in flight, a call during it schedules exactly one more.
  - Refresh: guarded `fetchMenuRows()` → `rowsToMenu` → `setMenu`, cache the rows (`try/catch`), new status object `{ ready: true, paused, pending }`. `'no_session'`, `'timeout'`, a select error or a `rowsToMenu` throw change nothing.
  - Flush: loop on the head job of a fresh `parseOutbox(localStorage)`: guarded `supabase.rpc(job.fn, job.args)` → `{ data, error }` → `settle`; from a fresh read, replace the job by `id` with `keep` or remove it, append `{ id: uuid(), fn: 'log_kiosk_event', args: log }` through `pushJob` when `log`, write, update `pending`; `stop` ends the loop. (A `keep` that changed is the head again: the resend goes at once.)
  - `accept`: `args = rpcArgs({ id: uuid(), ...o })`, push `{ id: args.p_id, fn: 'place_order', args }`, update `pending`, flush. Returns at once.
  - `start()`: `sync()`; `setInterval(sync, SYNC_MS)`; `online` → `sync`. Cleanup removes both (StrictMode mounts twice in dev). No auth or visibility listeners: a sign-in mounts the kiosk (→ `start()`), a token refreshed after an outage comes with `online` or the next tick, and a woken tablet runs the overdue tick.

- [x] **Step 1:** Implement. Glue only: its decisions are the tested functions of Tasks 2–3.
- [x] **Step 2:** green — 27 passed.
- [x] **Step 3: Headless check:** none here; `fetchMenuRows` is exercised in Task 7, the rest in Task 9.
- [x] **Step 4: Commit** — `feat(kiosk): Supabase sync — cached menu and background outbox`

### Task 7: Admin — stop-list, prices, pause (admin audit 15, 16)

**Files:**
- Create: `src/adminMath.ts`, `src/adminMath.test.ts`
- Modify: `src/Admin.tsx` (rewritten on the server; keeps the `Switch` and `PriceInput` look)

**Interfaces:**
- Consumes: `supabase`; `fetchMenuRows` (Task 6); `rowsToMenu`, `Menu` (Task 2); `tenge`. From `20261201123724_ops.sql`: `set_available(p_kind text, p_id text, p_available boolean) returns void` (barista, admin; `p_kind` `'product' | 'modifier'`), `set_price(p_kind text, p_id text, p_price int) returns void` (admin only; `p_kind` `'size'` with `p_id` = `product_sizes.id` as text, or `'modifier'`; `p_price` 0–100000 else `22023 'invalid_input: price'`), `set_paused(p_paused boolean) returns void` (barista, admin). Each writes `admin_events`.
- Produces: `parsePrice(s: string): number | null` — after removing spaces, no-break spaces and `₸`, must be 1–6 digits and ≤ 100000, else `null`; `bigChange(before: number, after: number): boolean` — `after > before * 1.5 || after < before * 0.5` (so any change from 0 is big).

- [x] **Step 1: Failing tests:** `parsePrice accepts whole tenge 0–100000` — `'1390'` → 1390, `'1 390 ₸'` → 1390, `'0'` → 0, `'100000'` → 100000; `''`, `'12a'`, `'-5'`, `'13.5'`, `'100001'` → `null`. `bigChange flags more than 50%` — `(1000, 1500)` false, `(1000, 1501)` true, `(1000, 500)` false, `(1000, 499)` true, `(1390, 13900)` true, `(0, 0)` false, `(0, 150)` true.
- [x] **Step 2:** `npm test` — FAIL (module missing).
- [x] **Step 3:** `adminMath.ts`; `Admin.tsx` (Russian): its own menu state from `rowsToMenu(await fetchMenuRows())` (never `setMenu`); header: «Админка», switch «Планшет принимает заказы» (= `!paused` → `set_paused`), tabs «Напитки» / «Добавки», link «Аккаунт» → `#/login`; «Напитки»: per category, each product with a price input per size (`set_price('size', String(size.id), n)`) and an availability switch (`set_available('product', …)`); «Добавки»: per group, price input (`'modifier'`) and switch. A price input commits on blur/Enter: `parsePrice` null → revert + «Цена — целое число от 0 до 100 000 ₸»; unchanged → nothing; `bigChange` → `confirm(\`Цена меняется больше чем на 50%: было ${tenge(before)}, станет ${tenge(after)}. Сохранить?\`)`, no → revert. After every RPC: an error shows «Не сохранилось: {message}», and the menu is re-read either way. A load error shows «Не удалось загрузить меню: {message}» + «Повторить». Note under the header: «Планшет увидит изменения при возврате на заставку или в течение 5 минут.» No «Сбросить демо»; `Admin.tsx` no longer imports `store.ts`.
- [x] **Step 4:** green — 29 passed (4 files).
- [ ] **Step 5: Headless check** (admin at `http://127.0.0.1:4173/#/admin`, 390×844 and 820×1180):
  1. Drinks by category with DB prices (Латте 350 мл 1 290 ₸, 450 мл 1 390 ₸); «Добавки» shows Молоко / Сироп / Дополнительно with prices (Овсяное 690 ₸).
  2. Латте off → reload → still off → on.
  3. Латте 350 → `1300` → reload shows 1 300 ₸ → back to `1290`. `$B dialog-dismiss`, then `13900` → `$B dialog` shows «Цена меняется больше чем на 50%…», the field returns to 1 290 ₸. `abc` → the error line, field reverts. Овсяное `700` → `690`.
  4. Pause on → reload shows it on → off.
  5. `npm run db:check` — 33 PASS (prices, stop-list and settings back at launch values).
  Needs a real device: the owner's phone in portrait, switches and inputs reachable with a thumb.
  Run without sign-in: 1–4 by a node sign-in as admin making the same selects (`fetchMenuRows`) and RPC calls as `Admin.tsx` (+ `100001` → «Не сохранилось: invalid_input: price», Овсяное off → on), every value put back; 5 (33 PASS). Left for a session with the user: the page itself at both widths, the confirm dialog, the field reverting, the error line.
- [x] **Step 6: Commit** — `feat(admin): stop-list, prices and pause on the server`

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

- [x] **Step 1: Failing tests:** `bizDay switches at 05:00 Almaty` — `2026-12-01T04:59:00+05:00` → `'2026-11-30'`, `2026-12-01T05:00:00+05:00` → `'2026-12-01'`, `2026-12-01T23:30:00+05:00` → `'2026-12-01'`. `report counts, sums, averages and ranks the top five` — with `o(total, ...[product_id, title, qty])`: `o(2230, ['latte','Латте',1])`, `o(5450, ['latte','Латте',2], ['tea-kazakh','Чай Казахский',1])`, `o(7000, ['raf','Раф',1], ['mocha','Мокко',1], ['cocoa','Какао',1], ['bumble','Бамбл кофе',1], ['espresso','Эспрессо',3])` → `{ count: 3, sum: 14680, avg: 4893, top: [Латте 3, Эспрессо 3, Бамбл кофе 1, Какао 1, Мокко 1] }`. `an empty day reports zeros` — `report([])` → `{ count: 0, sum: 0, avg: null, top: [] }`.
- [x] **Step 2:** `npm test` — FAIL.
- [x] **Step 3:** Implement; `Admin.tsx` gets a first, default tab «Отчёт»: `<input type="date">` (default `bizDay(new Date())`), tiles «Принято заказов», «Сумма», «Средний чек» (`—` when `null`), list «Топ-5 напитков» («Латте — 3»), and the note «Это заказы, собранные на планшете. Точные продажи — в Quick Resto». Error → «Не удалось загрузить отчёт: {message}».
- [x] **Step 4:** green — 32 passed (4 files).
- [ ] **Step 5: Headless check** (admin, 390×844 and 820×1180): today → the db-check orders of Task 4/7 (count > 0, «Латте» first in the top-5); `2026-01-01` → 0, 0 ₸, «—», empty list; the Quick Resto note is visible at both widths.
  Run without sign-in: a node sign-in as admin making the same select as `Admin.tsx` through `report()` → today (`bizDay(new Date())` = the server's `biz_day(now(), 5)`) count > 0, «Латте» first; `2026-01-01` → `{ count: 0, sum: 0, avg: null, top: [] }`. Left for a session with the user: the page itself at both widths (tiles, «—», the empty list, the Quick Resto note, the date picker).
- [x] **Step 6: Commit** — `feat(admin): accepted-orders report for a business day`

### Task 9: Kiosk on the server — barista order screen with «Принято»

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/data.test.ts`, `src/index.css`, `src/Drink.tsx`, `scripts/gen-menu-seed.ts`
- Delete: `src/store.ts`

**Interfaces:**
- Consumes: `start`, `sync`, `accept`, `subscribe`, `getStatus`, `KioskStatus` (Task 6); `pruneCart`, `lineOff` (existing); `here: boolean | null` (Task 1).
- Produces: in `data.ts`, moved from `gen-menu-seed.ts`: `TICKET_PREFIX` and `export const ticketName = (p: Product) => (TICKET_PREFIX[p.cat] ?? '') + p.name.ru`; new `export const ticketMod = (m: Mod) => m.name.ru + (m.group === 'milk' ? ' молоко' : '')`. Kiosk screens `'splash' | 'menu' | 'cart' | 'details' | 'show'`; `SHOW_MS = 120_000`.

- [x] **Step 1: Failing test** `barista sees the drink type and the milk`: `ticketName(productById['tea-kazakh'])` → `'Чай Казахский'`, `latte` → `'Латте'`, `shake-choc` → `'Милкшейк Шоколадный'`; `ticketMod(modById['m-oat'])` → `'Овсяное молоко'`, `s-caramel` → `'Карамель'`. Delete the `orderNo` test.
- [x] **Step 2:** `npm test` — FAIL (`ticketName` not exported).
- [x] **Step 3:** Move `ticketName`; `gen-menu-seed.ts` imports it. `npm run db:seed && git diff --exit-code supabase/migrations/20261201120338_menu_seed.sql` → `wrote …`, exit 0 (the seed is unchanged).
- [x] **Step 4:** `Kiosk.tsx`:
  - drop `menu.use()` and the `store` import; `const status = useSyncExternalStore(subscribe, getStatus)`; `useEffect(() => start(), [])`; `reset()` also calls `sync()` (re-read on every return to the splash);
  - render-time prune: `const lines = pruneCart(cart)` feeds count, total, `inCart`, `decLast`, the cart list, details and the barista screen; `useEffect(() => { if (lines !== cart) setCart(lines) })`; on `details` or `show`, a line with `lineOff` sends the guest back to the cart;
  - `Splash` gets `closed = !status.ready || status.paused` → the three `atCounter` lines (kk, ru, en) instead of the language buttons; the block has `onClick={sync}` (a closed splash starts no order, so no `reset()` re-reads it: the barista taps it after unpausing instead of waiting up to 5 minutes);
  - «Подтвердить заказ» → `show`. The idle «Вы ещё здесь?» does not run on `show`; `setTimeout(reset, SHOW_MS)` does (nothing recorded); the same effect sets `armed` `false` and `setTimeout(() => setArmed(true), 1500)` (both cleared in its cleanup);
  - `show` screen, top (guest's language): «‹ {back}» → cart, large `showBarista`, `payAtBar`; then a `.receipt` card for the barista (Russian, left-aligned, ≥ 24 px lines at 820): the name if any (large display font), `.pill` «Здесь» or `.pill .pill-togo` «С собой» at ≥ 24 px (`.receipt .pill { font-size: 1.6rem; padding: .3rem 1rem }`: the barista picks the cup by it), each line `{qty}× {ticketName(p)}` + `{ml} мл` when there is a volume, one `+ {ticketMod(m)}` row per modifier, the note in `.note`, «Итого {tenge(total)}», and as the card's last row a large «Принято» button, `disabled={!armed}` → `accept({ lines, name, here, note })` (`here` is never `null` on `show`: «Подтвердить» needs it), then `reset()`. «Принято» sits inside the card, never in the bottom strip where «Подтвердить заказ» was, and arms after 1.5 s: the second tap of an impatient double tap must not record the order and send the tablet to the splash before the barista sees it. Below the card a `.countdown` of `SHOW_MS`; when `status.pending > 0`, a small «Не отправлено в отчёт: {pending}».
  - delete the receipt and `placed`, `DONE_MS`, `orderNo`, the texts `accepted`, `yourNumber`, `toPay`, `doneText`, `newOrder`, `close`; `Target` in `Drink.tsx`; CSS `.order-no`, `.divider-label`, `.num-in`, `.hit-fly`, `.target-hit` and their keyframes; `src/store.ts`. Add `atCounter`, `showBarista`. `grep -rn "from './store'\|orderNo\|Target" src` → nothing.
- [x] **Step 5:** green — 32 passed (4 files).
- [ ] **Step 6: Headless check** (kiosk signed in as testkiosk at `localhost`, admin at `127.0.0.1`; 390×844 and 820×1180):
  1. Splash with languages. Латте 450 + Овсяное + Карамель, «Здесь», name «Анна» → double tap «Подтвердить заказ»: `$B js "(async () => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.includes('Подтвердить')); const r = b.getBoundingClientRect(); b.click(); await new Promise((f) => setTimeout(f, 80)); document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.click(); return 'double' })()"` → still on «Покажите заказ бариста» («Принято» always resets, so the order was not recorded), «Принято» enabled after ~1.5 s; card: «Анна», «Здесь», «1× Латте 450 мл», «+ Овсяное молоко», «+ Карамель», «Итого 2 230 ₸»; no number anywhere; at 820×1180 card and «Принято» fit without scrolling, and «Здесь» is ≥ 24 px (`$B js "getComputedStyle(document.querySelector('.receipt .pill')).fontSize"`).
  2. «Назад» → the cart with the same line; again to the barista screen → «Принято» → splash at once; admin report (today): +1 order, +2 230 ₸; the next barista screen shows no «Не отправлено в отчёт» («Назад» out of it).
  3. Barista screen left alone → splash after 2 min (poll `$B text`, ≤ 130 s); report unchanged.
  4. Wi-Fi loss: cut the network (Global Constraints); accept a Раф → splash at once; the next barista screen shows «Не отправлено в отчёт: 1» («Назад» out of it). Restore with the `online` event → within seconds the next barista screen shows no counter; report +1 (not +2).
  5. Price changed after the last re-read: Латте 450 in the cart; cut the network in the kiosk tab, so no re-read (tick, splash) picks up the new price; admin sets Латте 450 to 1 450; back in the kiosk tab finish without passing the splash; restore without the `online` event → «Принято» → report sum +1 450; DB peek shows `price_changed` `{ was: 1390, now: 1450 }` for that order. Admin back to 1 390.
  6. Stop-list after the last re-read: Капучино in the cart; cut the network in the kiosk tab; admin switches Капучино off; back in the kiosk tab, restore without the `online` event → «Принято» → report unchanged; DB peek shows `unavailable` `{ product_ids: ['cappuccino'] }`; back on the splash the card reads «Сегодня нет». Switch it on.
  7. Pause: admin pause on → any return to the splash → «Сейчас заказ только на кассе» ×3, no languages; off → tap the splash → languages within a few seconds.
  8. `$B js "localStorage.setItem('ak.menu.v1', '{\"categories\":\"x\"}'); 'set'"`, reload → kiosk works (cache ignored, menu from the server).
  9. `npm run db:check` — 33 PASS.
  Needs a real iPad: Wi-Fi off with the kiosk open for more than an hour (the access token expires), accept two orders → «Не отправлено в отчёт: 2» on the next barista screen; Wi-Fi on → both in the report once (the `online` event, a splash return or ≤ 5 min); the card readable at arm's length after turning the tablet.
  Run without sign-in: on the dev server at `#/dev-kiosk` with the menu rows (service-role dump, `MenuRows` shape) written to `ak.menu.v1`: 1 at both widths, 2 up to «Принято» → splash (the order queues: «Не отправлено в отчёт: 1» on the next screen), 3 (splash after ~121 s, the counter still 1), 8 (no crash; without a session the splash stays «Сейчас заказ только на кассе»), no menu read yet → the closed splash, a line stop-listed while on the barista screen → back to the cart marked «Сегодня нет». 2 (report +1 / +2 230 ₸), 4–7 by the real `src/sync.ts` in node signed in as testkiosk, the admin RPCs and `report()`, every value put back; 9 (33 PASS). Left for a session with the user: 2 and 4–7 in the browser signed in (report page, «Сегодня нет» after the splash re-read, pause/unpause on the splash).
- [x] **Step 7: Commit** — `feat(kiosk): barista order screen with «Принято»; menu from the server`

### Task 10: Start over, quick-add undo, syrup hint, gestures and safe area (audit 5, 20, 21, 24)

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/index.css`

**Interfaces:**
- Consumes: `lineKey`, `isQuick`, `GROUPS[g].max`; texts `restart`, `clearAsk`, `yesClear`, `no`, `upToTwo`.

- [x] **Step 1:** Menu header: while the cart has drinks, a `restart` button → `clearAsk` dialog → `yesClear` → `reset()` (splash), `no` closes. Quick add (`isQuick`) shows a toast for 4 s above the cart bar: `` `+ ${p.name[lang]}${ml ? ` ${ml} ${UI.ml[lang]}` : ''} · ${UI.undo[lang]}` ``; tapping it removes the cup just added (`inc(lineKey(p.id, size, []), -1)`). The options panel shows the group name and, when `GROUPS[g].max === 2`, `· {upToTwo}`. A kiosk effect cancels `gesturestart` (pinch) and `contextmenu` (long press); `.kiosk` gets `-webkit-touch-callout: none` and `overscroll-behavior: none`, its images `-webkit-user-drag: none`; the kiosk root and every fixed layer (cart bar, drink screen, dialogs, toast) keep content inside `env(safe-area-inset-*)` (`viewport-fit=cover` is already on). Add `undo`.
- [x] **Step 2:** green — 32 passed.
- [x] **Step 3: Headless check** (kiosk, 390×844 and 820×1180): one tap on «Казахский» → «+ Казахский 350 мл · Отменить» → tap → count back to 0; in English «Bumble coffee» → «+ Bumble coffee · Undo»; Латте → «Сироп» panel says «можно два»; «Начать заново» asks, «Нет» keeps the cart, «Да, очистить» → splash; the header stays on one line at 390; `$B js "document.querySelector('img').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))"` → `false`. Needs a real iPad: pinch does not zoom, long press on a photo shows no callout, nothing under the camera or the home indicator in portrait.
  Run without sign-in: on the dev server at `#/dev-kiosk` with the menu rows written to `ak.menu.v1`, everything above at both widths, plus the cart's «Очистить» still landing in the menu; nothing recorded. Left for the iPad: the three hardware lines.
- [x] **Step 4: Commit** — `feat(kiosk): start over, quick-add undo, syrup hint, gestures and safe area`

---

## Execution order

Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10. Tasks 1–4 do not depend on each other (any order). Task 5 needs 2 (`MENU_KEY`) and 3 (`within`, `REQUEST_MS`); 6 needs 2 and 3; 7 needs 5 and 6; 8 needs 7; 9 needs 1, 5, 6 and uses 7–8 for its checks; 10 follows 9 (same file). Each task ends green and committed; nothing is pushed.

## Known limits (accepted)

- An order sent after an outage gets the business day of its arrival, not of «Принято» (`place_order` stamps `biz_day` at insert).
- Anyone at the tablet can tap «Принято»; the report counts accepted orders, not payments — Quick Resto has the real sales.
- `paused` drops any order accepted while the server is paused — before the tablet re-read the pause or after it, since the barista card does not check `status.paused` (spec); the event is in `kiosk_events`.
- A cold start or reload without network shows Safari's offline page (no service worker, `index.html` is served `max-age=0, must-revalidate`); an open kiosk keeps working on its menu and outbox.
- The outbox keeps the newest 200 jobs; the report reads up to 1000 orders a day; the cart does not survive a reload; all fonts are self-hosted (`public/fonts/`), so an open kiosk never needs Google Fonts.

## Ready to deploy (for the lead; not a task)

- [ ] `npx tsc -b`, `npm test` (32), `npx vite build`, `npm run db:check` (33 PASS) green on `app`; `npm run sb -- migration list` shows `<ts>_unschedule_expiry` in Local and Remote.
- [ ] New Vercel project `archers-app` (never the prototype `archers-kiosk`), env vars for Production and Preview: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — both public by design (RLS protects the data). Nothing else: no `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` or passwords.
- [ ] `.vercelignore` excludes `.env*`, `supabase/.temp` and `.gstack/`; `node -e "process.loadEnvFile('.env.local'); const fs = require('fs'); const k = process.env.SUPABASE_SERVICE_ROLE_KEY; console.log(fs.readdirSync('dist/assets').some((f) => fs.readFileSync('dist/assets/' + f, 'utf8').includes(k)) ? 'LEAK' : 'clean')"` → `clean`.
- [ ] Live URL: `/` shows «Киоск не подключён…», `#/login` works, `#/admin` asks for sign-in.
- [ ] Before the pilot: clear the test orders and `kiosk_events` left by db:check and these checks (the «чистый старт» script is not written — the lead decides how); db:check is never run against the database during the pilot. First check that the tablet's `#/login` shows no «Не отправлено в отчёт»: queued test orders would otherwise be recorded on the pilot's first day.
- [ ] iPad: sign in at `#/login` as `kiosk` from the Home Screen icon; Guided Access; auto-lock «никогда». Kazakh texts proofread.
- [ ] Decide who changes the stop-list and pause during a shift (oat milk runs out at 10:00). `#/admin` takes only role `admin`, so today it is the owner with the admin login, e.g. from a phone. If it should be the barista: a small follow-up lets role `barista` into `#/admin` with only the stop-list and pause (the server already allows `set_available` / `set_paused` for barista; prices and the report hidden) and maps `barista: '#/admin'` in `Login`.

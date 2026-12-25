# Archer's Kiosk — Kiosk on the Server Implementation Plan

> **SUPERSEDED 2026-12-02** by the showcase decision (spec section «Изменение 2026-12-02: планшет-витрина») and `docs/superpowers/plans/2026-12-02-archers-kiosk-showcase.md`. Only Task 1 was done (commit f97c1b4). Reuse its pieces from there, not this plan.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The guest kiosk takes its menu, stop-list, prices and pause from Supabase (cached, live through Realtime), sends orders through `place_order` with retries under one idempotent id, handles `price_changed` / `unavailable` / `paused` / `rate_limited`, reports its health (heartbeat, `kiosk_events`), signs in on `#/login`, and closes kiosk audit items 1, 4, 5, 9, 11, 13, 20, 21, 23–25 — while the localStorage prototype stays deployable as a demo.

**Architecture:** The `Kiosk` component stays one shared UI and talks to a small `KioskApi` (`src/api.ts`): `demoApi` (in `src/store.ts`, localStorage) or `serverApi` (`src/serverApi.ts`, Supabase). The menu stays the module-level data of `src/data.ts`, but becomes swappable: `setMenu()` replaces the exported bindings, so every existing price function keeps working on whichever menu is live. A build flag picks the router: `VITE_DEMO=1` loads `DemoApp` (today's prototype), anything else loads `App` (server kiosk + `#/login`). All decisions (row conversion, answer parsing, retries, order ids, cart parsing) live in pure, unit-tested functions; the Supabase module is glue.

**Tech Stack:** Vite 8 + React 19 + TS 7 + Tailwind v4, `@supabase/supabase-js` 2.120 (PostgREST, Auth, Realtime), Vitest 5 (node environment, pure tests only).

**Spec:** `docs/superpowers/specs/2026-11-30-archers-kiosk-pilot-design.md` — «Архитектура», «Киоск», «Пункты аудита, которые входят», «Решения исполнителя…», «Тестирование». Server contract: `supabase/migrations/*.sql` and `scripts/db-check.ts` (backend plan `docs/superpowers/plans/2026-11-30-archers-kiosk-backend.md`, done).

## Demo and server builds (decision)

- One codebase, two builds, chosen at build time by `import.meta.env.VITE_DEMO`:
  - **Demo build** (`VITE_DEMO=1`; `npm run dev:demo`, `npm run build:demo`; Vercel project `archers-kiosk`, which gets the project env var `VITE_DEMO=1` in Task 7): the prototype as it is today — kiosk at `/`, `#/bar`, `#/admin`, `#/demo`, all on localStorage through `src/store.ts`. The kiosk inside it uses `demoApi`, so it gains every UI improvement of this plan. No Supabase code in the bundle, no keys needed.
  - **Server build** (default; `npm run dev`, `npm run build`): kiosk on Supabase at `/` and `#/login`. `#/bar`, `#/admin`, `#/demo` show a Russian placeholder until plans 3 and 4 replace them.
- The server build never falls back to localStorage: without `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` it shows the error text instead of quietly taking orders nobody will see.
- The demo build lives until plan 3 has the barista screen on the server; plan 3 decides whether to retire it.

## Global Constraints

- Prices are whole tenge. Kiosk-side caps equal the `place_order` limits: qty 1–20 per line (`MAX_QTY = 20`), ≤ 30 lines (`MAX_LINES = 30`), name ≤ 24 chars (`NAME_MAX = 24`), note ≤ 80 chars (`NOTE_MAX = 80`).
- Every new guest-facing text is a key in `UI` (`src/data.ts`) in ru, kk and en, copied from the «Texts» table below; Kazakh lines are drafts for the native-speaker proofread already noted at the top of `data.ts`. Staff-only screens (`#/login`, placeholders) are Russian only, like `#/bar` and `#/admin`.
- Storage keys are versioned and every read is in `try/catch` (empty on any failure): `ak.cart.v1` (sessionStorage), `ak.menu.v1` and `ak.outbox.v1` (localStorage). Demo keys `ak.menu`, `ak.orders`, `ak.counter` stay as they are.
- No new dependencies. No database migrations in this plan; `npm run db:check` is untouched.
- Kiosk event kinds are exactly `send_failed`, `offline_screen`, `price_changed`, `unavailable`. Device id is `kiosk-1`; heartbeat every 30 s.
- `tsconfig` has `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties.
- Vitest must start from `C:\Users\rzhus\archers-kiosk` with a capital `C` (Bash: `cd C:/Users/rzhus/archers-kiosk`; PowerShell: `Set-Location C:\Users\rzhus\archers-kiosk`). From `c:\…` or `/c/…` it loads itself twice and fails with "Vitest failed to find the current suite".
- Every task ends green: `npx tsc -b` (no output), `npm test` (all pass), `npx vite build` (`✓ built`); from Task 7 also `npx vite build --mode demo`.
- Phone checks run on the iPhone over the LAN → `http://<laptop-ip>:5173`. Tasks 1–6: `npm run dev` (still the prototype). From Task 7 on, `npm run dev` is the server build, which shows only the placeholder until Task 13, so the demo checks of Tasks 7–10 use `npm run dev:demo`. For checks that switch the phone's network off, use `npx vite build && npx vite preview` → `http://<laptop-ip>:4173` (the dev server reloads the page when its socket comes back).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push `origin app` after Task 13.

## Texts

New `UI` keys (ru / kk / en). `{was}`, `{now}` are filled with `tenge()`.

| key | ru | kk | en |
|---|---|---|---|
| `optional` | по желанию | міндетті емес | optional |
| `remove` | Убрать | Алып тастау | Remove |
| `offNote` | Часть заказа закончилась — уберите отмеченное | Тапсырыстың бір бөлігі таусылды — белгіленгенін алып тастаңыз | Something in your order has run out — please remove the marked items |
| `offline` | Нет связи | Байланыс жоқ | No connection |
| `atCounter` | Сейчас заказ только на кассе | Қазір тапсырыс тек кассада қабылданады | Please order at the counter for now |
| `offlineTitle` | Нет связи — закажите на кассе | Байланыс жоқ — тапсырысты кассада беріңіз | No connection — please order at the counter |
| `failedTitle` | Заказ не отправился — закажите на кассе | Тапсырыс жіберілмеді — кассада беріңіз | The order didn't go through — please order at the counter |
| `keptText` | Заказ сохранён, можно попробовать ещё раз. | Тапсырысыңыз сақталды, қайта жіберіп көруге болады. | Your order is saved, you can try again. |
| `tryAgain` | Попробовать ещё раз | Қайта жіберу | Try again |
| `toOrder` | К заказу | Тапсырысқа оралу | Back to the order |
| `sending` | Отправляем… | Жіберілуде… | Sending… |
| `priceTitle` | Цена изменилась | Баға өзгерді | The price has changed |
| `priceText` | Было {was}, стало {now} | Бұрын {was} еді, енді {now} | It was {was}, now it's {now} |
| `priceOk` | Заказать за {now} | {now} бағасымен тапсырыс беру | Order for {now} |
| `busy` | Слишком много заказов подряд. Подождите минуту. | Тапсырыстар тым жиі. Бір минут күте тұрыңыз. | Too many orders in a row. Please wait a minute. |
| `gotIt` | Понятно | Түсінікті | OK |
| `payNow` | Оплатите на кассе | Кассада төлеңіз | Pay at the counter |
| `undo` | Отменить | Болдырмау | Undo |
| `crash` | Что-то пошло не так. Перезапускаем… | Бірдеңе дұрыс болмады. Қайта іске қосамыз… | Something went wrong. Restarting… |
| `notConnected` | Киоск не подключён. Закажите, пожалуйста, на кассе. | Киоск қосылмаған. Тапсырысты кассада беріңіз. | The kiosk isn't connected. Please order at the counter. |

## Review Focus

1. **The answer to a send is lost** (Wi-Fi drops after the server saved the order, or the page reloads mid-send) — «Попробовать ещё раз» reuses the same id and gets the same number; editing the order first gets a new id. → Task 4 `keeps the order id while the order is the same`, `retries a failed send until it goes through`; Task 5 `restores a saved cart` (the pending id survives a reload); db:check `same id returns the original order`.
2. **Stop-list or price changes while a guest is mid-order** — the drink screen disables «Добавить» and drops the option, the cart marks the line and blocks «Далее», the details screen returns to the cart; a change the kiosk missed comes back as `price_changed` with the new total. → Task 1 `a cart line is off when its drink or an option is in the stop-list`; Task 8 `markOff marks what the server named`; Task 4 `parses every place_order answer`.
3. **A saved cart that no longer fits** (old build, product gone, corrupted JSON) — dropped quietly, never a crash loop; a cart left behind (reload, then nobody) never reaches the next guest. → Task 5 `starts empty on anything malformed`, `drops bad lines and fixes keys`, `drops a cart left longer than three minutes`, and the prune during render; Task 1 `pruneCart drops what the menu no longer has`; Task 7 boundary clears `ak.cart.v1` and `ak.menu.v1` before reloading.
4. **Input past the server limits** (21 cups, a 31st line, a 25-letter name, an 81-char note) — capped on the kiosk, so the guest never meets `22023`. → Task 1 `addLine stops at 20 cups and 30 lines`; Task 2 keyboard test with `NAME_MAX`; Task 5 `cuts name and note to the order limits`.
5. **The demo deployed without Supabase keys** — the demo bundle contains no Supabase client; a server build without keys shows an error instead of taking orders into localStorage. → Task 13 Step 3 (bundle check in both builds); Task 7 Step 4 (Vercel env var, checked on the live URL).
6. **No session after an outage** (the access token expired while Wi-Fi was down; supabase-js then sends the anon key, and RLS answers the menu selects with `[]`) — treated as «no connection»: the menu, the cart and the outbox are kept, the order fails as transient, and an iPad that starts offline with an expired token still opens the cached kiosk. → Task 3 `refuses an empty menu`; Task 12 session check and `within`; Task 13 `useSession` `'offline'` and check 8.

Audit items: 1 → T1; 4, 5 → T9; 9 → T7 (+ versioned keys T5/T12); 11 → done in backend Task 6 (the kiosk shows `modifier_groups.name` from the DB, seen in T13); 13 → T5 + T8; 20, 21, 24 → T10; 23, 25 → T2. Out of scope: service worker, offline shell, local fonts, version check, `archers-app` deploy, «чистый старт» (plan 5); barista screen (plan 3); admin (plan 4). Audit 20 (gestures) is done here because it is cheap and visible on the iPhone now; plan 5 skips it.

---

## File Structure

```
src/data.ts            menu types, SEED (prototype menu), live menu bindings + setMenu/markOff, pricing, caps,
                       lineOff/pruneCart, UI texts
src/menuRows.ts        rowsToMenu(): Supabase menu rows → Menu + paused (pure)
src/api.ts             KioskApi contract, PlaceResult, parse/retry/order id/rpc args/outbox/within helpers, MENU_KEY (pure)
src/cart.ts            ak.cart.v1 in sessionStorage: parseSaved / loadCart / saveCart, 3-minute expiry
src/serverApi.ts       serverApi: KioskApi on Supabase (menu + cache + Realtime, place, heartbeat, kiosk_events outbox)
src/store.ts           demo: localStorage orders, stop-list, prices + demoApi
src/Kiosk.tsx          kiosk UI; takes `api: KioskApi`
src/Keyboard.tsx       Ё, «-», «,» keys; capitals after a hyphen
src/Login.tsx          #/login (staff, Russian) + useSession()
src/App.tsx            server router: kiosk gate, #/login, placeholders
src/DemoApp.tsx        demo router (today's App.tsx, moved)
src/ErrorBoundary.tsx  branded crash screen, reload after 5 s
src/main.tsx           loads DemoApp or App by VITE_DEMO, wraps it in ErrorBoundary
src/index.css          spinner, offline bar, toast, full-field highlight, safe-area
vite.config.ts         --mode demo → VITE_DEMO=1; VITE_BUILD stamp
scripts/poke.ts        dev only: change price / stop-list / pause, list orders / events / devices
package.json           dev:demo, build:demo, poke
src/*.test.ts          data, menuRows, api, cart
```

---

### Task 1: Swappable menu; stop-list on the drink screen and in the cart (audit 1)

**Files:**
- Modify: `src/data.ts`, `src/store.ts`, `src/Kiosk.tsx`
- Test: `src/data.test.ts`

**Interfaces:**
- Produces (`src/data.ts`):
  - `Size = { ml?: number; price: number; id?: number }` — `id` = `product_sizes.id`, present only on a server menu.
  - `Product` and `Mod` gain `off?: boolean` (stop-list).
  - `type Menu = { cats: { id: CatId; name: L }[]; groups: Record<GroupId, { name: L; max: number }>; mods: Mod[]; products: Product[] }`
  - `export const SEED: Menu` — the prototype menu (demo, tests, `scripts/gen-menu-seed.ts`).
  - `export let CATS, GROUPS, MODS, PRODUCTS, productById, modById` — start as `SEED`; `setMenu(m: Menu): void` reassigns all six (ES module live bindings, so importers see the new menu).
  - `MAX_QTY = 20`, `MAX_LINES = 30`; `addLine` caps a line's qty at `MAX_QTY` and returns `lines` unchanged when a new line would be the 31st.
  - `lineOff(l: CartLine): boolean` — its product or any of its modifiers has `off`.
  - `pruneCart(lines: CartLine[]): CartLine[]` — drops lines whose product, size index or modifier (or modifier group not allowed for the product) is missing from the live menu; keeps stop-listed lines; returns the same array when nothing is dropped.
- Produces (`src/store.ts`): `applyPrices` becomes `applyMenu`, also setting `off` on `PRODUCTS`/`MODS` from `menu.get().off`; `isOff` is removed.

- [ ] **Step 1: Write the failing tests** in `src/data.test.ts`; tests that change the menu use `setMenu(structuredClone(SEED))` and `afterEach(() => setMenu(SEED))`.
```ts
it('setMenu swaps the menu every price reader sees', () => {
  const m = structuredClone(SEED); m.products.find((p) => p.id === 'latte')!.sizes[1].price = 1450
  setMenu(m)
  expect(unitPrice({ pid: 'latte', size: 1, mods: ['m-oat'] })).toBe(1450 + 690)
  expect(PRODUCTS).toBe(m.products)
})
it('a cart line is off when its drink or an option is in the stop-list', () => {
  setMenu(structuredClone(SEED))
  const [line] = addLine([], 'latte', 0, ['m-oat'])
  expect(lineOff(line)).toBe(false)
  modById['m-oat'].off = true;  expect(lineOff(line)).toBe(true)
  modById['m-oat'].off = false; productById.latte.off = true; expect(lineOff(line)).toBe(true)
})
it('pruneCart drops what the menu no longer has', () => {
  const ok = addLine([], 'latte', 1, ['m-oat'])
  expect(pruneCart(ok)).toBe(ok)
  const bad = [...ok, { ...ok[0], key: 'a', pid: 'gone' }, { ...ok[0], key: 'b', size: 5 },
    { ...ok[0], key: 'c', mods: ['x-gone'] }, { ...ok[0], key: 'd', pid: 'tea-kazakh', size: 0, mods: ['m-oat'] }]
  expect(pruneCart(bad)).toEqual(ok)
})
it('addLine stops at 20 cups and 30 lines', () => {
  expect(addLine(addLine([], 'latte', 1, [], 15), 'latte', 1, [], 10)[0].qty).toBe(20)
  const all = PRODUCTS.flatMap((p) => p.sizes.map((_, i) => [p.id, i] as const))
  const full = all.slice(0, 30).reduce((c, [pid, i]) => addLine(c, pid, i, []), [] as CartLine[])
  expect(addLine(full, all[30][0], all[30][1], [])).toBe(full)
})
```
- [ ] **Step 2:** `npm test` — FAIL (`setMenu`, `SEED`, `lineOff`, `pruneCart` not exported).
- [ ] **Step 3:** Implement the data.ts interfaces; in `store.ts` rename to `applyMenu` and set `off` flags. In `Kiosk.tsx`: `open` state becomes `{ pid: string; size: number }` and `DrinkView` gets `p={productById[open.pid]}` (close if missing), so a swapped menu never leaves a stale product on screen; `Card` and the options list use `p.off` / `m.off`; `DrinkView` derives `picked = mods.filter((id) => !modById[id]?.off)` and uses it for price, `aria-pressed` and `onAdd` (an option switched off disappears from the order); «Добавить» is `disabled` and reads `UI.soldOut` while `productById[p.id].off`; a cart line with `lineOff` shows `UI.soldOut` and a `UI.remove` button instead of the stepper, and «Далее» is disabled while any line is off, with `UI.offNote` above it saying why; `Stepper` takes `max` (`MAX_QTY`) and `inc` never goes above it. Add the `remove` and `offNote` texts.
- [ ] **Step 4:** `npx tsc -b`, `npm test` (13 passed), `npx vite build` — all green.
- [ ] **Step 5: Phone check (demo, `npm run dev`):** two tabs on the iPhone, kiosk `/` and `#/admin`. Latte in the cart, then switch latte off in admin → card shows «Сегодня нет», cart line «Сегодня нет» + «Убрать», «Далее» greyed with «Часть заказа закончилась — уберите отмеченное» above it (in English: «Something in your order has run out…»); «Убрать» → the note goes, «Далее» is active. Open cappuccino with oat milk, switch oat off → oat disappears and the price drops; switch cappuccino off → «Добавить» greyed. A line cannot go above 20.
- [ ] **Step 6: Commit** — `feat(kiosk): swappable menu and stop-list in cart and drink screen`

### Task 2: Name and note keyboard (audit 23, 25)

**Files:**
- Modify: `src/Keyboard.tsx`, `src/Kiosk.tsx` (`Details`, `TypedField`), `src/data.ts`, `src/index.css`
- Test: `src/data.test.ts`

**Interfaces:**
- Produces: `NAME_MAX = 24`, `NOTE_MAX = 80` in `data.ts`; `typeChar(value, ch, max, caps)` (same signature) also capitalises after a hyphen in `'words'` mode and ignores a leading space, `-` or `,`.

- [ ] **Step 1: Failing test:**
```ts
it('keyboard capitalises after a hyphen and skips leading punctuation', () => {
  const typeAll = (s: string, caps: 'words' | 'sentence', max: number) => [...s].reduce((v, ch) => typeChar(v, ch, max, caps), '')
  expect(typeAll('АННА-МАРИЯ', 'words', NAME_MAX)).toBe('Анна-Мария')
  expect(typeAll('-,Ё', 'words', NAME_MAX)).toBe('Ё')
  expect(typeAll('ЁЛКА, ЁЖ', 'sentence', NOTE_MAX)).toBe('Ёлка, ёж')
  expect(typeAll('А'.repeat(30), 'words', NAME_MAX)).toHaveLength(24)
})
```
- [ ] **Step 2:** `npm test` — FAIL (`NAME_MAX` missing, `Анна-мария`).
- [ ] **Step 3:** `Keyboard.tsx`: last letter row of `ru` and `kk` becomes `'ЯЧСМИТЬБЮЁ'`; bottom row is layout · `,` · space · `-` · backspace. `Details`: name max `NAME_MAX`, note max `NOTE_MAX`; physical keys regex `/[\p{L}\d ,-]/u`; «Как вас зовут?» followed by a muted `UI.optional`; `TypedField` gets `full` (value length ≥ its max) → class `typed-full` (border in `--color-accent`, amber on the dark details screen).
- [ ] **Step 4:** green (14 passed).
- [ ] **Step 5: Phone check:** «Анна-Мария» types with two capitals; Ё on the keyboard; a note with commas; the 25th letter does nothing and the field border lights up; «по желанию» next to the name question.
- [ ] **Step 6: Commit** — `feat(kiosk): Ё, hyphen and comma keys, 24-char names`

### Task 3: Menu from database rows

**Files:**
- Create: `src/menuRows.ts`, `src/menuRows.test.ts`

**Interfaces:**
- Consumes: `Menu`, `L`, `Art` from Task 1. Tables (RLS `roles read` lets the kiosk select them), from `20261201115221_schema.sql`: `categories(id text, sort int, name jsonb)`, `products(id, category_id, name jsonb, description jsonb, photo, badge text null, art jsonb, sort, available bool, ticket_name)`, `product_sizes(id bigint, product_id, ml int null, price int, sort)`, `modifier_groups(id, name jsonb, max_select int, sort)`, `modifiers(id, group_id, name jsonb, price int, available bool, sort)`, `product_modifier_groups(product_id, group_id)`, `settings(key text, value jsonb)` with `kiosk_paused` = JSON boolean.
- Produces:
```ts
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
  Rules: everything ordered by `sort`; `cat = category_id`, `desc = description`; sizes `{ id, ml: ml ?? undefined, price }`; `mods` = the product's group ids in group `sort` order, omitted when none (so `isQuick` holds); `badge` kept only if `'hit' | 'season'`; `off = !available` on products and modifiers; products without sizes and modifiers of unknown groups are dropped; `paused = value === true` for key `kiosk_paused`; throws `Error('menu: bad rows')` if any list is not an array (corrupt cache); throws `Error('menu: empty')` when `categories` or the kept `products` are empty or there is no `kiosk_paused` row. The seed always has all three, so an empty answer means the request went out without a kiosk session (RLS returns `[]` to anon, not an error) and must never replace the live menu or the cache. `photo` is ignored: the seed sets it to the product id, which the kiosk already uses.

- [ ] **Step 1: Failing tests:** `turns menu rows into the kiosk menu` (fixture: one category; latte with sizes given as sort 1 then 0 and groups `syrup` then `milk`, badge `hit`; iced-latte with `ml: null`, badge `weird`, `available: false`; `ghost` with no sizes; `m-oat` unavailable; `kiosk_paused` true → expect sorted sizes with ids, `mods: ['milk', 'syrup']`, iced-latte `ml: undefined`, `badge: undefined`, `off: true`, no `ghost`, `m-oat.off === true`, `groups.milk` = `{ name, max: 1 }`, `paused: true`); `round-trips the prototype menu` (rows built from `SEED` the way `gen-menu-seed.ts` writes them, size ids from a counter, `kiosk_paused` false → `menu` equals `SEED` with those ids and `off: false`, `paused: false`); `refuses an empty menu` (the round-trip rows with `products: []`, with `categories: []`, with `settings: []`, and all five lists empty → each throws `menu: empty`; `products: 'x'` → `menu: bad rows`).
- [ ] **Step 2:** `npm test` — FAIL (module missing).
- [ ] **Step 3:** Implement `rowsToMenu`.
- [ ] **Step 4:** green (17 passed, 2 files).
- [ ] **Step 5: Phone check:** none (pure module; used from Task 12).
- [ ] **Step 6: Commit** — `feat(kiosk): build the menu from database rows`

### Task 4: Kiosk–backend contract, retries and order ids

**Files:**
- Create: `src/api.ts`, `src/api.test.ts`

**Interfaces:**
- Consumes: `CartLine`, `productById` (live menu, size `id`) from Task 1. `place_order` from `20261201131044_review_fixes.sql`: `place_order(p_id uuid, p_lines jsonb, p_name text, p_here boolean, p_comment text, p_expected_total int) returns jsonb`; `p_lines = [{ product_id text, size_id bigint, modifier_ids text[], qty int }]`; raises `42501 'forbidden'` (role ≠ kiosk) and `22023 'invalid_input: <what>'`; an existing `p_id` returns `ok` with the stored number even while paused or rate limited.
- Produces:
```ts
export type PlaceResult =
  | { status: 'ok'; id: string; number: number; total: number; biz_day: string }
  | { status: 'price_changed'; total: number; lines: { index: number; unit_price: number }[] }
  | { status: 'unavailable'; product_ids: string[]; modifier_ids: string[] }
  | { status: 'paused' }
  | { status: 'rate_limited' }
export type OrderRequest = { id: string; lines: CartLine[]; name: string; here: boolean; note: string; total: number }
export type OrderKey = { id: string; sig: string }
export type KioskEventKind = 'send_failed' | 'offline_screen' | 'price_changed' | 'unavailable'
export type KioskStatus = { ready: boolean; paused: boolean; online: boolean }
export type KioskApi = {
  subscribe(cb: () => void): () => void
  status(): KioskStatus          // same object until something changes; a new object after any change, menu included
  start(): () => void            // begin loading / listening; returns the cleanup
  refresh(): void                // re-read the menu now
  place(req: OrderRequest): Promise<PlaceResult>   // rejects with SendFailed
  log(kind: KioskEventKind, orderId: string | null, detail: Record<string, unknown>): void
}
export class SendFailed extends Error { attempts: number; transient: boolean }  // constructor(attempts, transient, reason)
export const SEND_BUDGET_MS = 10_000, RETRY_PAUSE_MS = 1_000, ATTEMPT_MS = 3_000
export type Attempt<T> = { ok: T } | { retry: string } | { fail: string }
export function parsePlaceResult(data: unknown): PlaceResult        // any other shape → throws Error('bad_response')
export function isTransient(status: number): boolean               // 0 (fetch failed or aborted), 408, 429, ≥ 500
export function sendWithRetry<T>(attempt: () => Promise<Attempt<T>>,
  clock?: { now(): number; sleep(ms: number): Promise<void> }): Promise<T>
export function uuid(): string            // v4 from crypto.getRandomValues: randomUUID needs https, the phone test is http
export function orderKey(prev: OrderKey | null, o: Omit<OrderRequest, 'id' | 'total'>): OrderKey
export function rpcArgs(req: OrderRequest): { p_id: string; p_lines: { product_id: string; size_id: number; modifier_ids: string[]; qty: number }[];
  p_name: string | null; p_here: boolean; p_comment: string | null; p_expected_total: number }
export function pushOutbox<T>(list: T[], item: T, max?: number): T[]   // keeps the newest `max` (50)
export function within<T>(ms: number, p: PromiseLike<T>): Promise<T | 'timeout'>  // Promise.race with a timer
export const MENU_KEY = 'ak.menu.v1'      // serverApi's cache; the error boundary clears it (no Supabase import there)
```
  `sendWithRetry`: a `fail` answer rejects at once with `SendFailed(n, false, reason)`; after a `retry` answer, if `now() - start + RETRY_PAUSE_MS > SEND_BUDGET_MS` it rejects with `SendFailed(n, true, reason)`, else sleeps `RETRY_PAUSE_MS` and tries again. `ATTEMPT_MS` is the per-call limit the caller applies with `within` (Task 12): an `AbortSignal` alone does not bound an attempt, because supabase-js first awaits `auth.getSession()`, which can wait ~30 s on a token refresh over a dead link. `orderKey`: `sig = JSON.stringify([lines.map((l) => [l.key, l.qty]), name.trim(), here, note.trim()])`; returns `prev` itself when `sig` matches, else a new `uuid()`. `rpcArgs`: `p_name`/`p_comment` are trimmed, empty → `null`; throws when a line's size has no `id` (demo menu).

- [ ] **Step 1: Failing tests** (fake clock: `now()` returns `t`, `sleep(ms)` adds `ms` to `t`):
  - `parses every place_order answer` — the five shapes above, e.g. `{ status: 'ok', id: '7d4b…', number: 7, total: 2230, biz_day: '2026-12-01' }`, come back equal.
  - `rejects answers it does not know` — `null`, `{ status: 'weird' }`, `{ status: 'ok', number: '7' }` throw `bad_response`.
  - `retries only transient errors` — `isTransient` true for 0, 408, 429, 500, 503; false for 400, 401, 403, 404.
  - `retries a failed send until it goes through` — retry, retry, ok → resolves, 3 calls, clock at 2000.
  - `gives up after about ten seconds` — instant retries reject `{ attempts: 11, transient: true }` with clock at 10_000; attempts that each advance the clock by `ATTEMPT_MS` reject `{ attempts: 3 }` with clock at 11_000.
  - `does not retry a refused order` — `{ fail: '22023 invalid_input: qty at lines[0]' }` → rejects `{ attempts: 1, transient: false, message: '22023 invalid_input: qty at lines[0]' }`.
  - `keeps the order id while the order is the same` — `orderKey(k, a)` is `k`; changing `here` or adding a cup gives a new id.
  - `makes v4 uuids` — matches `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`, two calls differ.
  - `builds place_order arguments` — menu clone with size ids `1000 + index`; latte 450 + `['s-caramel', 'm-oat']` × 2, name `' Анна '`, note `''` → `{ p_id: 'X', p_lines: [{ product_id: 'latte', size_id: 1001, modifier_ids: ['s-caramel', 'm-oat'], qty: 2 }], p_name: 'Анна', p_here: false, p_comment: null, p_expected_total: 4460 }`; with `SEED` it throws.
  - `outbox keeps the newest 50` — 51 pushes → length 50, first item is the 2nd pushed.
  - `within gives up on a call that hangs` — `vi.useFakeTimers()`; `within(3000, new Promise(() => {}))` after `vi.advanceTimersByTime(3000)` resolves `'timeout'`; `within(3000, Promise.resolve(1))` resolves `1`; `vi.useRealTimers()` after.
- [ ] **Step 2:** `npm test` — FAIL (module missing).
- [ ] **Step 3:** Implement `src/api.ts` (imports nothing from Supabase).
- [ ] **Step 4:** green (28 passed, 3 files).
- [ ] **Step 5: Phone check:** none (pure module).
- [ ] **Step 6: Commit** — `feat(kiosk): place_order contract, retries and order ids`

### Task 5: Cart survives a reload; «Здесь / С собой» starts unselected (audit 13, first half)

**Files:**
- Create: `src/cart.ts`, `src/cart.test.ts`
- Modify: `src/Kiosk.tsx`

**Interfaces:**
- Consumes: `CartLine`, `lineKey`, `MAX_QTY`, `NAME_MAX`, `NOTE_MAX`, `pruneCart` (Tasks 1–2), `OrderKey` (Task 4).
- Produces:
```ts
export const CART_KEY = 'ak.cart.v1'
export const CART_TTL_MS = 180_000       // a cart untouched this long belongs to nobody
export type Saved = { lines: CartLine[]; here: boolean | null; name: string; note: string; pending: OrderKey | null; at: number }
export const EMPTY: Saved   // { lines: [], here: null, name: '', note: '', pending: null, at: 0 }
export function parseSaved(json: string | null, now: number): Saved   // never throws
export function loadCart(): Saved                        // sessionStorage, try/catch, now = Date.now()
export function saveCart(s: Omit<Saved, 'at'>): void     // stamps at = Date.now(); try/catch
```
  `parseSaved`: not an object, `lines` not an array, or `at` not a number or older than `now - CART_TTL_MS` → `EMPTY`; keeps lines with string `pid`, integer `size ≥ 0`, string `mods`, integer `qty` 1–`MAX_QTY`, recomputing `key` with `lineKey`; `here` must be boolean else `null`; name/note cut to `NAME_MAX`/`NOTE_MAX`; `pending` must have string `id` and `sig` else `null`. Menu fit is `pruneCart`'s job, not this one's.

- [ ] **Step 1: Failing tests:** `restores a saved cart` (round-trip with `pending`, read 1 s after `at`); `starts empty on anything malformed` (`null`, `''`, `'{'`, `'[]'`, `'{"lines":"x"}'`, a good cart without `at` → `EMPTY`); `drops a cart left longer than three minutes` (read at `at + CART_TTL_MS + 1` → `EMPTY`); `drops bad lines and fixes keys` (stored key `'wrong'`, `size: -1`, `mods: [1]`, `qty: 0`, `qty: 21` → only the first line, key `lineKey('latte', 1, ['m-oat'])`); `cuts name and note to the order limits` (30-char name → 24, 100-char note → 80, `here: 'yes'` → `null`, `pending: { id: 5 }` → `null`).
- [ ] **Step 2:** `npm test` — FAIL.
- [ ] **Step 3:** Implement; in `Kiosk.tsx` initialise `cart`, `here`, `name`, `note` once from `loadCart()`, save on every change (`pending: null` until Task 8), `reset()` saves `EMPTY`; the kiosk still opens on the splash. The splash's language tap first re-reads `loadCart()` into those states: a no-op normally, but a cart restored by a reload that then waited on the splash past `CART_TTL_MS` (the idle timer does not run there) starts empty for the next guest. The cart is pruned during render, not in an effect: `const lines = pruneCart(cart)` (the same array when nothing is dropped) feeds `cartCount`, `cartTotal`, `inCart`, `decLast`, the cart list and, from Task 6, `send`; `useEffect(() => { if (lines !== cart) setCart(lines) })` only writes it back. So a restored line, or one a swapped menu no longer has, is dropped before anything reads `productById[l.pid]`. `here` becomes `boolean | null` (start `null`); both choice buttons unpressed at first; «Подтвердить заказ» is `disabled` while `here === null`.
- [ ] **Step 4:** green (33 passed, 4 files).
- [ ] **Step 5: Phone check:** two drinks, «С собой», a name, then reload → splash; pick a language → same cart, «С собой» and the name are kept. Reload again, wait 3+ minutes on the splash, pick a language → empty cart, no name. Leave a cart until «Вы ещё здесь?» resets it, reload → empty. A new tab starts empty. On a fresh order «Подтвердить» stays grey until here/to-go is chosen. On the laptop (`npm run dev`, desktop devtools): a cart, then in Application → Session Storage set one line's `pid` in `ak.cart.v1` to `"gone"`, reload, pick a language → that line is gone, the rest is there, no crash screen.
- [ ] **Step 6: Commit** — `feat(kiosk): cart survives a reload; here/to-go starts unselected`

### Task 6: Kiosk talks to a KioskApi; demo keeps localStorage

**Files:**
- Modify: `src/store.ts`, `src/Kiosk.tsx`, `src/App.tsx`, `src/data.ts`, `src/index.css`

**Interfaces:**
- Consumes: `KioskApi`, `KioskStatus`, `uuid` (Task 4); the render-time `lines` (Task 5).
- Produces:
  - `export const demoApi: KioskApi` in `store.ts`: `status()` = `{ ready: true, paused: false, online: true }`, replaced by a copy on every `menu` change (listener registered at module load, before React's); `subscribe` = `menu.subscribe`; `start` returns a no-op; `refresh` and `log` do nothing; `place` wraps `placeOrder` and resolves `{ status: 'ok', id, number: o.n, total: o.total, biz_day: <local YYYY-MM-DD> }`.
  - `export default function Kiosk({ api }: { api: KioskApi })`; `type Placed = { number: number; total: number; name: string; here: boolean; lines: CartLine[] }` replaces the store `Order` on the done screen.

- [ ] **Step 1:** `Kiosk.tsx`: drop `menu.use()` and the `store` import; `const status = useSyncExternalStore(api.subscribe, api.status)`; `useEffect(() => api.start(), [api])`; a new `status` re-renders the kiosk, and Task 5's render-time `pruneCart` already follows the swapped menu (no prune effect); on the splash, `api.refresh()` every 5 min; `send()` awaits `api.place({ id: uuid(), lines, name, here, note, total })` and on `ok` shows the number from the answer (other answers: Task 8). `Splash` gets `status`: not `ready` → the three `UI.offlineTitle` lines (kk, ru, en) instead of the language buttons; `paused` → the three `UI.atCounter` lines. While `!status.online` (and not on the done screen) a top `offline-bar` shows `UI.offline` (on the splash all three joined by « · »). `App.tsx` renders `<Kiosk api={demoApi} />`. Add `offline`, `atCounter`, `offlineTitle` texts and the `.offline-bar` style.
- [ ] **Step 2:** green (33 passed).
- [ ] **Step 3: Phone check (demo, `npm run dev`):** order a drink → number on the receipt, same order on `#/bar` in another tab; admin stop-list and price changes still reach the open kiosk at once.
- [ ] **Step 4: Commit** — `refactor(kiosk): talk to a KioskApi; demo keeps localStorage`

### Task 7: Demo and server builds; error boundary (audit 9)

**Files:**
- Create: `src/ErrorBoundary.tsx`, `src/App.tsx` (new server router)
- Move: `src/App.tsx` → `src/DemoApp.tsx` (`git mv`, component renamed `DemoApp`)
- Modify: `src/main.tsx`, `vite.config.ts`, `package.json`, `src/data.ts`

**Interfaces:**
- Produces: `vite.config.ts` as `defineConfig(({ mode }) => …)` with `if (mode === 'demo' || process.env.VITE_DEMO?.trim() === '1') process.env.VITE_DEMO = '1'` (a value stored with a stray newline or `\r` still builds the demo) and `process.env.VITE_BUILD ??= new Date().toISOString().slice(0, 16)` (Vite reads `VITE_*` from `process.env` after the config runs; the build stamp is the heartbeat version in Task 12). `package.json`: `"dev:demo": "vite --mode demo"`, `"build:demo": "tsc -b && vite build --mode demo"`. `ErrorBoundary` (class component): on error renders `Mark` and the three `UI.crash` lines, removes `CART_KEY` from sessionStorage and `MENU_KEY` (Task 4) from localStorage, each in `try/catch` (so a cart or a cached menu that crashes the page cannot loop), and reloads after 5 s. Server `App.tsx`: every route renders a Russian placeholder «Этот экран пока есть только в демо-версии; рабочая версия появится в следующих этапах» (Task 13 replaces it).

- [ ] **Step 1:** `main.tsx` loads the router with `import.meta.env.VITE_DEMO === '1' ? import('./DemoApp.tsx') : import('./App.tsx')` (the build folds the constant, so the other chunk is not emitted), renders it inside `<StrictMode><ErrorBoundary>…`, and on a rejected import renders the error text in a `<p>` (a server build without Supabase keys must say so, not go blank). Add the `crash` text.
- [ ] **Step 2:** green; `npx vite build --mode demo` → `✓ built`.
- [ ] **Step 3: Phone check:** `npm run dev:demo` → kiosk, `#/bar`, `#/admin`, `#/demo` behave as before; `npm run dev` → placeholder. Temporarily `throw` inside `Splash` → branded crash screen, page reloads after 5 s; remove the throw (not committed).
- [ ] **Step 4 (human, once, needs Vercel CLI login):** make the prototype project build the demo forever, in Git Bash in the repo (linked to `archers-kiosk`): `printf 1 | npx vercel env add VITE_DEMO production` (`printf`, not `echo`: no trailing newline). Expected: `npx vercel env ls` lists `VITE_DEMO` for Production. After the first `npx vercel --prod` from Task 7 on, open https://archers-kiosk.vercel.app/#/bar → the barista screen, not the placeholder or an error text (`env ls` cannot show the stored value; this can). From now on `npx vercel --prod` here deploys the demo; demo deploys go only through `--prod`; never point this project at the server build.
- [ ] **Step 5: Commit** — `feat: demo and server builds, error boundary`

### Task 8: Sending: retries, price change, sold out, pause (spec «Отправка», audit 13 second half)

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/index.css`
- Test: `src/data.test.ts`

**Interfaces:**
- Consumes: `orderKey`, `SendFailed`, `PlaceResult` (Task 4); `Saved.pending` (Task 5); `lineOff` (Task 1); `api.log`, `api.refresh`.
- Produces: `markOff(ids: string[]): void` in `data.ts` — sets `off = true` on the live menu's products and modifiers with those ids (the next refresh replaces them).

- [ ] **Step 1: Failing test** `markOff marks what the server named` (menu clone; `markOff(['latte', 'm-oat'])` → `productById.latte.off` and `modById['m-oat'].off` are true, a latte line is `lineOff`).
- [ ] **Step 2:** `npm test` — FAIL.
- [ ] **Step 3:** `Kiosk.tsx`: state `pending: OrderKey | null` (persisted in `Saved`), `sending`, `problem: { kind: 'price'; was: number; now: number } | { kind: 'paused' } | { kind: 'busy' } | { kind: 'failed'; offline: boolean } | null`. `send(expected?: number)`: returns if `sending`, `here === null` or a line is off; `key = orderKey(pending, …)`, save it; place with `lines` and `total: expected ?? cartTotal(lines)`; then
  - `ok` → receipt with the answer's number and total (it reads `Placed`); cart, `here`, name, note and `pending` are all cleared at once, so `ak.cart.v1` holds `EMPTY` and a reload during the receipt pre-fills nothing for the next guest;
  - `price_changed` → `api.log('price_changed', key.id, { was, now })`, `api.refresh()`, dialog `priceTitle` / `priceText` with buttons `priceOk` (→ `send(now)`, same id) and `back`;
  - `unavailable` → `api.log('unavailable', key.id, { product_ids, modifier_ids })`, `markOff([...product_ids, ...modifier_ids])`, `api.refresh()`, go to the cart (lines marked by Task 1);
  - `paused` → `api.refresh()` (if Realtime dropped silently, the splash would otherwise keep offering languages), dialog `atCounter` with `gotIt` → `reset()`; `rate_limited` → dialog `busy` with `gotIt`;
  - rejection → `api.log('send_failed', key.id, { attempts, transient, reason })`, dialog `offlineTitle` (transient) or `failedTitle`, text `keptText`, buttons `tryAgain` (→ `send()`, same id) and `toOrder` (→ cart); the cart is kept.
  While sending, «Подтвердить» and «Назад» are disabled and the button shows a `.spinner` and `sending`; the idle reset does not fire. On the details screen, a line turning off sends the guest back to the cart. Add the texts and `.spinner` (static under `prefers-reduced-motion`).
- [ ] **Step 4:** green (34 passed).
- [ ] **Step 5: Phone check (demo, `npm run dev:demo`):** «Подтвердить» shows the spinner, then the receipt; a fast double tap makes one order on `#/bar`; reload during the receipt, pick a language → no name, here/to-go unselected. The other answers are checked on the server in Task 13 (checks 4 and 6).
- [ ] **Step 6: Commit** — `feat(kiosk): send with retries, price change, sold out, pause`

### Task 9: Receipt and «Начать заново» (audit 4, 5)

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/index.css`

**Interfaces:**
- Consumes: `Placed` (Task 6).

- [ ] **Step 1:** Done screen, top to bottom: small `accepted`, large `payNow`, `yourNumber` + number, name, `toPay` + total (the server's), the order lines (name in the guest's language, ml, mods, × qty), `here` or `togo`, `doneText`, «Новый заказ»; `DONE_MS = 22_000` (spec: 20–25 s). Menu header: while the cart has drinks, a `restart` button → `clearAsk` dialog → `yesClear` resets to the splash. Add `payNow`.
- [ ] **Step 2:** green.
- [ ] **Step 3: Phone check (demo, `npm run dev:demo`):** the receipt shows «Оплатите на кассе» large, number, total, every line and «С собой», and returns to the splash after ~22 s; «Начать заново» in the menu header asks first, then clears to the splash.
- [ ] **Step 4: Commit** — `feat(kiosk): receipt with order details; start over from the menu`

### Task 10: Quick-add undo, syrup hint, iPhone/iPad gestures and safe area (audit 20, 21, 24)

**Files:**
- Modify: `src/Kiosk.tsx`, `src/data.ts`, `src/index.css`

- [ ] **Step 1:** Quick add (`isQuick`) shows a toast for 4 s above the cart bar, text `` `+ ${p.name[lang]}${ml ? ` ${ml} ${UI.ml[lang]}` : ''} · ${UI.undo[lang]}` `` (quick drinks such as «Бамбл кофе» have no volume); `undo` removes the cup just added (`inc(key, -1)`). The options panel shows the group name and, when the group's `max` is 2, `· upToTwo`. A kiosk effect cancels `gesturestart` (pinch) and `contextmenu` (long press); `.kiosk` gets `-webkit-touch-callout: none`, `overscroll-behavior: none`, `img { -webkit-user-drag: none }`; the kiosk root and every fixed layer (cart bar, drink screen, dialogs, toast, offline bar) keep their content inside `env(safe-area-inset-*)` (`viewport-fit=cover` is already on). Add `undo`.
- [ ] **Step 2:** green.
- [ ] **Step 3: Phone check (demo, `npm run dev:demo`):** pinch on the menu does not zoom; long press on a photo shows no callout; nothing sits under the notch or the home indicator; one tap on «Казахский» → «+ Казахский 350 мл · Отменить», «Отменить» brings the count back; in English, quick-add «Bumble coffee» → «+ Bumble coffee · Undo»; the syrup panel says «можно два».
- [ ] **Step 4: Commit** — `feat(kiosk): quick-add undo toast, syrup hint, gestures and safe area`

### Task 11: Poke script for manual checks

**Files:**
- Create: `scripts/poke.ts`
- Modify: `package.json` (`"poke": "node scripts/poke.ts"`)

**Interfaces:**
- Consumes: `loadEnv()` (`scripts/env.ts`); `ADMIN_EMAIL/ADMIN_PASSWORD`, `BARISTA_EMAIL/BARISTA_PASSWORD`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` from `.env.local` (never printed). RPCs from `20261201123724_ops.sql`, as admin: `set_price(p_kind text /* 'size' | 'modifier' */, p_id text /* size id as text */, p_price int /* 0–100000 */)`, `set_available(p_kind text /* 'product' | 'modifier' */, p_id text, p_available boolean)`, `set_paused(p_paused boolean)`; reads as barista: `orders(number, status, total, created_at, order_items(title, size_ml, qty, mods))`, `kiosk_events(at, kind, order_id, detail)`, `devices(id, kind, last_seen, app_version)`.
- Produces: `npm run poke -- price <product> <ml|-> <tenge>` · `mod-price <modifier> <tenge>` · `stop <id>` · `back <id>` (product or modifier, looked up) · `pause` · `resume` · `orders` (last 5) · `events` (last 10) · `devices`. Prints the result with `console.table`; no or bad arguments → usage, exit 1. Dev only: not run against the pilot.

- [ ] **Step 1:** Write the script (sign-in like `db-check.ts`'s `signIn`, one per role per run).
- [ ] **Step 2:** `npm run poke -- pause` → `kiosk_paused` true; `npm run poke -- resume` → false; `npm run poke -- orders` → a table of the latest orders; `npm run poke` → usage, exit 1. `npx tsc -b` green.
- [ ] **Step 3: Phone check:** none.
- [ ] **Step 4: Commit** — `chore: poke script for manual kiosk checks`

### Task 12: Server kiosk API

**Files:**
- Create: `src/serverApi.ts`

**Interfaces:**
- Consumes: `supabase` (`src/lib/supabase.ts`); `rowsToMenu`, `MenuRows` (Task 3); `setMenu` (Task 1); `parsePlaceResult`, `isTransient`, `sendWithRetry`, `rpcArgs`, `pushOutbox`, `within`, `uuid`, `ATTEMPT_MS`, `MENU_KEY`, `KioskApi` (Task 4); `import.meta.env.VITE_BUILD` (Task 7). From the migrations: `heartbeat(p_device text, p_version text) returns void` (kiosk/barista; device 1–40 chars, version ≤ 40, else `22023`); `log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void` (kiosk only; kinds as in Global Constraints; detail ≤ 2000 bytes, else `22023`); Realtime publication `supabase_realtime` has `products`, `product_sizes`, `modifiers`, `settings` (categories, groups and links change only by migration). postgrest-js 2.120 reports a failed or aborted fetch as `status: 0` and never retries an RPC itself. supabase-js 2.120 sends the **anon key** whenever `auth.getSession()` has no session, which happens after an outage during which the 1-hour access token expired (`__loadSession` returns `session: null` for an expired token whose refresh failed, and auth-js caches that failure for 60 s); every RLS policy is `to authenticated`, so the menu selects then answer `200 []` and the RPCs `401`/`42501`. And the auth step before each request has no time limit (a refresh over a dead link retries with backoff for up to ~30 s).
- Produces: `export const serverApi: KioskApi`:
  - Every request goes through one guard: `within(ms, (async () => { if (!(await supabase.auth.getSession()).data.session) return 'no_session'; …request with .abortSignal(AbortSignal.timeout(ms))… })())`. `'no_session'` and `'timeout'` count as transient failures: nothing is replaced, cached or dropped. `ms` is `ATTEMPT_MS` for `place_order`, `REQUEST_MS = 10_000` (local const) for everything else, so one hung call cannot hold `refresh()`'s in-flight slot or a flush.
  - menu: five selects in parallel — `categories` `'id, sort, name'`; `products` `'id, category_id, name, description, badge, art, sort, available, product_sizes(id, ml, price, sort), product_modifier_groups(group_id)'`; `modifier_groups` `'id, name, max_select, sort'`; `modifiers` `'id, group_id, name, price, available, sort'`; `settings` `'key, value'` `.eq('key', 'kiosk_paused')` → `rowsToMenu` → `setMenu`, `paused`, `ready`, rows cached in `MENU_KEY`. Any select error, or a throw from `rowsToMenu` (`menu: empty` = an anon answer that slipped past the guard), is a failed refresh: the live menu and the cache stay, `online` goes false. The cache is read (and passed through `rowsToMenu`; a throw → no cache) when the module loads, so the first render already has a menu. `refresh()` keeps one fetch in flight; calls during it schedule exactly one more.
  - `start()`: refresh; channel `kiosk-menu` with `postgres_changes` `{ event: '*', schema: 'public', table }` for the four tables → refresh, and refresh again on every `SUBSCRIBED` (catch-up after a reconnect); `supabase.auth.onAuthStateChange` `TOKEN_REFRESHED` / `SIGNED_IN` → refresh + flush (catch-up after a spell without a session: Realtime gets the new token through `setAuth` but fires no new `SUBSCRIBED`); heartbeat now and every 30 s: `rpc('heartbeat', { p_device: 'kiosk-1', p_version: VITE_BUILD ?? 'dev' })`, and a successful heartbeat while the last refresh failed refreshes again (so a failed first load is retried within 30 s even when Realtime stays connected); `online` → heartbeat + refresh, `offline` → offline; tab visible → refresh. Cleanup removes the channel, auth listener, interval and window listeners (StrictMode mounts twice in dev).
  - `place(req)`: `sendWithRetry` over attempts built with the guard and `ATTEMPT_MS`: `'no_session'` or `'timeout'` → `{ retry }`; no error → `{ ok: parsePlaceResult(data) }` (a throw → `{ fail: 'bad_response' }`); `isTransient(status)` → `{ retry: error.message }`; else `{ fail: \`${error.code} ${error.message}\` }`. `sendWithRetry` and its fake-clock tests are unchanged; the guard is what makes each attempt end within `ATTEMPT_MS`.
  - `online`: false on the `offline` event or any transient failure (menu, heartbeat, place, including `no_session` and `timeout`); true on any success. Going from true to false logs `offline_screen` with `{ reason }` once per offline spell.
  - `log()`: pushes `{ id: uuid(), kind, order_id, detail: { ...detail, at: <ISO now> } }` (the RPC stamps arrival time, so the device time travels in `detail`) to `ak.outbox.v1` via `pushOutbox`, then flushes. Flush (also after each successful heartbeat and on `TOKEN_REFRESHED`) is single-flight like `refresh()`: a `flushing` flag, and a call during a flush schedules one more run. It sends items oldest first via `log_kiosk_event`; on success or `22023` it removes that item by `id` from a fresh read of the outbox (a `log()` during the send may have pushed or evicted); on anything else (transient, `no_session`, `timeout`, `401`/`403`) it keeps the item and stops.

- [ ] **Step 1:** Implement. Glue only: its decisions are the tested functions of Tasks 3 and 4.
- [ ] **Step 2:** green (34 passed).
- [ ] **Step 3: Phone check:** none — first used in Task 13.
- [ ] **Step 4: Commit** — `feat(kiosk): Supabase kiosk API — menu, realtime, heartbeat, event log`

### Task 13: Staff login and the kiosk on the server

**Files:**
- Create: `src/Login.tsx`
- Modify: `src/App.tsx`, `src/data.ts`

**Interfaces:**
- Consumes: `supabase`; `serverApi` (Task 12); `Kiosk` (Task 6). Users from the backend plan: role in `app_metadata.role` (`kiosk`, `barista`, `admin`); the phone signs in as `KIOSK_EMAIL` / `KIOSK_PASSWORD` from `.env.local`.
- Produces: `export function useSession(): Session | null | 'offline' | undefined` and default `Login` in `Login.tsx`. `useSession`: `undefined` while loading; `getSession()` → `'offline'` when its `error` passes `isAuthRetryableFetchError` (exported by supabase-js: a stored session whose expired token could not be refreshed without network, e.g. the iPad restarted offline an hour after the last refresh), else `data.session`; `onAuthStateChange`: `SIGNED_OUT` → `null`, `SIGNED_IN` / `TOKEN_REFRESHED` / `USER_UPDATED` → the session, `INITIAL_SESSION` ignored (`getSession` answers it, and it reports `null` in the offline case). Login (Russian): email + password with the system keyboard, «Войти» → `signInWithPassword` → `location.hash = { kiosk: '#/', barista: '#/bar', admin: '#/admin' }[role]`; failure → «Не получилось войти» + the error message; signed in → «Вы вошли как {email} ({role})», «Открыть», «Выйти» → `supabase.auth.signOut({ scope: 'local' })` (the default `'global'` would also sign the iPad kiosk out at its next refresh; plans 3 and 4 reuse this screen); hint «На iPad входите из той иконки «Домой», с которой будет работать киоск: у неё своё хранилище.» `App.tsx` routes: `#/login` → `Login`; `#/bar`, `#/admin`, `#/demo` → the Task 7 placeholder; anything else → kiosk gate: loading → blank `bg-bg`; `'offline'` or role `kiosk` → `<Kiosk api={serverApi} />` (one branch, so the kiosk keeps its state when `TOKEN_REFRESHED` arrives; until then serverApi's guard treats every call as no connection: cached menu, «Нет связи» bar); otherwise (no session, `SIGNED_OUT`, another role) → `NotConnected` (`Mark`, the three `UI.notConnected` lines, small link «Вход для персонала» → `#/login`). Add `notConnected`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** green.
- [ ] **Step 3:** Bundle check (Git Bash): `npx vite build && grep -l cbckipwgxzyiycgabmcf dist/assets/*.js` → one file listed; `npx vite build --mode demo && grep -l cbckipwgxzyiycgabmcf dist/assets/*.js` → nothing listed (exit 1). The demo bundle has no Supabase client.
- [ ] **Step 4: Checks** (`npx vite build && npx vite preview`; iPhone at `http://<laptop-ip>:4173` for 1–5 and 7, laptop Chrome at `http://localhost:4173` signed in as the kiosk through `#/login` for 6 and 8; restore every change with `poke` afterwards):
  1. Fresh phone → «Киоск не подключён…» → «Вход для персонала» → kiosk credentials → splash. `npm run poke -- devices` shows `kiosk-1` seen within 30 s.
  2. Order latte 450 + oat + caramel → receipt with a number and 2 230 ₸; `npm run poke -- orders` shows it `unpaid` with that total (≤ 3 s).
  3. `poke stop latte` → within ~2 s the card shows «Сегодня нет» and a latte line in the cart is marked; `poke back latte`. Open Капучино, pick Овсяное, `poke stop m-oat` → oat drops off and the price falls; `poke stop cappuccino` → «Добавить» grey, «Сегодня нет»; `poke back m-oat`, `poke back cappuccino`. Extras group reads «Дополнительно» (audit 11).
  4. `poke pause` → splash shows «Сейчас заказ только на кассе» in three languages; a guest already on details gets the same dialog on «Подтвердить»; `poke resume`.
  5. Airplane mode → «Нет связи» bar; «Подтвердить» spins ~10 s → «Нет связи — закажите на кассе», cart kept; airplane off → «Попробовать ещё раз» → receipt; `poke orders` shows one order, not two.
  6. Answers the kiosk did not see coming (laptop): DevTools → Network request blocking `*realtime*`, reload, so the kiosk misses changes while HTTP works; keep the kiosk window uncovered next to the terminal (a hidden tab refreshes on return). (a) Latte 450 in the cart → details → `poke price latte 450 1450` → «Подтвердить» → «Цена изменилась: было …, стало …» → «Заказать за …» → receipt with the new total; `poke price latte 450 1390`. (b) Cappuccino with oat in the cart → details → `poke stop m-oat` → «Подтвердить» → back to the cart: the line reads «Сегодня нет» + «Убрать», «Далее» grey under «Часть заказа закончилась — уберите отмеченное»; «Убрать» → «Далее» active; `poke back m-oat`. Remove the blocking.
  7. Reload mid-order → cart restored; `poke events` lists `offline_screen`, `send_failed`, `price_changed`, `unavailable` with device times in `detail.at`, and no two rows with the same kind and `detail.at` (the single-flight flush).
  8. Starting without the server (laptop): (a) request blocking `*supabase.co*`, reload → the menu from `ak.menu.v1` with the «Нет связи» bar, not «Киоск не подключён». (b) Application → Local Storage: delete `ak.menu.v1`, reload → «Нет связи — закажите на кассе» in three languages, no language buttons. (c) Remove the blocking → the language buttons come back without a reload within ~30 s. (d) Block again; in Local Storage edit `sb-cbckipwgxzyiycgabmcf-auth-token` and set `expires_at` to `1700000000`; reload → blank for up to ~30 s while auth retries, then the kiosk with the cached menu and «Нет связи», not «Киоск не подключён»; an order fails as «Нет связи — закажите на кассе». Remove the blocking → within ~2 min the bar goes (auto-refresh → `TOKEN_REFRESHED` → refresh) and an order goes through.
- [ ] **Step 5: Commit** — `feat: staff login and kiosk on the server`; then `git push origin app`.

---

## Execution order

Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13. Tasks 2, 3, 4 and 11 do not depend on each other and could run in any order after Task 1; the rest are sequential because they edit `Kiosk.tsx` or consume the previous task's interfaces. Each task ends green and committed; push `origin app` after Task 13. The demo can be redeployed after any task from Task 7 on with `npx vercel --prod` (project env var `VITE_DEMO=1`).

## Notes for the next plans

- Plan 3 (barista): add `#/bar` to the server `App.tsx`, reuse `useSession()` and `#/login` (role `barista` lands on `#/bar`); decide whether the demo build retires.
- Plan 5 (release): `VITE_BUILD` already stamps the build for the version check; deploy `archers-app` with `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` and **without** `VITE_DEMO`; gestures and safe area are done (Task 10).

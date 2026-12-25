# Archer's Coffee — self-order kiosk

A self-order kiosk for one coffee shop: guests build an order on an iPad in Russian, Kazakh or English and show it
to the barista, who takes payment at the till (Quick Resto). The owner runs the menu, prices, discounts and opening
hours from the admin; failures reach a Telegram group.

- **Live:** https://archers-app.archers-coffee.workers.dev (kiosk) · `#/admin` (admin) · `#/login` (staff sign-in)
- **Stack:** Vite, React 19, TypeScript, Tailwind v4, Vitest, oxlint; Supabase (Postgres RPCs under RLS, Auth,
  Storage, pg_cron, pg_net, Vault); Cloudflare Workers static assets (`wrangler.jsonc`).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server. `#/dev-kiosk` and `#/dev-admin` run on an in-memory fake DB, no Supabase needed; `/?old#/dev-kiosk` is the kiosk before «Стекло» (`src/Kiosk.tsx`). |
| `npm test` | Vitest. |
| `npm run lint` | oxlint. |
| `npm run build` | `tsc -b` + `vite build` (needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`). |
| `npm run sb -- <args>` | Supabase CLI with `.env.local` loaded, e.g. `npm run sb -- db push --remote --dry-run`. |
| `npm run test:sql` | The SQL suite on a throwaway PostgreSQL 16 (see Tests). |
| `npm run db:check` | Checks the live database **read-only**: env, settings sane, anon refused, reads, the SQL rules against the shared vectors. Signs in as nobody and changes nothing. |
| `npm run db:check -- --write` | The full live check: signs in as every role, places test orders, round-trips prices, stop-list, hours, PIN, and cleans up after itself. |
| `npm run db:clean` | Removes what `db:check -- --write` leaves in the database (test-kiosk orders and events, test journal rows). |
| `npm run db:users` | Creates or updates the kiosk / barista / admin users; `-- --sync` pushes edited passwords. |
| `npm run deploy` | Builds and deploys to Cloudflare Workers. Refuses without the two `VITE_` values in `.env.local`: the build would pass and the kiosk would not start. |
| `npm run rollback` | Puts the previous client version back, only while the kiosk is online with no unsent orders (see Rollback). |

Secrets live in `.env.local` (see `.env.example`); never commit it. CI (`.github/workflows/ci.yml`) runs
`tsc -b`, oxlint, Vitest, `vite build` and the SQL suite on every push and pull request to `app`.

## Tests

- `npm test`: Vitest, no database.
- `npm run test:e2e`: Playwright on the dev server, no database. `e2e/live.spec.ts` takes the guests' route (`/`) against a
  stand-in for Supabase (`e2e/backend.ts`); the other specs run on `#/dev-kiosk` and `#/dev-admin`.
- `npm run test:sql`: the SQL suite on a **throwaway** PostgreSQL 16 (CI runs it against a `postgres:16` service).
  `DATABASE_URL` names the server, e.g. `DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run test:sql`;
  it creates a fresh database there, applies `supabase/tests/stubs.sql` (what Supabase provides: Auth's `auth.jwt()`,
  the API roles, Storage, pg_cron, pg_net, Vault, pgcrypto) and every migration in order, runs each
  `supabase/tests/*.sql` (acting as kiosk, barista, admin or anon; each file rolls back, `concurrency.sql` deletes
  what its parallel calls committed), and drops the database.
  Needs `psql`, a superuser, and the server listening on TCP 127.0.0.1 (`concurrency.sql` connects back through
  dblink). It refuses any `supabase.co` / `pooler.supabase.com` host: never point it at the project.
  The suite holds every writing scenario of `db:check -- --write` (orders, numbering, idempotency, the rate limit
  under parallel calls, discounts, the menu editor, hours, PIN, ops_tick, Telegram retry), so the live database
  needs only the read-only check.

## Deploy

1. Apply new migrations first: `npm run sb -- db push --remote --dry-run`, then without `--dry-run`.
2. `npm run db:check` (read-only). `npm run db:check -- --write` only when the live end-to-end run is worth its test rows.
3. `npm run deploy`. The iPad picks the new build up by itself on the idle splash within 5 minutes.

A new client needs the new database columns, so migrations always go before the deploy.

A push or a merge publishes nothing to the shop: if the Worker is ever linked to this repository on Cloudflare, the build
Cloudflare starts by itself stops (`vite.config.ts`).

## Rollback (Откат)

When a fresh deploy breaks the kiosk, admin or barista screen: `npm run rollback` puts the previous Worker version
back (`wrangler rollback`). The iPad picks it up the same way as a deploy.

- It rolls back **only the client**. Migrations stay applied: the previous client must work against the new database,
  so a broken migration needs a new migration, not a rollback.
- **The pending = 0 rule.** An older build may not know the kiosk's outbox and could drop orders that are still unsent.
  The script reads `devices` and refuses while the kiosk reports unsent orders (`pending > 0`), has not sent a
  heartbeat for more than 15 minutes, never reported its outbox, or cannot be read (no kiosk row, Supabase
  unreachable). It says why; wait until the iPad is online and the orders are sent, then run it again.
- If the kiosk cannot come online at all, the script will keep refusing. Then roll back by hand with
  `npx wrangler@4 rollback` only after checking on the iPad that every order reached the barista.

## Guides (Russian)

- [Owner: menu, hours, discounts, Telegram](docs/guides/owner.md)
- [iPad setup](docs/guides/ipad-setup.md)
- [Barista](docs/guides/barista.md)

Design specs and plans: `docs/superpowers/`.

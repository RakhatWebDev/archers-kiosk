# Cloud run: pilot polish (8 items)

What to build: `docs/superpowers/plans/2026-12-09-pilot-polish.md` (Tasks 1-8, whole-branch review, Task 9). The plan builds on the spec
`docs/superpowers/specs/2026-12-08-menu-editor-hours-ops-design.md` (approved by the owner). Read both fully before any
work. This file only says HOW the run goes in the cloud; where it differs from the plan about tools or environment,
this file wins.

## Resumable runs (read before anything else)

A fresh session starts every 3 hours and may stop at any moment (usage limits). Nobody answers questions mid-run.
Decide within the spec and the plan, and record each decision in `docs/ops/PROGRESS.md` under «Decisions taken».

1. `git fetch origin && git checkout ops3 && git pull --ff-only origin ops3`.
2. If `docs/superpowers/plans/2026-12-09-pilot-polish.RESULT.md` exists and contains the line `Status: DONE`,
   stop at once. Change nothing.
3. Read `docs/ops/PROGRESS.md`. Its `Lock:` line holds a UTC ISO time. If that time is less than 90 minutes old,
   another session is working: stop at once and change nothing.
4. Take the lock:
   - set `Lock:` to the current UTC time;
   - commit «chore(ops): lock»;
   - push.

   If the push is rejected, pull and go back to step 2.
5. Continue from the first task not marked `done`.
   - Uncommitted work from an interrupted session is lost; committed WIP is kept.
   - Inspect it with `git log` and `git diff` and build on it.
6. **Commit and push at least every 30–40 minutes, even unfinished.**
   - Use a message starting «wip(ops): task N».
   - Refresh `Lock:` in the same commit.

   That way a usage limit costs at most ~40 minutes of work.
7. **A task is `done` only when:**
   - its reviewer approved it (below);
   - `npx tsc -b`, `npx oxlint`, `npx vitest run` and `npx vite build` are green;
   - it is committed and pushed.

   Then update PROGRESS.md: status, commit hash, check counts, the reviewer's verdict and open issues.
8. At the very end (after Task 9):
   - make sure the RESULT file has `Status: DONE` and the owner steps;
   - clear `Lock:` to `none`;
   - commit, push.

## Per task: implement, then an independent review (the owner chose this)

For every task, in plan order:
1. **Implementer.** A fresh agent (Agent tool or Workflow) gets the task text, the plan's Global Constraints and Review
   Focus, the spec path, and the Interfaces of the tasks it consumes. It follows the task's steps, test first, and
   commits.
2. **Reviewer.** A different fresh agent gets the same task text plus `git diff <before>..HEAD`. It checks:
   - **spec compliance:** every requirement of the task and of the spec parts it touches; nothing extra;
   - **correctness:** money, time boundaries, data loss, security, backward compatibility of the SQL with old
     clients;
   - **quality:** tests that actually pin the behaviour, the codebase's style, no dead code.

   It returns `approved` or a list of findings with file:line and a concrete failing scenario. It must try to refute,
   not confirm.
3. **Fix loop.** Findings go back to an implementer and are re-reviewed by a fresh reviewer. Stop after 3 rounds:
   record what is left as an open issue.

After Task 8, before Task 9: **a whole-branch review** by a fresh reviewer over `git diff app..ops3`, from four
lenses:
- money/time/SQL, including the hours vectors and backward compatibility both ways;
- guest and barista logic holes;
- admin UX and security: PIN, RLS, Storage policies, no DEV code or secrets in `dist/`;
- motion/perf/a11y of the new screens.

Fix every blocker and should-fix, then run Task 9.

If neither the Agent nor the Workflow tool is available, do each role yourself in sequence. Write the review as a
separate pass with the diff in front of you, and record it in PROGRESS.md.

## Cloud environment

- **Supabase.** No credentials exist here, and none may be added.
  - Tests and `vite build` do not need them.
  - Dev server:
    `VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_ANON_KEY=dev-placeholder npx vite --host 127.0.0.1 --port <port> --strictPort`.
  - Use the DEV routes `#/dev-kiosk` and `#/dev-admin`: the in-memory fake DB. Keep it in step with every SQL change (Task 3).
- **SQL checks.** Run on a throwaway local PostgreSQL 16 (install it if missing, e.g. `apt-get install postgresql-16`).
  - Run all migrations in order.
  - Stub what Supabase provides: `auth.jwt()`, `auth.uid()`, roles `anon`/`authenticated`, the `storage` schema,
    `cron.schedule`, `net.http_post`, `vault.decrypted_secrets`, and `extensions.crypt/gen_salt` (pgcrypto).
- **Browser.** Wherever the plan says «gstack browse», use the headless browser available here (Playwright/Chromium).
  Screenshots go to a temp dir, not to git.
  - Headless rAF may be throttled: judge timing from code and measurements.
  - Stop every server when done.
- **Paths.** Windows paths, PowerShell and the scratchpad named in the plan were the owner's laptop. Use what this
  environment has.

## Hard rules

- Work only on branch `ops3`. Push only `ops3`.
  - **Never push `app` or `main`**: last time a cloud run fast-forwarded `app`, and that broke the owner's flow.
  - Never force-push, never merge, never rebase shared history.
- Never deploy.
- Never run `supabase` against a remote, `npm run db:check`, `db:clean`, `db:users` or `deploy`. The owner applies
  migrations and runs those.
- Add new migration files only; never edit applied ones.
- Never print `.env*`, never sign in anywhere, never add credentials, never place orders against production.
- No new npm dependencies beyond what the plan approves (`@playwright/test`, dev only).
- PROGRESS.md and the RESULT file are written in Russian for the owner. Code, comments and commit messages in English.

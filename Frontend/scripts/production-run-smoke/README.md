# Production run smoke test (D8 slices 3–7)

A scripted Playwright walkthrough of the production run entry screen, run in a real browser against a real
backend and PostgreSQL. It makes **95 checks** across legacy, pilot and unified companies: the Super Admin mode switch, a
multi-machine shift, a lost response and retry with the same key and body, shortage and duplicate warnings, a
refusal after review, audited time edits, delete protection, tenant isolation, the operator on a tablet, and
sign-out. Slice 4 adds authorised corrections: the server review before saving, the original/corrected
comparison, the net stock effect (checked in the database), a stale review blocking the save, the *Corrected*
badge, correction history and audit, a correction into the previous month that needs an explicit confirmation,
the *Show corrected originals* toggle on the Production records page, and no *Correct* button for an operator. Slice 5 adds production orders: create, plan and release in the browser; a run against the order (the review shows the order's position; the first run starts it); over-production blocked for an operator, needing a reason from the Production Manager, then recorded and audited; a correction that the order counts once; report B7 and the dashboard agreeing with the order; complete, close short and cancel; no legacy entry linked to an order; production orders refused for the legacy company. Slice 7 adds the pilot exit and unified mode: the *Pilot readiness* page with its eight checks, the Super Admin's *Move to unified* blocked while they fail, ten production days of unified runs, the open legacy entries resolved, the Production Manager's sign-off (recorded and audited), the Super Admin's move to unified (audited with the checks), the closed machine daily entry, the product daily entry limited to products not made on a machine, the API refusing legacy writes (409), Production records keeping the history locked, the run entry, reports, dashboard and stock reconciliation still working, and the legacy company unaffected. It is the browser check required by owner decision **G** in `docs/BUSINESS_RULE_DECISIONS.md`. It is
not a frontend test framework and is not part of `npm test`.

## Run it

From the repository root:

```bash
Frontend/scripts/production-run-smoke/run.sh
```

The exit code is 0 only if all 95 checks pass. A run takes about a minute on a laptop (demo environment,
backend build, browser). **Run it before 20:15 local time** (see Troubleshooting).

Options: `--keep-db` (keep the database afterwards), `--headed` (show the browser),
`--skip-backend-build` (use the existing `Backend/dist`). `run.sh --help` lists them, along with the
environment variables below.

## What it does, and what it never does

Each run:

1. **Refuses to start** unless all of these hold:
   - `NODE_ENV` is not `production`;
   - the PostgreSQL server (`SMOKE_PG_URL`) is on this machine (`localhost`, `127.0.0.1` or `::1`), and the URL
     names no database;
   - the new database's name starts with `neuraops_smoke_`. `neuraops`, `neuraops_test`, the system
     databases and the database named in `Backend/.env` are refused by name;
   - no database with that name exists yet;
   - the backend and frontend ports are free, so the browser can only reach servers this run started;
   - after loading, the demo data has no production entries for today (see Troubleshooting).
2. **Creates a new database** (`neuraops_smoke_<date>_<time>_<random>`), marks it with a comment naming this
   run, sets it to UTC, applies the migrations (`prisma migrate deploy`) and loads the demo environment
   (`npm run demo:environment`) with random passwords created for this run. It then runs the real D8 slice 1
   history linker for **Shivneri Polypack only** (`npm run production:link-history -- --apply --backup <file>
   --company <id>`), as a pilot company would have after the planned rollout. The linker requires a backup, so
   the run first takes one with `pg_dump` into the artifacts folder and deletes it once the linker is done.
3. **Builds and starts its own backend** (`Backend/dist`, port 3100) and **frontend** (Vite, port 5179). Both
   point only at that database. The run uses a random JWT secret, and `RESEND_API_KEY` is empty, so no email
   is sent. Inherited `DATABASE_URL`, `PORT`, `APP_URL` and similar values are removed from their environment.
   Before the browser starts, the run signs in with its random password. That password exists only in the new
   database, which proves the backend is connected to it; if the sign-in fails, the run stops.
4. **Runs the walkthrough.** In the throwaway database, it moves Shivneri Polypack to `pilot` through the Super
   Admin screen and records runs. Rajhans Closures stays `legacy`. The walkthrough reads the database with
   `psql`; it writes to it directly once, in the throwaway database only: slice 7's section sets Shivneri's pilot
   start 30 days back (`companies.production_mode_changed_at`), standing in for the weeks a real pilot runs. The
   ten production days, the sign-off and the move to unified all go through the API and the screens.
5. **Cleans up.** It stops the processes it started and drops the database it created (`DROP DATABASE … WITH
   (FORCE)`), but only after checking that the database carries this run's marker. With `--keep-db`, the
   database is kept: the sign-in passwords go to `credentials.env` (mode 600) in the artifacts folder, and the
   drop command is printed.

It **never** resets, migrates, seeds or deletes an existing database. It never changes `Backend/.env` and
never touches the development database `neuraops` or any company's recording mode outside the throwaway
database. It also never stops a server it did not start.

## Prerequisites

- Node.js 20 or later (tested with 23.9).
- A local PostgreSQL server (tested with 18). Your user needs `CREATEDB`, as for the e2e tests. The
  `neuraops_app` role is created by the migrations if it is missing.
- `psql` and `pg_dump` on `PATH` (the runner checks both). With Homebrew PostgreSQL 18 that is
  `/opt/homebrew/opt/postgresql@18/bin`.
- Google Chrome installed (Playwright uses `channel: 'chrome'`). For another Chromium build, set
  `SMOKE_CHROME_PATH`. No Playwright browser download is needed.
- Dependencies installed with `npm ci` in `Backend/` and in `Frontend/`.
- Ports 3100 and 5179 free, or set other ports.

`run.sh` installs this folder's only dependency (`playwright-core`, pinned in `package-lock.json`) into this
folder's `node_modules/` on the first run. The Frontend's own dependencies are unchanged.

## Configuration (optional)

| Variable | Default | Meaning |
|---|---|---|
| `SMOKE_PG_URL` | `postgresql://<os user>@localhost:5432` | Local server on which to create the database (no database name) |
| `SMOKE_DB_NAME` | generated | Name for the new database; must start with `neuraops_smoke_` and must not exist |
| `SMOKE_API_PORT` | `3100` | Backend port |
| `SMOKE_APP_PORT` | `5179` | Frontend port |
| `SMOKE_ARTIFACTS_DIR` | `artifacts/<run id>` in this folder | Where logs and screenshots go |
| `SMOKE_BROWSER_CHANNEL` | `chrome` | Playwright channel (`chrome`, `msedge`, …) |
| `SMOKE_CHROME_PATH` | — | Browser executable; overrides the channel |

## Results and artifacts

Everything goes to `artifacts/<run id>/` (git-ignored). The script never deletes it, whether the run passes or
fails:

| File | Contents |
|---|---|
| `run.log` | Steps, safety checks, the pass/fail summary |
| `setup.log` | Output of migrate, demo environment, backup, history linker and backend build (passwords redacted) |
| `backend.log`, `frontend.log` | Server output |
| `browser-console.log` | Browser console messages and page errors |
| `results.json` | The 95 checks with pass/fail and details |
| `screenshots/01-…png` … `23-…png` | One screenshot per step |
| `failure/` | Only after a failure: a full-page screenshot and the HTML of the page at the failing check, or of every open page if the walkthrough threw |

Delete old artifact folders by hand when you no longer need them.

`npm test` in this folder runs a self-test of the safety rules (`safety.test.cjs`). It needs no database and
no browser.

## Troubleshooting

- **"Port 3100 (backend) is already in use"**: a dev server is running. Stop it, or run with
  `SMOKE_API_PORT=3200 SMOKE_APP_PORT=5279`.
- **"Database … already exists"**: a previous run with `--keep-db`, or one that was killed hard, left its
  database behind. Drop it by hand if you are sure it is a smoke database: `DROP DATABASE "neuraops_smoke_…";`.
  The script will not drop it for you.
- **"psql is not on PATH" / "pg_dump is not on PATH"**: add the PostgreSQL client tools to `PATH` (see
  Prerequisites).
- **"Apply migrations / Load the demo environment / Link the pilot company's history failed"**: see `setup.log`. Check that PostgreSQL is running
  and that your user has `CREATEDB`. If Postgres will not start after a crash, look for a stale
  `postmaster.pid`.
- **"did not accept this run's password"**: something other than this run's backend answered on the API port.
  The run stops on purpose. Check `backend.log` and what is listening on the port.
- **Chrome not found / `browserType.launch` error**: install Google Chrome, or set `SMOKE_CHROME_PATH` to a
  Chromium-based browser.
- **A check fails**: look at `failure/*.png` and `*.html`, `browser-console.log` and `backend.log`. Run with
  `--headed --keep-db` to watch it and then sign in to the kept database (`credentials.env`) on
  `http://localhost:5179` (start the servers yourself with the same `DATABASE_URL`).
- **"already holds … production entries for today … Run the smoke test before 20:15"**: the walkthrough records
  runs for *today* (local date) on the Day and Night shifts. The demo environment replays history up to the
  current time and records today's Day shift at 20:15 local time. After that the walkthrough's first save would
  correctly be refused as a duplicate, so the runner stops with this message. Run it between midnight and
  20:15 local time.
- **Run once per database**: the walkthrough changes the throwaway database (mode, runs, audit). A second
  walkthrough against a database kept with `--keep-db` fails by design.
- **Interrupted with Ctrl-C**: cleanup still runs (servers stopped, database dropped). If the process is
  killed with `kill -9`, nothing cleans up. Drop the `neuraops_smoke_…` database and stop the processes on the
  two ports by hand.

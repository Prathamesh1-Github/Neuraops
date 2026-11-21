# Leftover tables from the discarded process-intelligence migration: impact assessment

**Status:** 2026-11-21 — option 1 **approved and done on this machine's `neuraops_test` only** (owner decision D12: nothing is dropped without this assessment, a safe migration and approval). No other database was touched.

## Findings (read-only inspection)

| Database | Recorded migration `20261115120000_process_intelligence` | Leftover objects |
|---|---|---|
| `neuraops` (dev) | no — removed in the 2026-11-20 rebuild | none |
| CI (fresh PostgreSQL each run) | no | none |
| **`neuraops_test`** (e2e) | **yes** (folder no longer in the repo) | 11 tables + 26 extra columns (below) |
| other developers' machines | unknown — anyone who ran `migrate dev` on 2026-11-15 | possibly the same as `neuraops_test` |

**Tables in `neuraops_test`, all with 0 rows and RLS enabled:** `company_parameter_bundles`, `custom_parameters`, `kpi_results`, `kpi_settings`, `mould_events`, `moulds`, `parameter_alerts`, `parameter_config_versions`, `parameter_configs`, `parameter_measurements`, `process_settings`. Foreign keys: each references `companies`; `mould_events` references `moulds`. **No application table references any of them.** No code references them (`src/modules/moulds/` and `src/modules/process/` are empty folders; `Frontend/src/pages/process/parameters/` is empty).

**Extra columns in `neuraops_test` (not in the Prisma schema):** `productions`: `actual_cycle_time`, `cavities_running`, `mould_code`, `shots`, `target_quantity`; `machines`: 21 process-capability columns (`clamping_force`, `screw_diameter`, … `tie_bar_spacing`). The e2e suite passes because they are nullable and unused.

## Why it matters now

The Phase 4 mould master needs a `moulds` table (and a mould reference on production runs). On `neuraops_test` — and on any developer DB with the old migration — `prisma migrate deploy` would fail on `CREATE TABLE "moulds"` (already exists, different shape) and possibly on a `productions.mould_code` column.

## Options

1. **Recommended — reset the e2e database only.** `neuraops_test` holds no data worth keeping (every e2e run truncates it). Drop and recreate it, then let the e2e global setup apply the current migrations. Removes the leftovers and the stale `_prisma_migrations` row in one step; no SQL `DROP TABLE` in a migration. Developer machines with the old migration do the same (documented in README), checked first with a one-line query.
2. **A guarded cleanup migration** that drops the 11 tables and 26 columns only if they are empty and match the leftover shape, otherwise stops with a message. Works everywhere automatically, but puts destructive SQL into the shared migration history.
3. **Avoid the names** (e.g. `mould_masters`, `mould_id`). No drop needed, but leaves confusing duplicate tables on affected databases and keeps the stale migration row.

## Approval

**Approved by the owner on 2026-11-21:** option 1, for `neuraops_test` only (confirm identity, disposable only, never development or production, documented for teammates, recreated from current migrations, full suite afterwards). Dropping tables or columns in any other database needs separate approval.

## Done on 2026-11-21 (this machine)

1. Identity confirmed: `TEST_DATABASE_URL` unset, so the e2e suite uses the default local `neuraops_test` (the suite refuses any database whose name lacks `test`). It held only e2e fixtures (1 company "Test Plant", 1 user), no open connections. The dev DB `neuraops` was not touched (still 2 companies).
2. `dropdb neuraops_test && createdb neuraops_test`, timezone set to UTC.
3. Full suite run, which applies the current migrations: typecheck, lint, format, **unit 195/195, e2e 222/222**. Afterwards `neuraops_test` has the 9 current migrations, no `20261115120000_process_intelligence` row and none of the 11 leftover tables.

## Instructions for teammates

Only for the **local e2e database**. Never run this against a development, demo or production database.

```bash
# 1. Check whether your test DB has the abandoned migration (prints 1 if it does)
psql -d neuraops_test -Atc "select count(*) from _prisma_migrations where migration_name = '20261115120000_process_intelligence'"

# 2. Make sure it is the disposable test DB: the name must be neuraops_test (or whatever your
#    TEST_DATABASE_URL names — it must contain "test") and nothing else may be connected to it
echo "${TEST_DATABASE_URL:-postgresql://$USER@localhost:5432/neuraops_test}"

# 3. Recreate it and let the e2e setup apply the current migrations
dropdb neuraops_test && createdb neuraops_test
psql -d neuraops_test -c "ALTER DATABASE neuraops_test SET timezone TO 'UTC'"
cd Backend && npm test && npm run test:e2e
```

If **step 1 prints 1 on any other database** (e.g. your dev DB), stop: that database needs its own assessment and approval (D12); do not drop anything there.

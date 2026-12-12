# D8 Stage A — preflight report

**Prepared:** 2026-11-26. **Re-verified and turned into an operational checklist:** 2026-11-28 (§6, §9).

**The 2026-11-28 re-verification (read-only):**
- checksums are identical to §5;
- Shivneri 254 / 0 and Rajhans 305 / 0;
- 0 stock mismatches;
- code and migrations are unchanged since the rehearsal;
- the dev app is still running and writing session rows.

**The decision to execute** is D8-A in [OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) §1, with the sub-choices A2–A5.

**Status:** not executed. **Nothing in this report has been run against `neuraops` except read-only `SELECT`s**, in a session forced read-only (`default_transaction_read_only=on`). Every step below that writes needs the owner's separate, explicit approval.

**Rehearsed in full on a restored copy on 2026-11-26 evening:** [D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md).
- Checksums equal §5.
- 7 migrations applied, no drift.
- 78 data tables unchanged row by row.
- 254 linked, then 0 on the second apply; Rajhans 0 and `legacy`.
- 0 reconciliation mismatches; no A11 stock findings.

**Two additions for the real run:**
- the dev app was found running against `neuraops`: freeze it (step 1) before the backup;
- compare restored copies in UTC.

**Scope (Stage A only):**
- apply the 7 pending D8 migrations;
- link Shivneri's history (exact one-to-one matches);
- move **Shivneri only** to `pilot`.

Rajhans stays `legacy`.

**Stage B** (sign-off and `unified`) stays gated:
- at least 10 production days of pilot operation;
- every readiness check passing;
- a Production Manager or Company Admin sign-off;
- a separate approval.

Full procedure: [D8_ROLLOUT_PROCEDURE.md](D8_ROLLOUT_PROCEDURE.md).

## 1. Target database (read 2026-11-26, read-only)

| Item | Value |
|---|---|
| Database | `neuraops` on `localhost:5432` (PostgreSQL 18.6, Homebrew); session time zone UTC; size 18 MB |
| `Backend/.env` | `DATABASE_URL=postgresql://…@localhost:5432/neuraops?schema=public` (`$DEV` below) |
| Applied migrations | 13, last `20261122130000_five_s_audits`; none failed or rolled back |
| D8 objects present | none (no `production_recording_mode` column; no D8 tables) |
| Tools | `pg_dump` / `pg_restore` 18.6 at `/opt/homebrew/opt/postgresql@18/bin` (not on `PATH` by default) |
| Backup folder | `Backend/backups/` (git-ignored); 136 GB free on the volume |

## 2. Companies

| Company | ID | Status | Stage A |
|---|---|---|---|
| Shivneri Polypack Pvt Ltd | `6affee05e05fdade26204698` | ACTIVE | history linked, moved to **pilot** |
| Rajhans Closures & Containers LLP | `6affee0c7c677471213c2e57` | ACTIVE | untouched, stays **legacy** |

| Company | Machine entries | Product entries | Product entries without a machine | Stock movements | Last production day |
|---|---|---|---|---|---|
| Shivneri | 254 | 254 | 0 | 1,033 | 2026-11-19 |
| Rajhans | 305 | 305 | 0 | 1,287 | 2026-11-19 |

## 3. The seven pending migrations (all additive)

| # | Migration | Effect on existing data |
|---|---|---|
| 1 | `20261122140000_d8_run_link` | `product_productions.production_id` (NULL) + link triggers |
| 2 | `20261122150000_d8_unified_runs` | company recording mode (`legacy` for every company) + `production_run_submissions` |
| 3 | `20261122160000_d8_run_entry` | `productions.recorded_via` (`machine_entry` for every existing row; immutable) + no-delete triggers for unified runs |
| 4 | `20261122170000_d8_corrections` | `superseded_at/by` (NULL) + `production_corrections` + freeze triggers |
| 5 | `20261125100000_d8_production_orders` | production orders, order history, overruns + `production_order_id` (NULL) on both run tables |
| 6 | `20261126100000_d8_unified_mode` | `production_pilot_signoffs`; unified-mode triggers (inactive: no company is unified); the mode-move guard; orders only for pilot/unified companies; corrections keep order and product |
| 7 | `20261126110000_d8_signoff_readiness` | `production_pilot_signoffs.operational_readiness` (table empty) + the readiness requirement for unified |

No quantity, stock level, movement, OEE figure, money amount or finance record changes. The only data change in Stage A is the history link (step 6 below).

**Evidence:**
- **Migrations 1–6** were rehearsed on a restored copy of `neuraops` on 2026-11-26:
  - no drift;
  - every checksum identical;
  - rollback by restore and by unlink both tested.
- **All 7** were verified on a fresh database (`migrate deploy` + `migrate diff`: no difference) and on the e2e database (319 tests).
- **Step 3 below** rehearses all 7 on a new copy before `neuraops` is touched.

## 4. Expected history-link counts

The linker's exact-match rule, computed read-only on `neuraops`: one machine entry and one product entry for the same day, shift, product and machine, with equal total, scrap and rework.

| Company | Exact matches | Unmatched | Expected after `--apply --company 6affee05e05fdade26204698` |
|---|---|---|---|
| Shivneri | **254** | **0** | 254 linked |
| Rajhans | 305 | 0 | **0 linked** (not in scope) |

This agrees with the linker's own dry run on the 2026-11-26 copy (Shivneri 254, Rajhans 305, 0 unmatched). A second `--apply` must report 0 linked.

**Columns the link changes** (rehearsal 2026-11-26 evening, observation O-1):
- `production_id`, as intended;
- `updated_at`, set to the link time by Prisma.

The change applies to the 254 linked rows only. Every other column of all 559 product entries is unchanged. No calculation, report or screen reads `updated_at`.

## 5. Checksums (read 2026-11-26)

Read-only, with exact `numeric` sums. They are identical to the copy rehearsed earlier the same day, so the data has not changed since.

```sql
select 'productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(oee::numeric) from productions
union all select 'product_productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(material_cost::numeric) from product_productions
union all select 'stock_movements', count(*), sum(quantity::numeric), sum(coalesce(balance_after,0)::numeric), 0, 0, 0 from stock_movements
union all select 'products', count(*), sum(current_stock::numeric), 0, 0, 0, 0 from products
union all select 'raw_materials', count(*), sum(current_stock_level::numeric), 0, 0, 0, 0 from raw_materials
union all select 'finances', count(*), sum(raw_material_cost::numeric), 0, 0, 0, 0 from finances
union all select 'invoices', count(*), sum(total_amount::numeric), 0, 0, 0, 0 from invoices;
```

| Table | Rows | Sum 1 | Sum 2 | Sum 3 | Sum 4 | Sum 5 |
|---|---|---|---|---|---|---|
| productions | 559 | 29,065,873 | 267,280 | 128,236 | 28,798,593 | 38,483.23 (OEE) |
| product_productions | 559 | 29,065,873 | 267,280 | 128,236 | 28,798,593 | 61,903,794.70 (material cost) |
| stock_movements | 2,320 | 2,132,197.72 | 169,333,131.18 | | | |
| products | 11 | 2,086,589 | | | | |
| raw_materials | 12 | 41,067.72 | | | | |
| finances | 3 | 28,602,979.69 | | | | |
| invoices | 233 | 66,581,969.30 | | | | |

**Re-read them in step 4.** If anything differs from this table, someone used the dev DB meanwhile: take the new values as the baseline and say so.

## 6. Stage A operational checklist (run only after the owner's explicit approval)

**Rewritten 2026-11-28** from the 2026-11-26 command list, after the rehearsal and a read-only re-verification (§9). Same procedure, with:
- exact commands;
- the expected output of each step;
- what to do when a check fails.

**Who:** Claude runs every command step, from `Backend/`. The owner performs the steps marked **[owner]**, according to the D8-A sub-choices in [OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) §1:
- A2: repeat the dry run, or waive it;
- A3: who moves Shivneri to pilot;
- A4: smoke-check writes;
- A5: who restarts the dev app.

**General failure rule:** any check that does not give the expected output means **stop**.
- Do not continue to the next step.
- Do not "fix" data.
- Follow the failure column, then §7 (rollback), and report to the owner.

### 6.0 Session set-up

```bash
cd /Users/yashkalange/Yash/Neuraops/Neuraops/Backend
export PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH
export PGTZ=UTC                                     # compare timestamps in UTC everywhere (rehearsal §2)
PGU="postgresql://$USER@localhost:5432"
DEV="$PGU/neuraops";  DEVP="$DEV?schema=public"     # psql/pg_dump use $DEV; Prisma and the linker use $DEVP
RO="-c default_transaction_read_only=on"            # for read-only psql/pg_dump sessions on neuraops
SHIVNERI=6affee05e05fdade26204698;  RAJHANS=6affee0c7c677471213c2e57
TS=$(date +%Y%m%d-%H%M%S);  OUT=backups/stage-a-$TS;  mkdir -p "$OUT"   # backups/ is git-ignored
```

Write the four check queries once (all read-only):

```bash
cat > "$OUT/checksums.sql" <<'SQL'
select 'productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(oee::numeric) from productions
union all select 'product_productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(material_cost::numeric) from product_productions
union all select 'stock_movements', count(*), sum(quantity::numeric), sum(coalesce(balance_after,0)::numeric), 0, 0, 0 from stock_movements
union all select 'products', count(*), sum(current_stock::numeric), 0, 0, 0, 0 from products
union all select 'raw_materials', count(*), sum(current_stock_level::numeric), 0, 0, 0, 0 from raw_materials
union all select 'finances', count(*), sum(raw_material_cost::numeric), 0, 0, 0, 0 from finances
union all select 'invoices', count(*), sum(total_amount::numeric), 0, 0, 0, 0 from invoices;
SQL
cat > "$OUT/sentinel.sql" <<'SQL'
select (select count(*) from pg_stat_activity where datname = 'neuraops' and pid <> pg_backend_pid()) as other_connections,
       (select tup_inserted + tup_updated + tup_deleted from pg_stat_database where datname = 'neuraops') as rows_written,
       (select count(*) from audit_logs) as audit_rows, (select count(*) from refresh_tokens) as refresh_rows;
SQL
cat > "$OUT/links.sql" <<'SQL'
select c.name, c.production_recording_mode, count(pp.id) as entries, count(pp.production_id) as linked,
       count(distinct pp.production_id) as distinct_runs
from companies c left join product_productions pp on pp.company_id = c.id group by c.id order by c.name;
SQL
cat > "$OUT/reconcile.sql" <<'SQL'
with items as (
  select company_id, 'product' t, id, current_stock::numeric bal from products
  union all select company_id, 'raw', id, current_stock_level::numeric from raw_materials
  union all select company_id, 'packaging', id, current_stock_level::numeric from packaging_materials),
mv as (select company_id, item_type::text t, item_id id, sum(quantity::numeric) s, count(*) n from stock_movements group by 1, 2, 3)
select c.name, count(*) items, sum(coalesce(mv.n, 0)) movements,
       count(*) filter (where abs(i.bal - coalesce(mv.s, 0)) > 0.0001) mismatches
from items i left join mv on mv.company_id = i.company_id and mv.t = i.t and mv.id = i.id
join companies c on c.id = i.company_id group by c.name order by c.name;
SQL
q() { PGOPTIONS="$RO" psql -X -v ON_ERROR_STOP=1 -tA -F' | ' "$1" -f "$2"; }   # q <db-url> <file>
```

`links.sql` uses D8 columns, so it only works after the migrations (step 3 on the copy, steps 5–6 on `neuraops`).

### 6.1 Preconditions (read-only, the dev app may still be running)

| # | Command | Expected | If not |
|---|---|---|---|
| P1 | `git -C .. status --short; git -C .. log -1 --format=%h` | Clean tree. The code is unchanged since the rehearsal: `git -C .. diff --stat a7c46a2 HEAD -- Backend/src Backend/prisma Backend/package.json` prints nothing | Stop. Changed code or migrations mean the rehearsal no longer applies |
| P2 | `for m in prisma/migrations/2026112*_d8_*; do shasum -a 256 $m/migration.sql; done` | The seven hashes in §6.12 | Stop: a migration file changed |
| P3 | `DATABASE_URL="$DEVP" npx prisma migrate status` | "Following migrations have not yet been applied:" and exactly the 7 names of §3. Exit code 1 is **normal** here (pending migrations) | Stop if any other migration is listed, or one is marked failed |
| P4 | `ls -la backups/; df -h .` | Writable; several GB free (each dump is about 0.7 MB) | Free space first |

### 6.2 Step 1: approval and freeze **[owner + Claude]**

1. **[owner]** Sign out of NeuraOps in the browser and close every `localhost:5173` tab. An open tab keeps rotating refresh tokens: one was rotated on 2026-11-28 at 10:31 IST.
2. Stop the dev backend and Vite.
   - Use Ctrl-C in their terminals, or:
     ```bash
     lsof -nP -iTCP:3000 -sTCP:LISTEN; lsof -nP -iTCP:5173 -sTCP:LISTEN     # note the PIDs
     pkill -INT -f 'Neuraops/Neuraops/Backend/node_modules/.bin/nest start --watch'
     pkill -INT -f 'Neuraops/Neuraops/Backend/dist/main'
     pkill -INT -f 'Neuraops/Neuraops/Frontend/node_modules/.bin/vite'
     ```
   - On 2026-11-28 the processes were:
     - `nest start --watch`, PID 55914 (since 2026-11-26 19:35);
     - its child `node dist/main`, PID 72748, on :3000 (since 2026-11-26 22:25);
     - Vite, PID 5115, on :5173 (since 2026-11-21).

   No browser walkthrough or demo generator may be running. The walkthrough rebuilds `Backend/dist`; the e2e suite is harmless (it uses `neuraops_test` only).
3. **Check.**
   - `lsof -nP -iTCP:3000 -sTCP:LISTEN; lsof -nP -iTCP:5173 -sTCP:LISTEN` prints nothing.
   - `q "$DEV" "$OUT/sentinel.sql" | tee "$OUT/sentinel-1.txt"` shows `other_connections` = **0**.
4. **Nothing else writes to `neuraops`** (checked 2026-11-28):
   - no crontab;
   - no launch agent other than the PostgreSQL server;
   - no scheduler in the backend (no `@nestjs/schedule`, `@Cron` or `setInterval` in `src/`).

| Failure | Action |
|---|---|
| A port is still listening | Find the process (`lsof`), stop it, re-check |
| `other_connections` > 0 | `select pid, application_name, client_addr, state, query from pg_stat_activity where datname = 'neuraops'`. Close that client (a GUI tool, a psql session). Do **not** `pg_terminate_backend` the owner's sessions without asking |

### 6.3 Step 2: baseline, backup and restore check

```bash
q "$DEV" "$OUT/checksums.sql" | tee "$OUT/checksums-baseline.txt"      # must equal §5 (and §9)
PGOPTIONS="$RO" pg_dump -Fc -f "$OUT/neuraops-before-d8-$TS.dump" "$DEV"
shasum -a 256 "$OUT/neuraops-before-d8-$TS.dump" | tee "$OUT/neuraops-before-d8-$TS.dump.sha256"
createdb neuraops_restore_check
psql -X -q "$PGU/postgres" -c "ALTER DATABASE neuraops_restore_check SET timezone TO 'UTC'"
pg_restore --no-owner -d neuraops_restore_check "$OUT/neuraops-before-d8-$TS.dump"; echo "exit $?"
q "$PGU/neuraops_restore_check" "$OUT/checksums.sql" > "$OUT/checksums-restore.txt"
diff "$OUT/checksums-baseline.txt" "$OUT/checksums-restore.txt" && echo IDENTICAL
psql -X -tA "$PGU/neuraops_restore_check" -c "select count(*) from _prisma_migrations"      # 13
dropdb neuraops_restore_check
q "$DEV" "$OUT/sentinel.sql" | tee "$OUT/sentinel-2.txt"
```

| Expected | If not |
|---|---|
| Baseline equals the §5 table | If it differs, someone used the dev DB after 2026-11-28: the dry run (step 3) becomes **mandatory** (A2 cannot waive it), and the new values become the baseline. Say so in the report |
| `pg_restore` exit 0; `IDENTICAL`; 13 migrations | Stop. Do not migrate without a backup that restores |
| `sentinel-2` = `sentinel-1` (0 connections; same `rows_written`, `audit_rows`, `refresh_rows`) | Something wrote during the backup. The statistics can lag about a second, so re-read once; if it still differs, find the writer (step 1 failure actions) and repeat step 2 |

### 6.4 Step 3: dry run on a copy of this backup (A2: required unless the owner waives it)

```bash
createdb neuraops_rollout_dryrun
psql -X -q "$PGU/postgres" -c "ALTER DATABASE neuraops_rollout_dryrun SET timezone TO 'UTC'"
pg_restore --no-owner -d neuraops_rollout_dryrun "$OUT/neuraops-before-d8-$TS.dump"
COPY="$PGU/neuraops_rollout_dryrun";  COPYP="$COPY?schema=public"
DATABASE_URL="$COPYP" npx prisma migrate deploy
DATABASE_URL="$COPYP" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
q "$COPY" "$OUT/checksums.sql" | diff "$OUT/checksums-baseline.txt" - && echo IDENTICAL
DATABASE_URL="$COPYP" npm run production:link-history
DATABASE_URL="$COPYP" npm run production:link-history -- --apply --backup "$OUT/neuraops-before-d8-$TS.dump" --company $SHIVNERI
DATABASE_URL="$COPYP" npm run production:link-history -- --apply --backup "$OUT/neuraops-before-d8-$TS.dump" --company $SHIVNERI
q "$COPY" "$OUT/links.sql";  q "$COPY" "$OUT/reconcile.sql"
q "$COPY" "$OUT/checksums.sql" | diff "$OUT/checksums-baseline.txt" - && echo IDENTICAL
dropdb neuraops_rollout_dryrun
```

**Expected:**
- `deploy`: "All migrations have been successfully applied."
- `diff`: "No difference detected." (exit 0).
- Checksums `IDENTICAL`, both times.
- Dry run:
  - `Rajhans …: 305 machine entries, 305 product entries; already linked 0; exact matches to link 305; unmatched 0`;
  - `Shivneri …: 254 …; exact matches to link 254; unmatched 0`;
  - `Dry run: nothing was changed.`
- First apply: `Linked 254 product entries in total.` Second: `Linked 0 product entries in total.`
- `links.sql`: Rajhans `legacy | 305 | 0 | 0`; Shivneri `legacy | 254 | 254 | 254`.
- `reconcile.sql`: Rajhans 15 items, Shivneri 14 items, 0 mismatches each.

**Failure:** any difference is a **no-go** (§8). Drop the copy, leave `neuraops` untouched and report the output. `neuraops` is still unchanged at this point.

### 6.5 Step 4: last check before writing to `neuraops`

```bash
q "$DEV" "$OUT/sentinel.sql" | tee "$OUT/sentinel-4.txt"         # must equal sentinel-2
q "$DEV" "$OUT/checksums.sql" | diff "$OUT/checksums-baseline.txt" - && echo IDENTICAL
DATABASE_URL="$DEVP" npx prisma migrate status                    # exactly the 7 D8 migrations pending
```

If the sentinel moved, something wrote to `neuraops` after the backup. Stop, find the writer, and restart from step 2 with a new backup.

### 6.6 Step 5: migrate `neuraops` (the first write)

```bash
DATABASE_URL="$DEVP" npx prisma migrate deploy
DATABASE_URL="$DEVP" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
DATABASE_URL="$DEVP" npx prisma migrate status
psql -X -tA "$DEV" -c "select migration_name, checksum, finished_at is not null, rolled_back_at is null from _prisma_migrations where migration_name like '%\_d8\_%' order by 1"
q "$DEV" "$OUT/checksums.sql" | diff "$OUT/checksums-baseline.txt" - && echo IDENTICAL
q "$DEV" "$OUT/links.sql"
```

**Never** run `migrate dev`, `migrate reset` or `npm run db:migrate`.

**Expected:**
- "All migrations have been successfully applied."
- "No difference detected." (exit 0).
- "Database schema is up to date!"
- 7 rows, each `|t|t`, with checksums equal to §6.12. Prisma stores the SHA-256 of `migration.sql`, verified on the 13 applied migrations on 2026-11-28.
- Checksums `IDENTICAL`.
- Both companies `legacy`, linked 0.

| Failure | Action |
|---|---|
| `deploy` fails midway | Stop. Read `_prisma_migrations` (which one failed, `logs`). Do not use `migrate resolve` without the owner. Restore the step-2 backup (§7) |
| `diff` reports a difference, a checksum differs, or totals changed | Restore the step-2 backup (§7) and report |

### 6.7 Step 6: link Shivneri's history

```bash
DATABASE_URL="$DEVP" npm run production:link-history                       # dry run: as step 3
PGOPTIONS="$RO" pg_dump -Fc -f "$OUT/neuraops-before-d8-link-$TS.dump" "$DEV"
shasum -a 256 "$OUT/neuraops-before-d8-link-$TS.dump" | tee "$OUT/neuraops-before-d8-link-$TS.dump.sha256"
DATABASE_URL="$DEVP" npm run production:link-history -- --apply --backup "$OUT/neuraops-before-d8-link-$TS.dump" --company $SHIVNERI
DATABASE_URL="$DEVP" npm run production:link-history -- --apply --backup "$OUT/neuraops-before-d8-link-$TS.dump" --company $SHIVNERI
q "$DEV" "$OUT/links.sql"
psql -X -tA "$DEV" -c "select count(*) from audit_logs where action = 'production.history_linked'"
q "$DEV" "$OUT/checksums.sql" | diff "$OUT/checksums-baseline.txt" - && echo IDENTICAL
```

**Expected:**
- the dry run as in step 3 (254/0, 305/0);
- `Linked 254 product entries in total.`, then `Linked 0 product entries in total.`;
- `links.sql`: Shivneri `legacy | 254 | 254 | 254`, Rajhans `legacy | 305 | 0 | 0`;
- audit rows: **1**, written by the first apply for Shivneri (the second apply links nothing and writes none);
- checksums `IDENTICAL`;
- on the 254 rows, `updated_at` = the link time (O-1).

**Failure:** a count other than 254/0, or a checksum change:
1. unlink (§7);
2. re-check;
3. report.

If the link tool itself errors, nothing was linked for that company (one transaction per company).

### 6.8 Step 7: reconcile

1. **SQL (Claude, read-only):** `q "$DEV" "$OUT/reconcile.sql"`. Expect Rajhans 15 items / 1,287 movements / 0 mismatches and Shivneri 14 / 1,033 / 0.
2. **Start the backend on `neuraops`:** `npm run start:dev`, or `npm run build && npm start`.
   - The startup log may say "Granted … to … role(s)" only if the permission catalogue grew. **None is expected:** `neuraops` already holds the D8 permissions, most likely synced by the owner's dev app when it started on D8 code (65 permissions on 2026-11-28).
   - Check `select count(*) from permissions` = 65.
3. **[owner, UI] as each company's Company Admin:**
   - *Inventory › Reconciliation*: 0 mismatches;
   - *Data quality*: no `stock-unreconciled` or `stock-ledger-duplicate` findings;
   - *Run links*: Shivneri all linked, Rajhans unlinked by design;
   - production records, dashboard and report totals as before.

**Failure:** any mismatch or new finding → stop before step 8 and report. The data can still be restored (§7, row 2).

### 6.9 Step 8: Shivneri to `pilot` **[owner by default, A3]**

As Super Admin: *Companies › Shivneri › Production recording › Start the pilot*, with a reason (audited). Rajhans stays `legacy`.

**Claude verifies, read-only:**
- `q "$DEV" "$OUT/links.sql"` shows Shivneri `pilot` and Rajhans `legacy`;
- the latest `audit_logs` row for the switch names the Super Admin and the reason.

### 6.10 Step 9: pilot smoke check (A4)

- **A4 = read-only:** as Shivneri's Production Manager, open:
  - the production run entry (it loads);
  - production orders;
  - *Pilot readiness*: every check listed, pilot days **0 of 10**.

  Record nothing.
- **A4 = writes accepted:**
  - additionally record one run;
  - create and release one production order;
  - check stock, OEE and the order.

  These records are permanent: unified runs can be corrected, not deleted.

### 6.11 Step 10: close

1. `q "$DEV" "$OUT/checksums.sql"`, `links.sql`, `reconcile.sql` into `$OUT/after-*.txt`.
2. Record in `Memory.md` and `SESSION_HANDOFF.md`: the date, both backup files with their SHA-256, the checksums and the counts.
3. **[owner, A5]** Restart the dev app as it was (`npm run start:dev` in `Backend/`, `npx vite` in `Frontend/`).
4. Keep `$OUT` (git-ignored).

### 6.12 Migration file hashes (for P2 and step 5; recorded 2026-11-28)

| Migration | SHA-256 of `migration.sql` |
|---|---|
| `20261122140000_d8_run_link` | `5d75a86167e76bcfcd9b87c173684ef846fef79cda20ac96bb8aa8dbd9ea0c61` |
| `20261122150000_d8_unified_runs` | `c8ae806482a51294337c03ce5301881e5ecec384442b46c0dafdb134494824b3` |
| `20261122160000_d8_run_entry` | `811f1ba8535cf5ec97d139818c5c58e1372206bc282073f71715c5f1ee6f1f53` |
| `20261122170000_d8_corrections` | `0c437d6a2d6c8dce7457a276c57139c025c1009746f8409d378e4f5c2270cf8e` |
| `20261125100000_d8_production_orders` | `f41687244425cc3d4b29b0e63ae220d1b5370b811ae69278010b59bb30400571` |
| `20261126100000_d8_unified_mode` | `e7466f6b7dc9366407ef0a7ea1bae8b4602bb59d09c06f522c8ca18c7ee7e28d` |
| `20261126110000_d8_signoff_readiness` | `43b52f759a2d82a4c790bac39e846265f65c2e52c8e698b6893647f0d0aa0746` |

## 7. Rollback

| Point reached | Rollback |
|---|---|
| Before step 5 | Nothing changed on `neuraops`. Drop any scratch copy |
| After step 5 or 6, before anyone uses the new screens | **Restore the step-2 backup.** Stop every client first (step 1 checks: `other_connections` = 0), then:<br>`dropdb neuraops && createdb neuraops && psql -X -q "$PGU/postgres" -c "ALTER DATABASE neuraops SET timezone TO 'UTC'" && pg_restore --no-owner -d neuraops "$OUT/neuraops-before-d8-$TS.dump"`<br>Re-check: the checksums equal the baseline, and `_prisma_migrations` has 13 rows. `--no-owner` makes the restoring superuser the owner, as today. The dump's grants to `neuraops_app` are restored (rehearsed). Verify the `.sha256` before restoring.<br>**To undo step 6 alone:** `UPDATE product_productions SET production_id = NULL WHERE company_id = '6affee05e05fdade26204698';` (rehearsed). It does not restore `updated_at` (O-1) and leaves the `production.history_linked` audit row, which records that the link happened |
| After step 8, before use | The Super Admin moves Shivneri back to **Legacy** with a reason (audited) |
| After pilot use (runs, corrections, orders recorded) | **Only a backup restore.** Everything recorded after the backup is lost unless exported first. Moving back to Legacy hides the new screens but keeps the data |

There are no down-migrations. Prisma migrations run forward only.

## 8. Go / no-go

**Go only if:**
- the owner has approved Stage A explicitly, with the sub-choices A2–A5;
- P1–P4 pass;
- the freeze holds: 0 other connections, and the sentinel unchanged from step 2 to step 4;
- the backup restores and its checksums equal the baseline;
- the dry run (unless waived under A2) matches §3 and §4.

**No-go if:**
- `migrate status` lists anything other than the 7 migrations;
- a migration file hash differs from §6.12;
- `migrate diff` reports a difference;
- any checksum changes;
- the dry run is not 254 / 0 for Shivneri;
- anything writes to `neuraops` between the backup and the migration.

## 9. Re-verification on 2026-11-28 (read-only, no write to `neuraops`)

**Session:** `default_transaction_read_only=on`, `PGTZ=UTC`, as the superuser `yashkalange`. The read-only output is in the session scratchpad.

| Check (task item) | Result |
|---|---|
| 1. All seven D8 migrations present | Yes: the 7 folders of §3; their hashes are in §6.12. `neuraops` has 13 applied, none failed, no D8 column (`companies.production_recording_mode` absent), 79 tables |
| 2. The rehearsal matches the current migration set | Yes. The rehearsal ran at `a7c46a2`. `git diff a7c46a2 HEAD -- Backend/src Backend/prisma Backend/package.json` is empty: every later commit is docs only |
| 3. Preflight consistent with the rehearsal | Yes, with the gaps closed in §6: freeze commands, the connection and write sentinel, the link audit row, the startup permission sync, UTC on restored copies, migration hashes, and who does steps 8–9. The step-3 waiver became owner choice A2 |
| 4. Backup and restore documented | §6.3 and §7. The rehearsal backup `neuraops-stage-a-rehearsal-20261126-224109.dump` still verifies (SHA-256 `9b8ef6d1…8d3e1`). Stage A takes a new one |
| 5. Processes can be stopped safely | Three processes, all the owner's (§6.2): `nest start --watch` 55914, its `node dist/main` 72748 (:3000), Vite 5115 (:5173). The backend has no scheduler or background job, so stopping it interrupts only open requests |
| 6. The dev connection points to `neuraops` | `Backend/.env` `DATABASE_URL=postgresql://yashkalange@localhost:5432/neuraops?schema=public`, `DATABASE_APP_ROLE=neuraops_app` (role exists). The e2e suite uses `neuraops_test` and refuses names without "test" |
| 7. Nothing else writes during backup and migration | No crontab; launch agents only for the database servers and unrelated apps; no scheduler in `src/`. At the time of the check, 0 other connections to `neuraops`. **The dev app is still writing:** latest refresh-token rotation 2026-11-28 05:01 UTC (10:31 IST), 190 rows; `audit_logs` unchanged since 2026-11-26 17:11 UTC (114 rows). Hence the freeze and the sentinel |
| 8. Company IDs | Shivneri Polypack Pvt Ltd `6affee05e05fdade26204698` (ACTIVE); Rajhans Closures & Containers LLP `6affee0c7c677471213c2e57` (ACTIVE) |
| 9. Expected linking | Re-computed with the linker's rule (one machine and one product entry per day, shift, product and machine; equal total, scrap and rework): Shivneri **254 exact / 0 unmatched**, Rajhans 305 / 0, 0 product entries without a machine. The same result with the day taken in Asia/Kolkata (the linker's `dayKey`) or in UTC |
| 10. Rollback instructions | Accurate, now with: stop clients before `dropdb`; verify the dump hash; unlink leaves `updated_at` and the audit row (§7) |
| 11. Post-migration reconciliation and smoke tests | §6.8–§6.10 (SQL by Claude, UI by the owner). Stock ledger today: Shivneri 14 items / 1,033 movements / 0 mismatches, Rajhans 15 / 1,287 / 0 |
| Checksums | **Identical to §5** (559 / 29,065,873 / … / invoices 233 / 66,581,969.30). The ERP data has not changed since 2026-11-26 |
| Backend gate at `8343f1c` | typecheck, lint, format clean; unit 272/272; e2e 379/379 on `neuraops_test` |

**Side observation:**
- **The owner's dev backend runs D8 code against a database without the D8 schema** (built 2026-11-26 22:25).
- It has already synced the D8 permissions into `neuraops`: `production.signoff` is granted to the Company Admin and Production Manager roles of both companies.
- No ERP data changed, so this harms nothing.
- Screens that read D8 columns are expected to fail on the dev app until Stage A (not tested).

## 10. Execution record: Stage A on `neuraops`, 2026-11-28 (owner approval D8-A)

**Approval:** the owner approved D8-A on 2026-11-28 with the recommended sub-choices: A2 run the dry run, A3 the owner moves Shivneri to pilot, A4 read-only smoke checks, A5 the owner restarts the dev app.

**How it was run:**
- Claude ran every step from a clean `git worktree` at `69eb1fa`, the rehearsed code (P1: no change to `Backend/src`, `Backend/prisma` or `package.json` since `a7c46a2`). The release-scope work was uncommitted in the main tree, so a worktree kept P1 exact.
- The worktree was removed afterwards. Evidence and backups are in `Backend/backups/stage-a-20261128-122310/` (git-ignored).

| Step | Result |
|---|---|
| P1–P4 | Code unchanged; the 7 migration hashes equal §6.12; exactly the 7 D8 migrations pending; 138 GB free |
| 1 Freeze | The owner's dev app (`nest start --watch` 28019, `dist/main` 30159 on :3000, Vite 30916 on :5173, all restarted at 12:08–12:16 that day) stopped with SIGINT; ports free; 0 other connections |
| 2 Baseline and backup | Checksums **equal §5** (no data change since 2026-11-26). `neuraops-before-d8-20261128-122310.dump`, SHA-256 `45cc3dbd065f28b643a1915692a90beca6af34430512846fe715488db5c8153b`; restores IDENTICAL with 13 migrations; sentinel unchanged |
| 3 Dry run (A2) | Deploy OK; "No difference detected." (exit 0); checksums IDENTICAL twice; dry run 305/0 and 254/0; link 254 then 0; links and reconciliation as expected; copies dropped |
| 4 Last check | Sentinel unchanged, checksums IDENTICAL, 7 pending |
| 5 Migrate | `prisma migrate deploy`: "All migrations have been successfully applied."; "No difference detected."; "Database schema is up to date!"; 7 rows `\|t\|t` with the §6.12 checksums; data IDENTICAL; both companies legacy, 0 linked |
| 6 Link Shivneri | Dry run 305/0, 254/0. Second backup `neuraops-before-d8-link-20261128-122310.dump`, SHA-256 `ee3c8ead297d07604cb613fba3f5aad84b22b834a5f1c3c7cb7fe68553c67121`. Linked 254, then 0. Shivneri `legacy \| 254 \| 254 \| 254`; Rajhans `legacy \| 305 \| 0 \| 0`; 1 `production.history_linked` audit row; checksums IDENTICAL; 254 rows with `updated_at` = link time (O-1) |
| 7 Reconcile | SQL: Rajhans 15 items / 1,287 movements / 0 mismatches; Shivneri 14 / 1,033 / 0. The rehearsed backend booted on `neuraops`: no "Granted" or error lines; 65 permissions before and after. **[owner] UI checks (7.3) are open** |
| 8 Shivneri to pilot | **[owner, A3] open.** Shivneri is still `legacy` |
| 9 Smoke check | **A4 read-only; after step 8** |
| 10 Close | After-state files written (`after-*.txt`: checksums = baseline). **[owner, A5] restart the dev app** |

**What `neuraops` now holds:** 20/20 migrations, Shivneri's history linked, both companies `legacy`. The dev app's "column `product_productions.production_id` does not exist" error is fixed by step 5.

**Rollback (§7):**
- before pilot use, restore `neuraops-before-d8-link-…` (undo the link) or `neuraops-before-d8-…` (undo the migrations);
- after pilot use, rollback is a backup restore and loses the pilot data.

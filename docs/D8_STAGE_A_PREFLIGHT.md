# D8 Stage A — preflight report

**Prepared:** 2026-11-26.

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

## 6. Stage A commands (run from `Backend/` only after approval)

```bash
export PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH
DEV="postgresql://$USER@localhost:5432/neuraops"          # no ?schema for psql/pg_dump
DEVP="$DEV?schema=public"                                  # for Prisma
SHIVNERI=6affee05e05fdade26204698
TS=$(date +%Y%m%d-%H%M%S)
```

1. **Approval and freeze.** Get the owner's go-ahead, then stop the dev backend and frontend.
2. **Backup and verify the restore.**
   ```bash
   pg_dump -Fc -f backups/neuraops-before-d8-$TS.dump "$DEV"
   createdb neuraops_restore_check && pg_restore --no-owner -d neuraops_restore_check backups/neuraops-before-d8-$TS.dump
   psql -X -tA "postgresql://$USER@localhost:5432/neuraops_restore_check" -f <checksum queries>   # must equal §5
   dropdb neuraops_restore_check
   ```
3. **Dry run on a copy.**
   ```bash
   createdb neuraops_rollout_dryrun && pg_restore --no-owner -d neuraops_rollout_dryrun backups/neuraops-before-d8-$TS.dump
   ```
   Then run steps 4–6 below against it, with `COPY="postgresql://$USER@localhost:5432/neuraops_rollout_dryrun"`. Expect:
   - 7 migrations applied, no drift;
   - checksums identical;
   - 254 linked;
   - a second run links 0.

   Afterwards `dropdb neuraops_rollout_dryrun`. **Stop if anything differs.**
4. **Checksums before:** run the queries in §5 against `$DEV` and save the output.
5. **Migrate.**
   ```bash
   DATABASE_URL="$DEVP" npx prisma migrate status    # exactly the 7 migrations of §3
   DATABASE_URL="$DEVP" npx prisma migrate deploy
   DATABASE_URL="$DEVP" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code   # "No difference detected."
   ```
   Then re-run the checksums: they must be identical. **Never** `migrate dev` or `migrate reset`.
6. **Link Shivneri's history.**
   ```bash
   DATABASE_URL="$DEVP" npm run production:link-history                  # dry run: Shivneri 254 / 0 unmatched, Rajhans 305 / 0
   pg_dump -Fc -f backups/neuraops-before-d8-link-$TS.dump "$DEV"
   DATABASE_URL="$DEVP" npm run production:link-history -- --apply --backup backups/neuraops-before-d8-link-$TS.dump --company $SHIVNERI
   ```
   Expect `linked 254`. Re-running links 0. Checksums must be identical.
   ```sql
   select c.name, count(pp.production_id) from product_productions pp join companies c on c.id = pp.company_id group by 1;
   -- Shivneri 254, Rajhans 0
   ```
7. **Reconcile.** Start the backend on `neuraops`, then as each company's Company Admin check:
   - `/inventory/reconciliation` shows 0 mismatches;
   - *Data quality* shows no new findings;
   - *Run links* shows Shivneri all linked and Rajhans unlinked by design;
   - the production records, dashboard and report totals are unchanged.
8. **Pilot, Shivneri only.** As Super Admin, open *Companies › Shivneri › Production recording*, choose *Start the pilot* and give a reason (audited). Rajhans stays legacy.
9. **Pilot smoke check** as Shivneri's Production Manager:
   - record one run on the production run entry;
   - create and release a production order;
   - check stock, OEE and the order;
   - open *Pilot readiness*: every check is listed; pilot days are 0 of 10.
10. **Record** the dates, backup files, checksums and counts in `Memory.md` and `SESSION_HANDOFF.md`.

## 7. Rollback

| Point reached | Rollback |
|---|---|
| Before step 5 | Nothing changed on `neuraops`. |
| After step 5 or 6, before anyone uses the new screens | Restore the step 2 backup: `dropdb neuraops && createdb neuraops && pg_restore --no-owner -d neuraops backups/neuraops-before-d8-$TS.dump`, then `ALTER DATABASE neuraops SET timezone TO 'UTC'` and re-check the checksums against §5. To undo step 6 alone: `UPDATE product_productions SET production_id = NULL WHERE company_id = '6affee05e05fdade26204698';` (rehearsed). |
| After step 8, before use | The Super Admin moves Shivneri back to **Legacy** with a reason (audited). |
| After pilot use (runs, corrections, orders recorded) | **Only a backup restore.** Everything recorded after the backup is lost unless exported first. Moving back to Legacy hides the new screens but keeps the data. |

There are no down-migrations. Prisma migrations run forward only.

## 8. Go / no-go

**Go only if:**
- the owner has approved Stage A explicitly;
- the backup restores and its checksums equal §5;
- the copy dry run matches §3 and §4.

**No-go if:**
- `migrate status` lists anything other than the 7 migrations;
- `migrate diff` reports a difference;
- any checksum changes;
- the dry run is not 254 / 0 for Shivneri.

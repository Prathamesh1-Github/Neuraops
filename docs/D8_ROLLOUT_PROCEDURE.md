# D8 rollout procedure (dev database `neuraops`)

> **History.** The application now runs on MongoDB again: see [docs/MONGODB.md](MONGODB.md). Commands and database details below describe the PostgreSQL version.

**Status:** prepared on 2026-11-25; the first six migrations rehearsed on a copy on 2026-11-26; the seventh (`d8_signoff_readiness`, added after the owner's 2026-11-26 decision) verified on a fresh database and the test database, and rehearsed on the copy in step 3. Preflight: [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md). **Not executed against `neuraops`.** Every step that writes to `neuraops` needs the owner's explicit approval first.

The rollout has two stages, each approved separately by the owner:
- **Stage A, pilot:** apply the seven pending D8 migrations, link Shivneri's history, and move Shivneri (only) to `pilot`. Rajhans stays `legacy`.
- **Stage B, unified:** at least 10 production days later, once every pilot check passes, the Production Manager signs off and the Super Admin moves Shivneri to `unified`.

## What changes

| Migration | Effect on existing data |
|---|---|
| `20261122140000_d8_run_link` | adds `product_productions.production_id` (NULL) + link triggers |
| `20261122150000_d8_unified_runs` | adds the company recording mode (default `legacy` for every company) + `production_run_submissions` |
| `20261122160000_d8_run_entry` | adds `productions.recorded_via` (`machine_entry` for every existing row; immutable) + no-delete triggers for unified runs |
| `20261122170000_d8_corrections` | adds `superseded_at/by` (NULL) + `production_corrections` + freeze triggers |
| `20261125100000_d8_production_orders` | adds production orders, order history and overruns + `production_order_id` (NULL) on both run tables |
| `20261126100000_d8_unified_mode` | adds `production_pilot_signoffs` and triggers that act only for a company in `unified` mode (none until stage B), plus the mode-move guard and the two slice 5 rules (orders for pilot/unified companies; a correction keeps the run's order) |
| `20261126110000_d8_signoff_readiness` | adds `production_pilot_signoffs.operational_readiness` (the table is empty on `neuraops`) and requires it, with the no-critical-defects confirmation, for the move to unified |

All seven are additive. No existing quantity, stock level, stock movement, OEE figure, money amount or finance record changes. The only data change in the whole procedure is step 6, which sets the history link on exact one-to-one matches.

## Rehearsal on a copy (2026-11-26, the first six migrations)

- A copy of `neuraops`, taken with a read-only `pg_dump` and restored into `neuraops_rollout_dryrun`, was used.
- **Copy contents:** 13 migrations; 559 machine entries and 559 product entries; 2,320 stock movements; 233 invoices.
- **Migrations:** `prisma migrate deploy` applied the 6 migrations. `prisma migrate diff` then reported no difference.
- **Checksums before and after migrating were identical:** entries, units, scrap, rework, good units, OEE, material cost, stock movements and balances, product and raw-material stock, finance and invoices.
- **Linker dry run:** Rajhans 305 and Shivneri 254 exact matches, 0 unmatched.
- **Linker apply** (`--company <Shivneri>`, after a `pg_dump` backup): 254 linked, Rajhans untouched (0 of 305).
  - Every product entry was identical row by row (md5 over id, material cost and quantities matched the original).
  - The floating-point `sum(material_cost)` changed in the 8th decimal place only (…700000025 → …699999966), because updated rows are summed in a different order. The checksum queries below now use exact `numeric` sums.
- **Mode guards on real data:** the database refused `legacy → unified`, and refused `pilot → unified` without a sign-off (tested inside a rolled-back transaction).
- **Rollback 1:** restoring the pre-migration dump into a new DB gave 13 migrations, no D8 tables and identical checksums.
- **Rollback 2:** unlinking Shivneri's history (`UPDATE … SET production_id = NULL`) works, tested inside a rolled-back transaction.
- **Covered by tests instead of the copy:** the steps not rehearsed on the copy (the Super Admin mode switch, unified runs, orders, corrections, sign-off, unified mode) are covered by the e2e suite (`production-unified-mode` and the earlier D8 suites) and by the browser walkthrough on throwaway databases.

## Procedure

Run from `Backend/`. `$DEV` is the `neuraops` URL from `Backend/.env`. Stop at any failed check.

1. **Approval and freeze.** Get the owner's go-ahead. Stop the dev backend, so nobody writes during the rollout.
2. **Backup.**
   ```bash
   pg_dump -Fc -f backups/neuraops-before-d8-$(date +%Y%m%d-%H%M%S).dump "$DEV"
   ```
   **Verify the backup.** Restore it into a scratch DB (`createdb neuraops_restore_check && pg_restore --no-owner -d neuraops_restore_check <file>`), compare the checksums (the queries below) with `neuraops`, then drop the scratch DB.
3. **Dry run on a copy.** Restore the same backup into `neuraops_rollout_dryrun` and run steps 4–7 against it with `DATABASE_URL` pointing at the copy. Compare the checksums before and after. Drop the copy afterwards.
4. **Checksums before.** Save the output of the checksum queries for `neuraops`:
   ```sql
   -- numeric sums: exact, independent of row order (double precision sums are not)
   select 'productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(oee::numeric) from productions
   union all select 'product_productions', count(*), sum(total_units_produced::numeric), sum(scrap_units::numeric), sum(rework_units::numeric), sum(good_units_produced::numeric), sum(material_cost::numeric) from product_productions
   union all select 'stock_movements', count(*), sum(quantity::numeric), sum(coalesce(balance_after,0)::numeric), 0, 0, 0 from stock_movements
   union all select 'products', count(*), sum(current_stock::numeric), 0, 0, 0, 0 from products
   union all select 'raw_materials', count(*), sum(current_stock_level::numeric), 0, 0, 0, 0 from raw_materials
   union all select 'finances', count(*), sum(raw_material_cost::numeric), 0, 0, 0, 0 from finances
   union all select 'invoices', count(*), sum(total_amount::numeric), 0, 0, 0, 0 from invoices;
   ```
5. **Migrate.**
   ```bash
   DATABASE_URL="$DEV" npx prisma migrate status
   DATABASE_URL="$DEV" npx prisma migrate deploy
   DATABASE_URL="$DEV" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```
   - `status` must list exactly the 7 migrations above;
   - `diff` must report no difference;
   - **never** use `migrate dev` or `migrate reset`.

   Then compare checksums: they must be identical.
6. **Link Shivneri's history** (pilot company only).
   - **Dry run first:**
     ```bash
     DATABASE_URL="$DEV" npm run production:link-history
     ```
     Expect 0 unmatched. If anything is unmatched, stop and review it on the *Run links* page.
   - **Then take a fresh backup and apply:**
     ```bash
     pg_dump -Fc -f backups/neuraops-before-d8-link-$(date +%Y%m%d-%H%M%S).dump "$DEV"
     DATABASE_URL="$DEV" npm run production:link-history -- --apply --backup <that file> --company <Shivneri company id>
     ```
   - Checksums must be identical. Linked count = Shivneri's product entries.
7. **Post-migration reconciliation.** Start the backend on `neuraops` and check, as a Company Admin of each company:
   - `/inventory/reconciliation` shows 0 mismatches;
   - *Data quality* shows no new findings;
   - *Run links* shows Shivneri all linked and Rajhans unlinked by design;
   - the production records, dashboard and reports show the same totals as before.
8. **Pilot activation, one company.** As Super Admin, open *Companies › Shivneri › Production recording*, move it to **Pilot** and give the reason. This is audited (`company.production_recording_mode_changed`). Rajhans stays **Legacy**.
9. **Pilot smoke check** on `neuraops`, as Shivneri's Production Manager. Record one run on the run entry screen, create and release a production order, and check the order, stock and OEE. Every one of these steps is covered by the browser walkthrough.
10. **Record** the dates, backup file names, checksums and linked counts in `Memory.md` and `SESSION_HANDOFF.md`.

## Stage B — pilot exit and unified mode (separate owner approval)

Owner decision 2026-11-25. Shivneri only, at least 10 production days after step 8.

11. **Pilot operation.** Shivneri records every machine run on the production run entry. Anything entered with the old daily entries is either linked (exact matches, with the link tool) or fixed and re-entered as a run, so that *Run links* is clear.
12. **Daily check.** On *Production › Pilot readiness*, every check shows its result and counts:
    1. 10 production days with unified runs;
    2. no unresolved unlinked entries;
    3. the stock ledger reconciles;
    4. no production-to-stock discrepancies;
    5. corrections have complete audit history;
    6. quantities, OEE and the stock ledger reconcile;
    7. no high-severity production data-quality finding;
    8. the sign-off.

    Fix the cause of any failing check; never edit data by hand.
13. **Backup** (as in step 2) and verify it.
14. **Sign-off.** Shivneri's Production Manager reviews the report and signs it off on the same page, with a note and the attestation that no critical workflow defect is open. Refused unless checks 0–6 pass. The sign-off is stored with the report and audited.
15. **Switch.** The Super Admin opens *Companies › Shivneri › Production recording*, checks the pilot verification panel, and chooses **Move to unified** with a reason.
    - The server runs every check again in the same transaction, while production writes are held by the recording-mode lock.
    - It refuses (409, naming the failing checks) if any fails.
    - The database refuses unified without a sign-off from the current pilot.
    - The change is audited with the checks and the sign-off.
16. **Unified smoke check** as Shivneri's Production Manager:
    - the machine daily entry shows "Recorded with the production run entry";
    - the product daily entry lists only products not made on a machine;
    - a run saves on the run entry;
    - Production records, reports, the dashboard and `/inventory/reconciliation` (0 mismatches) are as before.
17. **Record** the date, the sign-off and the audit entry in `Memory.md` and `SESSION_HANDOFF.md`.

## Rollback

| When | How |
|---|---|
| After step 5 or 6, before anyone uses the new screens | Restore the step 2 backup (`dropdb neuraops && createdb neuraops && pg_restore --no-owner -d neuraops <backup>`), or, for step 6 alone, unlink: `UPDATE product_productions SET production_id = NULL WHERE company_id = '<Shivneri>'` (rehearsed). |
| Unified mode, before or after use | The Super Admin moves the company **back to pilot** with a reason (audited): the old daily entries reopen; nothing recorded is changed or lost. A later move to unified needs a new sign-off. |
| After pilot use (unified runs, corrections, orders) | **Only a backup restore.** Unified runs, corrections and orders are protected by DB triggers and FKs and cannot be undone piecemeal. Everything recorded after the backup is lost: export it first or re-enter it. Moving the company back to **Legacy** through the Super Admin screen hides the new screens but keeps the data. |

There are no down-migrations. Prisma migrations run forward only, and dropping the D8 objects by hand would also drop the audit trail they hold. The supported rollback is the verified backup.

## Not part of this rollout

- **Rajhans** stays legacy until Shivneri has been unified successfully; its own pilot is a separate approval.
- The demo generator still records Shivneri through the old daily entries.

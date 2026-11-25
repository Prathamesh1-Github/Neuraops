# D8 rollout procedure (dev database `neuraops`)

**Status:** prepared and rehearsed on a copy on 2026-11-25. **Not executed against `neuraops`.** Every step that writes to `neuraops` needs the owner's explicit approval first.

Scope: apply the five pending D8 migrations, link Shivneri's history, and move Shivneri (only) to `pilot`. Rajhans stays `legacy`. `unified` mode stays refused (see *Not part of this rollout*).

## What changes

| Migration | Effect on existing data |
|---|---|
| `20261122140000_d8_run_link` | adds `product_productions.production_id` (NULL) + link triggers |
| `20261122150000_d8_unified_runs` | adds the company recording mode (default `legacy` for every company) + `production_run_submissions` |
| `20261122160000_d8_run_entry` | adds `productions.recorded_via` (`machine_entry` for every existing row; immutable) + no-delete triggers for unified runs |
| `20261122170000_d8_corrections` | adds `superseded_at/by` (NULL) + `production_corrections` + freeze triggers |
| `20261125100000_d8_production_orders` | adds production orders, order history and overruns + `production_order_id` (NULL) on both run tables |

All five are additive. No existing quantity, stock level, stock movement, OEE figure, money amount or finance record changes. The only data change in the whole procedure is step 6, which sets the history link on exact one-to-one matches.

## Rehearsal on a copy (2026-11-25)

- A copy of `neuraops`, taken with a read-only `pg_dump` and restored into `neuraops_rollout_dryrun`, was used.
- **Copy contents:** 13 migrations; 559 machine entries and 559 product entries; 2,320 stock movements.
- **Migrations:** `prisma migrate deploy` applied the 5 migrations. `prisma migrate diff` then reported no difference.
- **Checksums before and after migrating were identical.** They covered entries, units, scrap, rework, good units, OEE, material cost, stock movements and balances, product and raw-material stock, finance and invoices.
- **Linker dry run:** Rajhans 305 and Shivneri 254 exact matches, 0 unmatched.
- **Linker apply** (`--company <Shivneri>`, after a `pg_dump` backup with 84 table-data entries): 254 linked, Rajhans untouched (0 of 305). **Checksums identical.** A second run linked 0 (idempotent).
- **Rollback 1:** restoring the pre-migration dump into a new DB gave 13 migrations, no D8 tables and identical checksums.
- **Rollback 2:** unlinking Shivneri's history (`UPDATE … SET production_id = NULL`) works, tested inside a rolled-back transaction.
- **The steps not rehearsed on the copy** (the Super Admin mode switch, unified runs, orders, corrections) are covered by the browser walkthrough: 82/82 on throwaway databases.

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
   select 'productions', count(*), sum(total_units_produced), sum(scrap_units), sum(rework_units), sum(good_units_produced), sum(oee) from productions
   union all select 'product_productions', count(*), sum(total_units_produced), sum(scrap_units), sum(rework_units), sum(good_units_produced), sum(material_cost) from product_productions
   union all select 'stock_movements', count(*), sum(quantity), sum(coalesce(balance_after,0)), 0, 0, 0 from stock_movements
   union all select 'products', count(*), sum(current_stock), 0, 0, 0, 0 from products
   union all select 'raw_materials', count(*), sum(current_stock_level), 0, 0, 0, 0 from raw_materials
   union all select 'finances', count(*), sum(raw_material_cost), 0, 0, 0, 0 from finances;
   ```
5. **Migrate.**
   ```bash
   DATABASE_URL="$DEV" npx prisma migrate status
   DATABASE_URL="$DEV" npx prisma migrate deploy
   DATABASE_URL="$DEV" npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
   ```
   - `status` must list exactly the 5 migrations above;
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

## Rollback

| When | How |
|---|---|
| After step 5 or 6, before anyone uses the new screens | Restore the step 2 backup (`dropdb neuraops && createdb neuraops && pg_restore --no-owner -d neuraops <backup>`), or, for step 6 alone, unlink: `UPDATE product_productions SET production_id = NULL WHERE company_id = '<Shivneri>'` (rehearsed). |
| After pilot use (unified runs, corrections, orders) | **Only a backup restore.** Unified runs, corrections and orders are protected by DB triggers and FKs and cannot be undone piecemeal. Everything recorded after the backup is lost: export it first or re-enter it. Moving the company back to **Legacy** through the Super Admin screen hides the new screens but keeps the data. |

There are no down-migrations. Prisma migrations run forward only, and dropping the D8 objects by hand would also drop the audit trail they hold. The supported rollback is the verified backup.

## Not part of this rollout (needs a separate owner decision)

- **Moving any company to `unified`.** The API refuses it until the pilot verification checks exist (slice 2 decision).
- **The criteria for leaving the pilot.** Plan §6 *proposes* 10 working days and "no correction backlog". The owner has not confirmed these.
- **Rajhans** stays legacy until Shivneri passes.

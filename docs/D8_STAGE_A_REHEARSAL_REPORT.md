# D8 Stage A rehearsal report

**Run:** 2026-11-26, 22:41–22:50 IST, on a restored copy of the dev database.
**Code:** `feature/operations-intelligence` at `a7c46a2`.
**Result:** every Stage A expectation in [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §3, §4, §5 and §8 was met on the copy.

**Stage A itself was not executed.**
- `neuraops` received no migration, no link, no mode change and no write from this session.
- The only access to `neuraops` was:
  - read-only `SELECT`s, with `default_transaction_read_only=on`;
  - one read-only `pg_dump`, taken at the owner's request (2026-11-26 brief, objective 3).
- Stage A still needs the owner's separate, explicit approval.

## 1. Summary

| Check | Expected (preflight) | Rehearsal | Result |
|---|---|---|---|
| Backup of `neuraops` restores | yes | restored into `neuraops_restore_check`, `pg_restore` exit 0 | ✅ |
| Backup ↔ source, every table | identical | MD5 over every row of all 79 tables identical; §5 checksums identical | ✅ |
| Backup file integrity | — | SHA-256 recorded and re-verified before each restore | ✅ |
| `migrate status` before | exactly the 7 D8 migrations | exactly the 7 | ✅ |
| `migrate deploy` | 7 applied | "All migrations have been successfully applied"; 20 rows in `_prisma_migrations`, all finished, none rolled back | ✅ |
| `migrate diff` after | no difference | "No difference detected.", exit 0 | ✅ |
| Existing data after migrating | unchanged | 78 data tables identical row by row on their original columns; §5 checksums identical. Only `_prisma_migrations` changed (13 → 20 rows) | ✅ |
| Recording modes | every company `legacy` | Shivneri `legacy`, Rajhans `legacy` | ✅ |
| Linker dry run, Shivneri | 254 exact, 0 unmatched | 254 exact, 0 unmatched | ✅ |
| Linker dry run, Rajhans | 305 / 0, not linked | 305 / 0, not linked | ✅ |
| Linker apply, Shivneri only | 254 linked | 254 linked; 254 distinct runs; 0 field mismatches | ✅ |
| Second apply | 0 linked | 0 linked | ✅ |
| Rajhans after link | 0 linked, `legacy` | 0 of 305 linked, `legacy` | ✅ |
| Checksums after link | identical | identical | ✅ |
| Stock reconciliation (API) | 0 mismatches | Shivneri 14/14 and Rajhans 15/15 items reconciled | ✅ |
| A11 stock data-quality checks (API) | no findings | `stock-unreconciled` 0 and `stock-ledger-duplicate` 0 for both companies | ✅ |
| Rollback by restore | 13 migrations, identical data | proven by the restore check (79 tables identical, 13 migrations, no D8 tables) | ✅ |
| Rollback by unlink | works | `UPDATE … SET production_id = NULL` for Shivneri → 0 linked, then rolled back → 254 | ✅ |
| DB guard `legacy → unified` | refused | refused for both companies: *"production recording moves only legacy ⇄ pilot ⇄ unified (not legacy to unified)"* (rolled back) | ✅ |

**Not rehearsed, on purpose:** step 8 (Shivneri to `pilot`) and step 9 (pilot smoke check). The brief says not to change company recording modes. The pilot switch, unified runs, orders, corrections and sign-off are covered instead by:
- the e2e suite (`production-unified-mode` and the other D8 suites, 379/379 on 2026-11-26);
- the browser walkthrough, which switches a throwaway copy to pilot.

## 2. Backup

| Item | Value |
|---|---|
| Source | `neuraops` on `localhost:5432`, PostgreSQL 18.6, time zone UTC |
| State before | 13 migrations (last `20261122130000_five_s_audits`); none failed; no D8 objects; no connection open |
| Command | `PGOPTIONS='-c default_transaction_read_only=on' pg_dump -Fc -f backups/neuraops-stage-a-rehearsal-20261126-224109.dump neuraops` |
| File | `Backend/backups/neuraops-stage-a-rehearsal-20261126-224109.dump` (git-ignored), 661,139 bytes, custom format, gzip, 815 TOC entries, 79 tables with data |
| SHA-256 | `9b8ef6d19b12c2954d76dd4d875a7e0dd45e1a35701f734fc0e1d56eace8d3e1` (`shasum -a 256 -c` OK before each restore) |

### Checksums (preflight §5 queries, exact `numeric` sums)

They are identical on:
- `neuraops` (read before the dump);
- the restored backup;
- the rehearsal copy before migrating, after migrating and after linking;
- `neuraops` again at the end of the session.

| Table | Rows | Sum 1 | Sum 2 | Sum 3 | Sum 4 | Sum 5 |
|---|---|---|---|---|---|---|
| productions | 559 | 29,065,873 | 267,280 | 128,236 | 28,798,593 | 38,483.23 |
| product_productions | 559 | 29,065,873 | 267,280 | 128,236 | 28,798,593 | 61,903,794.70 |
| stock_movements | 2,320 | 2,132,197.72 | 169,333,131.18 | | | |
| products | 11 | 2,086,589 | | | | |
| raw_materials | 12 | 41,067.72 | | | | |
| finances | 3 | 28,602,979.69 | | | | |
| invoices | 233 | 66,581,969.30 | | | | |

They equal the preflight's §5 table exactly, so the business data has not changed since 2026-11-26 morning.

### Row-level comparison (stronger than §5)

**What it computes:** for every table, `md5(string_agg(row::text, '\n' ORDER BY row::text))`, with the session time zone set to UTC.

**Source ↔ restored backup:** all 79 tables are identical.

**Pitfall found:** restoring into a database without `ALTER DATABASE … SET timezone TO 'UTC'` renders `timestamptz` columns in the server's zone (Asia/Kolkata), and every row hash then differs. Stage A's restore step must keep the `ALTER DATABASE … timezone` line (already in preflight §7). Compare with `PGTZ=UTC`.

## 3. Migrations on the copy (`neuraops_stagea_rehearsal`)

**Commands** (from `Backend/`, `DATABASE_URL` pointing at the copy):
```bash
npx prisma migrate status   # 7 pending: d8_run_link … d8_signoff_readiness
npx prisma migrate deploy   # All migrations have been successfully applied.
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code   # No difference detected. (exit 0)
npx prisma migrate status   # Database schema is up to date!
```

**Migration history after deploy:** 20 rows. Every one is finished and none is rolled back, with `applied_steps_count = 1`:
- the 13 already on `neuraops`;
- then `20261122140000_d8_run_link`, `20261122150000_d8_unified_runs`, `20261122160000_d8_run_entry`, `20261122170000_d8_corrections`, `20261125100000_d8_production_orders`, `20261126100000_d8_unified_mode` and `20261126110000_d8_signoff_readiness`.

### Schema verification

| Object | Found |
|---|---|
| Tables | 79 → 85. New: `production_run_submissions`, `production_corrections`, `production_orders`, `production_order_events`, `production_order_overruns`, `production_pilot_signoffs`. Each has RLS enabled, RLS forced and one tenant policy |
| `companies.production_recording_mode` | `NOT NULL DEFAULT 'legacy'`. Both companies `legacy` |
| `productions.recorded_via` | `NOT NULL DEFAULT 'machine_entry'`. All 559 rows `machine_entry` |
| `productions` / `product_productions`: `superseded_at`, `superseded_by_id`, `production_order_id`; `product_productions.production_id` | nullable; all NULL before the link |
| Triggers (non-internal) | 29 → 50 |
| RLS policies | 58 → 64 |
| D8 tables | all empty (submissions, corrections, orders, sign-offs) |

### Existing data after migrating

- **Method:** the hash of every pre-existing table, over its original columns only (the column lists read from `neuraops`).
- **Compared:** the restored backup with the migrated copy.
- **Result:** all 78 data tables are identical. The only difference is `_prisma_migrations` (13 → 20 rows).
- **Conclusion:** the migrations add columns and objects and change no existing value.

## 4. History link (Shivneri only)

| Step | Output |
|---|---|
| Dry run | `Rajhans …: 305 machine entries, 305 product entries; already linked 0; exact matches to link 305; unmatched 0`<br>`Shivneri …: 254 machine entries, 254 product entries; already linked 0; exact matches to link 254; unmatched 0`<br>`Dry run: nothing was changed.` |
| Backup required by the tool | `pg_dump` of the copy (scratch), SHA-256 `75d54f43…f77453` |
| `--apply --backup … --company 6affee05e05fdade26204698` | `linked 254` · `Linked 254 product entries in total.` |
| Second `--apply` | `already linked 254; exact matches to link 0; unmatched 0` · `Linked 0 product entries in total.` |
| Linked counts | Shivneri 254 of 254, Rajhans 0 of 305 |
| Link integrity | 254 linked rows → 254 distinct runs. 0 links whose company, date, shift, total, scrap or rework differ from the run |
| Modes after | Shivneri `legacy`, Rajhans `legacy` (no mode was changed) |
| Checksums | identical to §2 |

**Observation O-1 (new, not a defect):**
- **What happens:** the link writes through Prisma, so `product_productions.updated_at` becomes the link time on the 254 linked rows. A column-by-column comparison of all 559 rows shows that `updated_at` and `production_id` are the only columns that change.
- **Effect:** the API returns `updatedAt` on product entries, but no calculation, report or screen reads it.
- **Earlier evidence:** the 2026-11-26 morning rehearsal hashed id, material cost and quantities only, so it did not show this.
- **Consequence:** the preflight's "row by row identical" is accurate for those columns. Its §4 expectation now says that `updated_at` also changes.

## 5. Stock reconciliation and A11 on the migrated, linked copy

**Setup:**
- the backend at `a7c46a2`, compiled into a scratch folder (the repo's `dist/` was not touched);
- run against the copy on port 3310, with email disabled;
- called as each company's Company Admin with a short-lived access token, signed with the scratch server's own throw-away secret. No password was read or changed.

| Company | `GET /inventory/reconciliation` | A11 `stock-unreconciled` | A11 `stock-ledger-duplicate` | Other data-quality findings (90 days, pre-existing, informational) |
|---|---|---|---|---|
| Shivneri | 14 items, 14 reconciled, 0 mismatches | 0 of 14 | 0 of 14 | `order-overdue` 1 |
| Rajhans | 15 items, 15 reconciled, 0 mismatches | 0 of 15 | 0 of 15 | `order-overdue` 1, `price-master-vs-last-purchase` 1 |

The same SQL rule read on `neuraops` directly (read-only) also gives:
- Shivneri 14 items and 1,033 movements, 0 mismatches;
- Rajhans 15 items and 1,287 movements, 0 mismatches.

**A11 on seeded defects.** The checks were run again after seeding legacy-style defects into the disposable copy as the database owner, as the A11 e2e suite does. The seeded defects:
1. +50 kg on `RM-MB-WHT` without a movement;
2. 40 kg on a new material with no movement;
3. GRN `GRN-202611-006`'s receipt movement for `PK-BAG-CAP` recorded twice.

The results are in [STABILISATION_VERIFICATION_REPORT.md](STABILISATION_VERIFICATION_REPORT.md) §5: all three causes and the duplicate were reported with real document numbers; Rajhans was unaffected; nothing was repaired.

## 6. Rollback rehearsal

| Path | Result |
|---|---|
| Restore the backup | Done twice (`neuraops_restore_check`): 13 migrations, no D8 tables, every table identical to the source |
| Unlink Shivneri (`UPDATE product_productions SET production_id = NULL WHERE company_id = '6affee05…'`) | 254 → 0 inside a transaction, rolled back → 254 |
| DB mode guard | `legacy → unified` refused for both companies |

## 7. What Stage A on `neuraops` needs (unchanged procedure, two additions)

The procedure stays [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §6, with two additions from this rehearsal:

1. **Freeze first: the dev app is live.**
   - During this session a dev backend (`nest start --watch`, port 3000) and Vite (port 5173) were running against `neuraops`, and a browser session was signed in.
   - `neuraops` received writes after the backup:
     - `audit_logs` +1 (a failed sign-in at 22:41:19 IST, reason `unknown_email`);
     - `refresh_tokens` +2 (rotations of Rohan's session).
   - No ERP table changed.
   - Stop both servers and sign out before step 2. Otherwise the backup is not the state that gets migrated.
2. **Compare in UTC.** Set `PGTZ=UTC`, or the database time zone, on every restored copy before comparing row hashes.

**Re-use of this rehearsal:**
- The backup above is not the Stage A backup. Stage A takes a new one after the freeze (step 2).
- If the §5 checksums still equal the table in §2 on that day, this rehearsal stands for step 3. Otherwise repeat it with the new backup. It takes about 15 minutes with the commands in §3–§4.

**Expected on `neuraops`:** 7 migrations; no diff; identical checksums; 254 linked for Shivneri; 0 on the second apply; Rajhans 0 and `legacy`; 0 reconciliation mismatches; no A11 stock findings.

## 8. Clean-up

- **Dropped:** the scratch databases `neuraops_restore_check`, `neuraops_link_before` and `neuraops_stagea_rehearsal`.
- **Kept** (git-ignored, for the owner): `Backend/backups/neuraops-stage-a-rehearsal-20261126-224109.dump`.
- **Raw logs** (session scratchpad, not in git): migrate status/deploy/diff output, linker output, per-table hashes and the API check output.

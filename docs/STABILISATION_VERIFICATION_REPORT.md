# Final stabilisation verification (after A8, A11 and the GST contract)

**Run:** 2026-11-26 22:39 IST (gates, suites, live checks), browser walkthrough 2026-11-28 10:33 IST (see §6).
**Code:** `feature/operations-intelligence` at `a7c46a2` (no code changed by this verification).
**Purpose:** confirm, before any new development, that A8 (`7f7a35e`) and A11 (`0f85ec6`) hold:
- in the full test suite;
- live, against a restored copy of the real dev data.

**Assertion integrity:**
- No test, assertion, fixture or source file was changed.
- `git diff a7c46a2 -- Backend/src Backend/test Frontend/src Frontend/scripts` is empty.
- The live checks in §4–§5 are new scripts in the session scratchpad. They only add evidence and replace no test.

## 1. Summary

| # | Requirement | Result | Evidence |
|---|---|---|---|
| 1 | Full browser walkthrough | ✅ run on 2026-11-28 10:33 IST (two earlier attempts stopped before any check because the Mac slept; §6) | §6 |
| 2 | All 95 checks pass | ✅ **95/95** | §6 |
| 3 | A8 and A11 e2e suites again | ✅ `stock-edit-control` 21/21, `stock-ledger-data-quality` 9/9 (plus `stock-ledger` 9, `audit-trail` 8, `masters` 11, `tenancy-isolation` 35: 93/93) | §3 |
| 4 | Stock-card adjustment workflow | ✅ live on the copy: count → `ADJUSTMENT` movement with reason and user → audit → card reconciled. Count equal to stock: no-op. Reason required; negative refused; no `inventory.edit` → 403 | §4 |
| 5 | Master-data endpoints reject stock changes | ✅ `PUT` and `PATCH` on raw material, packaging and product → 400 `STOCK_EDIT_REFUSED`, nothing saved, no movement, no audit. An unchanged stock echoed with another edit saves and is audited | §4 |
| 6 | Audit entries and tenant isolation | ✅ `inventory.stock_adjusted` with from/to/change/reason/actor in the company. Master edits audited (`*.updated`). Another company gets 404 on the stock card, the count and the master edit, and sees only its own movements | §4 |
| 7 | A11 on a disposable DB with realistic stock data | ✅ restored copy of `neuraops` (2,320 movements):<br>• clean: 0 findings, equal to `/inventory/reconciliation`;<br>• seeded legacy defects: all three causes and the duplicate reported, with real document numbers; deterministic; nothing repaired; the other company unaffected | §5 |
| 8 | Complete test suite | ✅ backend typecheck, lint, format clean; unit **272/272** (35 suites); e2e **379/379** (30 suites); frontend `tsc -b` clean, ESLint 0 errors / 23 warnings (baseline), build OK; walkthrough safety tests 8/8 | §2 |

## 2. Gates (run 2026-11-26 22:40–22:43 IST)

| Gate | Command (from the folder shown) | Result |
|---|---|---|
| Backend typecheck | `Backend: npm run typecheck` | clean |
| Backend lint | `npm run lint` | clean |
| Backend format | `npm run format:check` | "All matched files use Prettier code style!" |
| Unit | `npm test` | 35 suites, **272/272** |
| E2E | `npm run test:e2e` (on `neuraops_test`, migrations applied by the suite) | 30 suites, **379/379**, 61 s |
| Frontend typecheck | `Frontend: npx tsc -b` | clean |
| Frontend lint | `npx eslint .` | 0 errors, 23 warnings (unchanged baseline) |
| Frontend build | `npm run build` | built; the known chunk-size warning (roadmap item 19) |
| Walkthrough safety | `node --test Frontend/scripts/production-run-smoke/safety.test.cjs` | 8/8 |

The e2e run prints the known `pg` deprecation warning (A9). It is not a failure.

## 3. A8 and A11 suites, re-run on their own

`npx jest --selectProjects e2e --runInBand stock-edit-control stock-ledger-data-quality stock-ledger.e2e audit-trail tenancy-isolation masters`, run twice (verbose, then JSON): both times 6 suites and **93/93**.

| Suite | Tests | Covers |
|---|---|---|
| `stock-edit-control` (A8) | 21/21 | PUT and PATCH × three item types refused; null not a way to zero; stale echo cannot undo a receipt; 8 concurrent receipts + stale edits reconcile; opening stock on create; `products.edit` alone cannot change stock; tenant isolation |
| `stock-ledger-data-quality` (A11) | 9/9 | the counted-adjustment false positive gone; every item checked; each cause with its text; duplicate effect; duplicate in both; several openings; deterministic, repairs nothing; tenant isolation; only roles with `inventory.view` |
| `stock-ledger` | 9/9 | ledger, stock card, adjustment, reconciliation, append-only |
| `audit-trail` | 8/8 | A5 audit events |
| `masters` | 11/11 | master-data CRUD |
| `tenancy-isolation` | 35/35 | RLS sweep and cross-company refusals |

## 4. Live checks on a restored copy of the dev data

**Setup:**
- **Data:** `neuraops` was copied read-only (`pg_dump`, verified restore, see [D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md) §2) into `neuraops_stagea_rehearsal`, which was then migrated and linked as in Stage A.
- **Backend:** HEAD, compiled into the scratchpad (the repo's `dist/` not touched), started on port 3310 against the copy, with email off.
- **Callers:** each company's Company Admin, plus a Shivneri user without `inventory.edit`, using short-lived tokens signed with the scratch server's own throw-away secret. No password was read or changed.
- **Assertions:** every check reads the database directly (`psql`) as well as the API.

**Result: 36/36 passed.**

| Area | Check | Result |
|---|---|---|
| Stock card | `RM-PET-001` (113 movements) reconciled before: 22,683.61 kg = ledger | ✅ |
| Counted adjustment | count 22,671.11 (−12.5) with a reason → 201 `change −12.5` | ✅ |
| | one `adjustment` movement −12.5, balance after 22,671.11, reason, `created_by_email` = the admin | ✅ |
| | exactly one movement added | ✅ |
| | audit `inventory.stock_adjusted` in Shivneri: entity, from 22,683.61, to 22,671.11, change −12.5, actor | ✅ |
| | the card reconciles afterwards | ✅ |
| | the same count again → 201, change 0, "the count matches the stock — nothing to adjust" | ✅ |
| | reason "x" → 400 `fields.reason`; negative count → 400 | ✅ |
| | Shivneri user without `inventory.edit` → **403 `PERMISSION_DENIED`** | ✅ |
| A8, master data | `PUT` and `PATCH` `/rawmaterial/:id`, `/packaging-materials/:id`, `/product/:id` with stock +7 and another field → **400 `STOCK_EDIT_REFUSED`** (6 calls) | ✅ |
| | after each: stock and the other field unchanged, no movement, no audit row | ✅ |
| | an unchanged stock echoed with another edit → 200, audited `raw_material.updated` / `packaging_material.updated` / `product.updated` | ✅ |
| | the ledger reconciles after each | ✅ |
| Tenant isolation | Rajhans admin → Shivneri stock card 404; count Shivneri stock 404 (unchanged); edit a Shivneri material 404 | ✅ |
| | Rajhans movement list (1,000) holds only Rajhans rows | ✅ |
| | no audit row for the refused cross-company attempt | ✅ |

**Two harness corrections, no product defect:**
- **First run, product check:** the product check sent `reorderPoint: 4321`. On real data that product's minimum stock level is higher, so the server refused the body with the reorder-point rule first (still 400, nothing saved). The probe now sends a valid reorder point, and the stock change alone returns `STOCK_EDIT_REFUSED`.
- **First run, keep-alive:** one request hit the usual keep-alive race (`ECONNRESET` on a socket the server had closed while the script ran `psql`). The script retries once on that error only.

The full run above is the second run.

## 5. A11 on realistic stock data

**Clean copy** (2,320 movements, 29 items):

| Company | `/inventory/reconciliation` | `stock-unreconciled` | `stock-ledger-duplicate` |
|---|---|---|---|
| Shivneri | 14 items, 0 mismatches | 0 of 14 checked | 0 of 14 |
| Rajhans | 15 items, 0 mismatches | 0 of 15 checked | 0 of 15 |

**Seeded legacy defects.** These were written as the database owner into the disposable copy only, the way the A11 e2e suite builds them:
1. `RM-MB-WHT` balance +50 kg without a movement (a pre-A8 master edit);
2. a new material `RM-LNR-REH`, created through the API with 0 stock, then set to 40 kg without a movement;
3. the receipt movement of GRN `GRN-202611-006` for `PK-BAG-CAP` inserted a second time.

**Data-quality output (Shivneri, verbatim samples):**
- `stock-unreconciled`, **3** (high):
  - `RM-LNR-REH (raw material): stock 40 Kg but no stock movement — entered outside the ledger`
  - `RM-MB-WHT (raw material): stock 76.74 Kg, ledger 26.74 Kg (42 movements), difference +50 Kg — changed without a movement after the last movement (production issue CAP-28-WHT 2026-11-18 on 2026-11-18)`
  - `PK-BAG-CAP (packaging): stock 209 Pieces, ledger 359 Pieces (17 movements), difference -150 Pieces — the movements do not add up to their recorded balance (one is missing, duplicated or has a wrong quantity; last: receipt GRN-202611-006 on 2026-11-12)`
- `stock-ledger-duplicate`, **1** (high):
  - `PK-BAG-CAP (packaging): receipt GRN-202611-006 recorded 2 times (total +300 Pieces)`

**Checks (5/5 passed):**
- A11 reports exactly the reconciliation's mismatches (3);
- each of the three causes is named;
- the duplicate is found with its GRN;
- Rajhans still shows 0 and 0;
- a second call returns identical samples.

The fix text points to decision A11-R. Its design is now [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md).

**Note on the duplicate case:** the duplicated receipt makes the ledger 150 higher than the balance. A counted adjustment cannot remove that difference, which is why A11-R is needed.

## 6. Browser walkthrough

**Result: 95/95 checks passed** (run `20261128_103332_35097634`, 2026-11-28 10:33:31–10:34:52 IST, 81 s; exit 0). The throw-away database `neuraops_smoke_20261128_103332_cfbd` was dropped by the runner; the artifacts are in `Frontend/scripts/production-run-smoke/artifacts/20261128_103332_35097634/`.

**What it covered** (unchanged script):
- legacy, pilot and unified companies;
- the Super Admin mode switch;
- runs, retries, warnings, corrections, production orders;
- pilot readiness, sign-off and unified mode;
- reports, the dashboard and `/inventory/reconciliation` (0 mismatches);
- the legacy company unaffected.

**Two earlier attempts failed before any check ran:**
- **When:** 2026-11-27 01:32 and 07:54.
- **Where:** both stopped in "Load the demo environment", while generating the second company.
- **Error:** Prisma "transaction expired: timeout 5000 ms, 25,110 ms / 148,978 ms passed".
- **Cause:** the Mac's power log shows it was on battery (26–27 %) and cycling through Deep Idle sleep and dark wakes; the wait loop itself started 92 minutes late. `caffeinate -i` does not prevent that sleep.
- **Not a code issue:** no code changed between the attempts, and the passing run used the same commit.

  The successful run was made awake, on the charger, under `caffeinate -dims`.

## 7. Observations

| # | Observation | Impact | Action |
|---|---|---|---|
| O-1 | The history linker also sets `product_productions.updated_at` on the 254 rows it links | none: no calculation, report or screen reads it | recorded in the preflight §4 and the rehearsal report |
| O-2 | A dev backend (`nest start --watch`, port 3000) and Vite (5173) were running against `neuraops`, with a signed-in browser session. During this session `neuraops` received `audit_logs` +1 (failed sign-in, 22:41:19 IST) and `refresh_tokens` +2 (session rotation). No ERP table changed | the Stage A backup must be taken after the freeze | preflight updated: stop both servers first |
| O-3 | On a master update whose body changes the stock **and** breaks another business rule, the other rule's 400 can come first | none: the update is refused either way and nothing is saved. The A8 e2e asserts the stock code with otherwise valid bodies | none (informational) |
| O-5 | The walkthrough cannot complete while the Mac sleeps: the demo generator's 5 s transactions expire | evidence timing only | run it awake, on AC, between 00:00 and 20:15 (`caffeinate -dims`) |
| O-4 | Row hashes of a restored copy differ from the source unless the copy's time zone is UTC | evidence quality only | rehearsal report §2; compare with `PGTZ=UTC` |

## 8. Not covered here

- **The stock card's screens in a browser.** The walkthrough does not open them; the stock card was verified through its API and the e2e suite.
- **Stage A on `neuraops`:** not executed (needs approval).
- **GST:** no code; the checklist is [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md).

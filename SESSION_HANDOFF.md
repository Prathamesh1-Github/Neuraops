# Session handoff: NeuraOps — D8 unified production recording

Hand this file to a new session first. Rewritten 2026-11-21 after **D8 slice 2**; updated 2026-11-22 after **D8 slice 4a** (corrections backend) 2026-11-25 after **D8 slices 4b, 5 and 6** (correction screens, production orders, final verification), and 2026-11-26 after **D8 slice 7** (pilot exit checks, sign-off and unified mode, on the owner's decisions of 2026-11-25). **D8 is built and verified, including unified mode; nothing is applied to the dev DB.** The next step is the **owner's review**; see *NEXT STEP*. `session.md` at the repo root has the short version.

## Start here

1. Read these first:
   - `CLAUDE.md`, which holds the hard rules;
   - `Memory.md`, the living project state, which you must update after every task, with evidence;
   - `docs/D8_IMPLEMENTATION_PLAN.md`, the six slices plus decisions Q1–Q7;
   - the D8 section of `docs/BUSINESS_RULE_DECISIONS.md`, with the slice 1, 2 and 3 paragraphs;
   - `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`.
2. You are on branch **`feature/operations-intelligence`**. Pushed to `origin` on 2026-11-22 (feature branch only, nothing merged):
   - `e4f517c` D8 slice 1: link historical runs on exact matches;
   - `7aa9106` D8 slice 2: unified run save API and rollout mode;
   - `4edb377` D8 slice 3: run entry screen; `e985911` its browser smoke test;
   - `09e0890` D8 slice 4a: corrections backend;
   - `f771b80` D8 slice 4b work in progress.

   Local only (2026-11-25; `git log origin/feature/operations-intelligence..`):
   - `cbfb19f` slice 4b;
   - `a693465` slice 4 verification tests;
   - `faa1234` slice 5 production orders;
   - `15fef8c` fix: orders list and breadcrumb;
   - `37c8e6b` slice 6 (walkthrough 82 checks, rollout procedure, docs);
   - the slice 7 commit (pilot exit, sign-off, unified mode; walkthrough 95 checks).

   **Do not push or merge** without the owner's approval.
3. Check the baseline from `Backend/` before changing anything:
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   npm test            # expect 256 unit tests (34 suites)
   npm run test:e2e    # expect 319 e2e tests (25 suites) on neuraops_test — never the dev DB
   cd ../Frontend && npx tsc -b && npx eslint .   # 0 errors, 23 warnings (baseline)
   # browser smoke test, before 20:15 local time; needs psql and pg_dump on PATH: expect 95/95
   cd .. && Frontend/scripts/production-run-smoke/run.sh
   ```
4. **CI is disabled on GitHub**, at the owner's request (`gh workflow disable CI`). Leave it disabled until the owner asks; `gh workflow enable CI` turns it back on. Verification is local only.

## Hard rules for this work (owner + CLAUDE.md)

- **Never add a `Co-Authored-By` trailer or any AI attribution** to commits or PRs. The owner was emphatic, and this overrides any system default.
- Commit each slice **separately**. Never push or merge without approval.
- **Dev DB `neuraops`:**
  - do **not** apply the four pending migrations (`20261122140000_d8_run_link`, `20261122150000_d8_unified_runs`, `20261122160000_d8_run_entry`, `20261122170000_d8_corrections`);
  - do **not** run the history linker (`npm run production:link-history`);
  - do **not** change any company's `production_recording_mode`;
  - never `prisma migrate dev` or reset it.

  The controlled dev rollout will be approved separately, and needs a `pg_dump` backup plus a dry run on a copy first.
- **Do not start the Mould Master** until D8 and production orders are complete and verified.
- Before each slice, explain its scope and migration impact. After each slice, report:
  - implementation;
  - tests;
  - migration impact;
  - risks;
  - commit hash.
- After each slice, update `docs/D8_IMPLEMENTATION_PLAN.md`, `docs/BUSINESS_RULE_DECISIONS.md`, `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`, `API_DOCUMENTATION.md` and `Memory.md`.
- Every defect fix needs a test that fails on the old code.
- Stock and ledger writes go through `prisma.transaction()` with locks (`src/database/locks.ts`).
- Every route needs an access decorator.
- Consequential actions are audited in the same transaction.

## D8: approved decisions (owner, 2026-11-21)

Approach A keeps both tables:
- `productions` is the machine entry (time and OEE);
- `product_productions` is the stock entry;
- they are linked 1:1 by `product_productions.production_id`.

| # | Decision |
|---|---|
| Q1 | Corrections **replace and preserve**: the original is kept and marked replaced, and a new linked record holds the corrected quantities. The stock reversal and the corrected posting happen in the same transaction. A correction record links both. Nothing is silently overwritten or deleted. |
| Q2 | `production.correct` goes to Company Admin and Production Manager. One authorised person gives a mandatory reason. The record holds the actor, timestamp, reason, and the original and corrected quantities. Enforced on the backend. |
| Q3 | The Super Admin moves a company legacy → pilot → unified, and only after the documented verification passes. The Super Admin must **not** gain access to tenant ERP data through this. |
| Q4 | `production.override` (over-order) goes to Company Admin and Production Manager. Operators cannot override. It needs a mandatory reason, shows the excess, and leaves a full audit trail. |
| Q5 | `production.plan` is a new action under the existing Production module, with no new module entitlement. |
| Q6 | Time-only edits (downtime, operator, changeover times) are made in place. Each needs a **reason** and records before/after values, the editor and a timestamp. |
| Q7 | Shivneri is the pilot. Rajhans stays legacy until the pilot is verified. |

Mandatory requirements:
1. Corrections are atomic.
2. **One shared filter** for replaced records across all 13 production read sites (listed in plan §1), with regression tests covering reports, dashboard, finance, OI, quality evidence and stock.
3. Original production and stock history are preserved.
4. Permissions and tenant isolation are enforced on the server.
5. One lock order, with tests for concurrent saves and concurrent corrections.
6. Historical links are exact one-to-one matches. Unmatched records are listed, never merged.
7. No other company joins the new workflow before Shivneri passes the pilot.
8. The legacy workflow keeps working.

### Slices

| # | Slice | Status |
|---|---|---|
| 1 | Link column + consistency triggers + exact-match history linker + review page *Run links* + data-quality check | ✅ `e4f517c` (dry run on a dev-DB copy: 559/559 linked, checksums identical; **not** on dev DB) |
| 2 | `POST /production/runs` unified save, idempotency, rollout mode, double-posting guards | ✅ `7aa9106` |
| 3 | Run-entry screen (pilot only) + Super Admin mode screen | ✅ `4edb377` + `e985911` (browser smoke test) |
| 4a | Corrections backend (supersede, net stock, periods, shared filter on 15 reads + 6 guards) | ✅ `09e0890` (see `docs/D8_IMPLEMENTATION_PLAN.md` §10.2) |
| 4b | Correction screens + Playwright checks | ✅ 2026-11-25 (commit after `f771b80`; browser 60/60; see §10.4) |
| 5 | Production orders (`production.plan`, `production.override`) | ✅ `faa1234` + fix `15fef8c` (plan §11) |
| 6 | Final verification + rollout procedure | ✅ pilot stage (plan §12, `docs/D8_ROLLOUT_PROCEDURE.md`). `unified` mode + pilot exit checks: owner decision |

### What slices 1–2 built (where to look)

- **Migrations** (additive only, verified on a scratch DB with no drift):
  - `20261122140000_d8_run_link`: link column; triggers `assert_production_link()` (same company, product, machine and shift, within 24 h, equal total/scrap/rework) and `assert_linked_production_unchanged()` (a linked machine entry's units and identity can't change).
  - `20261122150000_d8_unified_runs`: enum `ProductionRecordingMode` and company columns `production_recording_mode` (default `legacy`), `production_mode_changed_at`, `production_mode_changed_by` and `production_mode_note`; plus table `production_run_submissions` (RLS, unique `(company_id, idempotency_key)`, `request_hash`, `result` JSON, UPDATE/DELETE revoked).
- **`Backend/src/modules/production/production-run.service.ts`:**
  - `create()`: 409 in legacy; every run needs a machine and a product; sha256 hash of `entries`; one transaction; P2002 → replay.
  - `save()`, in lock order:
    1. advisory lock on `production-run:<company>:<key>` (a prior submission replays, or gives 409 if its content differs);
    2. `prepareEntries`;
    3. sorted machine-day locks;
    4. `lockProducts` (sorted), then `lockRawMaterialsByCode` (sorted).
  - It saves components first (`componentLevels`). Per run: the pilot clash guard, `insertEntry`, then `stock.record(..., { productionId })`. Then it writes the submission and audits `production.runs_recorded`.
  - The response is `{ message, replayed, runs: [{ productionId, productEntryId, machineId, productId, productionDate, shift, totalUnitsProduced, scrapUnits, reworkUnits, goodUnitsProduced }] }`, in submitted order.
- **DTO:** `ProductionRunBatchDto { idempotencyKey: /^[A-Za-z0-9_-]{8,100}$/, entries ≤ 100 }`. Each entry is a `ProductionDto` plus `actualMaterialUsed?` and `notes?`.
- **Routes:**
  - `GET /production/recording-mode` (`production.view`);
  - `POST /production/runs` (`production.create`);
  - `POST /platform/companies/:id/production-recording-mode` (`@PlatformOnly`, reason required, `unified` refused until slice 6, allowed transitions legacy↔pilot and unified→pilot, audited `company.production_recording_mode_changed`; the response contains only companyId, mode, changedAt, changedBy and reason).
- **`production.service.ts`:**
  - `prepareEntries` / `insertEntry` (reused by `createBatch`);
  - `update` refuses quantity or identity changes on a linked entry ("Linked run: use a correction");
  - `remove` refuses a linked machine entry until the product entry is deleted.
- **`product-production.service.ts`:**
  - `record(tx, input, { productionId })`;
  - the legacy path's `assertNoUnifiedRun` guard.
- **History linking:**
  - `production/history-link.ts` (matcher);
  - `production/production-history.service.ts` (`GET /production/history-links`, `applyLinks`);
  - `prisma/tools/link-production-history.ts`.
- **Frontend:** `Frontend/src/pages/RunLinksPage.tsx`, route `run-links`.
- **Tests:**
  - `test/e2e/production-runs.e2e-spec.ts` (11);
  - `test/e2e/production-history-link.e2e-spec.ts` (6);
  - `production/history-link.spec.ts` (6);
  - `production/production-run.service.spec.ts` (2).

### What slice 3 built (2026-11-22; details in `docs/D8_IMPLEMENTATION_PLAN.md` §9)

- Owner decisions A–H for the slice are in the register (D8, "Slice 3 decisions").
- Migration `20261122160000_d8_run_entry`: `productions.recorded_via` (`machine_entry` | `run_entry`, immutable) + triggers refusing row DELETE of either record of a `run_entry` run.
- API: unified runs are refused on `DELETE /production/:id` and `DELETE /productproduction/:id` (409); `PUT /production/:id` on a unified run needs `reason`, allows only operator / four time fields / defect, stop and changeover lines (ideal cycle time refused), audits `production.run_times_edited`; `POST /production/runs/preview` (read-only stock impact + refusal warnings; `production-run.rules.ts`); run errors carry `entries.<i>`; lists expose `recordedVia`; `GET /platform/companies/:id/production-recording-mode` (mode + history).
- Frontend: `pages/ProductionRunEntryPage.tsx` (route `production-runs`, menu only in pilot/unified via `hooks/useRecordingMode.ts`), `lib/pendingSubmission.ts` (per-user pending submission; cleared on sign-out in `lib/auth.tsx`), records page lock, `pages/platform/ProductionModePanel.tsx` (tab *Production recording*). Sub-forms and helpers exported from `ProductionInputForm.tsx` (no behaviour change).
- Tests: `test/e2e/production-run-entry.e2e-spec.ts` (9), `production/production-run.rules.spec.ts` (4). Browser walkthrough (44 checks, Playwright + `channel: 'chrome'`) is now in the repo: `Frontend/scripts/production-run-smoke/run.sh` creates its own `neuraops_smoke_*` database, runs, and drops it (see its README; run before 20:15 local time).

### What slice 4 built (details in `docs/D8_IMPLEMENTATION_PLAN.md` §10.2 and §10.4)

- **4a (backend):** migration `20261122170000_d8_corrections`; `POST /production/:id/corrections`, `/preview`, `GET …/corrections` (history), `includeCorrected`; permission `production.correct`; shared filter `production/active-records.ts`.
- **4b (screens):** `Frontend/src/components/production/CorrectionDialog.tsx` (correction and history dialogs), used on the run entry screen's saved runs and the Production records page (*Show corrected originals*, badges, locks). List rows carry `productEntryId` / `correctedFromId`. The smoke test has 60 checks and links Shivneri's history in its throwaway DB.

### What slices 5–6 built (plan §11–12)

- **Production orders:**
  - migration `20261125100000_d8_production_orders`;
  - `Backend/src/modules/production-orders/` (rules, `orderRunTotals`, service, controller);
  - run save, preview and corrections carry the order with the over-order control;
  - `Frontend/src/pages/production-orders/`; run entry order picker; dashboard card; report B7.
- **Verification:**
  - e2e `production-orders.e2e-spec.ts` (12); walkthrough 82 checks;
  - rollout rehearsal on a dev-DB copy (`docs/D8_ROLLOUT_PROCEDURE.md`).

## NEXT STEP — owner review of D8

The owner approved on 2026-11-25:
- decision 1, Option A with safeguards: the pilot exit criteria and unified behaviour;
- decision 2: slice 5 choices 1–3.

Slice 7 builds them (plan §13, register D8). Waiting for:
1. **Confirmation of three slice 7 interpretations** (register):
   - "working days" = distinct production days with unified runs since the pilot started;
   - "machine-made" = the entry names a machine, or the product has a machine routing or a machine entry;
   - the Company Admin also holds `production.signoff`, like every permission.
2. **Stage A of the dev-DB rollout** (`docs/D8_ROLLOUT_PROCEDURE.md` steps 1–10: backup, 6 migrations, link Shivneri, pilot). **Stage B** (sign-off, unified) after at least 10 production days, separately approved.
3. **Pushing the branch** (`git push origin feature/operations-intelligence`); no merge.

Do not apply migrations, run the linker or change a company's mode on `neuraops` without explicit approval. Do not start the Mould Master before D8 is accepted.

## Local databases (not in git)

- **`neuraops` (dev):**
  - 13 migrations applied: everything up to the 5S audits;
  - D8 slices 1–2 **not applied**: no link column, no mode column;
  - 559 machine and 559 product entries, which pair 1:1.

  Latest backup: `Backend/backups/neuraops-before-phase3-4-migrations-20261121-230439.dump`.
- **`neuraops_test`:** e2e only. The suite refuses DB names without "test" and applies migrations itself.
- **`neuraops_demo_oi`, `neuraops_demo_p3`:** older demo DBs. Their passwords were given to the owner in chat only, so ask.
- The slice 1 dry-run copy (`neuraops_d8_dryrun`) was dropped after verification.

## Gotchas

- **Check before you write a file.** A Write once overwrote an existing e2e suite. Use unique names.
- `PrismaService` adds `companyId` to every `where`. For compound unique keys, pass the real `currentCompanyId()`.
- `AuditService.record` needs `companyId` explicitly; otherwise the entry becomes a platform event.
- `ConflictError` / `BadRequestError`: the second argument is `FieldErrors` (`{ field: message }`), not a code string.
- Nested `validateList` paths must carry the full prefix, for example `changeovers.0.activities.0`.
- The onboarding e2e expects **9** system roles, because Maintenance was added.
- Report query params are whitelisted by `ReportQueryDto`; a new option must be added there.
- Demo scripts run under tsx, with no decorator metadata. Construct services by hand, as `prisma/demo/*.ts` does.
- Rajhans demo detection counts vary with the time of day the generator runs (59 vs 63); Shivneri is stable (51).
- `Field` (`components/form/fields.tsx`) links its label only when given `htmlFor`. In browser tests, prefer id selectors (`getByLabel` can match checklist items).
- Lint flags `no-unnecessary-type-assertion` on tx casts and `!`. CLI tools must not use `console`; use `process.stdout.write`.

## Other open items (not part of D8)

- TPM framework readiness in `operations/frameworks.ts` is stale ("not-ready"); update it.
- No automated frontend tests exist. Browser checks are manual scripts.
- Open ERP decisions: D1 (OEE rework definition), D2, D3, D4 (costing basis), D5 (`docs/BUSINESS_RULE_DECISIONS.md`).
- A11 (`stock-unreconciled` ignores counted adjustments) is still open.
- Detection runs on demand only; there is no scheduler.
- ERP roadmap after D8 and production orders: the Mould Master (D12; leftover tables assessed in `docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md`), then GST invoice correctness.

## Earlier history (for reference)

Operations Intelligence phases 1–4 are complete and committed:
- defects, SPC, 5 Whys, FMEA (RPN only, OI-9), A3/DMAIC one-pagers, Poka-Yoke;
- downtime reasons (D9), changeovers and SMED (D11), maintenance jobs (D10), 5S (D13).

Per-feature evidence is in `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`, and the commit list in `git log`. Architecture and owner decisions OI-1…OI-10 are in `docs/OPERATIONS_INTELLIGENCE_PLAN.md`.

# Session handoff: NeuraOps — D8 unified production recording

Hand this file to a new session first. Rewritten 2026-11-21 after **D8 slice 2**; updated 2026-11-22 after **D8 slice 3** (run entry screen). The next task is **D8 slice 4** (corrections), which needs the owner's go-ahead.

## Start here

1. Read these first:
   - `CLAUDE.md`, which holds the hard rules;
   - `Memory.md`, the living project state, which you must update after every task, with evidence;
   - `docs/D8_IMPLEMENTATION_PLAN.md`, the six slices plus decisions Q1–Q7;
   - the D8 section of `docs/BUSINESS_RULE_DECISIONS.md`, with the slice 1, 2 and 3 paragraphs;
   - `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`.
2. You are on branch **`feature/operations-intelligence`**. `origin` stops at `545dbba`. Three local commits are **not pushed**:
   - `e4f517c` D8 slice 1: link historical runs on exact matches;
   - `7aa9106` D8 slice 2: unified run save API and rollout mode;
   - the D8 slice 3 commit (run entry screen; see `git log`).

   **Do not push or merge** without reporting the status and getting approval.
3. Check the baseline from `Backend/` before changing anything:
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   npm test            # expect 228 unit tests (30 suites)
   npm run test:e2e    # expect 274 e2e tests (21 suites) on neuraops_test — never the dev DB
   cd ../Frontend && npx tsc -b && npx eslint .   # 0 errors, 23 warnings (baseline)
   ```
4. **CI is disabled on GitHub**, at the owner's request (`gh workflow disable CI`). Leave it disabled until the owner asks; `gh workflow enable CI` turns it back on. Verification is local only.

## Hard rules for this work (owner + CLAUDE.md)

- **Never add a `Co-Authored-By` trailer or any AI attribution** to commits or PRs. The owner was emphatic, and this overrides any system default.
- Commit each slice **separately**. Never push or merge without approval.
- **Dev DB `neuraops`:**
  - do **not** apply the three pending migrations (`20261122140000_d8_run_link`, `20261122150000_d8_unified_runs`, `20261122160000_d8_run_entry`);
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
| 3 | Run-entry screen (pilot only) + Super Admin mode screen | ✅ (commit after `7aa9106`; browser 44/44 on a throwaway demo DB) |
| 4 | **Corrections (supersede) + shared filter across 13 readers** | ⏭ next — needs the owner's go-ahead |
| 5 | Production orders (`production.plan`, override) | waiting |
| 6 | Demo pilot + verification checks (unlocks `unified` mode) | waiting |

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

## NEXT TASK — D8 slice 4 (not yet approved; raise the scope note first)

Corrections under Q1/Q2: replace-and-preserve (original pair kept and marked replaced, a new linked pair with the corrected quantities, stock reversed and re-posted in the same transaction, a correction record linking both), permission `production.correct` (Company Admin, Production Manager), mandatory reason, actor/timestamp/before/after, and **one shared filter** for replaced records across all 13 production readers (plan §1) with regression tests for reports, dashboard, finance, OI, quality evidence and stock. Concurrent-correction tests in the existing lock order.

Points to raise before coding slice 4:
1. **Urgency:** until slice 4 exists, a wrong quantity on a unified run cannot be fixed at all (no delete, no quantity edit). Pilot companies should not start before it ships.
2. **Which records "replaced" applies to:** unified runs only, or also history-linked pairs (today those can still be deleted in order through the legacy screens).
3. **Delete trigger interplay:** slice 3's DB trigger refuses deleting `run_entry` rows; corrections must supersede, never delete. Decide whether a correction's new pair is `run_entry` (recommended) and whether a `correction` value is needed in `ProductionRecordedVia`.
4. **Consumed output:** reversing a run whose finished goods were already used (sold or consumed as a component) — refuse, or allow the stock to go negative? `record()`/`remove()` refuse today.
5. **UI:** a correction dialog on the run entry screen's saved runs (permission-gated), showing original vs corrected quantities and the stock effect (reuse the preview maths).
6. **Reader audit:** list the 13 readers from plan §1 again in code before adding the filter; a reader that forgets it double counts.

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

## Other open items (not part of slice 4)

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

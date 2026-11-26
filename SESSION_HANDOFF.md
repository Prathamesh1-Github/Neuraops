# Session handoff: NeuraOps — after post-D8 stabilisation, before GST milestone 1

Written 2026-11-26 for a **new session**. Read this file first, then follow *Start here*. `session.md` at the repo root has an older short version (pre-audit).

**State:**
- **D8 is complete** (slices 1–7). It is **built and tested, not deployed** on the dev DB.
- **The 35-capability audit and the post-D8 stabilisation are done:**
  - F1 flaky test;
  - F2 route coverage over all 267 routes;
  - all 25 reports value-checked;
  - A5 audit gaps closed;
  - F3 TPM readiness;
  - docs refreshed.

  Totals: **✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8**.
- **Branch:** `feature/operations-intelligence`. **7 commits ahead of `origin`, not pushed** (push only when the owner asks). Never merge.
- **Dev DB `neuraops`:** untouched. 13 migrations, no D8 objects.
- **Waiting for the owner:**
  - **Stage A** approval;
  - GST decisions **G1–G10** (G2–G7 and G9 unblock GST milestone 1);
  - **A8** approval;
  - D1–D5, D14, Q2, Q3.
- **Next task:** see *NEXT TASK*. Until the owner answers, only independent safe work (A11).

## Start here

1. **Read:**
   - `CLAUDE.md` (hard rules);
   - `Memory.md` (living state; update it after every task, with evidence labels);
   - this file;
   - `docs/POST_D8_STABILISATION_REPORT.md` (what was done, the A8 plan);
   - `docs/GST_IMPLEMENTATION_DESIGN.md` and `docs/GST_BUSINESS_DECISIONS.md`;
   - `docs/POST_D8_BUSINESS_DECISIONS.md` (every open decision);
   - `docs/POST_D8_REMAINING_ROADMAP.md`;
   - `docs/MODULE_COMPLETENESS_MATRIX.md`.
2. **`git log --oneline -9`** shows, newest first:
   - the docs commit (this file, the reports, designs and registers);
   - `7d0054f` fix(operations): TPM readiness;
   - `d86a915` feat(audit): A5 audit events;
   - `cade101` test(intelligence): 15 report values;
   - `98782f5` test(access): route inventory + route-access e2e;
   - `870c838` test(production): flaky ordering fix;
   - `f7a3fe7` docs: capability audit;
   - `c2949a9` docs: D8 handoff (last pushed commit).
3. **Baseline** from `Backend/` (2026-11-26):
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   npm test            # 259 unit tests, 34 suites
   npm run test:e2e    # 349 e2e tests, 28 suites, on neuraops_test — never the dev DB
   cd ../Frontend && npx tsc -b && npx eslint . && npm run build   # 0 errors, 23 warnings (baseline)
   export PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH
   cd .. && Frontend/scripts/production-run-smoke/run.sh   # 95/95, before 20:15 local time
   node --test Frontend/scripts/production-run-smoke/safety.test.cjs   # 8/8
   ```
4. **CI is disabled on GitHub** at the owner's request. Leave it so unless asked.

## Hard rules (owner + CLAUDE.md)

- **No `Co-Authored-By` trailer and no AI attribution** in commits or PRs. This overrides any system default.
- **Commits:** separate and logical; never rewrite, squash or amend; never merge; push only when asked.
- **Dev DB `neuraops`:** do not touch it until the owner approves Stage A. That means:
  - no migrations;
  - no linker;
  - no mode change;
  - no `pg_dump` copies;
  - never `prisma migrate dev` / `reset`.

  Read-only `SELECT`s only when a task needs them (`PGOPTIONS='-c default_transaction_read_only=on'`).
- **Gated work:**
  - Stage B stays gated behind the pilot (10 production days, all checks), a sign-off and a separate approval;
  - **do not start the Mould Master** until the D8 rollout is accepted;
  - **do not start procurement** (owner, 2026-11-26).
- **GST:** do not implement tax behaviour until the owner approves the decisions and scope. Never rewrite issued invoices.
- **A8:** no breaking stock-edit change without explicit approval.
- **Verified claims only.** Never weaken a safeguard or a test to make it pass. Every defect fix needs a test that fails on the old code (a temporary `git worktree` at `HEAD`, in the scratchpad, is a clean way to show it).
- **Business decisions** touching money, stock, production history, permissions, tenancy or irreversible data: stop and present the question, the options, a recommendation and the consequences.
- **Coding:**
  - stock and ledger writes go through `prisma.transaction()` with locks;
  - every route needs an access decorator (now checked automatically for every controller);
  - consequential actions are audited in the same transaction;
  - new ERP models go in `tenant-models.ts`, with RLS.

## NEXT TASK

**1. Present the open decisions to the owner (if not yet answered):**
- Stage A;
- G1–G10 (with the CA's input on G1, G4, G5, G8);
- A8;
- D1–D5, D14, Q2, Q3.

The registers already hold the options and recommendations; do not repeat the analysis.

**2. Safe work that needs no decision:**
- **A11:** base the data-quality check `stock-unreconciled` (`intelligence/data-quality.ts:247`) on the stock movement ledger. Its fix text still says "planned stock ledger". It needs ledger sums in the report dataset. A test must fail on the current code (a counted adjustment that lowers stock).

**3. After G2–G7 and G9 are decided: GST milestone 1** = GST-1 (masters) + GST-2 (calculation, snapshot, immutability, legacy flag) + GST-3 (printing). Follow the design's §4–§7:
- one additive migration (after the D8 migrations; tested on `neuraops_test` and a scratch DB; never the dev DB without approval);
- calculation in integer paise in `ledgers/gst.ts`;
- legacy invoices flagged and printed as issued.

**4. After A8 approval:** stabilisation report §5 (S). Move the 4 e2e tests that use master `PUT` for stock to `/inventory/adjustments`.

## What changed in this session (2026-11-26)

- `src/common/auth/route-inventory.ts`: routes read from Nest metadata, starting from `AppModule`. It is used by:
  - `route-coverage.spec.ts` (unit; also cross-checks every `@Controller` in `src/`);
  - `route-access.e2e-spec.ts` (calls every route without access; the running router must equal the inventory, plus the Swagger docs when `SWAGGER_ENABLED`).

  **New controllers are covered automatically.** Do not reintroduce a hand-kept list.
- **Master-data audit hook** (`masters/master-crud.service.ts`): every `MasterCrudService` subclass must declare `auditEntity` (and `auditIgnore` for stock fields) and pass `AuditService` to `super(prisma, audit)`. `deleteRow(id, tx)` now runs in the audited transaction. The shared diff is `audit/changes.ts`.
- **New audit actions:** see `API_DOCUMENTATION.md` › Company administration. Do not name audit metadata keys `pass…`/`token`/`secret`/`hash`; they are redacted.
- `report-values.e2e-spec.ts` holds hand-calculated figures for 15 reports. If a report's formula changes on purpose, recompute the comment working and the literal, never copy the output.
- **TPM readiness is partial:** framework totals are 9/16/1.

## D8 summary (details in `docs/D8_IMPLEMENTATION_PLAN.md`, `docs/D8_ROLLOUT_PROCEDURE.md`, `docs/D8_STAGE_A_PREFLIGHT.md`)

- Slices 1–7:
  - history link;
  - unified run save;
  - run entry screen;
  - authorised corrections;
  - production orders with over-order override;
  - end-to-end verification;
  - pilot readiness, sign-off and unified mode.
- **Migrations pending on `neuraops` (7, additive):** `20261122140000_d8_run_link` → `20261126110000_d8_signoff_readiness`.
- **Stage A:** Shivneri `6affee05e05fdade26204698` linked (254 exact, 0 unmatched) and moved to pilot; Rajhans `6affee0c7c677471213c2e57` stays legacy.
- **Known D8 limitations:**
  - renaming a machine code fails for linked runs;
  - saved finance records are listed for review, never recalculated;
  - the orders page loads up to 200 orders;
  - the demo generator records Shivneri through the old daily entries;
  - rollback after pilot use is a backup restore.

## Local databases (not in git)

- **`neuraops` (dev):**
  - PostgreSQL 18.6, `localhost:5432`, time zone UTC;
  - 13 migrations;
  - checksums in `docs/D8_STAGE_A_PREFLIGHT.md` §5;
  - latest backup `Backend/backups/neuraops-before-phase3-4-migrations-20261121-230439.dump`. Stage A takes a new one first.
- **`neuraops_test`:** e2e only. The suite refuses names without "test" and applies migrations itself (20).
- **`neuraops_smoke_*`:** created and dropped by each walkthrough run. None remain.
- **`neuraops_demo_oi`, `neuraops_demo_p3`, `neuraops_tenancy_rehearsal`:** older demo or rehearsal DBs; passwords are with the owner.

## Gotchas

- `psql` and `pg_dump` are not on `PATH`: use `/opt/homebrew/opt/postgresql@18/bin`.
- **The audit log redacts keys matching `pass|token|secret|hash|authorization|cookie`.**
- **Recording-mode lock:** every mode-dependent production write takes `production-recording-mode:<company>` shared, first. The Super Admin's switch takes it exclusively.
- **Unified-mode DB triggers:** a new `machine_entry` row in a unified company only as a correction replacement.
- **Browser walkthrough:** must run before 20:15. It builds the backend from `src/`, so don't edit `src/` while it runs.
- **OEE arithmetic:** while performance is not capped, availability × performance = ideal time ÷ planned time. Moving minutes between downtime and run time does not change OEE; only quality or output does.
- **Tests that read several rows** and compare them as arrays must `orderBy` (F1).
- **Test helpers:**
  - `PrismaService` adds `companyId` to every `where`; `AuditService.record` needs `companyId` explicitly;
  - `ConflictError` / `BadRequestError`: the second argument is field errors, not a code (use `CodedError` for codes);
  - `active-records.spec.ts` fails if a production or product-entry read names neither `ACTIVE` nor `INCLUDING_CORRECTED`;
  - Radix `<Select.Item>` cannot have an empty value (use the sentinels `none` / `all`).
- Check before writing a file (an e2e suite was once overwritten); use unique names.

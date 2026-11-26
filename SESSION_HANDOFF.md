# Session handoff: NeuraOps — after A8, A11 and the GST milestone-1 contract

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
- **Decision closure (later on 2026-11-26):**
  - **A8 done** (`7f7a35e`): master `PUT/PATCH` refuse stock changes; the stock card is the controlled path;
  - **A11 done** (`0f85ec6`): stock data-quality checks read the stock movement ledger, with causes and a duplicate check; report only;
  - **GST milestone-1 contract** (`d037c2a`): `docs/GST_MILESTONE_1_CONTRACT.md`, docs only.
- **Branch:** `feature/operations-intelligence`. **11 commits ahead of `origin`, not pushed** (push only when the owner asks). Never merge.
- **Dev DB `neuraops`:** untouched. 13 migrations, no D8 objects.
- **Waiting for the owner:**
  - **Stage A** approval;
  - GST: approval of the proposed G2–G7 and G9 rules and answers to Q-G4a…Q-CUT (`docs/GST_MILESTONE_1_CONTRACT.md` §2–§3); the CA checklist (§7); G1, G8, G10;
  - **A11-R** (new: how to correct a confirmed ledger difference);
  - D1–D5, D14, Q2, Q3.
- **Next task:** see *NEXT TASK*. There is no independent safe work left in this list; wait for the owner.

## Start here

1. **Read:**
   - `CLAUDE.md` (hard rules);
   - `Memory.md` (living state; update it after every task, with evidence labels);
   - this file;
   - `docs/POST_D8_STABILISATION_REPORT.md` (what was done, the A8 plan);
   - `docs/GST_MILESTONE_1_CONTRACT.md` (the contract to implement once approved), `docs/GST_IMPLEMENTATION_DESIGN.md` and `docs/GST_BUSINESS_DECISIONS.md`;
   - `docs/POST_D8_BUSINESS_DECISIONS.md` (every open decision);
   - `docs/POST_D8_REMAINING_ROADMAP.md`;
   - `docs/MODULE_COMPLETENESS_MATRIX.md`.
2. **`git log --oneline -13`** shows, newest first:
   - the docs commit (`Memory.md`, this file, matrix, limitations, roadmap, register: A8/A11 status, A11-R);
   - `d037c2a` docs(gst): milestone 1 contract;
   - `0f85ec6` fix(intelligence): A11;
   - `7f7a35e` fix(inventory): A8;
   - `6f053de` docs: stabilisation report, GST design and registers;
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
   npm test            # 272 unit tests, 35 suites
   npm run test:e2e    # 379 e2e tests, 30 suites, on neuraops_test — never the dev DB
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
- **A8:** approved and done. Do not reintroduce stock changes through master-data updates; stock moves only through movements (stock card, GRN, production, delivery, correction).
- **`npm run db:migrate` is `prisma migrate dev` on `neuraops`:** never run it (orphan-migration rule; it would also apply the D8 migrations = Stage A). Migrations reach `neuraops_test` through the e2e suite, and the dev DB through `migrate deploy` only after approval and a backup.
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

**2. Safe work that needs no decision:** none left (A11 done). Do not start the Mould Master or procurement.

**3. After G2–G7 and G9 are approved: GST milestone 1** = GST-1 (masters) + GST-2 (calculation, snapshot, immutability, legacy flag) + GST-3 (printing). Follow `docs/GST_MILESTONE_1_CONTRACT.md` (rules §2, plan §4, invariants, tests §5, migration and rollback §6), and the design's §4–§7:
- one additive migration (after the D8 migrations; tested on `neuraops_test` and a scratch DB; never the dev DB without approval);
- calculation in integer paise in `ledgers/gst.ts`;
- legacy invoices flagged and printed as issued.

**4. Not run this session:** the browser walkthrough (it was after 20:15). Run it at the start of the next session as a baseline (expected 95/95; A8 touched no D8 screen).

## What changed later on 2026-11-26 (A8, A11, GST contract)

- `masters/master-crud.service.ts`: a subclass that holds stock declares `stockField`. `update()` compares the stored stock before and after the write, under the row lock, and throws `CodedError(400, STOCK_EDIT_REFUSED)` if it changed. `recordStockEdit` is gone. Raw materials, packaging and products use it.
- `inventory/ledger-reconciliation.ts` (pure): `balanceDiscrepancies`, `duplicateEffects`, `describe*`. `IntelligenceService.stockLedgerFacts(ds)` loads the facts (groupBy; the latest movement only for the items shown). It runs only for the data-quality endpoint and only with `inventory.view`, so reports do not pay for it. `Dataset.stockLedger` is optional; without it the two stock checks examine nothing (pilot readiness only uses Production checks).
- New e2e suites: `stock-edit-control` (21), `stock-ledger-data-quality` (9; it builds discrepancies with `t.owner`, which bypasses RLS).

## What changed in the stabilisation session (2026-11-26)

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

# Session handoff: NeuraOps — decisions consolidated, Stage A checklist final, GST and A11-R ready to build on approval

Written 2026-11-26/28 for a **new session**; updated 2026-11-28 by the decision-closure session (see *What happened on 2026-11-28*). Read this file first, then follow *Start here*. `session.md` at the repo root has an older short version (pre-audit).

**Latest (2026-11-28, afternoon): release scope + D8 Stage A.**
- **Release gate built** (uncommitted): `docs/RELEASE_SCOPE.md`.
  - Invoicing is held (GST); Goods receipt is released with limitations (REL-1, `RELEASE_APPROVED_MODULES=grn` in `Backend/.env`).
  - Unit 281/281, e2e 388/388, browser walkthrough **103/103** (`EXPECTED_CHECKS` = 103).
- **D8 Stage A executed** on `neuraops` through step 7 (`docs/D8_STAGE_A_PREFLIGHT.md` §10): 20/20 migrations, Shivneri linked 254, 0 mismatches. Backups are in `Backend/backups/stage-a-20261128-122310/`.
- **Owner next:**
  - restart the dev app (A5);
  - step 7.3 UI checks;
  - step 8: move Shivneri to pilot (A3);
  - then Claude's read-only smoke check (A4) and read-only verification of step 8;
  - Stage B stays gated.
- `npm run db:migrate` now refuses on `neuraops`. Use `npx prisma migrate status` to inspect, and `migrate deploy` only inside an approved procedure.

**Earlier state (2026-11-28, morning):**
- **Every open decision is in one register:** `docs/OWNER_DECISIONS_REQUIRED.md`. For each decision it gives the options, the recommendation, the impacts and dependencies, **what an approval authorises Claude to execute**, and a sign-off sheet (§8). **Nothing is approved.**
- **Stage A:** the operational checklist is final (`docs/D8_STAGE_A_PREFLIGHT.md` §6, with exact commands, expected output and failure handling). It was re-verified read-only on 2026-11-28 (§9):
  - checksums identical to §5;
  - Shivneri 254/0, Rajhans 305/0;
  - 0 stock mismatches;
  - code and migrations unchanged since the rehearsal.
- **Readiness reviews:**
  - `docs/GST_IMPLEMENTATION_READINESS.md`: the 12 items, the CA map, and new owner question **T1** (six places compute the order value);
  - `docs/A11R_IMPLEMENTATION_READINESS.md`: API contract, state machine, locks, migration, tests. Finding: the Inventory Manager role is `all('inventory')` and must exclude the approve permission.
- **Gate re-run 2026-11-28 at `8343f1c`:** unit 272/272, e2e 379/379, typecheck, lint and format clean.

**Earlier state (2026-11-26/27):**
- **D8 is complete** (slices 1–7). It is **built and tested, not deployed** on the dev DB.
- **The 35-capability audit and the post-D8 stabilisation are done:**
  - F1 flaky test;
  - F2 route coverage over all 267 routes;
  - all 25 reports value-checked;
  - A5 audit gaps closed;
  - F3 TPM readiness;
  - docs refreshed.

  Totals: **✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8**.
- **Final verification and preparation (2026-11-26 evening → 27):**
  - **verification** (`docs/STABILISATION_VERIFICATION_REPORT.md`):
    - full gate green (unit 272/272, e2e 379/379);
    - A8/A11 suites 93/93;
    - 36 live checks on a restored copy of the dev data;
    - A11 on realistic data (clean and seeded);
    - browser walkthrough **95/95** (2026-11-28 10:33);
  - **Stage A rehearsed** on a restored copy of `neuraops` (`docs/D8_STAGE_A_REHEARSAL_REPORT.md`):
    - verified backup;
    - 7 migrations, no drift, data unchanged row by row;
    - Shivneri 254/0 linked, then 0;
    - Rajhans legacy and unlinked;
    - 0 mismatches.

    `neuraops` itself unchanged;
  - **A11-R design** (`docs/A11R_LEDGER_CORRECTION_DESIGN.md`): not implemented; decisions R1–R9;
  - **GST approval checklist** (`docs/GST_APPROVAL_CHECKLIST.md`): one sign-off sheet; nothing approved.
- **Decision closure (later on 2026-11-26):**
  - **A8 done** (`7f7a35e`): master `PUT/PATCH` refuse stock changes; the stock card is the controlled path;
  - **A11 done** (`0f85ec6`): stock data-quality checks read the stock movement ledger, with causes and a duplicate check; report only;
  - **GST milestone-1 contract** (`d037c2a`): `docs/GST_MILESTONE_1_CONTRACT.md`, docs only.
- **Branch:** `feature/operations-intelligence`. **16 commits ahead of `origin`, not pushed** (push only when the owner asks). Never merge.
- **Dev DB `neuraops`:** untouched by any session: 13 migrations, no D8 objects.
  - One read-only `pg_dump` was taken on 2026-11-26 at the owner's request, for the rehearsal.
  - **Your own dev app was running against it** (port 3000 + Vite 5173, signed in); stop it before Stage A.
- **Waiting for the owner** (all in `docs/OWNER_DECISIONS_REQUIRED.md`):
  - **Stage A** approval (D8-A) with sub-choices:
    - A2: repeat the dry run;
    - A3: who switches Shivneri to pilot;
    - A4: smoke-check writes;
    - A5: who restarts the dev app;
  - **GST T1** (new): how an order's value is computed once its invoices are GST_V1;
  - **GST:** `docs/GST_APPROVAL_CHECKLIST.md`:
    - §1 G2–G7 + G9;
    - §2 Q-G4a…Q-CUT;
    - §3 G1, G8, G10;
    - §4 the CA's written answers;
  - **A11-R:** R1–R9 in the design §11;
  - D1–D5, D14, Q2, Q3.
- **Next task:** see *NEXT TASK*. There is no independent safe work left in this list; wait for the owner.

## Start here

1. **Read:**
   - `CLAUDE.md` (hard rules);
   - `Memory.md` (living state; update it after every task, with evidence labels);
   - this file;
   - **`docs/OWNER_DECISIONS_REQUIRED.md`** (every open decision, and what each approval authorises);
   - `docs/STABILISATION_VERIFICATION_REPORT.md` (latest verification) and `docs/D8_STAGE_A_REHEARSAL_REPORT.md` (Stage A evidence);
   - `docs/POST_D8_STABILISATION_REPORT.md` (what was done, the A8 plan);
   - `docs/A11R_LEDGER_CORRECTION_DESIGN.md` and `docs/GST_APPROVAL_CHECKLIST.md` (awaiting decisions);
   - `docs/GST_MILESTONE_1_CONTRACT.md` (the contract to implement once approved), `docs/GST_IMPLEMENTATION_DESIGN.md` and `docs/GST_BUSINESS_DECISIONS.md`;
   - `docs/POST_D8_BUSINESS_DECISIONS.md` (every open decision);
   - `docs/POST_D8_REMAINING_ROADMAP.md`;
   - `docs/MODULE_COMPLETENESS_MATRIX.md`.
2. **`git log --oneline -18`** shows, newest first:
   - the status-docs commit (`Memory.md`, this file, matrix, roadmap, registers);
   - the verification-report commit (`docs/STABILISATION_VERIFICATION_REPORT.md`);
   - `89d6fe7` docs(gst): approval checklist;
   - `0d17415` docs(inventory): A11-R design;
   - `22a79e2` docs(d8): Stage A rehearsal report (+ preflight);
   - `a7c46a2` the docs commit (`Memory.md`, this file, matrix, limitations, roadmap, register: A8/A11 status, A11-R);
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

**1. Wait for the owner's answers in `docs/OWNER_DECISIONS_REQUIRED.md` §8.** Do not repeat the analysis. **Only the milestone whose decisions are recorded may start:**
- D8-A → Stage A;
- G2–G7 + G9 + Q-G4a…Q-CUT + T1 → the GST M1 build;
- R1–R9 → the A11-R build.

Each authorises exactly what the register's §0 table says.

**2. Safe work that needs no decision:** none left. A11 is done, and A11-R is designed but needs R1–R9. Do not start the Mould Master or procurement.

**2a. If Stage A is approved:**
- follow the preflight §6 checklist step by step (6.0 set-up → 6.11 close), with the owner's A2–A5 choices;
- the step-3 dry run is skipped only if the owner waived it (A2) **and** the baseline checksums equal §5;
- stop on any check that fails.

**2b. If R1–R9 are approved:**
- implement A11-R per `docs/A11R_IMPLEMENTATION_READINESS.md` (M, three commits; migration after the D8 ones);
- exclude `inventory.reconcile_approve` from the Inventory Manager role.

**3. After G2–G7, G9 and T1 are decided: GST milestone 1** (see also `docs/GST_IMPLEMENTATION_READINESS.md`: move all six order-value sites to the GST module) = GST-1 (masters) + GST-2 (calculation, snapshot, immutability, legacy flag) + GST-3 (printing). Follow `docs/GST_MILESTONE_1_CONTRACT.md` (rules §2, plan §4, invariants, tests §5, migration and rollback §6), and the design's §4–§7:
- one additive migration (after the D8 migrations; tested on `neuraops_test` and a scratch DB; never the dev DB without approval);
- calculation in integer paise in `ledgers/gst.ts`;
- legacy invoices flagged and printed as issued.

**4. Browser walkthrough:** **95/95 on 2026-11-28 10:33 IST** (after two attempts on 2026-11-27 stopped while the Mac slept on battery). Run it awake and on the charger, between 00:00 and 20:15, e.g. `caffeinate -dims Frontend/scripts/production-run-smoke/run.sh`.

## What happened on 2026-11-28 (decision closure; docs only)

- **No code, test, migration or data changed.**
  - `neuraops` was read only, with `default_transaction_read_only=on`: checksums, companies, link counts, stock reconciliation, connections, permissions, migration checksums.
  - Nothing was pushed.
- **New documents:**
  - `docs/OWNER_DECISIONS_REQUIRED.md`;
  - `docs/GST_IMPLEMENTATION_READINESS.md`;
  - `docs/A11R_IMPLEMENTATION_READINESS.md`.
- **Updated:**
  - `docs/D8_STAGE_A_PREFLIGHT.md` (§6 rewritten as a checklist; §7, §8; new §9);
  - pointers in the roadmap and `POST_D8_BUSINESS_DECISIONS.md`;
  - `Memory.md`.
- **Findings:**
  - the dev app (`nest start --watch` 55914, `dist/main` 72748 on :3000, Vite 5115 on :5173) still runs against `neuraops`. It last rotated a refresh token on 2026-11-28 at 10:31 IST;
  - it runs D8 code against the pre-D8 schema and has already synced the D8 permissions (65; `production.signoff` granted to the Company Admin and Production Manager roles);
  - the linker writes one `production.history_linked` audit row;
  - Prisma's migration checksum = SHA-256 of `migration.sql` (hashes in preflight §6.12);
  - Stage B pilot days need runs on the run-entry screen, because the demo generator uses the old entries;
  - GST T1 (six order-value sites);
  - the GRN rate is limited to 0–28% (40% exists; outside M1);
  - A11-R R3 vs `all('inventory')`.

## What happened in the verification session (2026-11-26 22:39 → 27)

- **No code or test changed.** Docs only, five commits; nothing pushed.
- **New documents:**
  - `STABILISATION_VERIFICATION_REPORT.md`;
  - `D8_STAGE_A_REHEARSAL_REPORT.md`;
  - `A11R_LEDGER_CORRECTION_DESIGN.md`;
  - `GST_APPROVAL_CHECKLIST.md`.
- **Updated:** the preflight (freeze, O-1), matrix, roadmap (item 4c A11-R), registers, `Memory.md`.
- **Backup:** `Backend/backups/neuraops-stage-a-rehearsal-20261126-224109.dump`, SHA-256 `9b8ef6d1…8d3e1`. Read-only; restores to a copy whose 79 tables are identical to the source.
- **How the live checks were done** (reuse them for A11-R and GST):
  - restore the copy;
  - `migrate deploy` it;
  - compile the backend into a scratch folder (`npx tsc -p tsconfig.build.json --outDir <dir>`; run with `NODE_PATH=Backend/node_modules`);
  - start it on a spare port with a throw-away `JWT_ACCESS_SECRET` and `RESEND_API_KEY=`;
  - call it with tokens signed by that secret: `{sub, scope:'company', ver: token_version}`, HS256, issuer `neuraops`. The guard rebuilds the session from the DB, so no password is needed.
- **Scratch databases** (`neuraops_restore_check`, `neuraops_link_before`, `neuraops_stagea_rehearsal`) were all dropped.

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
  - latest backup `Backend/backups/neuraops-stage-a-rehearsal-20261126-224109.dump` (read-only, 2026-11-26 22:41, verified). Stage A still takes a new one after the freeze;
  - a dev backend (`nest start --watch`, port 3000) and Vite (5173) were found running against it on 2026-11-26.
- **`neuraops_test`:** e2e only. The suite refuses names without "test" and applies migrations itself (20).
- **`neuraops_smoke_*`:** created and dropped by each walkthrough run. None remain.
- **`neuraops_demo_oi`, `neuraops_demo_p3`, `neuraops_tenancy_rehearsal`:** older demo or rehearsal DBs; passwords are with the owner.

## Gotchas

- `psql` and `pg_dump` are not on `PATH`: use `/opt/homebrew/opt/postgresql@18/bin`.
- **The audit log redacts keys matching `pass|token|secret|hash|authorization|cookie`.**
- **Recording-mode lock:** every mode-dependent production write takes `production-recording-mode:<company>` shared, first. The Super Admin's switch takes it exclusively.
- **Unified-mode DB triggers:** a new `machine_entry` row in a unified company only as a correction replacement.
- **Browser walkthrough:** must run between 00:00 and 20:15 local time (the demo generator records today's Day shift at 20:15). It builds the backend from `src/` (and rewrites `Backend/dist`), so don't edit `src/` while it runs.
- **Comparing restored copies:** set `PGTZ=UTC` (or `ALTER DATABASE … SET timezone TO 'UTC'`), or every `timestamptz` row hash differs.
- **Stock movement enums are stored lowercase** (`raw`, `packaging`, `product`; `receipt`, `adjustment`, …) in raw SQL.
- **OEE arithmetic:** while performance is not capped, availability × performance = ideal time ÷ planned time. Moving minutes between downtime and run time does not change OEE; only quality or output does.
- **Tests that read several rows** and compare them as arrays must `orderBy` (F1).
- **Test helpers:**
  - `PrismaService` adds `companyId` to every `where`; `AuditService.record` needs `companyId` explicitly;
  - `ConflictError` / `BadRequestError`: the second argument is field errors, not a code (use `CodedError` for codes);
  - `active-records.spec.ts` fails if a production or product-entry read names neither `ACTIVE` nor `INCLUDING_CORRECTED`;
  - Radix `<Select.Item>` cannot have an empty value (use the sentinels `none` / `all`).
- Check before writing a file (an e2e suite was once overwritten); use unique names.

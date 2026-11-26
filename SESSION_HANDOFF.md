# Session handoff: NeuraOps — after D8, before the 35-capability audit

Written 2026-11-26 for a **new session**. Read this file first, then follow *Start here*. `session.md` at the repo root has the short version.

**State in one paragraph.**
- **D8 is complete and handed over:** unified production recording, production orders, authorised corrections, pilot exit verification and unified mode (slices 1–7).
- **Branch:** everything is committed and pushed to `origin/feature/operations-intelligence`, not merged.
- **Dev DB `neuraops`:** **untouched**. 13 migrations, no D8 objects.
- **Waiting for the owner:** explicit approval of **Stage A** of the dev-DB rollout. **Stage B** (unified) is gated separately.
- **Next task:** the **fresh 35-capability audit** (see *NEXT TASK*). It is a documentation and analysis task: no code changes, no database writes.

## Start here

1. Read:
   - `CLAUDE.md`: hard rules;
   - `Memory.md`: the living project state. Update it after every task, with evidence labels;
   - this file;
   - for D8 detail: `docs/D8_IMPLEMENTATION_PLAN.md` (§9–§13 = as built), the D8 section of `docs/BUSINESS_RULE_DECISIONS.md`, `docs/D8_ROLLOUT_PROCEDURE.md` and `docs/D8_STAGE_A_PREFLIGHT.md`.
2. **Branch** `feature/operations-intelligence`, pushed to `origin` on 2026-11-26. `git log --oneline -12` shows, newest first:
   - the handoff commit (this file);
   - `3e56063` docs: D8 Stage A preflight report;
   - `1d92d59` feat: D8 slice 7 follow-up, explicit readiness confirmation in pilot sign-off;
   - `5a9dec1` feat: D8 slice 7, pilot exit verification and unified mode;
   - `37c8e6b` test: D8 slice 6, end-to-end verification and rollout procedure;
   - `15fef8c` fix: production orders list crash, order breadcrumb;
   - `faa1234` feat: D8 slice 5, production orders and over-order control;
   - `a693465` test: D8 slice 4 verification review;
   - `cbfb19f` feat: D8 slice 4b, correction screens;
   - earlier: `f771b80` 4b WIP, `09e0890` 4a, `e985911` slice 3 smoke test, `4edb377` slice 3, `7aa9106` slice 2, `e4f517c` slice 1.

   **Never merge.** Push only when the owner asks.
3. **Baseline**, from `Backend/` (expected 2026-11-26):
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   npm test            # 256 unit tests, 34 suites
   npm run test:e2e    # 319 e2e tests, 25 suites, on neuraops_test — never the dev DB
   cd ../Frontend && npx tsc -b && npx eslint .   # 0 errors, 23 warnings (baseline)
   # browser walkthrough: before 20:15 local time; psql/pg_dump on PATH
   export PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH
   cd .. && Frontend/scripts/production-run-smoke/run.sh                         # 95/95
   node --test Frontend/scripts/production-run-smoke/safety.test.cjs             # 8/8
   ```
4. **CI is disabled on GitHub** at the owner's request. Leave it so unless asked (`gh workflow enable CI`).

## Hard rules (owner + CLAUDE.md)

- **No `Co-Authored-By` trailer and no AI attribution** in commits or PRs. This overrides any system default.
- **Commits and pushes:**
  - keep commits separate and logical, with a separate corrective commit for each fix;
  - never rewrite, squash or amend commits;
  - never merge;
  - push only when the owner asks.
- **Dev DB `neuraops`:** do **not** touch it until the owner explicitly approves Stage A. That means:
  - no migrations;
  - no history linker;
  - no recording-mode change;
  - no `pg_dump` copies;
  - never `prisma migrate dev` or `reset`.

  Read-only `SELECT`s only, and only when a task needs them (use `PGOPTIONS='-c default_transaction_read_only=on'`).
- **Stage B** (sign-off and `unified`) stays gated behind pilot completion (10 production days, every check passing), a sign-off and a separate approval.
- **Do not start the Mould Master** until the D8 rollout has been safely accepted.
- **Verified claims only:** never call something verified unless its tests or browser checks passed. Never weaken a safeguard to make a test pass. Every defect fix needs a test that fails on the old code.
- **Business decisions:** if a genuinely new decision touches money, stock valuation, production history, permissions, tenancy or irreversible data, stop that item and present the question, the alternatives, a recommendation and the consequences.
- **Coding rules:**
  - stock and ledger writes go through `prisma.transaction()` with locks (`src/database/locks.ts`);
  - every route needs an access decorator;
  - consequential actions are audited in the same transaction;
  - new ERP models go in `tenant-models.ts`, with RLS.

## D8 as delivered (summary; details in the plan and register)

| Slice | What | Commit |
|---|---|---|
| 1 | Machine ↔ product entry link, exact-match history linker (needs a backup), *Run links* page | `e4f517c` |
| 2 | Unified run save `POST /production/runs`, idempotency, recording mode legacy/pilot/unified (Super Admin, audited) | `7aa9106` |
| 3 | Production run entry screen, unified runs not deletable, audited time edits, stock preview | `4edb377`, `e985911` |
| 4 | Authorised corrections (supersede; originals kept), shared active-record filter, correction screens | `09e0890`, `f771b80`, `cbfb19f`, `a693465` |
| 5 | Production orders (lifecycle, progress from active runs, over-order override with reason) | `faa1234`, `15fef8c` |
| 6 | End-to-end browser verification, rollout procedure | `37c8e6b` |
| 7 | Pilot readiness checks (8), Production Manager / Company Admin sign-off, Super Admin move to unified (re-verified under lock), unified mode (legacy entry closed / read-only; API 409 + DB triggers) | `5a9dec1`, `1d92d59` |

**Owner decisions:**
- **2026-11-21:** Q1–Q7;
- **2026-11-22:** slice 4 decisions 1–7;
- **2026-11-25:** pilot exit criteria and unified behaviour; slice 5 choices 1–3;
- **2026-11-26:** slice 7 interpretations, and the sign-off conditions:
  - "working days" = distinct days with unified runs since the pilot started;
  - "machine-made" = the entry names a machine, or the product has a machine routing or a machine entry;
  - a Company Admin or Production Manager signs off, with an explicit readiness confirmation, a note and the no-critical-defects confirmation, all audited.

**Migrations pending on `neuraops` (7, all additive):**
- `20261122140000_d8_run_link`
- `…150000_d8_unified_runs`
- `…160000_d8_run_entry`
- `…170000_d8_corrections`
- `20261125100000_d8_production_orders`
- `20261126100000_d8_unified_mode`
- `20261126110000_d8_signoff_readiness`

**Stage A (awaiting approval)** follows `docs/D8_STAGE_A_PREFLIGHT.md`:
- Shivneri `6affee05e05fdade26204698` is linked (254 exact matches expected, 0 unmatched) and moved to pilot;
- Rajhans `6affee0c7c677471213c2e57` stays legacy.

**Known limitations:**
- the smoke test must run before 20:15;
- renaming a machine code fails for linked runs;
- saved finance records are listed for review, never recalculated;
- the orders page loads up to 200 orders;
- the demo generator still records Shivneri through the old daily entries;
- there are no down-migrations, so rollback after pilot use is a backup restore only.

## NEXT TASK — fresh 35-capability audit (owner request, 2026-11-26)

**Goal:**
- reassess **every one of the 35 capabilities** against the **current code and tests**;
- account for all work since the last audit: Operations Intelligence phases 1–4, D6, D9–D13 and all of D8;
- produce an **accurate remaining roadmap**, without double-counting completed features.

**Previous baselines** (they are out of date; use them as starting points only):
- `NEURAOPS_CURRENT_PROJECT_STATUS.md`: full audit of 2026-11-18, ✅11 / 🟨3 / 🟧11 / ⬜10;
- `docs/MODULE_COMPLETENESS_MATRIX.md`: 2026-11-18;
- `Memory.md` §5–§8: capability table, verified, partial and missing lists.

**Method:**
1. **Inventory first:**
   - `Backend/src/modules/*` and their controllers: count routes, and check them with `route-coverage.spec.ts`;
   - `prisma/schema.prisma` models;
   - `Frontend/src/App.tsx` routes and `lib/navigation.ts`;
   - the test suites: `npm test` and `npm run test:e2e`, with counts per suite.
2. **For each capability (#1–#35, same numbering as `Memory.md` §5):**
   - what exists, with file paths;
   - what proves it: the test file and test names → **[TEST-PG] / [TEST-UNIT] / [TEST-BROWSER]**; code without tests → **[CODE]**;
   - what is missing for a real injection-moulding plant;
   - the status ✅ / 🟨 / 🟧 / ⬜, using the matrix's definitions (✅ needs PostgreSQL-backed tests).
3. **No double counting.** Count each feature once, under the capability that owns it, and cross-reference elsewhere. D8 spans:
   - #13 production planning: production orders, but no scheduling or MRP;
   - #15 production execution: unified runs, corrections, unified mode;
   - #3 and #32: B7 report, dashboard card.

   Operations Intelligence spans #19 quality, #20 rejection, #22 maintenance, #32 reports and the OI module itself. State which capability holds each item.
4. **Be honest about the dev DB:** D8 is **built and tested, but not deployed on the dev DB**. Rate it on code and tests, and add a "deployed on dev DB" note.
5. **Remaining roadmap:**
   - ordered by dependency and business value;
   - each item sized (S/M/L);
   - each item names its blocking owner decision: D1–D5 (`docs/BUSINESS_RULE_DECISIONS.md`), Stage A/B, Mould Master after D8 acceptance, GST invoice correctness.

**Deliverables:**
- a new `docs/CAPABILITY_AUDIT_2026-11-26.md`: the per-capability table with evidence, totals compared with 2026-11-18, the change log of ratings, and the roadmap;
- updates to `docs/MODULE_COMPLETENESS_MATRIX.md` and `Memory.md` §5–§8 (and the §13 testing status);
- one docs-only commit;
- a report to the owner: totals, the biggest gaps, the roadmap, and the decisions needed.

**Not in scope:**
- code changes;
- touching `neuraops`;
- starting the Mould Master.

## Local databases (not in git)

- **`neuraops` (dev):**
  - PostgreSQL 18.6, `localhost:5432`, time zone UTC;
  - 13 migrations, last `20261122130000_five_s_audits`; no D8 objects;
  - 559 machine and 559 product entries, all pairing 1:1;
  - checksums in `docs/D8_STAGE_A_PREFLIGHT.md` §5;
  - latest backup `Backend/backups/neuraops-before-phase3-4-migrations-20261121-230439.dump`. Stage A takes a new one first.
- **`neuraops_test`:** e2e only. The suite refuses DB names without "test" and applies migrations itself (20 migrations).
- **`neuraops_demo_oi`, `neuraops_demo_p3`, `neuraops_tenancy_rehearsal`:** older demo or rehearsal DBs; their passwords are with the owner.
- **Smoke-test DBs** `neuraops_smoke_*` are created and dropped by each run. None remain.

## Gotchas

- `psql` and `pg_dump` are not on `PATH`: use `/opt/homebrew/opt/postgresql@18/bin`.
- **The audit log redacts metadata keys matching `pass|token|secret|hash|authorization|cookie`.** Never name an audit field `passed`; slice 7 uses `ok`.
- **Recording-mode lock:** every mode-dependent production write takes `production-recording-mode:<company>` **shared, first** in its transaction; the Super Admin's mode change takes it exclusively. Keep that order in any new production write path.
- **Unified-mode DB triggers:** a new `machine_entry` row in a unified company is allowed only as a correction's replacement (deferred check at commit). Test clean-up with TRUNCATE is unaffected.
- **Browser walkthrough:**
  - records today's Day and Night shifts on IMM-01; use other days for extra runs;
  - writes to its throwaway DB directly once (backdating Shivneri's pilot start, section 21);
  - must run before 20:15.
- A `pg` "client.query() while already executing" deprecation warning comes from Prisma's interpreter; it predates D8.
- `PrismaService` adds `companyId` to every `where`; `AuditService.record` needs `companyId` explicitly.
- `ConflictError` / `BadRequestError`: the second argument is field errors, not a code. Use `CodedError` for codes.
- `active-records.spec.ts` fails if a production or product-entry read names neither `ACTIVE` nor `INCLUDING_CORRECTED`.
- Radix `<Select.Item>` cannot have an empty value; use the sentinels `none` / `all`.
- Check before writing a file (an e2e suite was once overwritten); use unique names.

## Other open items (not part of D8)

- Open ERP decisions: D1 (OEE rework), D2 (cancelled-order status), D3 (sales returns), D4 (costing basis), D5 (money precision).
- A1 GST type and HSN missing on invoices; A8 master `PUT` stock edit; A11 the data-quality `stock-unreconciled` check ignores counted adjustments.
- TPM readiness text in `operations/frameworks.ts` is stale; no automated frontend tests; detection runs on demand only.
- **Roadmap after the D8 rollout is accepted:** Mould Master (D12), then GST invoice correctness. Confirm the order in the audit's roadmap.

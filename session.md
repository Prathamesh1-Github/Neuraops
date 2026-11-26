# NeuraOps — session state (2026-11-26)

Read this first on any machine. Then read `CLAUDE.md` (hard rules), `SESSION_HANDOFF.md`, `Memory.md` (living project state) and `docs/D8_IMPLEMENTATION_PLAN.md` (§10 = slice 4).

---

## 1. The project

NeuraOps is a multi-tenant ERP for plastics injection-moulding plants.
- **Backend:** `Backend/`, NestJS 11 + Prisma 7 + PostgreSQL with row-level security per company.
- **Frontend:** `Frontend/`, React + Vite + TypeScript.
- **Demo companies** (local demo DBs only): Shivneri Polypack (the D8 **pilot**) and Rajhans Closures (stays **legacy**).

## 2. What we are building: D8, unified production recording

**The problem.** A plant records production twice today:
- the **machine daily entry** (`productions`: times and OEE);
- the **product daily entry** (`product_productions`: moves stock, consumes the BOM).

The two can disagree, and nothing links them.

**The owner's decision** (approach A, Q1–Q7, 2026-11-21): keep both tables but link them 1:1 as one **run**, entered once on one screen and saved in one transaction. Rollout is company by company: `legacy` → `pilot` → `unified`. Only a Super Admin changes the mode, with a reason, and it is audited.

| Slice | What | Status |
|---|---|---|
| 1 | Link column + consistency triggers; exact-match **history linker** tool (needs a backup); *Run links* review page; data-quality check | ✅ `e4f517c` |
| 2 | `POST /production/runs`: unified save, idempotency key, rollout mode, double-posting guards | ✅ `7aa9106` |
| 3 | Run entry screen (pilot only), Super Admin mode screen, unified runs not deletable, audited time edits, stock preview | ✅ `4edb377` |
| 3 test | Playwright browser smoke test, one command, own throwaway DB, 44 checks | ✅ `e985911` |
| **4a** | **Authorised corrections, backend** | ✅ `09e0890` |
| 4b | Correction screens + Playwright checks | ✅ 2026-11-25, finished on top of the WIP `f771b80` (see §5) |
| 4 review | Verification of every slice 4 requirement | ✅ `a693465` (tests only; no defect) |
| 5 | Production orders (`production.plan`, `production.override`) | ✅ `faa1234`, fix `15fef8c` |
| 6 | Final verification + rollout procedure | ✅ `37c8e6b` |
| 7 | Pilot exit checks, Production Manager sign-off, Super Admin move to unified, unified mode (owner decisions 2026-11-25) | ✅ slice 7 commit; browser 95 checks |
| after D8 | Mould Master, then GST invoice correctness | waiting for the owner's acceptance of D8 |

## 3. Slice 4: owner decisions (approved 2026-11-22)

1. **Every linked pair can be corrected:** unified runs and history-linked pairs. Unlinked legacy entries are unchanged. An uncorrected history-linked pair keeps its delete-in-order behaviour; once corrected, the original and the replacement are history and cannot be deleted.
2. **No new `recorded_via` value:** the replacement keeps the original's.
3. **Correctable fields:** product, machine, date, shift, total/scrap/rework units, ideal cycle time. Every existing validation, duplicate, overlap, stock and line rule applies to the replacement.
4. **Stock is checked on the net effect:** refused only if an item would end below zero.
5. **Reports use the replacement's date.** A correction touching a **previous month** needs explicit confirmation naming both periods. Saved month-end finance is never changed; the figures to review are listed.
6. **One shared, explicit filter** (no hidden global Prisma filter) on the 15 analytic reads and 6 write-path guards, with explicit historical access. Delete-guard counts keep history. Regression tests prove nothing double-counts.
7. **Lists hide superseded records** by default; *Show corrected originals* on the Production records page; full correction history on each run.

**Mandatory requirements:**
- one transaction;
- lock order: original rows → machine-day advisory locks (sorted) → product rows → raw-material rows (sorted);
- two simultaneous corrections of one run give exactly one success and one 409;
- no partial writes;
- tenant isolation;
- `production.correct` enforced on the server;
- originals, stock movements and audit preserved;
- correction references block deletion.

## 4. What 4a built (`09e0890`)

**Migration `20261122170000_d8_corrections`:**
- `superseded_at` / `superseded_by_id` on both tables;
- table `production_corrections` (RLS, insert-only, RESTRICT foreign keys to both pairs);
- triggers: a record is superseded only by its correction; superseded records and their detail lines are frozen.

**API:**
- `POST /production/:id/corrections`;
- `POST /production/:id/corrections/preview` (the same correction in a rolled-back transaction);
- `GET /production/:id/corrections` (history chain);
- `?includeCorrected=true` on `GET /production` and `GET /productproduction`.

**Permission `production.correct`:** Company Admin and Production Manager, granted to existing roles by the startup catalogue sync.

**Shared filter:** `Backend/src/modules/production/active-records.ts` (`ACTIVE`, `INCLUDING_CORRECTED`, `activeUnless`). A source-scan unit test fails if any production read uses neither.

**Tests:**
- unit 237/237;
- e2e 292/292, including `production-corrections.e2e-spec.ts` (12) and `production-corrections-reconciliation.e2e-spec.ts` (6). The latter compares two identical plants (one corrected, one saved directly) across every report, dashboard, OEE, finance, stock, quality and OI reader.

## 5. Slice 4b: done (2026-11-25)

Scope: `docs/D8_IMPLEMENTATION_PLAN.md` §10.3; as built: §10.4. No migration.

**Built:**
- correction dialog and history dialog (`Frontend/src/components/production/CorrectionDialog.tsx`) on the run entry screen's saved runs and the Production records page;
- *Show corrected originals* toggle, *Corrected* / *Corrected original* badges, corrected runs locked;
- after a save refused with 409 (someone corrected the run first), the list behind the dialog reloads;
- list rows carry `productEntryId` / `correctedFromId`;
- smoke test: 44 → 60 checks. The runner links Shivneri's history with the real slice 1 tool in its throwaway DB, after a `pg_dump` (262 linked, 0 unmatched).

**Verified:**
- backend: unit 237/237, e2e 292/292, typecheck/lint/prettier clean;
- frontend: `tsc -b`, eslint (0 errors, 23 warnings), build;
- smoke-runner safety self-test 8/8;
- browser smoke test **60/60 on four consecutive runs** (two on the final code); after slice 5 the walkthrough has **82 checks: 82/82 three times in a row**;
- one ad-hoc browser check of the 409 path.

**Next (end of 2026-11-25):** D8 slices 5 and 6 are done (see `SESSION_HANDOFF.md`, *NEXT STEP*). Waiting for the owner on four things:
- the slice 5 implementation choices;
- the pilot exit criteria and `unified` mode;
- the dev-DB rollout (`docs/D8_ROLLOUT_PROCEDURE.md`);
- pushing.

Everything after `f771b80` is local only.

**Running the smoke test on this Mac:** `psql` and `pg_dump` are not on the default PATH. Use:
```bash
PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH Frontend/scripts/production-run-smoke/run.sh
```

## 6. Rules in force

- **No AI attribution** in commits or PRs.
- Push only when the owner asks; never merge.
- **Dev DB `neuraops`:**
  - do not apply the 4 pending D8 migrations;
  - do not run the history linker;
  - do not change any company's recording mode;
  - never `prisma migrate dev` or reset.

  The dev rollout needs separate approval, a `pg_dump` and a dry run on a copy.
- **Shivneri stays demo-only** until slice 4 is fully implemented and verified.
- e2e runs only against `neuraops_test`. The smoke test creates and drops its own `neuraops_smoke_*` DB and refuses the dev, e2e and production databases.
- Stock and ledger writes go inside `prisma.transaction()` with locks. Every route needs an access decorator. Consequential actions are audited in the same transaction. Each defect fix needs a test that fails on the old code.
- Before each part, document its scope and migration impact. After each part, report tests, risks and the commit hash.

## 7. Known risks

- Renaming a machine code fails for linked or corrected runs: the DB refuses the cascaded change (slice 1 behaviour).
- Saved month-end finance records are listed for review, never recalculated.
- The 409 message after a lost correction race names the current record by id, not by machine/date.
- The smoke test only reproduces before 20:15 local time: the demo data records today's Day shift at 20:15.

## 8. Setting up on a new machine

```bash
git fetch && git checkout feature/operations-intelligence
cd Backend && npm ci          # needs Backend/.env (copy from .env.example; DATABASE_URL, JWT_ACCESS_SECRET ≥ 32 chars)
cd ../Frontend && npm ci
# PostgreSQL running locally; create neuraops_test for e2e (the suite migrates it itself)
cd ../Backend && npm run typecheck && npm test && npm run test:e2e
```

Passwords for the local demo DBs were given in chat only; the smoke test makes its own random ones.

# Session handoff: Operations Intelligence

Hand this file to a new session first. Written 2026-11-21 after Operations Intelligence phases 1 and 2; updated the same day after phase 3 steps 1–3 (defect capture, SPC, 5 Whys).

## Start here

1. Read `CLAUDE.md`, then `Memory.md` (living project state; update it after every task, with evidence), then `docs/OPERATIONS_INTELLIGENCE_PLAN.md` (assessment, framework readiness, architecture, phases, owner decisions in §18a).
2. Branch: **`feature/operations-intelligence`**, pushed to `origin`. It was cut from `pre-development` @ `98fe522`.
   - `28d83a0` Operations Intelligence phase 1
   - `549d110` phase 2 plus this file (pushed; CI green, incl. Docker image builds)
   - `57bf41d` phase 3 steps 1–3; the next commit: steps 4–5 (FMEA, one-pagers). Not pushed.
3. Check that everything still passes before changing anything (run from `Backend/`):
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   npm test            # expect 216 unit tests
   npm run test:e2e    # expect 248 e2e tests on neuraops_test (never the dev DB)
   cd ../Frontend && npx tsc -b && npx eslint .   # 0 errors, 23 warnings (baseline)
   ```

## The brief

The owner pasted a long "master prompt": integrate a **deterministic** Operations Intelligence engine (26 operational-excellence frameworks A–Z, problem detection, prioritisation, continuous improvement register, reports, dashboard) into the existing ERP. The rules are:

- integrate, don't rebuild;
- **no AI dependency** for any core feature;
- never fabricate data, or present estimates as actuals;
- baselines are never overwritten;
- work in phases.

The full text isn't in the repo. Its requirements are reflected in the plan doc, which covers the 18 assessment points the prompt required.

## What exists (all tested)

### Backend: `Backend/src/modules/operations/`

| File | What it does |
|---|---|
| `measures.ts` | One function per project-measurable KPI (OEE and its parts, cycle deviation, downtime/changeover share, scrap, FPY, rework, material variance %, OTD). Built on the same primitives as the reports. A unit test asserts that measure = report KPI. |
| `detection.ts` | 18 rules, each a pure function of (dataset, params, targets, projects). They use σ-based confidence and raise only an anomaly or a deviation, never a root cause. Parameters are per-company in `oi_settings`. `mrp-shortage` supersedes `stockout-risk` for the same material. |
| `priority.ts` | Weighted, transparent score. Factors without data are left out. Management can override it with a rationale. |
| `lifecycle.ts` | Project stages and their gates. Approval stages need `operations.approve`. `evaluate()` compares baseline / check / target and never decides. |
| `frameworks.ts` | The 26 frameworks with readiness and reason, plus selection rules per problem category. |
| `pareto.ts` | Pareto explorer measures. |
| `operations.service.ts` | Scan (dedupe, suppression, recurrence), problem workflow, settings, KPI targets, overview. |
| `projects.service.ts` | The register: append-only measurements, actions, causes (verifying one needs evidence), RACI, decisions, verified benefits. |

### Backend: intelligence additions

- `intelligence/calc/planning.ts`: capacity on three bases (theoretical / practical / demonstrated) with order feasibility; time-phased multi-level MRP.
- Four reports in `intelligence/reports/planning.ts`: `capacity-analysis` (B4), `material-requirements` (F8), `inventory-optimisation` (F5), `cost-leakage` (H8). 24 of the catalogue's reports are now implemented.

### Database

Migrations `20261121120000_operations_intelligence` and `20261121180000_oi_kpi_targets`. Every table has forced RLS and composite FKs.

| Table | Rule |
|---|---|
| `oi_problems` | |
| `oi_projects` | |
| `oi_project_measurements` | append-only (DB trigger) |
| `oi_project_actions` | |
| `oi_project_causes` | |
| `oi_project_members` | |
| `oi_project_events` | append-only |
| `oi_settings` | |
| `oi_kpi_targets` | append-only |

### Access

The module is `operations`, with permissions view / manage / approve / configure. It is **requested**, not core (owner decision OI-1): companies must request it and the Super Admin approves it.

### Frontend: `Frontend/src/pages/operations/`

Pages: dashboard, problems, problem detail, register, project detail, Pareto, frameworks, settings, KPI targets. They sit in the nav group **Operations**. The new reports appear automatically in **Reports**.

### Demo environment

`npm run demo:environment` uses `prisma/demo/operations.ts` plus the `operations:` block in `plant-pune.ts` and `plant-vapi.ts`. It replays:

- weekly detection;
- triage by each manager;
- dismissals and priority overrides;
- KPI targets;
- closing problems that later scans no longer find;
- 5 improvement projects at different stages.

### Phase 3 so far (steps 1–3)

- **Defect capture (OI-7, optional):** `defect_types` master (`/defect-types`, read = `production.view`, change = `production.edit`) and `production_defects` lines on the **machine** entry (operators enter machine entries first; the product entry copies scrap from them). Σ scrap lines ≤ scrap units, Σ rework lines ≤ rework units; the remainder is shown as "Not classified", never spread over types. Update without `defects` keeps the lines; `[]` clears. Files: `production/defect-types*.ts`, `production.rules.ts` (`validateDefects`), form `ProductionInputForm.tsx`, page `DefectTypesPage.tsx`.
- **Quality views** (`operations/quality.ts`, `operations/spc.ts`, page `operations/QualityPage.tsx`, route `/operations/quality`): defect check sheet; scrap p-chart per machine entry with varying limits, optional baseline, Western Electric 1–4, σz and Laney p′ (user's choice, never automatic). On the demo data σz ≈ 13, so a plain p-chart flags most entries; the page says so. Product defect tolerance is a separate specification line. No capability (no measured variables).
- **Pareto:** `scrap-by-defect`, `rework-by-defect` (by defect or category). **Detection:** scrap-rise evidence lists the recorded defects and says the largest is not necessarily the cause.
- **5 Whys** (`oi_why_chains`, `WhyChains.tsx` under the project's Causes tab): concluding records the last answer as a *suspected* cause and freezes the chain; verification stays the existing evidence-based cause flow. The fishbone panel already existed.
- **Demo:** profile `defects:` blocks; Shivneri classifies from day −42 (IMM-01 black-specks episode −21…−15), Rajhans from −35. Uses its own random stream, so the rest of the story is unchanged.

### Phase 3 steps 4–5

- **FMEA** (`operations/fmea.ts`, `fmea.service.ts`, `fmea.controller.ts`, pages `FmeaPage.tsx`, `FmeaDetailPage.tsx`): owner decision **OI-9** — traditional RPN only, labelled as such, never as AIAG & VDA 2019 Action Priority; do not write the AP table from memory. Adding AP later = a new entry in `FMEA_METHODS` (+ allow it in the `fmea.method` setting). Each rating row stores S/O/D, method, method version and result; results are never recalculated. Revised ratings need the action taken; closed items must be reopened before edits.
- **One-pagers:** `/operations/projects/:id/one-pager` (`OnePagerPage.tsx`), A3 or DMAIC (by methodology, switchable), printable; composed only from the register; empty sections say so.

### Docs updated

`README.md`, `API_DOCUMENTATION.md`, `MANUFACTURING_INTELLIGENCE.md`, `docs/REMEDIATION_LOG.md` (R27), `Memory.md`.

## Owner decisions (2026-11-21, plan §18a)

- **OI-1:** `operations` is a requested module.
- **OI-3:** `operations.approve` is Company Admin only by default.
- **OI-4:** verified benefits are entered only by an approver, with evidence.
- **OI-7:** new operator-screen fields (downtime reasons, defect types, moulds, changeover lines) are approved for later phases. Introduce them as optional fields first.
- Still open, from the ERP-wide register (`docs/BUSINESS_RULE_DECISIONS.md`):
  - D1: OEE rework definition
  - D4: costing basis; this blocks valuing machine hours in cost leakage
  - D8: machine entry vs product entry
  - D2, D3, D5

## Local databases (not in git)

- **`neuraops` (dev):** both OI migrations are applied. It has **no** Operations demo data. Backups taken this session are in `Backend/backups/`:
  - `neuraops-before-operations-intelligence-20261121-124417.dump`
  - `neuraops-before-oi-kpi-targets-20261121-133106.dump`
- **`neuraops_demo_oi`:** a fully generated demo with Operations history. All accounts share one password, given to the owner in chat. It is not stored anywhere, so ask the owner. Whether to swap it in for `neuraops` is the owner's call.
- **`neuraops_demo_p3`:** generated 2026-11-21 with phase 3 data (defects) and all 7 migrations. Company users and the Super Admin have passwords given to the owner in chat only. The click-through added three test 5 Whys chains (and suspected causes) to Shivneri project CI-0003.
- The dev DB `neuraops` does **not** have `20261121200000_oi_defect_capture` or `20261121210000_oi_why_chains`. Both are additive; take a `pg_dump` first, as before.
- **`neuraops_test`:** used only by the e2e suite.

## Gotchas learned this session

- **Check before you write a file.** `test/e2e/operations.e2e-spec.ts` (the ERP operations suite) already existed, and a Write overwrote it. It was restored from HEAD; the OI suite is `operations-intelligence.e2e-spec.ts`.
- `PrismaService` adds `companyId` to every `where`. For compound unique keys (`companyId_key`) pass the real `currentCompanyId()`, never a placeholder.
- `AuditService.record` needs `companyId` explicitly. Without it the record becomes a platform event.
- Report query parameters are whitelisted by `ReportQueryDto` (`intelligence.controller.ts`). A new report option must be added there, or it is silently dropped.
- Demo scripts run under tsx (no decorator metadata). Construct services by hand, as `prisma/demo/*.ts` does; Nest DI does not work there.
- Demo story steps that fall on Sundays or holidays run the next working morning. Steps run as the project owner, because roles matter: a Production Manager cannot see sales data.
- Never add a Co-Authored-By or any AI attribution to commits or PRs (CLAUDE.md, and the owner was emphatic). Commit or push only when asked.

## Not done or known gaps

- Browser click-through done 2026-11-21 (headless Chrome via `playwright-core` from a scratch folder, not a repo dependency) on `neuraops_demo_p3`: no errors. There are still no automated frontend tests.
- `Field` (`components/form/fields.tsx`) only links its label to the control when given `htmlFor`; many existing forms omit it (the new phase 3 dialogs pass it).
- Detection runs on demand only; the API has no scheduler (phase 5).
- Machine breakdown days have no machine entries in the demo data, so availability during breakdowns is invisible (A13 in Memory.md).
- The old consumption-based check A11 (`stock-unreconciled` ignoring counts) is unrelated to this work and still open.

## Next: phase 3 (quality and structured problem solving)

The plan doc §16 has the full phase table. Suggested order:

Steps 1–3 below are **done** (see "Phase 3 so far"). Continue with step 4.

1. ~~**Defect capture (OI-7, optional fields).**~~
   - Add a `defect_types` master and optional defect lines (code, qty) on the product/machine daily entry.
   - Use a migration with RLS. Run any change to stock or production history past `docs/BUSINESS_RULE_DECISIONS.md`. Adding optional lines doesn't change history.
   - Then add `scrap` by defect type to the Pareto explorer and a defect check sheet.
2. ~~**SPC.**~~ A p-chart of scrap fraction per entry (attribute data that exists now): centre line, varying control limits, Western Electric rules. Keep control limits clearly separate from specification limits. Don't calculate capability.
3. ~~**RCA records.**~~ 5 Whys chains and fishbone on projects (causes already have fishbone categories), linked to evidence.
4. ~~**FMEA register.**~~ Done (see "Phase 3 steps 4–5"). Severity / occurrence / detection with a configurable method (RPN or Action Priority), never auto-rated. Link items to problems and projects. Occurrence evidence can come from defect lines (rate of a defect type for the item's machine/product), shown next to the user's rating, never replacing it. The AIAG & VDA (2019) Action Priority table must be checked against the owner's copy of the handbook before it is relied on.
5. ~~**A3 and DMAIC one-pagers.**~~ Done. Printable views composed from the project record.
6. ~~**Poka-Yoke proposals.**~~ Done (`operations/pokayoke*.ts`, pages `PokaYokePage.tsx`, `PokaYokeDetailPage.tsx`; approver-only verification with evidence, OI-10).

## Phase 4 progress (2026-11-21)

Done, each committed separately: downtime reasons (D9, `f13579d`), changeover detail + SMED (D11, `1661549`), maintenance jobs (D10, `ce7a3d3` + `e38dbd0`), 5S audits (D13). `neuraops_test` was reset (approved; see `docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md`). Evidence per feature: `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`. **Next:** D8 (approach A approved with six conditions in `docs/BUSINESS_RULE_DECISIONS.md`), then the mould master. **CI:** `ce7a3d3` changed `.github/workflows/ci.yml` so that `branches:` sits directly under `on:`; GitHub rejects the file and no job runs — fix before relying on CI.

## Next: phase 4 (original notes)

Owner decisions D8–D13 are in `docs/BUSINESS_RULE_DECISIONS.md`. **Waiting for approval:** the D8 migration approach (`docs/D8_UNIFIED_PRODUCTION_PROPOSAL.md`, approach A recommended) and resetting `neuraops_test` before the mould master (`docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md`). **Can be built now:** downtime reasons (D9: 7 starter reasons per company + own reasons, Σ reason minutes ≤ downtime + changeover, unclassified remainder), changeover lines (D11: from/to product, total, internal, external minutes with activities, consistent totals), maintenance jobs (D10: Maintenance role records, Production Manager approves, operators request; approved completion sets last-maintenance date, next date only with a configured interval, no automatic release to running), 5S audits (D13: standard checklist and scoring, company items allowed).

6. (kept for reference) **Poka-Yoke proposals.** Record proposals, test them and verify their effectiveness.

Every phase is a vertical slice: DB → rules → API → frontend → permissions → audit → unit and e2e tests → demo environment → docs and Memory.md.

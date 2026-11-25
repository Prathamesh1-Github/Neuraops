# Operations Intelligence — progress

Verified status per capability. A capability is **complete** only when its database logic, UI, permissions, calculations and tests have been verified (owner instruction, 2026-11-21). Design and decisions: [OPERATIONS_INTELLIGENCE_PLAN.md](OPERATIONS_INTELLIGENCE_PLAN.md); business rules: [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md).

**Status key:** ✅ complete (verified) · 🟨 in progress · ⏸ approved, not started · ⬜ not started

## Phases 1–3 (committed)

| Capability | Status | Commit | Verification |
|---|---|---|---|
| Core OI: measures, detection, prioritisation, problem and improvement registers, Pareto, frameworks, dashboard | ✅ | `28d83a0` | phase 1 e2e + unit; CI |
| Planning: capacity, MRP, inventory optimisation, cost leakage, KPI targets | ✅ | `549d110` | phase 2 e2e + unit; CI |
| Defect capture, check sheet, defect Pareto, scrap p-chart, 5 Whys | ✅ | `57bf41d` | `defect-capture` e2e 10, 5 Whys e2e 1, unit 27; browser click-through |
| FMEA register (traditional RPN, OI-9), A3/DMAIC one-pagers | ✅ | `2e948f4` | `fmea` e2e 6, unit 7; browser check |
| Poka-Yoke (approver verifies with evidence, OI-10) | ✅ | `d0e67ec` | `pokayoke` e2e 5, unit 5; browser check |

## Phase 4

| Capability | Decision | Status | Verification |
|---|---|---|---|
| Test database reset (abandoned 15 Nov migration) | D12 | ✅ 2026-11-21 | identity confirmed; only `neuraops_test` recreated; 9 current migrations; unit 195/195, e2e 222/222 |
| Downtime reasons | D9 | ✅ 2026-11-21 | DB (RLS, check) · API (validation, permissions) · UI (reasons page, stop lines on machine entry, Pareto) · unit 8 · e2e 6 · full suites 203/203 + 228/228 · demo · browser check (manager, operator) |
| Changeover details | D11 | ✅ 2026-11-21 | DB (RLS, checks: total = internal + external, from ≠ to) · API (Σ internal ≤ changeover, activities add up, nested field errors) · UI (entry block, SMED page) · unit 5 · e2e 6 · full suites 208/208 + 234/234 · demo · browser check |
| Maintenance jobs | D10 | ✅ 2026-11-21 | DB (RLS, status-facts check, no delete) · API (step permissions, machine row locks, audit) · new Maintenance role + sync for existing companies · UI (jobs, by-machine view with measured MTBF/MTTR, job page, machine interval field) · unit 5 · e2e 8 · full suites 216/216 + 242/242 · demo · browser walk-through (operator, technician, manager) |
| 5S audits | D13 | ✅ 2026-11-21 | DB (RLS, append-only audits and scores, score range) · scoring method v1 (equal pillar weights, N/A) · API (complete audits, permissions) · UI (audits + trend, record form, checklist settings, detail) · unit 4 · e2e 6 · full suites 216/216 + 248/248 · demo · browser check |
| D8 slice 1 — history link + review | D8 | ✅ 2026-11-21 | DB link + consistency triggers · exact-match tool (dry run / apply with backup) · review API + Run links page · data-quality check · unit 6 · e2e 6 · full suites 222/222 + 254/254 · dry run + apply on a dev-DB copy: 559/559 linked, all quantities/OEE/stock checksums identical · not applied to dev DB |
| D8 slice 2 — unified run save (API) + rollout mode | D8 | ✅ 2026-11-21 | `POST /production/runs` (one transaction, linked pair, same quantities, one lock order) · idempotency key + `production_run_submissions` · company mode legacy/pilot/unified (default legacy; Super Admin only, reason, audited; unified refused until slice 6) · cross-path double-posting guards · unit 2 · e2e 11 (atomicity, idempotent retry + parallel duplicate, concurrency, cross-path duplicates, reports/OEE/stock reconcile, tenant isolation, rollout authorisation) · full suites 224/224 + 265/265 · not applied to dev DB; no company mode changed |
| D8 slice 3 — run entry screen (pilot only) | D8 | ✅ 2026-11-22 | DB `recorded_via` (immutable; triggers refuse deleting either record of a unified run) · API delete refused 409, Q6 audited time edits (reason, before/after), read-only stock preview, errors name the run, Super Admin mode + history · UI run entry (multi-machine/product, review, per-user pending submission with exact key/body), menu only in pilot, records page locks runs, Super Admin *Production recording* tab · unit 4 · e2e 9 · full suites 228/228 + 274/274 · frontend tsc/eslint (0 errors, 23 warnings baseline)/build · browser 44/44 on a throwaway demo DB (Shivneri pilot, Rajhans legacy) · not applied to dev DB; no company mode changed · **wrong quantities cannot be fixed until slice 4** |
| D8 slice 4a — authorised corrections (backend) | D8 | ✅ 2026-11-22 | DB `superseded_at/by` on both tables, `production_corrections` (RLS, insert-only, FKs refuse deleting either pair), triggers (supersede only by a correction, superseded records and their lines frozen) · `POST /production/:id/corrections` (+ preview by rollback, history), `production.correct` (Company Admin, Production Manager) · one transaction, lock order rows → machine-day → products → raw materials · net stock check · previous-period confirmation naming both periods; saved finance listed, never changed · shared `ACTIVE` filter on 15 analytic reads + 6 guards + linker, source-scan test · unit 9 · e2e 18 (incl. two-plant reconciliation of every report, dashboard, OEE, finance, stock, quality and OI reader) · full suites 237/237 + 292/292 · not applied to dev DB; no company mode changed |
| D8 slice 4b — correction screens | D8 | ✅ 2026-11-25 | correction dialog (`production.correct`, linked runs) on the run entry screen and the Production records page · server review first (original vs corrected, net stock impact, periods, finance figures to review), *Save* only after a current review · previous-period warning naming both periods + explicit confirmation · correction history · *Show corrected originals* toggle, badges, corrected runs locked · list reload after a 409 · API list rows `productEntryId`/`correctedFromId` · browser smoke test 44 → 60 checks (runner links Shivneri's history with the slice 1 tool on its throwaway DB) · full suites 237/237 + 292/292 · frontend tsc/eslint (0 errors, 23 warnings)/build · browser 60/60 on four consecutive runs · not applied to dev DB; no company mode changed |
| D8 slices 5–6 (production orders, pilot) | D8 | ⏸ waiting | — |
| Mould master | D12 | ⏸ (unblocked by the test-DB reset; not started) | — |
| TOC, VSM, TPM metrics, SMED analysis, Kanban, S&OP views | OI-11 | ⬜ (need the records above) | — |

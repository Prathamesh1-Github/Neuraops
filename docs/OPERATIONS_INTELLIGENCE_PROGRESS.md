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
| Unified production recording + production orders | D8 (approach A approved) | 🟨 planning — [implementation plan](D8_IMPLEMENTATION_PLAN.md) submitted 2026-11-21; waiting for decisions Q1–Q7; no workflow changed | existing behaviour, readers (13 query sites), tests and data inspected |
| Mould master | D12 | ⏸ (unblocked by the test-DB reset; not started) | — |
| TOC, VSM, TPM metrics, SMED analysis, Kanban, S&OP views | OI-11 | ⬜ (need the records above) | — |

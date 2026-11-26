# Operations Intelligence — assessment and integration plan

Branch `feature/operations-intelligence` (from `pre-development` @ `98fe522`). Assessment date: 2026-11-21.

This is the first deliverable of the Operations Intelligence brief: what NeuraOps already has, what each of the 26 operational-excellence frameworks can honestly run on today, and the phased plan to integrate them into the ERP. Everything here was verified in the code (`Backend/src`, `Backend/prisma/schema.prisma`) and in the local demo database (two companies, 2026-08-20 → 2026-11-19).

**Design rule that governs everything below:** the engine is deterministic. KPIs, detection, prioritisation, Pareto, statistics, reports and the improvement workflow are plain code, SQL and arithmetic. Nothing calls, installs or needs an AI model, API key or subscription. An optional AI layer could later *explain* results, but it would never compute, validate or change them.

## Status (2026-11-21)

| Phase | State | Evidence |
|---|---|---|
| 1. Core OI | **Built and tested** on this branch: shared measures (`operations/measures.ts`), 15 detection rules, prioritisation, problem register, Continuous Improvement Register (PDCA/DMAIC/A3 stages, append-only baselines and checks, evaluation, causes, actions, RACI, decisions, verified vs estimated benefits, monitoring and regression rule), Pareto explorer, framework readiness and selection, dashboard, settings; 8 frontend pages under **Operations**; demo environment replays weekly detection, triage and 5 projects | 28 unit tests (`operations.spec.ts`, incl. measures = report KPIs); 12 e2e on PostgreSQL with RLS (`operations-intelligence.e2e-spec.ts`); read-only run on both demo companies (14 signals, 28–85 ms); `npm run demo:environment` on an empty DB |
| 2. Production, material and planning | **Built and tested** on this branch: shared `intelligence/calc/planning.ts` (capacity on theoretical / practical / demonstrated bases with order feasibility; time-phased multi-level MRP with planned vs actual consumption and blend composition); 4 reports in the Reports catalogue — Capacity analysis (B4), Material requirements (F8), Inventory optimisation with ABC/XYZ, safety stock, ROP, EOQ, excess and slow movers (F5), Cost leakage without double counting (H8); company KPI targets (`oi_kpi_targets`, append-only history) with a targets page and dashboard panel; 3 detection rules (capacity overload, MRP shortage — replaces the consumption-based stock-out signal for the same material — and KPI off target); demo plants set targets and close resolved stock/delivery problems | 7 hand-checked unit tests (`planning.spec.ts`) + 3 rule tests; e2e for the 4 reports with role/financial gating and for targets (configure permission, append-only, off-target detection); reports run in 17–62 ms on the demo data |
| 3. Quality and structured problem solving | **Built and tested (steps 1–6).** (6) Poka-Yoke proposals (`oi_poka_yokes`): proposed → trial → verified (approver only, evidence mandatory, also a DB check; OI-10) or rejected with a reason; recorded scrap/defect rates before vs during the trial as evidence. (4) FMEA register (`oi_fmea_items`, append-only `oi_fmea_ratings` storing S/O/D, method, method version and result at the time; traditional RPN only, per OI-9; occurrence evidence from defect lines shown beside the rating; status rules; audit). (5) A3 and DMAIC one-page views composed from the project record, printable. Earlier steps: (1) Defect capture per OI-7: `defect_types` master and optional `production_defects` lines on the machine entry (Σ lines ≤ scrap / rework; never assigned automatically), on the machine daily entry form and a Defect types page; scrap/rework by defect type in the Pareto explorer; defect check sheet; scrap-rise evidence shows the recorded defect breakdown without naming a cause. (2) SPC: p-chart of the scrap fraction per machine entry (`operations/spc.ts`) with varying limits, optional baseline period, Western Electric rules 1–4, σz overdispersion diagnostic and Laney p′ as a user-chosen method; product defect tolerance shown as a separate specification line; no capability. (3) 5 Whys chains on projects (`oi_why_chains`); concluding records a *suspected* cause, verified only by a person with evidence; fishbone = causes by 6M. | 39 unit tests (`defects`, `quality`, `fmea`, `pokayoke` specs); 22 e2e (`defect-capture` 10, `fmea` 6, `pokayoke` 5, `operations-intelligence` 5 Whys 1); demo plants build FMEA items (Shivneri 3, Rajhans 2) and Poka-Yoke proposals (Shivneri 1 verified by the Company Admin, Rajhans 1 proposed); demo environment records defects from day −42 (Shivneri) / −35 (Rajhans); browser click-through 2026-11-21 |
| 4. Advanced OpEx | **In progress.** Built and verified: downtime reasons (D9), changeover detail + SMED view (D11), maintenance jobs with approval and release (D10), 5S audits (D13). Approved, not started: unified production recording + production orders (D8, approach A with conditions), mould master (D12; test DB reset done). Not started: TOC, VSM, Kanban, S&OP views. Per-feature evidence: `docs/OPERATIONS_INTELLIGENCE_PROGRESS.md`. | — |
| 5 | Not started | — |

Found while building phase 2: the shared `pareto()` assigned ABC classes from the running amount instead of the running share (R27 in `docs/REMEDIATION_LOG.md`), fixed with a test that fails on the old code. A browser click-through of every Operations page (headless Chrome, demo data) was done on 2026-11-21 with no errors.

---

## 1. Existing architecture and stack

| Layer | What is there |
|---|---|
| Backend | NestJS 11, TypeScript strict, Prisma 7 + `@prisma/adapter-pg`, PostgreSQL 16/18. One Nest module per business area in `Backend/src/modules`. |
| Frontend | React 18 + Vite + TypeScript, Tailwind/shadcn, Recharts, React Router 7. Pages per area in `Frontend/src/pages`. |
| Tenancy | Four layers: `PrismaService` scopes every ERP query by company; `app.company_id` set per transaction; **forced RLS** on every ERP table; composite `(company_id, id)` FKs plus `assert_same_company()` triggers. |
| Access | Global guard, deny by default. Access = active company + active module + approved entitlement + role permission (`access/catalog.ts`). `route-coverage.spec.ts` fails on an unguarded route. |
| Integrity | Stock/money writes in `prisma.transaction()` with `FOR UPDATE` locks; append-only `stock_movements` and `audit_logs`; numbering via advisory lock (`nextNumber`). |
| AI | None. No AI SDK in `package.json`, no model calls anywhere. No scheduler either (`@nestjs/schedule` is not installed). |

## 2. Existing modules and workflows relevant to operations

| Area | Workflow as built | Records |
|---|---|---|
| Machines | Master: cavities, ideal cycle (s/unit), available hours/day, rated kW, declared MTBF/MTTR, maintenance dates, current status. | `machines` |
| Products & BOM | Products with BOM lines, components, machine routing (cycle time per machine), manual jobs, ordered workflow steps, standard cost re-costed on price change. | `products`, `product_raw_materials`, `product_components`, `product_machines`, `product_manual_jobs`, `product_workflow_steps` |
| Production | **Two separate entries (D8):** machine daily entry per machine/shift/product (planned, downtime, changeover minutes, units, scrap, rework → server-calculated OEE); product daily entry (units, scrap, rework, actual material per line → consumes BOM, adds FG). | `productions`, `product_productions`, `product_production_materials` |
| Inventory | Materials and FG balances with an append-only movement ledger, stock card, counted adjustments with reason, reconciliation. | `raw_materials`, `packaging_materials`, `stock_movements` |
| Purchasing | GRN only (no POs): batch, expiry, price, supplier by name, payable. | `stock_intakes`, `purchase_ledgers` |
| Sales & dispatch | Single-product orders with promised date; deliveries raise tax invoices; payments; credit notes with reason (Cancellation, Return, Rate Difference, Quality Issue). | `orders`, `order_deliveries`, `invoices`, `order_credit_notes` |
| Finance | Monthly P&L from typed month-end costs. | `finances` |
| Reports & Intelligence | 20 implemented reports, 54-KPI registry, 14 data-quality checks, CSV export, per-report permission gating. Pure calculation engine, unit-tested. | no tables (computed) |
| Audit | Append-only, same transaction as the change. | `audit_logs` |

Not built (verified): production orders/plan, purchase orders, mould master, maintenance work orders, downtime events with reasons, defect records, quality inspection, process-parameter measurements, batch traceability into consumption, labour hours, energy meters, KPI targets.

## 3. Schema and relationships that Operations Intelligence uses

- machine entry → machine (company + code), → product (nullable)
- product entry → product; → materials by code (estimated and actual quantity, historical, no FK); → components
- order → customer, product; delivery → order, invoice; credit note → order (with reason)
- GRN → material by code, supplier by name; stock movement → item (polymorphic, by id and code)
- product → BOM materials/components, routing machines (cycle time), workflow steps

There is no link between a machine entry and the product entry for the same run (D8), and no link from production to a customer order.

## 4. Data available per framework area (demo database, 2026-11-21)

| Data | Shivneri Polypack | Rajhans Closures | Notes |
|---|---|---|---|
| Machines / products / materials | 4 / 6 / 8 | 5 / 5 / 10 | all machines have ideal cycle, cavities, available hours |
| Machine entries (3 months) | 254 | 305 | every entry has downtime minutes; **changeover recorded on 48 (Shivneri) and 0 (Rajhans)** |
| Product entries / material lines | 254 / 257 | 305 / 610 | actual ≠ estimate on every line (measured) |
| GRNs / orders / credit notes | 45 / 56 / 3 | 80 / 38 / 3 | |
| Stock movements / counted adjustments | 1,033 / 5 | 1,287 / 3 | ledger reconciles 0 mismatches |
| Monthly finance | 3 months | none | |
| Shifts used | Day, Night | Day, Night | enum only, no shift master |

## 5. Existing KPIs and their definitions

The KPI registry (`intelligence/catalog/kpi-registry.ts`, 54 KPIs, versioned) is the single definition. Key ones the new engine reuses unchanged:

| KPI | Formula (aggregated from sums, never averaged %) | Basis |
|---|---|---|
| Availability | Σ run ÷ Σ planned, run = planned − downtime − changeover | actual |
| Performance | Σ (ideal s × units) ÷ Σ run s, capped at 100% | actual vs standard |
| Quality | Σ good ÷ Σ total, good = total − scrap (rework counts as good — **D1 open**) | actual |
| OEE | A × P × Q | actual |
| Scrap rate / FPY / rework rate | scrap ÷ total; (good − rework) ÷ total; rework ÷ total | actual |
| Cycle deviation | (Σ run s ÷ Σ ideal s − 1) × 100 | actual vs standard |
| Material variance | Σ (actual − estimated qty) × master price | actual qty, standard price |
| OTD (orders) | orders fully delivered by promised date ÷ orders due | actual |
| PPV | (GRN price − master price) × qty | actual |
| EOQ / ROP / safety stock | √(2DS/H); d̄ × L + SS; z × σ_d × √L | estimate (stated assumptions) |

`production/oee.ts` (per entry) and `intelligence/calc/production.ts` (aggregate) are cross-checked by a unit test.

## 6. Reusable calculations and services

| Reuse | From |
|---|---|
| Tenant-scoped dataset loader (machines, products, materials, entries, receipts, orders, invoices, finance) | `IntelligenceService.load` |
| Machine sums/ratios (OEE, utilisation, losses, cycle deviation) | `intelligence/calc/production.ts` |
| Stock rebuild, FIFO layers, BOM explosion, EOQ | `intelligence/calc/inventory.ts` |
| Pareto/ABC, mean, σ, CV, slope, z for service level | `intelligence/engine/stats.ts` |
| Period resolution and comparison periods | `intelligence/engine/dataset.ts` |
| Report shape with basis labels, findings (fact vs association), completeness, methodology | `intelligence/engine/types.ts`, `builder.ts` |
| 20 reports and the executive overview | `intelligence/reports/*` |
| Data-quality checks | `intelligence/data-quality.ts` |
| Audit, numbering, access catalogue, catalog sync to existing roles | `audit/`, `database/numbering.ts`, `access/` |

The new engine is built **on** these, not beside them: a KPI measured for an improvement project comes from the same function as the report KPI.

## 7. Missing or insufficient data

| Missing | Blocks | Smallest extension to an existing workflow |
|---|---|---|
| Downtime **reason** and events | Downtime Pareto by cause, MTBF/MTTR measured, TPM, TOC losses | Optional reason lines on the machine daily entry (reason code, minutes, planned/unplanned) |
| Defect **type** | Defect Pareto, check sheets, FMEA occurrence, Poka-Yoke detection | Optional defect lines (code, qty) on the product/machine entry |
| Mould master and mould on the run | Mould analysis, cavity-aware capacity, SMED by mould | Mould master + mould selector on the machine entry |
| Changeover from/to product and activity breakdown | SMED internal/external analysis | Changeover lines (from SKU, to SKU, minutes, internal/external) on the machine entry |
| Production orders / plan | Plan vs actual, schedule adherence, VSM, TOC subordination, MRP planned orders | Production order (blocked by **D8**) |
| Purchase orders | Open supply in MRP, supplier OTD, procurement risk | PO workflow before GRN |
| Maintenance work orders | TPM, PM adherence, maintenance cost by machine | Maintenance log per machine |
| Process parameters / weight checks | Variable SPC (X̄-R, I-MR), capability | Periodic measurement entry (weight, dimensions, temperatures) |
| KPI targets per company | Target status, Balanced Scorecard | Targets table (new, Phase 2) |
| Labour hours, energy meters | Labour productivity, actual energy | Shift attendance; meter readings |

None of these is invented or estimated by the engine. A framework that needs them says so.

## 8. Data-quality issues that affect analysis

| # | Issue | How the engine handles it |
|---|---|---|
| DQ1 / D8 | Machine and product entries can disagree | OEE/scrap at machine level use machine entries; material/stock use product entries (as reports do today). Detection notes which source it used. |
| DQ3 | Actual material defaults to estimate when left blank | Material-variance detection excludes lines where actual = estimate (unmeasured), and says how many it excluded |
| DQ6 | Performance capped at 100% | Cycle-deviation rule uses uncapped Σ run ÷ Σ ideal and flags capped entries |
| — | Changeover = 0 can mean "none" or "not recorded" | SMED/changeover analysis runs only on machines that record changeovers; others are listed as "not recorded" |
| — | MTBF/MTTR on the machine master are typed in | Shown as **declared**, never as measured |
| A10 | Timestamps shifted if DB timezone ≠ UTC | Dev DB is UTC; documented deployment requirement |
| A11 | `stock-unreconciled` check ignores counted adjustments | Not used by detection; inventory rules use the stock ledger balances |
| — | Shift is an enum (Day/Night/General); operator is free text | Shift used as a dimension; operator not used as a dimension |

## 9. Framework readiness

**Ready:** existing data is sufficient. **Partially ready:** some calculations now, full function needs data. **Not ready:** essential data or workflow missing.

| | Framework | Readiness | Why | Phase |
|---|---|---|---|---|
| A | PDCA | **Ready** | A workflow over KPIs that already compute (OEE, scrap, downtime, cycle, material variance, OTD) with baselines and re-measurement | 1 |
| B | DMAIC | **Partially ready** | Define/Measure/Improve/Control work on existing KPIs; Analyse is limited to product/machine/shift breakdowns — no defect or downtime causes | 1 (register), 3 (full) |
| C | Pareto | **Partially ready** | Scrap by product/machine/shift, downtime and changeover by machine/shift, material variance by material/product, credit notes by reason, delays by customer/product. Not by defect type, downtime reason or mould | 1 |
| D | Root cause analysis (5 Whys, Fishbone) | **Ready** (workflow) | Structured user records linked to ERP evidence; cause status suspected → investigating → verified | 1 (causes on projects), 3 (5 Whys/Fishbone) |
| E | A3 | **Ready** | Composed from the project, its baseline, causes, actions and results | 3 |
| F | Value Stream Mapping | **Not ready** | No step timestamps, WIP between steps or production orders. Only macro lead times (order→delivery, stock days of cover) and product workflow steps | 4 (macro view), after production orders |
| G | Theory of Constraints | **Partially ready** | Load (open orders × routing cycle) vs available hours per machine gives *candidate* constraints; no queues/WIP to verify | 4 |
| H | Capacity planning | **Partially ready** | Available hours, cavities, routing cycle times, open-order demand exist; no plan, schedule, calendar or moulds. Theoretical vs demonstrated (from entries) capacity can both be shown | 2 |
| I | OEE | **Ready** | Implemented and tested; loss causes missing; D1 open | 1 (reused) |
| J | TPM | **Not ready** | No maintenance work orders or breakdown events; downtime minutes only, MTBF/MTTR declared | 4, after maintenance log |
| K | SMED | **Partially ready** | Changeover minutes per entry (one of two companies records them); no from/to SKU or activity split | 4 |
| L | Lean, 5S, visual management | **Not ready** | No audit data exists; needs a new audit workflow (no ERP data dependency) | 4 |
| M | Kanban / pull | **Partially ready** | Consumption (ledger), reorder points, lead times exist; no bins, locations or WIP | 4 |
| N | MRP | **Partially ready** | BOM explosion of open orders vs stock and lead time exists (replenishment report); no POs (open supply) or production orders (planned demand) | 2 |
| O | Inventory management | **Ready** | Ledger, valuation, ageing (FIFO estimate), reorder, days of cover | 2 |
| P | S&OP | **Partially ready** | Demand (orders), production history, stock, capacity estimate, monthly finance; no forecast or plan | 4 |
| Q | Seven quality tools | **Partially ready** | Pareto, histogram (scrap rate per entry), scatter (e.g. downtime vs scrap) and flowchart (workflow steps) possible; check sheets need defect records | 3 |
| R | SPC | **Partially ready** | Attribute p-chart of scrap fraction per entry is valid now; variable charts and capability need measurements and specification limits | 3 |
| S | FMEA | **Ready** (workflow) | User-rated S/O/D with configurable method; links to problems and projects; occurrence evidence partial | 3 |
| T | Poka-Yoke | **Not ready** | No error records (loading, SKU, packing, setup); only credit-note reasons | 3 (proposals), needs defect records |
| U | ABC, EOQ, safety stock | **Ready** | Implemented in the replenishment report with stated assumptions (ordering cost, holding rate, service level) | 2 |
| V | Cost accounting and unit economics | **Partially ready** | Standard cost, actual material cost, PPV, scrap material cost, contribution; no machine-hour rate or packaging in standard cost (**D4**), no runner/regrind data | 2 |
| W | Balanced Scorecard | **Partially ready** | Financial, customer and internal-process KPIs exist; learning & growth has no data; targets table needed | 5 |
| X | KPI trees / driver analysis | **Partially ready** | Trees over registry KPIs (OEE → A/P/Q → machine/shift → entries; material cost → variance → SKU → entry lines). No batch level | 5 |
| Y | RACI | **Ready** (workflow) | Users and memberships exist | 1 |
| Z | Project and change management | **Ready** (workflow) | | 1 |

> **Update 2026-11-26 (the table above is the assessment of 2026-11-21 and is kept as written).** Readiness is now computed by the application (`operations/frameworks.ts`, Operations › Frameworks). Changes since: **J TPM** is *partially ready* — maintenance jobs (D10: breakdown and preventive work orders, approval, release, measured MTBF/MTTR) and stop reasons (D9) exist; the TPM metrics view (OI-11) and maintenance cost per machine do not. **K SMED** (D11 changeover detail) and **L 5S** (D13 audits) were updated when those were built. Current totals: 9 ready, 16 partially ready, 1 not ready (`operations-intelligence.e2e-spec.ts`).

## 10. Schema and workflow changes

**Phase 1 (this branch) — additive only, nothing existing changes.** New tenant tables, each with `company_id`, forced RLS, composite FKs and grants to `neuraops_app`:

| Table | Purpose |
|---|---|
| `oi_problems` | Detected and validated problems: rule, scope, window, baseline vs actual, deviation, impact (with basis), confidence, limitations, evidence snapshot at detection, priority (score, breakdown, override + rationale), status |
| `oi_projects` | Continuous Improvement Register: problem statement, source, methodology, frameworks, scope, KPI, target, hypothesis, intervention, lifecycle stage, decision, standardisation, lessons, estimated vs verified benefit |
| `oi_project_measurements` | **Append-only** baseline / check / monitoring measurements, each with KPI id and version, period, records used and completeness. Baselines are never overwritten; re-baselining adds a row with a reason |
| `oi_project_actions` | Action plan: owner, due date, status, PDCA phase |
| `oi_project_causes` | Suspected → investigating → verified / rejected causes, with evidence; verification needs a person |
| `oi_project_members` | RACI |
| `oi_project_events` | **Append-only** stage history with note and actor |
| `oi_settings` | Per-company detection thresholds and priority weights (defaults in code) |

**Later phases** need workflow extensions listed in §7 (downtime reasons, defect lines, moulds, changeover lines, maintenance log, measurements, targets). Each changes what operators record and is proposed for approval before it is built.

## 11. Deterministic calculation architecture

```
ERP tables ──PrismaService (tenant-scoped)──► Dataset (IntelligenceService.load)
                                               │
          ┌────────────────────────────────────┼─────────────────────────────┐
          ▼                                    ▼                             ▼
 intelligence/calc + engine/stats      operations/measures.ts        intelligence/reports/*
 (sums, ratios, Pareto, σ, slope)      KPI id + scope + period →     (20 reports)
                                       value, records, notes
                                               │
                 ┌─────────────────────────────┼─────────────────────┐
                 ▼                             ▼                     ▼
       detection rules (signals)      project baselines/checks   Pareto explorer
```

- **One function per KPI.** `measures.ts` maps a registry KPI id to a function of `(dataset, scope, period)`, built on the same sums as the reports. A unit test checks that a measure equals the report KPI for the same data.
- Every measurement records KPI id **and registry version**, period, scope, records used and data notes, so a historical comparison is reproducible.
- Units are explicit (`%`, `pp`, `min`, `INR`, …); every number has a basis: actual, standard, estimate or declared.
- Missing data returns `null` with a reason, never 0.

## 12. Problem detection architecture

- **Rules in code** (`operations/detection/rules.ts`), each a pure function over the dataset with default parameters that a company can override in `oi_settings` (enable/disable, thresholds, windows, minimum sample).
- Every rule compares a **recent window** (default 14 days) with a **baseline window** (default the 56 days before it), using the same measures as projects. Where the KPI has a target (product defect tolerance, reorder point, promised date) it also reports the gap to target.
- **Statistics, not just thresholds:** the baseline's daily values give a mean and σ; a signal needs both a practical threshold (e.g. +5 pp OEE drop) and a statistical one (deviation beyond 2σ for high confidence, 1σ for medium). Below the minimum sample or the statistical bar, nothing is raised: this keeps alerts few.
- **Classification:** the engine only ever produces an **anomaly** (statistical) or **deviation** (against baseline/target). It becomes a **validated problem** only when a person validates it, and a **verified root cause** only through the cause workflow.
- **Deduplication:** a rule + scope (e.g. `scrap-rate-rise:product=PF-28`) is one open problem; re-detection updates last-seen and occurrences instead of adding rows. Dismissing needs a reason and suppresses the same signal for a chosen period. A resolved problem that re-appears opens a new problem linked as a recurrence.
- **Phase 1 rules (existing data, 15):** OEE drop, scrap-rate rise, scrap above defect tolerance, downtime rise, cycle slower than standard, changeover rise, material usage above BOM, raw-material stock-out risk, excess/non-moving stock, finished goods short for orders due soon, overdue orders, OTD drop, purchase price rise, customer quality claims, and **regression of a standardised improvement**.
- **Prioritisation:** a transparent weighted score (0–100) from financial impact, operational magnitude, quality impact, customer impact, recurrence, urgency and confidence. Weights are per-company settings; the breakdown is stored with the score; a manager can override the priority with a written rationale (audited). The score is labelled as a calculated suggestion, never as a decision.

## 13. Framework integration and shared workflow

One problem, one project, several framework *lenses* — not separate systems:

```
Detection rule ─► Problem (detected) ─► validated ─► Improvement project
                                                       │ methodology: PDCA | DMAIC | A3 | Quick fix
                                                       │ frameworks: chosen by rules for the category (§11 of the brief)
                                                       ├─ baseline (append-only measurement)
                                                       ├─ target and target date
                                                       ├─ causes: suspected → investigating → verified
                                                       ├─ actions (RACI, due dates)
                                                       ├─ checks (same measure, new period) ─► evaluation vs baseline/target
                                                       ├─ decision (adopt / adapt / abandon) — by an approver
                                                       ├─ standardisation + lessons learned
                                                       └─ monitoring ─► regression rule reopens a problem
```

Lifecycle stages: *Identified → Baseline → Target → Investigation → Plan → Approved → Implementation → Measurement → Evaluation → Standardised → Monitoring → Closed* (plus Cancelled). PDCA and DMAIC are views over the same stages (Plan = Identified…Approved, Do = Implementation, Check = Measurement/Evaluation, Act = Standardised/Monitoring; DMAIC maps Define/Measure/Analyse/Improve/Control the same way), so a project's data is never duplicated per framework.

**Framework selection** is a code table from problem category to an ordered framework sequence with the reason each applies (e.g. *scrap rise → Pareto → SPC (p-chart) → Fishbone → 5 Whys → FMEA → Poka-Yoke → DMAIC/PDCA*), filtered by readiness, so the UI never suggests a framework the data cannot support.

## 14. Dashboard and reporting

- **Operations overview** (`/operations`): factory KPIs (from the existing executive overview, same permissions), open problems by priority and category, recurring problems, projects by stage, active projects with baseline → latest → target, overdue actions, data-quality warnings, and benefits split into **estimated** and **verified**.
- Drill-down: dashboard → problem (evidence, baseline vs actual, scope, frameworks) → report with the same filters → project → measurements and actions.
- **Pareto explorer**: measure × dimension × period with comparison period.
- Reports remain the existing 20 (same calculations). Project reports (A3/DMAIC one-pagers, PDF/print) come in Phase 3. Scheduled reports need a scheduler, which the API does not have — proposed for Phase 5.

## 15. Security and tenant isolation

- New module **Operations Intelligence** (`operations`), core like Reports, with permissions `operations.view`, `operations.manage` (validate problems, create/edit projects, actions, causes, measurements), `operations.approve` (approve plans, decisions, standardisation, closing, priority overrides) and `operations.configure` (thresholds and weights).
- Every figure also needs view access to the module it comes from: a problem from production data is visible only to roles with `production.view`; a ₹ impact needs `reports.financial`. Project KPI measurements follow the KPI's source permissions.
- All tables under forced RLS; composite FKs; e2e tests prove another company sees nothing and a user without permission gets 403.
- Consequential actions (validate, dismiss, priority override, stage change, decision, closure) are audited in the same transaction.

## 16. Phases and dependencies

| Phase | Scope | Depends on |
|---|---|---|
| **1. Core OI** (this branch) | Shared measures; detection engine + 15 rules; prioritisation; problem register; Continuous Improvement Register (PDCA/DMAIC stages, baselines, targets, causes, actions, RACI, measurements, decisions, standardisation, monitoring/regression); Pareto explorer; framework readiness and selection; OI dashboard | none (additive tables) |
| 2. Production, material and planning | Capacity (theoretical / demonstrated / required per machine from routing and open orders), MRP view, inventory ABC/EOQ/safety stock in OI, cost intelligence (scrap and variance cost), KPI targets table, fulfilment risk | Phase 1; **D4** for full costing |
| 3. Quality and structured problem solving | 5 Whys and Fishbone records, A3 and DMAIC one-pagers, FMEA register, p-chart SPC, histograms/scatter, Poka-Yoke proposals; defect lines on entries (approval) | Phase 1; **D1**, defect capture approval |
| 4. Advanced OpEx | TOC candidates, macro VSM, TPM (maintenance log), SMED (changeover lines), Kanban signals, S&OP view, 5S audits | Phase 2; maintenance log, changeover capture, **D8** for production orders |
| 5. Automation and decision support | Scheduled scans and reports (scheduler), Balanced Scorecard, KPI trees, forecasting with stated confidence | Phases 1–4 |

## 17. Testing and verification

- **Unit (pure functions):** each measure against hand-checked fixtures and against the matching report KPI; each detection rule for normal, boundary, zero, missing-data and insufficient-sample cases; priority score arithmetic; stage-transition rules; framework selection; Pareto shares.
- **E2E on PostgreSQL with RLS:** scan → problems; dedup on re-scan; validate/dismiss with audit; create project from problem; baseline is immutable (DB rejects UPDATE/DELETE); check measurement and evaluation; stage gates need `operations.approve`; tenant isolation; source-module permission filtering; AI-independence (there is no AI configuration to remove; tests run with none).
- **Real data:** run the scan and the register against both demo companies and reconcile a sample of signals by hand against SQL.
- **Regression:** full existing unit and e2e suites; frontend type-check and lint.

## 18a. Owner decisions (2026-11-21)

| # | Decision |
|---|---|
| OI-1 | **Requested module**: Operations Intelligence (`operations`, not core) is requested by a company and approved by the Super Admin, like other modules. Existing companies need to request it. |
| OI-3 | **Approval stays with the Company Admin** by default (`operations.approve`); the Company Admin can grant it to other roles. |
| OI-4 | **Verified benefits** are entered only by an approver, with evidence; calculated figures stay *estimated*. |
| OI-7 | **New operator-screen fields** (downtime reasons, defect types, moulds, changeover lines) are approved for the later phases, introduced as optional fields first. |
| OI-9 | **FMEA risk method** (2026-11-21): the traditional **RPN = Severity × Occurrence × Detection** is the default, labelled as such and **not** as AIAG & VDA 2019 Action Priority compliance. The Action Priority table is not to be reconstructed from memory; it can be added later as an alternative method from the verified official table. Ratings, results, method and method version are stored per assessment so a method change never alters past assessments. |
| OI-10 | **Poka-Yoke verification** (2026-11-21): only an authorised approver (`operations.approve`) marks a mistake-proofing proposal verified, and supporting evidence is mandatory. |
| OI-11 | **Phase 4 data decisions** (2026-11-21): D8–D13 in `docs/BUSINESS_RULE_DECISIONS.md` (unified production record + production orders — migration approach to be approved first; downtime reasons; maintenance jobs; changeover detail; mould master; 5S). |

OI-2 (default thresholds and weights as editable NeuraOps defaults), OI-5 (follow D1) and OI-6 (follow D8) stand as recommended.

## 18. Risks, assumptions and decisions needing approval

| # | Decision | Recommendation | Approval |
|---|---|---|---|
| OI-1 | Make Operations Intelligence a **core** module (every company) or a requestable one | Core, like Reports; the Super Admin can still switch it off platform-wide | owner |
| OI-2 | Default detection thresholds and priority weights are NeuraOps defaults, not industry benchmarks | Ship them as editable per-company settings, labelled as defaults | owner, informational |
| OI-3 | Who approves plans, decisions and closure | `operations.approve` for Company Admin only by default; Company Admin can grant it to managers | owner |
| OI-4 | A *verified* financial benefit is only recorded by an approver with an evidence note; calculated savings stay *estimated* | As stated | owner |
| OI-5 | OEE quality definition (**D1**) | OI follows whatever D1 decides; until then it uses today's definition and says so | existing D1 |
| OI-6 | Production source of truth (**D8**) | OI keeps today's split (machine entries for OEE, product entries for material) | existing D8 |
| OI-7 | New capture on operator screens (downtime reasons, defect lines, moulds, changeover lines) for Phases 3–4 | Optional fields first, required later per company | owner, per phase |
| OI-8 | Applying the Phase 1 migration to the local dev DB | Additive; apply with `migrate deploy` after a `pg_dump` | done with backup (see Memory.md) |

**Assumptions:** detection runs on demand (button or API) because the API has no scheduler; figures use the company's existing master standards (ideal cycle, BOM, master price); periods are whole days in the server's timezone (UTC).

**Risks:** in-memory calculation over up to 400 days per request is fine at current volumes (≈600 entries per company per quarter) but needs daily summaries at 100× scale; a rule that fires too often erodes trust, so defaults are conservative and every rule can be tuned or disabled per company.

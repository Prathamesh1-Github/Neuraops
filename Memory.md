# NeuraOps — Living Project Memory

> **Read this first** before working on NeuraOps. It is the single source of truth for project context across AI sessions.
> Detailed evidence lives in `NEURAOPS_CURRENT_PROJECT_STATUS.md` (full audit, 2026-11-18).
> **Last updated:** 2026-11-28 (**release scope** gate built, REL-1 decided: Invoicing held, GRN released with limitations; **D8 Stage A executed** on `neuraops` through step 7: 20/20 migrations, Shivneri linked; earlier: decision closure: one owner-decision register, Stage A checklist final and re-verified read-only, GST and A11-R readiness reviews; earlier: final verification, Stage A rehearsal) · **Updated by:** AI-assisted (Claude Code) · **Branch:** `feature/operations-intelligence` (from `pre-development` @ `98fe522`)

**Evidence labels:** **[TEST-PG]** proven by a passing e2e test on PostgreSQL with RLS · **[TEST-UNIT]** proven by a passing unit test · **[CODE]** implemented but not tested · **[DOC]** documented, not verified in code · **[DB-COPY]** checked live (API + SQL) against a restored copy of the dev DB, not on `neuraops` itself · **[PROPOSED]** awaiting owner approval · **[MISSING]** not implemented.

---

## 1. Project identity

- **Name:** NeuraOps. A project by Prathamesh, Smit and Yash.
- **What:** a multi-tenant SaaS ERP for **plastics injection-moulding manufacturers** (PET preforms, caps, closures, bottles).
- **Objective:** a reliable, production-grade manufacturing ERP covering the whole lifecycle, not a set of CRUD screens. Plants should be able to drop their spreadsheets.
- **Two admin levels:** **NeuraOps Super Admin** (onboards companies, approves module entitlements, never sees company operational data) and **Company Admin** (employees, roles, permissions, company operations). Employees get what their role allows within the company's approved modules.
- **History:** started as a MongoDB/Express app (branches `11-4-2025-yash` etc.); rebuilt on NestJS + PostgreSQL (`MIGRATION.md`); multi-tenancy added (`MULTI_TENANCY_PLAN.md`); Manufacturing Intelligence added (`MANUFACTURING_INTELLIGENCE.md`); production-readiness audit with 26 defect fixes (`AUDIT_REPORT.md`, `docs/REMEDIATION_LOG.md`).

## 2. Technology stack (verified 2026-11-18)

- **Frontend (`Frontend/`):** React 18.3, TypeScript, Vite 5.4, React Router 7, Tailwind 3.4, shadcn/Radix, Axios, Recharts. Forms autosave drafts in the browser. **No automated frontend tests.**
- **Backend (`Backend/`):** NestJS 11.2, TypeScript strict, Prisma 7.10 with `@prisma/adapter-pg`, PostgreSQL (16 recommended; dev runs 18), class-validator, Helmet, Throttler, Swagger (`/api/docs`, off in production), Resend (email), Argon2, Jest 30 + Supertest.
- **Infra:** Dockerfiles (non-root API, unprivileged nginx web), `docker-compose.yml` (db, one-off migrate, api, web), `.github/workflows/ci.yml` (**never executed: branch not pushed**), `Backend/scripts/backup.sh` / `restore.sh`.
- **API base:** `/api/v1`. Liveness `GET /health`; readiness `GET /health/ready`.

## 3. Architecture

- **Modules:** one NestJS module per business area in `Backend/src/modules/` (29: `access, audit, auth, companies, company-admin, customers, dashboard, email, entitlements, finance, health, intelligence, inventory, invitations, ledgers, machines, maintenance, manual-jobs, masters, materials, operations, orders, platform, product-production, production, production-orders, products, stock-intake, suppliers`). 31 controllers, 267 routes, 84 Prisma models, 20 migrations (2026-11-26). The old empty `moulds/` and `process/` directories no longer exist.
- **Tenancy (4 layers) [TEST-PG]:** (1) `PrismaService` proxy refuses tenant-model queries without a company and adds `companyId` to every `where`; (2) `set_config('app.company_id')`, transaction-local; (3) **forced RLS** on every ERP table, failing closed; (4) composite `(company_id, id)` FKs plus `assert_same_company()` triggers on nullable FKs. The API refuses to boot in production under a role that bypasses RLS. App role: `neuraops_app`.
- **Auth [TEST-PG]:** Argon2id; short-lived HS256 JWT kept in memory on the web; rotating refresh token in an httpOnly cookie plus CSRF header; reuse of a rotated token revokes the family; token version for "sign out everywhere"; equal-timing login; lockout after 5 failures. **No MFA.**
- **Authorisation [TEST-PG/UNIT]:** global guard, deny by default. Every route needs `@Public`, `@Authenticated`, `@PlatformOnly`, `@ModuleAccess` or `@RequirePermission` (`route-coverage.spec.ts` enforces this). Access = active company + active module + approved entitlement + role permission. Catalogue in `src/modules/access/catalog.ts`.
- **Transactions:** every multi-step write uses `prisma.transaction()`. Stock rows are locked `FOR UPDATE` in sorted order (`src/database/locks.ts`). Master services that hold stock override `lockForUpdate`. Production entries use a per-machine-day advisory lock.
- **Numbering:** `nextNumber` / `nextInvoiceNumber` (`src/database/numbering.ts`): advisory lock + numeric max.
- **Stock ledger:** `recordMovements(tx, …)` in `src/modules/inventory/stock-ledger.ts` must be called in the same transaction as any balance change. The `stock_movements` table is append-only (trigger + grants).
- **Audit:** `AuditService.record(…, tx)` in the same transaction. `audit_logs` is append-only.
- **Money:** `double precision`, rounded with `round2` (quantities `round4`), ₹0.50 settle tolerance (D5 pending).
- **Calculations live on the server.** Forms mirror them for live feedback only.

## 4. Business lifecycle (target)

Master Data → Procurement → Goods Receipt → Material Inspection → Inventory → Production Planning → Production Scheduling → Production Execution → Quality Control → Finished Goods → Dispatch → GST Invoice → Payments → Financial Reports → Manufacturing Intelligence.

**As built today:** GRN → material stock ↑ + payable · machine entry → OEE (no stock) · product entry → BOM consumed, FG ↑ · order → sales ledger · delivery → FG + packaging ↓, tax invoice · payment/credit note → order + ledger · monthly finance → P&L · 20 reports.
**Missing links:** demand → production (no production orders), purchasing → receipt (no POs), inspection/quarantine, allocation of machines and moulds, parameter monitoring, traceability.

## 5. Module implementation status (35 capabilities)

Totals (**2026-11-26, after stabilisation**, `docs/POST_D8_STABILISATION_REPORT.md`): **✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8**.
- The audit earlier that day (`docs/CAPABILITY_AUDIT_2026-11-26.md`) gave ✅ 13 · 🟨 3 · 🟧 11 · ⬜ 8.
- On 2026-11-18 they were ✅ 11 · 🟨 3 · 🟧 11 · ⬜ 10.

Changed:
- audit: #13 ⬜→🟧, #15 🟧→✅, #22 ⬜→✅;
- stabilisation: #3 🟨→✅ and #32 🟨→✅ (all 25 reports value-checked on PG).

D8 (#13, #15) is rated on code and tests: **it is not deployed on the dev DB.** Each feature is counted once, under the capability that owns it (ownership table in the audit §5).

| # | Capability | Status | Note |
|---|---|---|---|
| 1 | Company & tenant mgmt | ✅ | onboarding.e2e 40, tenancy-isolation.e2e 35 (incl. RLS sweep); recording mode per company |
| 2 | Users, roles, permissions | ✅ | auth.e2e 22; 9 system roles; no MFA; all 267 routes checked from the route inventory (unit) and called without access (`route-access.e2e` 6) |
| 3 | Dashboard & mgmt intelligence | ✅ | owns OI core (18 rules, problem register, projects, KPI targets, 5S) [TEST-PG]; executive overview value-checked (`report-values.e2e`) |
| 4 | Machine mgmt | 🟨 | master, maintenance interval, release sets status; no hour rate/status history |
| 5 | Mould mgmt | ⬜ | cavities = one number on Machine |
| 6 | Product & SKU | ✅ | no HSN |
| 7 | BOM & recipes | ✅ | cycle check, multi-level re-cost; no versions |
| 8 | Material master | ✅ | no unit conversions |
| 9 | Inventory & warehouse | 🟧 | ledger ✅ verified (on dev DB); A8 closed (master updates cannot change stock) and A11 closed (data-quality checks read the ledger) [TEST-PG 2026-11-26], re-checked live on a restored copy of the dev data (36/36) and A11 on realistic data; A11-R correction designed [PROPOSED]; no warehouses/batches/count sheets |
| 10 | Procurement & POs | ⬜ | |
| 11 | Goods receipt | ✅ | no reversal/purchase return |
| 12 | Material inspection | ⬜ | |
| 13 | Production planning | 🟧 | production orders (D8 slice 5) [TEST-PG] e2e 12; manual creation, no availability check/allocation; pilot/unified only; **not on dev DB** |
| 14 | Production scheduling | ⬜ | planned dates on orders only |
| 15 | Production execution | ✅ | D8 slices 1–4, 6, 7: unified runs, history link, corrections, readiness, sign-off, unified mode; D9 downtime reasons, D11 changeovers; 7 D8 e2e suites (70) + browser 95/95; **not on dev DB** |
| 16 | Shift mgmt | 🟧 | enum only |
| 17 | Machine parameter monitoring | ⬜ | |
| 18 | IM process mgmt | ⬜ | |
| 19 | Quality mgmt | 🟧 | check sheet, defect Pareto, p-chart, FMEA, Poka-Yoke, 5 Whys [TEST-PG]; no inspections/hold |
| 20 | Rejection & rework | 🟧 | defect lines by type on machine entries (OI-7) [TEST-PG]; no disposition/regrind |
| 21 | Batch & lot traceability | ⬜ | GRN batch field only |
| 22 | Maintenance | ✅ | D10 jobs, approval, release, measured MTBF/MTTR [TEST-PG] e2e 8; no PM plans/spares; module not yet approved for dev companies |
| 23 | Sales & customers | 🟧 | **one product per order** |
| 24 | Dispatch & delivery | ✅ | no challan/e-way bill |
| 25 | Invoicing | 🟧 | **no IGST / place of supply / HSN** (A1, re-verified 2026-11-26); milestone-1 contract [PROPOSED] in `docs/GST_MILESTONE_1_CONTRACT.md`; sign-off sheet `docs/GST_APPROVAL_CHECKLIST.md` |
| 26 | Financial mgmt | 🟧 | manual monthly P&L; no GL/GST returns |
| 27 | Product costing | 🟧 | standard cost; packaging excluded (D4) |
| 28 | Supplier mgmt | ✅ | |
| 29 | Customer & supplier ledgers | ✅ | invoiced-basis receivable |
| 30 | Energy monitoring | ⬜ | field only |
| 31 | Notifications & alerts | 🟧 | dashboard alerts computed; OI problems stored (owned by #3); no delivery/scheduler |
| 32 | Reports & analytics | ✅ | 25/55 built, **all 25 value-checked on PG** (`intelligence-reconciliation` 9, B7, `report-values.e2e` 15) |
| 33 | Audit logs | ✅ | A5 closed 2026-11-26 (master data, payments, GRNs, deliveries, finance, machine-entry edits; `audit-trail.e2e` 8); append-only tested |
| 34 | System settings | ✅ | INR + fixed UOM enum |
| 35 | Integrations | 🟧 | Resend email only |

## 6. Verified completed features ([TEST-PG] unless marked)

- Tenant isolation, onboarding, entitlements, roles, auth/session security.
- GRN → stock → payable (unit check; receipt movement).
- Product entry → BOM consumption → FG; negative stock refused; deletion reverses movements (audited).
- Machine entry → OEE (sums; perf ≤ 100%); duplicates and > 24 h refused.
- Order → delivery (FG + whole packages) → per-delivery invoice → payments/credit notes → ledger; concurrency-safe.
- Receivable = invoiced − received − credits; advances and unbilled value separate; FIFO ageing.
- Invoice status follows money; Cancelled refused (D7).
- Multi-level BOM costing with cycle detection.
- Stock movement ledger, stock card, counted adjustment with reason, reconciliation, append-only.
- Document numbering past padding.
- 10 reports reconciled with operational data; P&L maths [TEST-UNIT].
- Readiness, request ids, graceful shutdown.
- **D8 (not on dev DB):**
  - unified run save: one transaction, idempotent, a single lock order, no double posting across paths;
  - exact-match history link;
  - authorised corrections (original superseded, net stock check, previous-period confirmation);
  - production orders with over-order override;
  - pilot readiness (8 checks), sign-off, unified mode (API 409 + DB triggers);
  - browser 95/95 [TEST-BROWSER].
- **Maintenance jobs (D10):** approval, release, measured MTBF/MTTR.
- **Downtime reasons (D9) and changeover detail (D11).**
- **OI:**
  - detection (18 rules), problem register, improvement projects;
  - KPI targets;
  - defect capture, check sheet, p-chart;
  - FMEA, Poka-Yoke, 5 Whys, 5S.

## 7. Partial features (exists → outstanding)

- **Inventory:** ledger → warehouses, batches, quarantine, count sheets.
- **Production planning:** production orders → orders from demand, availability check, machine/mould allocation.
- **Shift:** enum → shift master.
- **Quality/rework:** defect capture and SPC → inspections, hold/release, disposition.
- **Sales:** single-line → multi-line, quotations, returns.
- **Invoicing:** numbering → IGST, HSN, credit-note documents, e-invoice.
- **Finance:** manual P&L → GL/GST returns or Tally export.
- **Costing:** standard → packaging, hour rate, average cost.
- **Alerts:** computed (+ stored OI problems) → stored, acknowledged, delivered.
- **Reports:** 25 built → value-reconcile 14 more; 30 need new data.
- **Integrations:** email → accounting, GST portals, machines, import.

## 8. Missing features

- Moulds.
- Purchase orders and requisitions.
- GRN reversal and purchase returns.
- Material inspection and quarantine.
- Scheduling.
- Parameter monitoring and process sheets.
- Batch traceability.
- Preventive maintenance plans and spares.
- Energy metering.
- Sales returns to stock.
- Multi-line orders and quotations.
- MFA and CSP.
- Frontend unit tests.
- A scheduler for detection and alerts.

## 9. Business-rule decisions (register: `docs/BUSINESS_RULE_DECISIONS.md`)

| # | Topic | Status | Current behaviour (verified in code) | Proposed | Blocks |
|---|---|---|---|---|---|
| D1 | OEE quality vs rework | 🟥 awaiting owner | quality = good ÷ total, rework = good (`production/oee.ts`); FPY separate | (c) strict headline OEE + keep old as "OEE (rework accepted)"; recompute history | OEE change; Phase 6 metric |
| D2 | Cancelled order financial status | 🟥 awaiting owner | fully cancelled unpaid → "Fully Paid" (`orders/order.model.ts:249`) | add `Cancelled` status + relabel migration | report accuracy |
| D3 | Sales returns | 🟥 awaiting owner | Return credit note reduces receivable; no stock movement | quarantine → inspect → release/scrap | returns; Phase 6 |
| D4 | Costing basis | 🟥 awaiting owner | standard cost; GRN updates `lastPurchasePrice`; manual labour/machine/overhead; no packaging | weighted avg + hour rate × cycle + packaging | Phase 10 |
| D5 | Money precision | 🟥 awaiting owner | `double precision` everywhere | `numeric(14,2)` / qty `numeric(14,4)` after dry run + backup | Phase 11 |
| D6 | Stock movement ledger | 🟩 approved | **implemented, tested**; not applied to dev DB | — | Phases 2, 6, 7 |
| D7 | Invoice cancellation | 🟩 approved | Cancelled/Draft refused; credit note required; tested | — | — |
| D8 | Machine vs product entry | 🟩 decided 2026-11-21 (unified run record + production orders); approach A + Q1–Q7 approved; slice 4 decisions 1–7 approved 2026-11-22; pilot exit criteria, unified behaviour and slice 5 choices 1–3 approved 2026-11-25; slice 7 interpretations approved 2026-11-26 (sign-off needs explicit readiness confirmation; migration `d8_signoff_readiness`); slices 1–7 built (not on dev DB); Stage A preflight ready (`docs/D8_STAGE_A_PREFLIGHT.md`) | two separate entries, can disagree | one entry per machine/product/shift moving time + stock; link history | **Phase 4** |

**Single register since 2026-11-28:** `docs/OWNER_DECISIONS_REQUIRED.md` holds every open decision. That covers D8-A with the sub-choices A2–A5, D8-B, G1–G10, Q-G4a…Q-CUT, the new **T1**, CA items 1–16, R1–R9, D1–D5, D14, Q2 and Q3. For each, it says what an approval authorises; it ends with a sign-off sheet. **Nothing is approved.**

**Open questions raised 2026-11-18 (now Q2 and Q3 in the register; Q1 became G1/G2):** (Q1) GST: how to treat already-issued intra-state invoices when adding IGST; is HSN mandatory? (Q2) Accounting scope: full GL/GST returns or Tally export? (Q3) Multi-line sales orders and how to map history.

## 10. Roadmap progress

| # | Phase | Status | Depends on / approval |
|---|---|---|---|
| 1 | Stock movement ledger | ✅ built + 9 e2e; on the dev DB since the 2026-11-20 rebuild | — |
| 2 | Physical stock count | 🟧 single-item count only | 1 |
| 3 | Mould management | ⬜ | **D8 rollout accepted** (owner rule); D12 decided |
| 4 | Production orders | 🟧 built in D8 slice 5 (not on dev DB); demand-driven creation and allocation remain | Stage A; 3 |
| 5 | Purchase orders (+ GRN reversal, purchase return) | ⬜ | 1 |
| 6 | Quality management | ⬜ | 1, **D3**, D1 |
| 7 | Batch traceability | ⬜ | 1, 6 |
| 8 | Maintenance | ✅ work orders built (D10); PM plans, spares and mould maintenance remain | 3 for moulds |
| 9 | Process parameters & energy | ⬜ | 3 |
| 10 | Costing upgrade | ⬜ | **D4** |
| 11 | Financial precision | ⬜ | **D5** |
| — | GST invoice correctness (proposed insert) | ⬜ | Q1 |

**Current roadmap:** `docs/POST_D8_REMAINING_ROADMAP.md` (updated 2026-11-26 evening: item 4c A11-R added; Stage A rehearsed). Before that, `docs/CAPABILITY_AUDIT_2026-11-26.md` §8 superseded the phase list above for ordering: 21 items with sizes, dependencies and the blocking decisions. Recommended next steps:
1. Stage A approval;
2. audit fixes F1–F4 + A11;
3. report reconciliation;
4. **GST correctness, before the Mould Master** (owner to confirm);
5. A5/A8;
6. Stage B;
7. Mould Master;
8. purchasing;
9. quality.

### 10a. Operations Intelligence (`docs/OPERATIONS_INTELLIGENCE_PLAN.md`)

Deterministic (no AI dependency). Assessment of 26 frameworks: 9 ready, 13 partially ready, 4 not ready (2026-11-21). Now computed by the app: **9 ready / 16 partial / 1 not ready** (VSM) since TPM became partial (2026-11-26).

| # | Phase | Status | Depends on |
|---|---|---|---|
| OI-1 | Core: shared measures, 15 detection rules, prioritisation, problem register, CI register (PDCA/DMAIC/A3 stages, append-only baselines/checks, causes, actions, RACI, decisions, verified vs estimated benefit, regression monitoring), Pareto, framework readiness/selection, dashboard, settings, 8 pages, demo-environment replay | ✅ **[TEST-PG]** 12 e2e + 28 unit; no browser click-through yet | — |
| OI-2 | Capacity (B4), MRP (F8), inventory optimisation (F5), cost leakage (H8) reports; KPI targets (append-only); rules capacity-overload, mrp-shortage, kpi-off-target; demo targets + closing resolved problems | ✅ **[TEST-PG]** e2e (reports, targets) + 10 unit; machine-hour valuation still blocked by D4 | OI-1 |
| OI-3 | Defect capture, defect Pareto + check sheet, p-chart SPC, 5 Whys (`57bf41d`); FMEA register (traditional RPN, OI-9) and A3/DMAIC one-pagers (`2e948f4`); Poka-Yoke (verify = approver + evidence, OI-10) — **all done** | ✅ **[TEST-PG]** 22 e2e + 39 unit; browser checks 2026-11-21 (Poka-Yoke uncommitted) | OI-7, OI-9, OI-10 approved; D1 for OEE quality |
| OI-4 | TOC, macro VSM, TPM, SMED, Kanban, S&OP, 5S | ⬜ decisions D8–D13 recorded 2026-11-21; D8 approach proposed (`docs/D8_UNIFIED_PRODUCTION_PROPOSAL.md`, awaiting approval); mould master waits on test-DB cleanup approval (`docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md`); D9/D10/D11/D13 ready to build | D8 approach, D12 cleanup approval |
| OI-5 | Scheduled scans/reports, Balanced Scorecard, KPI trees, forecasting | ⬜ | scheduler |

**Owner decisions 2026-11-21 (plan §18a):** OI-9 FMEA uses the traditional RPN (S×O×D), labelled as such, not AIAG & VDA 2019 Action Priority; AP only later from the verified official table; ratings/method/version/result stored per assessment. OI-1 `operations` is a *requested* module (not core); OI-3 approval = Company Admin by default; OI-4 verified benefits only by an approver with evidence; OI-7 new operator fields (downtime reasons, defect types, moulds, changeover lines) approved for later phases, optional first.

Every phase is a vertical slice: DB → rules → API → frontend → permissions → audit → e2e tests → docs. A screen or a schema alone never counts as done.

## 11. Current development state

- **2026-11-28: business owner documentation** (docs only; no code, schema, migration, release gate or recording mode changed). `docs/NEURAOPS_BUSINESS_OWNER_GUIDE.md` (full guide, 10 chapters) and `docs/NEURAOPS_EXECUTIVE_OVERVIEW.md` (5–10 min), written for non-technical factory owners. Statuses checked against `docs/RELEASE_SCOPE.md`, `access/release.ts`, `access/catalog.ts` (9 roles), `Frontend/src/lib/navigation.ts`, `Dashboard.tsx`, the report builders (25) and detection rules (18). Also published as a private claude.ai artifact (illustrations use example figures, labelled).
- **2026-11-28: release scope and Stage A.**
  - **Release gate** (uncommitted, `docs/RELEASE_SCOPE.md`). `access/release.ts` classifies every module; the guard refuses unreleased modules with `403 MODULE_NOT_RELEASED`, before entitlement and permission; `RELEASE_APPROVED_MODULES` holds the owner's approvals.
    - Invoicing: RELEASE_READY_WITH_LIMITATIONS, **held**.
    - Goods receipt: RELEASE_READY_WITH_LIMITATIONS, **approved (REL-1)**, set in the dev `.env`.
    - Web app: shared Under Construction page; Reports opens on available reports; Run links shown only with the run entry.
    - Evidence: [TEST-PG] `release-availability` e2e 9, [TEST-UNIT] `release.spec` 9, [TEST-BROWSER] 103/103.
  - **`npm run db:migrate`** now refuses on `neuraops` (`scripts/migrate-dev.cjs`).
  - **D8 Stage A executed** on `neuraops` (owner approval D8-A with A2 run, A3 owner, A4 read-only, A5 owner), from a clean worktree at `69eb1fa`:
    - backups `Backend/backups/stage-a-20261128-122310/` (`45cc3dbd…`, `ee3c8ead…`);
    - 20/20 migrations, "No difference detected.";
    - Shivneri linked 254/0 (1 audit row);
    - 0 stock mismatches;
    - data checksums unchanged.
  - **Open, owner:** step 7.3 UI checks, step 8 Shivneri to pilot, the read-only smoke check, and restarting the dev app (stopped by Stage A).

- **Branch (2026-11-21):** `feature/operations-intelligence` from `pre-development` @ `98fe522` (which includes the demo-environment commit). Commits: `28d83a0` OI phase 1, `549d110` OI phase 2 + `SESSION_HANDOFF.md`; **pushed to `origin` 2026-11-21, CI green** (backend typecheck/lint/format/unit/e2e/build, frontend, 3 Docker images; run 44883462642). OI phase 3 steps 1–3 are **uncommitted** on it. Earlier: `pre-development` (created 2026-11-19 from `audit/production-readiness` @ `6e5dbc4`, which came from `feat/manufacturing-intelligence`). The only extra commit is the audit docs (`Memory.md`, `NEURAOPS_CURRENT_PROJECT_STATUS.md`). `audit/production-readiness` is left unchanged.
- **Latest commits:** `6e5dbc4` docs: second-pass audit · `3ce2fc8` frontend dependency advisories · `06b94d7` feat(inventory): stock movement ledger · `a9d90bf` README + decisions · `4dc981b` Docker/CI/backup/readiness · `58dd4be` delivery review, permission-gated UI · `e8b0cc1` numbering past padding · `0f4af67` audit fixes R1–R14.
- **Current phase:** OI-1 and OI-2 committed and pushed; OI-3 steps 1–3 committed (`57bf41d`); steps 4–5 (FMEA, A3/DMAIC one-pagers) committed after; next OI-3 step 6 (Poka-Yoke), then OI-4 (needs owner answers, see SESSION_HANDOFF.md). ERP roadmap Phase 1 (stock ledger) close-out unchanged.
- **Latest update (2026-11-18):** full re-audit; tests re-run (117 unit + 186 e2e all pass); 35 capabilities re-rated (8 changes vs the matrix); new findings A1 (GST), A3 (CI never ran), A5 (audit gaps), A8 (API stock edit on master PUT), A9 (pg warning).
- **Work in progress:** `web-landing/` (new, uncommitted, 2026-11-19): public marketing landing page branded **Napsoroq**, a separate Next.js 16 app that shares no code with the ERP. Built and checked in Chrome (desktop 1440, mobile 390, reduced motion, no-WebGL); typecheck, lint and build pass; 12 scripted interaction checks pass. There are no automated tests in the repo. Not deployed. Placeholder contact email `hello@napsoroq.com` and the demo-request webhook still need real values. See `web-landing/README.md`.
- **Open question (owner):** the landing page brands the product "Napsoroq" while the app, repo and docs say "NeuraOps". Decide whether this is a rename, and whether the ERP UI should follow.
- **Known bugs/defects:**
  - A1: GST type and HSN missing on invoices; printed invoices read live company/customer data; freight untaxed (design ready);
  - A8 and A11: **closed 2026-11-26** (`7f7a35e`, `0f85ec6`).
- **Blockers:** owner decisions D1–D5, D8. (The dev-DB blocker is resolved, see below.)
- **Dev DB (rebuilt 2026-11-20 at the owner's request):** the old `neuraops` DB (1 company, 2 users, orphan `process_intelligence` migration, no `stock_movements`) was backed up to `Backend/backups/neuraops-before-demo-environment-20261120-122424.dump` and replaced by a fresh DB built with `prisma migrate deploy` (3 migrations: init, multi_tenancy, stock_movements; **no orphan objects**) and loaded with `npm run demo:environment`. The empty local folder `prisma/migrations/20261115120000_process_intelligence/` (untracked; it made `migrate deploy` fail with P3015) was removed. The DB's timezone is set to UTC (see A10). Contents: Super Admin `superadmin@neuraops.example`; **Shivneri Polypack Pvt Ltd** (Pune, PET preforms/caps/bottles, all modules, 8 users, 1 pending invitation) and **Rajhans Closures & Containers LLP** (Vapi, paint containers and closures, custom role "Quality Inspector", 1 deactivated employee, finance module rejected then re-requested → PENDING for the Super Admin); 2026-08-20 → 2026-11-20 of activity: 94 orders, 233 dispatches/invoices, 125 GRNs, 559 shift entries, 2,320 stock movements, monthly finance Aug–Oct (Shivneri). Passwords were given to the owner in chat, not stored here.
- **35-capability audit done (2026-11-26):** `docs/CAPABILITY_AUDIT_2026-11-26.md` (`f7a3fe7`).
- **Stabilisation done (2026-11-26):** `docs/POST_D8_STABILISATION_REPORT.md`, commits `870c838` … docs commit.
  - **Fixed:**
    - F1 flaky test;
    - F2 route coverage (route inventory + `route-access.e2e` over all 267 routes);
    - 15 reports value-checked (`report-values.e2e`; no report defect);
    - A5 audit gaps (`audit-trail.e2e`, 7/8 fail on old code);
    - F3 TPM readiness;
    - F4 docs.
  - **Prepared, not implemented:**
    - A8 plan (implemented later the same day, see below);
    - GST design (`docs/GST_IMPLEMENTATION_DESIGN.md`, slices GST-1…6);
    - decisions (`docs/GST_BUSINESS_DECISIONS.md` G1–G10, `docs/POST_D8_BUSINESS_DECISIONS.md`).
  - **Totals:** ✅15 / 🟨1 / 🟧11 / ⬜8.

  **Next:** the owner's answers on:
  - Stage A;
  - G2–G7 + G9 as proposed in `docs/GST_MILESTONE_1_CONTRACT.md`, plus its open questions Q-G4a…Q-CUT; the CA checklist §7;
  - G1, G8, G10, A11-R (R1–R9), D1–D5, D14, Q2, Q3.

  Then GST milestone 1 (GST-1…3). Mould Master and procurement are not to be started (owner).
- **Decision closure (2026-11-28; docs only, not pushed; no code, test, migration or data changed):**
  - **Register** [PROPOSED] `docs/OWNER_DECISIONS_REQUIRED.md`: all open decisions; §0 lists the independent milestones and what each authorises; §7 lists 10 inconsistencies found; §8 is the sign-off sheet.
  - **Stage A** (`docs/D8_STAGE_A_PREFLIGHT.md`):
    - §6 is now an operational checklist: commands, expected output, failure handling, freeze, write sentinel, migration hashes;
    - §9 re-verified read-only on `neuraops` [DB-RO]:
      - checksums identical to §5;
      - Shivneri 254 exact / 0 unmatched, Rajhans 305 / 0 (same in IST or UTC days);
      - stock 14/1,033/0 and 15/1,287/0;
      - 13 migrations, no D8 objects;
      - company ids confirmed;
      - 0 other connections at the time;
    - code and migrations unchanged since the rehearsal (`git diff a7c46a2 HEAD -- Backend/src Backend/prisma` empty);
    - Prisma checksum = SHA-256 of `migration.sql` (checked on the 13 applied).
  - **Findings:**
    - **dev app still writing:** refresh token rotated 2026-11-28 10:31 IST;
    - it runs D8 code on the pre-D8 schema and has synced the D8 permissions (65);
    - the linker writes 1 audit row;
    - Stage B pilot days need runs on the run-entry screen;
    - **GST T1:** the tax-inclusive order value is computed in 6 places (contract named 1) → new owner question;
    - GRN rate validation 0–28% (40% exists; outside M1);
    - **A11-R:** the Inventory Manager role is `all('inventory')`, so it must exclude `inventory.reconcile_approve` (R3).
  - **Readiness reviews** [PROPOSED]:
    - `docs/GST_IMPLEMENTATION_READINESS.md`: 12 items, CA map, order of work;
    - `docs/A11R_IMPLEMENTATION_READINESS.md`: API, state machine, locks, migration, UI, audit, tests, R-alternatives.
  - **Gate at `8343f1c`** (2026-11-28): unit 272/272 [TEST-UNIT], e2e 379/379 [TEST-PG], typecheck, lint, format.
  - **Next:** the owner's answers. Only an approved milestone may start: D8-A → Stage A; G2–G7 + G9 + Q-G… + T1 → GST M1 build; R1–R9 → A11-R build.
- **Final verification and preparation (2026-11-26 22:39 → 2026-11-27; 5 docs commits, not pushed; no code changed):**
  - **Verification** (`docs/STABILISATION_VERIFICATION_REPORT.md`):
    - gate green: unit 272/272, e2e 379/379 [TEST-PG];
    - A8/A11 suites 93/93 [TEST-PG];
    - **36/36 live checks** on a restored copy of the dev data (stock-card count, master `PUT/PATCH` refused ×6, audit, tenant isolation, 403 without `inventory.edit`) [DB-COPY];
    - A11 on realistic data: clean 0 findings = reconciliation; seeded defects all reported with causes [DB-COPY];
    - browser walkthrough **95/95** [TEST-BROWSER] (2026-11-28 10:33; two 2026-11-27 attempts stopped while the Mac slept).
  - **Stage A rehearsed** [DB-COPY] (`docs/D8_STAGE_A_REHEARSAL_REPORT.md`):
    - read-only `pg_dump` of `neuraops` at the owner's request: `Backend/backups/neuraops-stage-a-rehearsal-20261126-224109.dump`, SHA-256 `9b8ef6d1…8d3e1`;
    - restore verified: 79 tables identical row by row; §5 checksums equal the preflight;
    - 7 migrations applied; `migrate diff` none; 78 data tables unchanged on their original columns;
    - Shivneri 254 exact / 0 unmatched → 254 linked → re-run 0; Rajhans 0 linked and `legacy`; modes not changed;
    - reconciliation 0 mismatches; A11 stock findings 0;
    - unlink and restore rollbacks and the `legacy → unified` guard rehearsed.
  - **New findings:**
    - O-1: the linker also sets `updated_at` on the linked rows (harmless);
    - O-2: the owner's dev app was running against `neuraops` (session rows only changed): freeze before the Stage A backup.
  - **A11-R design** [PROPOSED] (`docs/A11R_LEDGER_CORRECTION_DESIGN.md`):
    - a case workflow;
    - a ledger-only `LEDGER_CORRECTION` movement, then the counted adjustment;
    - four-eyes approval, reversal, snapshot concurrency, accounting/GST effects, additive migration, API/UI, tests.

    Decisions R1–R9.
  - **GST approval checklist** [PROPOSED] (`docs/GST_APPROVAL_CHECKLIST.md`): G2–G7 + G9, Q-G4a…Q-CUT, G1, G8 design, G10, CA items (16), cut-over.
    - Demo-data sizing (read-only): 56 of 233 legacy invoices go to customers with another state's GSTIN;
    - 8 open orders carry ₹55,500 freight.
- **Decision closure (2026-11-26, after stabilisation; 3 commits + this docs commit, not pushed):**
  - **A8 implemented** (`7f7a35e`, owner approved option A in the 2026-11-26 brief): `PUT/PATCH` on raw material, packaging and product refuse a stock level that differs from the stored one (400 `STOCK_EDIT_REFUSED`), the whole update rolls back; unchanged value accepted; opening stock on create unchanged; stock is corrected with `POST /inventory/adjustments` (`inventory.edit`). Also closes a stale-echo race (a form echoing an old stock value could undo a concurrent GRN). `recordStockEdit` removed. Four e2e tests moved to the stock card. [TEST-PG] `stock-edit-control.e2e` 21/21; 9 fail on the previous code.
  - **A11 implemented** (`0f85ec6`): `stock-unreconciled` now compares every item's balance with Σ stock movements (all time, tenant-scoped, same tolerance as `/inventory/reconciliation`) with a cause per item; new `stock-ledger-duplicate` check (same document moving the same item twice; several openings). Report only, never repairs. Pure rules in `inventory/ledger-reconciliation.ts`. [TEST-UNIT] 13; [TEST-PG] `stock-ledger-data-quality.e2e` 9/9; 7 fail on the previous code. New open decision **A11-R** (how to correct a confirmed ledger difference).
  - **GST milestone 1 contract** [PROPOSED] (`d037c2a`): `docs/GST_MILESTONE_1_CONTRACT.md`, final proposed rules G2–G7 + G9 (G7 extended to effective-dated rates by HSN), open owner questions Q-G4a…Q-CUT, plan for the 12 items, migration + rollback, CA checklist (15 items). No GST code or schema.
  - **Not done:** browser walkthrough (after 20:15); no migration created; `neuraops` untouched; `db:migrate` deliberately not run (it is `prisma migrate dev` on `neuraops` = Stage A + orphan-migration risk).
- **D8 handover (2026-11-26):**
  - slices 1–7 and the sign-off follow-up are committed and pushed to `origin/feature/operations-intelligence` (not merged);
  - the Stage A preflight is `docs/D8_STAGE_A_PREFLIGHT.md`.

  **Waiting for the owner:**
  - explicit approval of Stage A on `neuraops` (7 migrations, link Shivneri 254, Shivneri to pilot);
  - Stage B stays gated behind pilot completion (10 production days, all checks) and a sign-off.

  Until then, do not touch `neuraops`: read-only SELECTs only, and only when needed. No Mould Master until the D8 rollout is accepted. ERP roadmap next after the audit: **GST invoice correctness**.

## 12. Technical risks and known issues

- **Compliance:** inter-state invoices printed as CGST+SGST; no HSN or place of supply (A1).
- **Inventory:** no GRN reversal; returns never restocked (D3); single location. A8 closed 2026-11-26. No in-app way to correct a confirmed ledger ≠ balance difference (A11-R: designed in `docs/A11R_LEDGER_CORRECTION_DESIGN.md`, awaiting R1–R9). Pilot-readiness check 3 has no in-app remedy until then.
- **Production data:** double entry (D8) can make OEE and stock disagree.
- **Finance:** floating-point money (D5); packaging missing from product cost (D4); D2 mislabels cancelled orders.
- **Audit:** A5 closed 2026-11-26 (price, BOM, payment, GRN, delivery, finance and machine-entry edits audited with old/new values). The audit log grows faster; there is no archiving.
- **Security:** no MFA, no CSP, no error tracker.
- **Delivery:** CI runs and passes (first run 2026-11-21, incl. Docker image builds); Docker images never *run*; Operations pages clicked through in headless Chrome (2026-11-21); no automated frontend tests.
- **Scale:** lists unpaged; every standalone tenant query is a small batch transaction (unmeasured); `pg` concurrent-query deprecation warning (breaks on pg@9).
- **Re-seed caveat:** `npm run seed` cannot delete old movements (append-only); harmless to reconciliation.
- **A10 — timestamps shifted when the DB timezone isn't UTC [verified 2026-11-20]:** `@prisma/adapter-pg` sends `DateTime` values without a zone; a PostgreSQL session in `Asia/Kolkata` stores them 5 h 30 min early (a row created 12:18 IST was stored as 06:48 IST). Reads through Prisma round-trip, so the UI looks right, but raw SQL, `now()` comparisons and DB-side defaults disagree. The old dev DB had this; the rebuilt dev DB is set to UTC (`ALTER DATABASE neuraops SET timezone TO 'UTC'`). Production (Docker PostgreSQL, UTC) is unaffected unless its timezone is changed. Proposed: pin the session timezone to UTC in `PrismaService`, or document it as a deployment requirement.
- **A12 — Operations Intelligence migration applied to the dev DB [2026-11-21]:** `20261121120000_operations_intelligence` (8 additive `oi_*` tables, forced RLS) applied with `migrate deploy` after a backup (`Backend/backups/neuraops-before-operations-intelligence-20261121-124417.dump`). The dev DB has the tables but **no OI demo data** (the generator only loads an empty DB); a fully generated copy with OI history is in the local DB `neuraops_demo_oi` (new password, given in chat).
- **A13 — machine breakdown days have no machine entries** in the demo data, so availability during a breakdown is not visible to OEE/detection (no downtime events). Known limit, documented in the plan §7.
- **A11 — CLOSED 2026-11-26 (`0f85ec6`)**, history: data-quality check `stock-unreconciled` ignored counted adjustments [verified 2026-11-20]: `intelligence/data-quality.ts` rebuilds history from receipts, consumption and deliveries only; after a stock count lowers a balance it can report negative history although the stock ledger reconciles exactly (Shivneri: "RM-PET-001 rebuilt stock reaches −144 Kg" while `/inventory/reconciliation` is 14/14). Its fix text still says "(planned stock ledger)". Proposed: base the check on `stock_movements`.

## 13. Testing status (latest re-run 2026-11-26/27)

- **2026-11-26/27, final verification** (`docs/STABILISATION_VERIFICATION_REPORT.md`):
  - backend typecheck/lint/format clean;
  - unit **272/272**; e2e **379/379**;
  - A8/A11 + related suites re-run twice: **93/93**;
  - frontend tsc clean, eslint 0 errors / 23 warnings, build OK; safety 8/8;
  - live checks on a restored copy of the dev data **36/36**, A11 seeded **5/5** [DB-COPY];
  - browser walkthrough **95/95** [TEST-BROWSER] (2026-11-28 10:33; two 2026-11-27 attempts stopped while the Mac slept);
  - Stage A rehearsal all expectations met [DB-COPY].

  No test or assertion changed. **Dev DB unchanged** by the session (one read-only dump).

- **2026-11-26, A8 + A11 + GST contract:**
  - backend typecheck/lint/format clean;
  - unit **272/272** (35 suites; +13 `ledger-reconciliation.spec`);
  - e2e **379/379** (30 suites; +21 `stock-edit-control`, +9 `stock-ledger-data-quality`; 4 tests moved to the stock card);
  - old-code runs in temporary worktrees: A8 9/21 fail, A11 7/9 fail, as expected;
  - frontend tsc clean, eslint 0 errors / 23 warnings (baseline; two hint texts changed);
  - `neuraops_test` migration status: 20/20 applied;
  - **browser walkthrough not run** (it must run before 20:15; the change touches no D8 screen).

  **Dev DB untouched.**

- **2026-11-26, post-D8 stabilisation:**
  - backend typecheck/lint/format clean;
  - unit **259/259** (34 suites);
  - e2e **349/349** (28 suites; new: `route-access` 6, `report-values` 16, `audit-trail` 8);
  - fixed suite `production-corrections` 12/12 ×6, `report-values` 16/16 ×3;
  - frontend tsc clean, eslint 0 errors / 23 warnings, build OK;
  - frontend → backend API paths 99/99 resolve;
  - browser walkthrough **95/95** before (19:35) and after (19:57) the changes, each on a throwaway DB (dropped);
  - `audit-trail.e2e` run against the previous code in a temporary worktree: 7 of 8 fail as expected.

  **Dev DB untouched.**

- **2026-11-26, 35-capability audit (full re-run, no code change):**
  - backend typecheck, lint, format clean;
  - unit **256/256** (34 suites);
  - e2e **318/319** on the first run (25 suites). The failure is **F1, a flaky test**: `production-corrections.e2e` compares two `findMany` without `orderBy`. It passed 12/12 on three re-runs;
  - frontend `tsc -b` clean, eslint 0 errors / 23 warnings;
  - browser walkthrough **95/95** (throwaway DB dropped); safety self-test 8/8;
  - ad-hoc route policy check over all 31 controllers / 267 routes: 0 problems.

  Per-suite counts are in the audit §3. **Dev DB not queried.**

- **2026-11-26, D8 slice 7 follow-up (owner decision: sign-off conditions):**
  - migration `20261126110000_d8_signoff_readiness`: fresh DB with all 20 migrations, no drift;
  - e2e `production-unified-mode` 14/14: a missing readiness confirmation gives 400; the DB refuses a sign-off row without it; a Company Admin sign-off is accepted; the audit row carries the signer, role, time and confirmations;
  - browser walkthrough 95 checks, including both confirmations in the DB and the audit row;
  - Stage A preflight from read-only SELECTs: Shivneri `6affee05e05fdade26204698` 254 exact matches / 0 unmatched; Rajhans `6affee0c7c677471213c2e57` 305 / 0; checksums unchanged.
- **2026-11-26, D8 slice 7 (pilot exit and unified mode):**
  - backend: unit **256/256** (+9 `pilot-readiness.rules.spec.ts`); e2e: see the commit's results line (`production-unified-mode.e2e-spec.ts` 14 tests);
  - migration `20261126100000_d8_unified_mode`: fresh scratch DB, every migration, no drift;
  - frontend: `tsc -b` clean, eslint 0 errors / 23 warnings, build OK; smoke safety self-test 8/8;
  - browser walkthrough 82 → **95 checks**;
  - rollout rehearsed again on a read-only copy of `neuraops`:
    - 6 migrations, no drift, checksums identical;
    - Shivneri 254 linked, every row identical;
    - the floating-point sum of `material_cost` differs in the 8th decimal place from summation order, so the procedure now uses `numeric` sums;
    - the DB refuses legacy→unified, and pilot→unified without a sign-off;
    - rollback by restore and by unlink both tested;
    - copies dropped and dumps deleted.
  - **Defect caught by the browser check before commit:** the audit log redacts `pass…` keys, so each check's `passed` flag was stored as `"[redacted]"`. It is now recorded as `ok`, and the e2e asserts `=== true`.

  **Dev DB untouched** (13 migrations, no D8 tables).

- **2026-11-25, D8 slice 6 (final verification):**
  - browser walkthrough **82/82 on three consecutive runs (the last two on the final code)** (each on its own throwaway DB, dropped). The first run found two slice 5 UI defects (orders list crash, breadcrumb), fixed in `15fef8c`;
  - rollout rehearsal on a copy of `neuraops`: 5 migrations applied, `migrate diff` no difference; production, stock, ledger, finance and invoice checksums identical after migrating and after linking; linker dry run 559 exact / 0 unmatched; Shivneri apply 254 linked (Rajhans untouched); idempotent; rollback by restore and by unlink tested.

  **Dev DB untouched** (read-only `pg_dump` only).
- **2026-11-25, D8 slice 5 (production orders):**
  - backend: unit **247/247** (+9 `production-order.rules.spec.ts`, +1 B7 in `intelligence.spec.ts`); e2e **305/305** (+12 `production-orders.e2e-spec.ts`, +1 RLS sweep and +1 correction-record grants from the slice 4 review); typecheck, lint, prettier clean;
  - migration `20261125100000_d8_production_orders` applied on a scratch DB over every earlier migration: no drift. A fresh smoke DB applied the whole chain and loaded the demo data;
  - frontend: `tsc -b` clean, eslint 0 errors / 23 warnings, build OK;
  - browser smoke test 60/60 with slice 5 in place (regression only: the order screens are covered by slice 6's checks).

  **Dev DB untouched.**
- **2026-11-25, D8 slice 4b (correction screens):**
  - backend: unit **237/237**, e2e **292/292** (the list-field assertions `productEntryId`/`correctedFromId` are in `production-corrections.e2e-spec.ts`), typecheck/lint/prettier clean;
  - frontend: `tsc -b` clean, eslint 0 errors / 23 warnings (baseline), `npm run build` OK;
  - browser smoke test (`Frontend/scripts/production-run-smoke/run.sh`, each run on its own throwaway `neuraops_smoke_*` DB, dropped afterwards): **60/60 on four consecutive runs**, two of them on the final code. The runner now links Shivneri's history with the real slice 1 linker after a `pg_dump` (262 pairs linked, 0 unmatched). The 16 new checks:
    - correction from the run entry screen: review required, comparison, net stock −100 matching the DB, stale review blocks save, correction row and superseded original, *Corrected* badge, history, audit;
    - correction into the previous month: both periods named, save blocked until confirmed, DB flag;
    - records page: originals hidden, toggle shows them, history lists both corrections in order;
    - operator has no *Correct* button;
  - smoke-runner safety self-test 8/8;
  - one ad-hoc browser check (not in the suite): a save refused with 409 because another session corrected the run first shows the message and reloads the list; the DB holds exactly one correction.

  **Dev DB untouched.**
- **2026-11-22, D8 slice 4a (corrections backend):** unit **237/237** (+5 `active-records.spec.ts` source scan, +4 `production-correction.rules.spec.ts`), e2e **292/292** (+12 `production-corrections.e2e-spec.ts`, +6 `production-corrections-reconciliation.e2e-spec.ts`), typecheck/lint/prettier clean. Migration `20261122170000_d8_corrections` applied to a scratch DB: no drift (scratch dropped). The two-plant reconciliation (corrected vs saved directly) compares every production, OEE, dashboard, report, KPI, data-quality, finance, stock, quality and OI reader; removing `ACTIVE` from one reader makes it fail. **Dev DB untouched.**
- **2026-11-22, D8 slice 3 (run entry screen):** unit **228/228** (+4 `production-run.rules.spec.ts`), e2e **274/274** (+9 `production-run-entry.e2e-spec.ts`), backend typecheck/lint/format clean; frontend `tsc -b` clean, eslint 0 errors / 23 warnings (baseline), `npm run build` OK. Migration `20261122160000_d8_run_entry` (`productions.recorded_via`, immutability + no-delete triggers) applied to a scratch DB: `prisma migrate diff` reports no difference. Browser walkthrough (Playwright + Chrome) on the throwaway DB `neuraops_demo_d8s3` (Shivneri moved to pilot through the new Super Admin screen; Rajhans legacy): **44/44 checks** — legacy menus/screens unchanged; 3 runs (2 machines, one with 2 products) reviewed and saved; a lost response after commit + double click sent one request, reload kept the same key and body, retry sent the byte-identical body and was replayed (3 runs, 1 submission); shortage and duplicate warned with save disabled; a refusal after review shown on the run, form unlocked, next save used a new key; time edit needs a reason and is audited; records page locks runs, API delete 409; cross-company 404; operator has no edit; tablet width without horizontal scroll; sign-out cleared only that user's pending submission. DB dropped afterwards. **Dev DB untouched:** no D8 migration applied, no company mode changed, history linker not run.
- **2026-11-21, D8 slice 2 (unified run save):** unit **224/224**, e2e **265/265** (+11 `production-runs.e2e-spec.ts`), frontend tsc clean, eslint 0 errors. Migration `20261122150000_d8_unified_runs` (company mode columns default `legacy`, `production_run_submissions`) verified on a scratch DB with no drift; **not applied to the dev DB**, no company mode changed, history link not run on the dev DB.
- **2026-11-21, D8 slice 1 (history link):** unit **222/222**, e2e **254/254**. CI disabled on GitHub by owner request (`gh workflow disable CI`; re-enable with `gh workflow enable CI`). Dry run on a copy of the dev DB: 559/559 exact matches; apply on the copy changed only the link column (checksums identical). Migration `20261122140000_d8_run_link` and the link are **not** applied to the dev DB.
- **2026-11-21 23:04, dev DB `neuraops` migrated:** the API was returning 500 on the dashboard and reports (`machines.maintenance_interval_days` missing) because the code was ahead of the dev DB. Backup `Backend/backups/neuraops-before-phase3-4-migrations-20261121-230439.dump` (66 tables of data), then `prisma migrate deploy` of the 8 additive migrations (defect capture → 5S). `migrate status`: up to date; schema diff empty; data intact (2 companies, 559 machine entries). The `maintenance` module is not approved for the dev companies yet (requestable).
- **2026-11-21, OI-4 5S audits (D13):** unit **216/216**, e2e **248/248** (+6; framework totals now 9/15/2); demo audits; browser check. Migration `20261122130000_five_s_audits` not applied to the dev DB. Note: the demo's Rajhans detection count varies with the time of day the generator runs (59 or 63 seen), independent of these features.
- **2026-11-21, OI-4 maintenance (D10):** unit **216/216**, e2e **242/242** (+8; onboarding role count 8 → 9 by design); new Maintenance role (also created in existing companies by the boot sync); demo jobs; browser walk-through. Migration `20261122120000_maintenance_jobs` not applied to the dev DB.
- **2026-11-21, OI-4 changeovers (D11):** unit **208/208** (+5), e2e **234/234** (+6); SMED page; demo (Shivneri 12 detailed changeovers); browser check. Migration `20261122110000_changeovers` not applied to the dev DB.
- **2026-11-21, OI-4 downtime reasons (D9):** unit **203/203** (+8), e2e **222→228** (+6); demo regenerated (identical detection counts); browser check manager + operator. `neuraops_test` recreated (approved, D12) before this: 9 current migrations, suites green. Migration `20261122100000_downtime_reasons` not applied to the dev DB.
- **2026-11-21, OI-3 step 6 (Poka-Yoke):** unit **195/195** (+5), e2e **222/222** (+5 `pokayoke.e2e-spec.ts`, readiness totals now 9/14/3), frontend clean. Demo regenerated: Shivneri PY-0001 verified by the Company Admin, Rajhans PY-0001 proposed; ledgers 0 mismatches. Browser check of the Poka-Yoke page: no errors. **Finding:** `neuraops_test` still records the discarded `20261115120000_process_intelligence` migration with 11 empty leftover tables (incl. `moulds`) and 26 extra columns; the dev DB is clean (see `docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md`).
- **2026-11-21, OI-3 steps 4–5:** unit **190/190** (+7 `fmea.spec.ts`), e2e **217/217** (+6 `fmea.e2e-spec.ts`), frontend clean (23 warnings), build ok. Found by the e2e suite: `checkRatings` returned the whole request (stage, rationale) and it was spread into the insert; fixed with a unit test that fails on the old code. Demo regenerated into `neuraops_demo_p3` (same chat-only passwords): FMEA items run through `FmeaService` (Shivneri FMEA-0001 RPN 210 → revised 105). Browser check: FMEA list, create with rating, item page with evidence (1,993 ppm), A3/DMAIC one-pager incl. print media. Migration `20261121230000_oi_fmea` not applied to dev DB.
- **2026-11-21, OI-3 steps 1–3:** unit **183/183** (+27: `defects.spec.ts` 9, `quality.spec.ts` 18), e2e **211/211** (+10 `defect-capture.e2e-spec.ts`, +1 5 Whys in `operations-intelligence`), frontend `tsc -b` clean, ESLint 0 errors / 23 warnings, `vite build` ok. `npm run demo:environment` verified on an empty DB `neuraops_demo_p3` (password given in chat only): ledgers 0 mismatches; Shivneri 211 / Rajhans 187 defect lines. Headless-Chrome click-through of every Operations page, Defect types, machine entry and Reports as the Shivneri Company Admin: no console or API errors (only the expected pre-login `/auth/refresh` 401). Migrations `20261121200000_oi_defect_capture` and `20261121210000_oi_why_chains` are **not** applied to the dev DB `neuraops`.
- **2026-11-21, OI-2:** unit **156/156**, e2e **200/200**, frontend clean (23 warnings). Dev DB got `20261121180000_oi_kpi_targets` after backup `Backend/backups/neuraops-before-oi-kpi-targets-20261121-133106.dump`.
- **2026-11-21 (branch `feature/operations-intelligence`):** backend typecheck, lint, prettier clean; **unit 146/146** (18 suites; +28 Operations Intelligence, +1 ABC fix); **e2e 198/198** (11 suites; +12 `operations-intelligence`); frontend `tsc -b` clean, ESLint 0 errors / 23 warnings (unchanged). `npm run demo:environment` verified on an empty scratch DB `neuraops_demo_oi`: Shivneri 12 scans / 25 problems / 3 projects, Rajhans 13 scans / 27 problems / 2 projects, ledgers 0 mismatches.

- **Demo environment smoke test (2026-11-20, HTTP against the compiled API on the rebuilt data):** Super Admin login + platform dashboard, companies, module requests (1 pending), invitations, audit log; Super Admin refused on company data (403); both Company Admins: `/auth/me`, dashboard summary/inventory, `/financial/overview`, KPIs, data quality, inventory reconciliation (14/14 and 15/15), orders, production, employees; all 20 implemented reports return 200 for both companies; operator refused on finance overview (403); accountant refused on finance while the module is pending (403); deactivated employee cannot sign in; custom role sees production but not orders. Generator checks: typecheck, lint, prettier clean; unit tests 117/117.

- Backend typecheck, lint, prettier: clean.
- **Unit:** 117/117 (17 suites). Largest: `intelligence.spec` 27, `order.model.spec` 15, `access.service.spec` 9, `receivables.spec` 7.
- **E2E on PostgreSQL `neuraops_test` with RLS:** 186/186 (10 suites): onboarding 40, auth 22, integrity 21, operations 21, tenancy-isolation 19, masters 11, platform 11, intelligence-reconciliation 10, stock-ledger 9, intelligence 7. The e2e env refuses any DB whose name lacks `test`.
- **Regression:** `integrity.e2e` (19 of its 20 tests fail on pre-fix code [DOC]); legacy parity harness `test/regression` not run (needs the old MongoDB API).
- **Frontend:** `tsc -b` clean; ESLint 0 errors / 23 warnings; no unit-test runner. Scripted browser smoke test of the D8 run entry screen: `Frontend/scripts/production-run-smoke/run.sh` (44 checks, own throwaway DB; 2026-11-22). No click-through of other routes.
- **Outstanding coverage:** e2e reconciliation of 10 reports and the executive overview; D2 behaviour; frontend smoke tests beyond the D8 run entry screen; load tests; Docker runtime; CI run.

## 14. Project conventions

- Read `CLAUDE.md`, `README.md`, `AUDIT_REPORT.md`, `docs/` and this file before changing business logic.
- **Never** add a Co-Authored-By/AI attribution to commits or PRs. Don't push unless asked. Branch off `main` before committing.
- Query ERP tables only through `PrismaService`. Raw SQL filters `company_id` explicitly. New ERP models go in `src/database/tenant-models.ts`, with RLS + composite FKs in the migration.
- Every route has an access decorator.
- Stock/money read-modify-write: inside `prisma.transaction()`, rows locked first, a stock movement recorded, audited where consequential.
- Document numbers only via `nextNumber` / `nextInvoiceNumber`.
- Business rules affecting accounting, stock or production history are never decided silently: add them to `docs/BUSINESS_RULE_DECISIONS.md` and ask the owner.
- Every defect fix ships with a test that fails on the old code. Keep changes small; don't rewrite working architecture.
- Master data uses `MasterCrudService` + `crud-controller.factory.ts`. Legacy-compatible route names (`/rawmaterialstock`, `/productproduction`, `/businessCustomer`) are kept.
- **Dev DB:** never `prisma migrate dev`/reset against `neuraops` without a `pg_dump` and the owner's approval. Tests use `neuraops_test` only.
- Before committing: Backend `npm run typecheck && npm run lint && npm test && npm run test:e2e`, prettier; Frontend `npx tsc -b && npx eslint .`.
- **Update this file** after every meaningful change: edit the relevant sections (don't append duplicates), record evidence for status changes, update §11 and the change history.

## 15. Change history

| Date | Change | Evidence |
|---|---|---|
| 2026-11-13 | MongoDB → PostgreSQL rebuild (`20261113172038_init`) | `MIGRATION.md` |
| 2026-11-14 | Multi-tenancy (`20261114120000_multi_tenancy`): companies, RLS, composite FKs, Super Admin portal | `MULTI_TENANCY_PLAN.md`, `MULTI_TENANCY_DATA_MIGRATION_REPORT.md` |
| 2026-11-15 | Discarded process-intelligence migration attempt; it left an orphan applied migration, 11 empty tables and extra `machines`/`productions` columns on the dev DB | `CLAUDE.md`; [DB-RO] 2026-11-18 |
| 2026-11-16 | Manufacturing Intelligence: report engine, 20 reports, KPI registry, data quality | `MANUFACTURING_INTELLIGENCE.md`, `9fa74d5` |
| 2026-11-18 | Production-readiness audit: 26 defects fixed (R1–R26); Docker/CI/backup; stock movement ledger (D6); decisions D1–D8 registered | `AUDIT_REPORT.md`, `docs/REMEDIATION_LOG.md`, commits `0f4af67`…`6e5dbc4` |
| 2026-11-18 | **This file created.** Full re-audit against code; tests re-run (117 + 186 pass); capability totals recalculated to ✅11/🟨3/🟧11/⬜10 (matrix said ✅15/🟨3/🟧9/⬜8; corrected #3, #21, #22, #23, #25, #26, #27, #32). New findings: GST inter-state/HSN (A1), CI never run (A3), audit gaps (A5), master PUT stock edit (A8), pg warning (A9). Orphan dev-DB tables confirmed empty. Doc staleness found: `AUDIT_REPORT.md` 164 vs 186 e2e; `API_DOCUMENTATION.md` lacks `/inventory/*` and `/health/ready`. | `NEURAOPS_CURRENT_PROJECT_STATUS.md` |
| 2026-11-19 | Branch `pre-development` created from `audit/production-readiness` @ `6e5dbc4`; audit docs committed on it. No code changes. | `git log pre-development` |
| 2026-11-19 | `web-landing/` added: Napsoroq marketing site (Next.js 16, GSAP/ScrollTrigger, Lenis, React Three Fiber). 11 sections, demo-request API route with email fallback, Privacy/Terms pages. Copy limited to shipped ERP features; all figures labelled illustrative. No ERP code touched. | [CODE] `web-landing/README.md`; build + lint pass; browser checks in Chrome (no automated tests in repo) |
| 2026-11-19 | `web-landing/` recoloured to match the ERP theme: violet/charcoal replaced by the ERP dark-mode resin teal, teal-tinted surfaces and clear-PET off-white (`app/globals.css` tokens renamed `violet*`/`lavender` → `resin*`, each annotated with its ERP source token); chart series now the ERP's validated `--series-1/2`; bright-teal buttons use dark text as in the ERP. Fonts unchanged (Geist; ERP uses Barlow). Follow-up: Statement gradient (missed by the first pass) recoloured; drei `<Html>` stack labels replaced with self-positioned DOM labels in `MouldStack.tsx` to stop React 19's "synchronously unmount a root" error. | [CODE] typecheck, lint, build pass; labels and console checked in headless Chrome; Statement colour not yet seen in a browser |
| 2026-11-28 | **Release scope + D8 Stage A.** Release gate: `release.ts`, `AccessGuard` `MODULE_NOT_RELEASED`, session `release` view, `RELEASE_APPROVED_MODULES` (validated at boot), page guard → `UnderConstruction`, cross-links gated, Reports catalogue (Available/Planned), Run links runEntryOnly. REL-1: GRN approved, Invoicing held. `db:migrate` guard; CLAUDE.md DB note corrected (orphan gone). Stage A §6 steps P1–7 executed on `neuraops` (worktree at `69eb1fa`): 7 migrations, link 254/0, reconcile 0 mismatches; pilot switch left to the owner. | [TEST-PG] e2e 388/388 (31 suites); [TEST-UNIT] 281/281; [TEST-BROWSER] 103/103; frontend tsc/lint (23 warnings baseline)/build; Stage A record `docs/D8_STAGE_A_PREFLIGHT.md` §10 |
| 2026-11-28 | **Decision closure** (docs only). New `docs/OWNER_DECISIONS_REQUIRED.md` (every open decision, with what each approval authorises, and a sign-off sheet), `docs/GST_IMPLEMENTATION_READINESS.md` (12 items; new owner question T1: the order value is computed in 6 places), `docs/A11R_IMPLEMENTATION_READINESS.md` (Inventory Manager `all('inventory')` must exclude approve). Stage A preflight §6 rewritten as an operational checklist; §9 re-verification. Found: the dev app is still writing and has already synced the D8 permissions; the linker writes 1 audit row; pilot days need run-entry use. Nothing approved; `neuraops` unchanged. | [DB-RO] checksums = §5, 254/0, 305/0, stock 0 mismatches; unit 272/272; e2e 379/379 |
| 2026-11-27 | **Final verification, Stage A rehearsal, A11-R design, GST checklist** (docs only, 5 commits; no code changed). The verification re-ran the whole gate, the A8/A11 suites, 36 live checks on a restored copy of the dev data, A11 on realistic and seeded data, and the browser walkthrough. Stage A was rehearsed on a restored copy from a verified read-only backup: checksums equal, 7 migrations with no drift, data unchanged, 254/0 linked, Rajhans legacy, 0 mismatches. New: `docs/STABILISATION_VERIFICATION_REPORT.md`, `docs/D8_STAGE_A_REHEARSAL_REPORT.md`, `docs/A11R_LEDGER_CORRECTION_DESIGN.md` (R1–R9), `docs/GST_APPROVAL_CHECKLIST.md`. Findings O-1 (linker sets `updated_at`), O-2 (dev app running against `neuraops`). Totals unchanged (✅15/🟨1/🟧11/⬜8). `neuraops` unchanged. | unit 272/272; e2e 379/379; 93/93; live 36/36 + 5/5; **95/95** [TEST-BROWSER] (2026-11-28 10:33; two 2026-11-27 attempts stopped while the Mac slept) |
| 2026-11-26 | **A8, A11, GST milestone-1 contract.** A8 (`7f7a35e`): master `PUT/PATCH` refuse stock changes (400 `STOCK_EDIT_REFUSED`), stock card is the controlled path, closes the `products.edit` gap and a stale-echo race. A11 (`0f85ec6`): stock data-quality checks on the ledger, with causes and a duplicate-effect check; report only. GST (`d037c2a`): `docs/GST_MILESTONE_1_CONTRACT.md` (decision table, contract, migration/rollback, CA checklist); docs only. New decision A11-R. Capability totals unchanged (✅15/🟨1/🟧11/⬜8). No migration; dev DB untouched. | unit 272/272; e2e 379/379; A8 9/21 and A11 7/9 fail on old code; browser walkthrough not run (time) |
| 2026-11-26 | **Post-D8 stabilisation** (`docs/POST_D8_STABILISATION_REPORT.md`). F1: deterministic order in the corrections e2e. F2: route inventory from `AppModule` metadata; the unit spec covers every controller; `route-access.e2e` calls all 267 routes without access. Report values: 15 reports hand-checked on PG (the audit's 14 was a miscount). A5: audit events for master data, orders, deliveries, payments, payables, GRNs, finance, machine-entry edits. F3: TPM partial. A8 plan, GST design and decision registers written. #3 and #32 → ✅ (totals ✅15/🟨1/🟧11/⬜8). No migration; dev DB untouched. | unit 259/259; e2e 349/349; browser 95/95 ×2; audit-trail 7/8 fail on old code |
| 2026-11-26 | **35-capability audit after D8** (`docs/CAPABILITY_AUDIT_2026-11-26.md`). Re-rated against code and tests: ✅13 / 🟨3 / 🟧11 / ⬜8 (was 11/3/11/10); #13 ⬜→🟧, #15 🟧→✅, #22 ⬜→✅; each feature counted once under its owning capability. Findings F1 (flaky e2e), F2 (route-coverage spec misses 11 controllers / 88 routes; all compliant), F3 (stale TPM text), F4 (stale docs). A1, A5, A8, A11 re-verified open. Roadmap of 21 items with sizes and blocking decisions; recommends GST correctness before the Mould Master. Matrix and §3, §5–§8, §10, §11, §13 updated. Docs only. | unit 256/256; e2e 318/319 (F1; 12/12 ×3 on re-run); browser 95/95; ad-hoc route check |
| 2026-11-26 | **D8 slice 7 — pilot exit and unified mode** (plan §13; owner decisions 2026-11-25). Migration `20261126100000_d8_unified_mode`: `production_pilot_signoffs` (RLS, insert-only), unified-mode triggers (new legacy machine entries only as correction replacements, legacy machine entries frozen, machine-made product entries refused outside a run), mode-move guard (legacy ⇄ pilot ⇄ unified; unified needs a sign-off from the current pilot), orders only for pilot/unified, corrections keep order and product. Shared recording-mode advisory lock (shared for production writes, exclusive for the switch). `GET /production-readiness` (8 checks), `POST /production-readiness/signoff` (`production.signoff`). Super Admin move to unified re-runs every check in the switch transaction; audit carries the checks and the sign-off. Frontend: Pilot readiness page, Super Admin verification panel, closed machine daily entry, product daily entry limited to non-machine-made products, locked legacy history. | [TEST-PG] e2e +14; [TEST-UNIT] 256; browser 95/95; dev DB untouched |
| 2026-11-25 | **D8 slice 6 — final verification** (plan §12). Browser walkthrough 60 → 82 checks (orders lifecycle, run against an order, over-production operator-blocked / manager-authorised, correction counted once, B7 + dashboard agree, complete / close short / cancel, legacy refused), 82/82 three times in a row; it found and `15fef8c` fixed two slice 5 UI defects. `docs/D8_ROLLOUT_PROCEDURE.md` written and rehearsed on a dev-DB copy (checksums identical; rollback tested). `unified` mode and pilot exit criteria left for the owner. | browser 82/82 ×3; rehearsal on a copy; dev DB untouched |
| 2026-11-25 | **D8 slice 4 verification review** (plan §10.5): every requirement mapped to a passing test; no defect; +2 tests (correction records append-only for the app role; every company table has forced RLS). Commit `a693465`. | [TEST-PG] |
| 2026-11-25 | **D8 slice 5 — production orders** (plan §11). Migration `20261125100000_d8_production_orders`: `production_orders` (RLS, `PO-<year>-0001`, status facts, no DELETE), `production_order_events` and `production_order_overruns` (append-only), nullable order link on both run tables (set at insert only, same product, open order, same on both records; history never assigned). Permissions `production.plan`, `production.override`. Lifecycle draft → planned → released → in progress (first run, recorded) → completed / partially completed; cancel without runs. Progress from active runs only (corrections count once). Over-order runs and corrections need override + reason, recorded and audited; order rows locked against concurrent saves. Orders pages, run entry picker and override reason, correction dialog order impact, dashboard card and alerts, report B7, dataset order fields. Implementation choices 1–3 to confirm (register). | [TEST-PG] e2e 305 (+12); [TEST-UNIT] 247 (+10); browser 60/60 (regression); dev DB untouched |
| 2026-11-25 | **D8 slice 4b — correction screens.** Finished the WIP commit `f771b80`. Correction dialog (`components/production/CorrectionDialog.tsx`) on the run entry screen's saved runs and the Production records page, for linked runs and users with `production.correct`. It asks the server for a review first: original vs corrected, net stock impact, periods, saved finance figures to review. *Save* needs a current review. A previous-month correction shows a warning naming both periods and needs an explicit confirmation. Also: correction history dialog; *Show corrected originals* toggle and badges; corrected runs locked; the list reloads after a 409; ideal cycle time shown to 3 decimals. `GET /production` rows carry `productEntryId`/`correctedFromId`; `GET /productproduction` rows carry `correctedFromId`. Smoke test 44 → 60 checks; its runner links Shivneri's history (slice 1 tool, after `pg_dump`) in its throwaway DB. No migration. | [TEST-PG] e2e 292; [TEST-UNIT] 237; browser 60/60 ×4; dev DB untouched |
| 2026-11-22 | **D8 slice 3 — production run entry screen (pilot only):** migration `20261122160000_d8_run_entry` (`productions.recorded_via` machine_entry/run_entry, immutable; DB triggers refuse deleting either record of a unified run); unified save marks runs `run_entry`, errors name the run (`entries.<i>`); delete of unified runs refused (409) on both delete routes, history-linked pairs unchanged; Q6 time edits on unified runs need a reason and are audited (`production.run_times_edited`, before/after, actor, time; ideal cycle time excluded); read-only `POST /production/runs/preview` (stock impact, shortages, overlap/duplicate warnings); Super Admin `GET` mode + history and a *Production recording* tab; frontend: run entry page (multi-machine/multi-product, review step, per-user pending submission with exact key and body, locked until answered), menu item only in pilot/unified, records page locks runs. Over-order warning deferred to slice 5 (owner decision A). | [TEST-PG] e2e 274; [TEST-UNIT] 228; browser walkthrough 44/44 on a throwaway demo DB |
| 2026-11-22 | **D8 slice 4a — authorised corrections (backend).** Owner decisions 1–7 (register). Migration `20261122170000_d8_corrections`: `superseded_at/superseded_by_id` on `productions` and `product_productions`, `production_corrections` (RLS, insert-only, FKs `RESTRICT` to both pairs), triggers (supersede only by a correction; superseded records and their detail lines frozen; correction consistency). `POST /production/:id/corrections` (`production.correct`: Company Admin, Production Manager) for every linked pair (unified and history-linked; unlinked → 409): one transaction, lock order original rows → machine-day locks → products → raw materials (sorted); original kept and superseded, replacement pair with the same `recorded_via` passes every save rule; stock reversed (dated at the original) and re-posted, checked on the net effect; previous-month correction needs `confirmPreviousPeriod` (409 naming both periods); saved finance records never changed, listed for review; audit `production.run_corrected`. Preview by rolled-back transaction; correction history endpoint; `includeCorrected` on both lists; corrected originals and replacements not deletable (API 409 + FKs); time edits refused on superseded records. Shared filter `production/active-records.ts` on 15 analytic reads, 6 guards and the linker; delete-guard counts keep history. | [TEST-PG] e2e 292 (+18); [TEST-UNIT] 237 (+9); not applied to dev DB |
| 2026-11-22 | **D8 slice 3 browser walkthrough committed** as `Frontend/scripts/production-run-smoke/` (was in a session scratchpad). One command, `Frontend/scripts/production-run-smoke/run.sh`: refuses NODE_ENV=production, non-local servers, any DB not named `neuraops_smoke_*` (and `neuraops`, `neuraops_test`, the DB in `Backend/.env`), an existing DB, or busy ports; creates its own DB (marker comment), `migrate deploy` + `demo:environment` with random passwords, starts its own backend/frontend (random JWT secret, no email), proves the backend is on that DB by signing in with the random password, runs the same 44 checks, then drops only the DB carrying its marker. Artifacts (logs, screenshots, failure screenshot + HTML, results.json) kept under `artifacts/` (git-ignored). Fixed a race in the original script (Night-shift DB check could run before that save committed; now waits for the save response). Limitation: run before 20:15 local time (demo data records today's Day shift then; runner stops with a message). | [TEST-BROWSER] 44/44 on 3 consecutive fresh DBs after the race fix (2026-11-22); before it, one run 44/44 and one 43/44 (the race: the Night run was in fact saved), which exercised the failure capture; refusals exercised (dev DB, e2e DB, production, remote host, named DB, busy port); `node --test` safety self-test 8/8; dev DB untouched |
| 2026-11-21 | **OI phase 3 step 6 + phase 4 decisions:** Poka-Yoke proposals (`20261121235000_oi_poka_yoke`; approver-only verification with mandatory evidence, DB check; before/during-trial evidence; pages; demo). Owner decisions D8–D13 and OI-10/OI-11 recorded; D8 inspected (559/559 entries pair 1:1 on the dev DB) and migration approach proposed; leftover-table impact assessment written. | [TEST-PG] e2e 222; [TEST-UNIT] 195 |
| 2026-11-21 | **Operations Intelligence phase 3, steps 4–5:** FMEA register (`20261121230000_oi_fmea`: items + append-only ratings with method/version/result, scale CHECKs, same-company triggers, RLS; numbering `FMEA-`); method registry `operations/fmea.ts` with traditional RPN v1 only (OI-9); occurrence evidence from defect lines; status rules; audit `oi.fmea.created/rated/status`; FMEA list and item pages; A3/DMAIC one-page printable view of a project; breadcrumbs for Operations detail pages; demo FMEA storylines. | [TEST-PG] e2e 217; [TEST-UNIT] 190; browser check |
| 2026-11-21 | **Operations Intelligence phase 3, steps 1–3:** defect-type master + optional defect lines on machine entries (owner decision OI-7; Σ lines ≤ scrap/rework, rest "not classified"); migration `20261121200000_oi_defect_capture` (RLS, composite FKs, quantity > 0; adds `productions (company_id, id)` unique); Pareto measures `scrap-by-defect` / `rework-by-defect`; defect check sheet and scrap p-chart (`operations/spc.ts`: varying 3σ limits, baseline, Western Electric 1–4, σz, Laney p′ by choice; tolerance as a separate spec line; no capability) on **Operations › Quality**; scrap-rise evidence lists recorded defects without naming a cause; 5 Whys chains (`20261121210000_oi_why_chains`), concluding = suspected cause; frameworks text updated; demo plants record defects (Shivneri from −42 with an IMM-01 black-specks episode, Rajhans from −35). Pareto page no longer crashes on unknown dimensions. | [TEST-PG] e2e 211; [TEST-UNIT] 183; demo on `neuraops_demo_p3`; browser click-through |
| 2026-11-21 | **Operations Intelligence phase 2:** `intelligence/calc/planning.ts` (capacity with theoretical/practical/demonstrated bases and order feasibility; time-phased multi-level MRP); reports `capacity-analysis` (B4), `material-requirements` (F8, new), `inventory-optimisation` (F5), `cost-leakage` (H8) — 24 of the catalogue's reports now implemented; routing added to the report dataset; 18 planning KPIs in the registry; `oi_kpi_targets` (append-only, RLS) with targets page and dashboard panel; rules capacity-overload, mrp-shortage (supersedes stockout-risk for the same material), kpi-off-target; demo plants set targets and close resolved stock/delivery problems. Owner decisions OI-1/3/4/7 recorded; `operations` made a requested module. | [TEST-PG] e2e 200; [TEST-UNIT] 156; demo generator + reports run on `neuraops_demo_oi` |
| 2026-11-21 | **Operations Intelligence phase 1** on `feature/operations-intelligence`: assessment `docs/OPERATIONS_INTELLIGENCE_PLAN.md` (26 frameworks rated); new module `operations` (view/manage/approve/configure; requested + approved per OI-1, in both demo plants' approved modules) granted to system roles; migration `20261121120000_operations_intelligence` (oi_problems, oi_projects, measurements + events append-only, actions, causes, members, settings; RLS, composite FKs, same-company triggers); `src/modules/operations/` (measures = report KPIs, 15 deterministic rules with σ-based confidence, priority scoring, lifecycle gates, evaluation, Pareto, frameworks); 2 new registry KPIs (`time.downtime_share`, `time.changeover_share`); frontend Operations pages (dashboard, problems, problem detail, register, project detail, Pareto, frameworks, settings); demo environment replays weekly detection, triage, overrides, settings and 5 projects. **Defect R27 fixed:** ABC classes in `pareto()` used running amount instead of share. Dev DB migrated after backup. Mistake caught and reverted in-session: the new e2e file first overwrote `test/e2e/operations.e2e-spec.ts`; restored from HEAD, new suite is `operations-intelligence.e2e-spec.ts`. | [TEST-PG] 12 e2e; [TEST-UNIT] 29; all suites 146 + 198 pass; read-only run on demo data; generator run on scratch DB |
| 2026-11-20 | **Test environment.** New `npm run demo:environment` (`Backend/prisma/demo-environment.ts` + `prisma/demo/`): on an empty migrated DB it creates a Super Admin, onboards 2 companies through the real entitlement workflow, creates 16 employees across all system roles plus a custom role, and replays 3 months of plant activity (GRNs from reorder planning, two-shift production with breakdowns/maintenance/holidays, orders with seasonality, truck dispatches, customer payments with per-customer lateness and part payments, supplier payments, credit notes, part-cancellations, month-end counts, standard-price updates, monthly finance) through the application's own services as the employee responsible, with a virtual clock so every row, audit record and movement carries its historical timestamp. Dev DB backed up and replaced (see §11). Findings A10 (timezone) and A11 (data-quality false positive). No `src/` code changed. | [TEST-PG] HTTP smoke test (§13); stock ledger reconciles 0 mismatches for both companies; backup `Backend/backups/neuraops-before-demo-environment-20261120-122424.dump` |

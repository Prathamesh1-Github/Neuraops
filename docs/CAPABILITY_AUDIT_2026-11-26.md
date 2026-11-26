# NeuraOps capability audit — 2026-11-26 (after D8)

> **Follow-up the same day:** the stabilisation work fixed F1–F4 and A5 and value-checked all 25 reports. As a result, #3 and #32 moved to ✅ (totals ✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8). It also corrected one figure here: **15** reports lacked value checks, not 14 (the reconciliation suite has 10 tests covering 9 reports). See [POST_D8_STABILISATION_REPORT.md](POST_D8_STABILISATION_REPORT.md). This audit is otherwise kept as written.

A fresh assessment of the 35 capabilities against the code and tests on `feature/operations-intelligence` at `c2949a9`, the D8 handoff commit. It replaces the 2026-11-18 ratings in `NEURAOPS_CURRENT_PROJECT_STATUS.md` §4 and `docs/MODULE_COMPLETENESS_MATRIX.md`. Numbering is the same as `Memory.md` §5.

**Scope.** Documentation and analysis only: no code changed, no database written. The dev DB `neuraops` was not queried. Facts about it come from `docs/D8_STAGE_A_PREFLIGHT.md` (read-only, 2026-11-26) and are marked [DOC].

**Evidence labels:**
- **[TEST-PG]**: a passing e2e test on PostgreSQL with RLS;
- **[TEST-UNIT]**: a passing unit test;
- **[TEST-BROWSER]**: the scripted browser walkthrough;
- **[CODE]**: read in code, with no test;
- **[DOC]**: taken from a document and not re-checked today.

## 1. Summary

| | ✅ | 🟨 | 🟧 | ⬜ |
|---|---|---|---|---|
| 2026-11-18 | 11 | 3 | 11 | 10 |
| **2026-11-26** | **13** | **3** | **11** | **8** |

**Three ratings changed**, all on new code with PostgreSQL tests:
- #13 Production planning: ⬜ → 🟧 (production orders);
- #15 Production execution: 🟧 → ✅ (D8 unified runs, corrections, unified mode);
- #22 Maintenance: ⬜ → ✅ (D10 maintenance jobs).

No rating went down. The other capabilities gained functionality but kept their rating (§5).

**The D8 deployment caveat:** D8 is **built and tested, but not deployed** on the dev DB. `neuraops` has 13 of the 20 migrations and no D8 objects, so #13 and #15 are rated on code and tests. Stage A is waiting for the owner's approval.

**The biggest gaps** for a real injection-moulding plant:
1. **Moulds are not modelled (#5).** Cavities are one number on the machine. This also blocks scheduling, process sheets and mould maintenance.
2. **Invoices are not GST-correct (#25):**
   - every invoice prints CGST + SGST as "intra-state supply";
   - there is no IGST, no place of supply and no HSN.

   This is a compliance defect (A1), not a missing feature.
3. **No purchasing (#10):**
   - no purchase orders;
   - no GRN reversal;
   - no purchase return.
4. **Quality has no inspections or hold (#12, #19):** everything produced or received is immediately usable.
5. **No traceability (#21) or scheduling (#14).**

**New findings from this audit** (§6):
- a flaky e2e test;
- `route-coverage.spec.ts` does not see 11 of the 31 controllers;
- stale TPM readiness text in the product;
- several stale documents.

None of them is a data or security defect.

## 2. Project state (verified 2026-11-26)

| Item | Result |
|---|---|
| Branch | `feature/operations-intelligence`, tracking `origin/feature/operations-intelligence`, up to date after `git fetch` |
| Handoff commit | `c2949a9` is HEAD and in history; **no commits since the handoff** |
| Working tree | clean |
| All 11 documents listed in the audit brief | present (none missing) |

## 3. Inventory

| Area | Count | Notes |
|---|---|---|
| Backend modules (`src/modules/*`) | 29 | `moulds/` and `process/` no longer exist (`Memory.md` §3 still lists them as empty leftovers) |
| Controllers | 31 classes | |
| Routes | **267** | **every route has an access policy; every company permission exists; public routes are only `auth`, `webhooks`, `health`** (ad-hoc check of all 31 controllers, same logic as `route-coverage.spec.ts`; see finding F2) |
| Prisma models | 84 | 64 tenant models in `src/database/tenant-models.ts`; the other 20 are platform or identity tables (`Company`, `User`, `Role`, `AuditLog`, …) |
| Migrations | 20 | last `20261126110000_d8_signoff_readiness`; the dev DB has the first 13 [DOC] |
| DB safeguards in migrations | 55 forced-RLS statements, 55 policies, 49 triggers, 81 CHECKs, 237 indexes (text counts) | "every company table has forced RLS" is proven by `tenancy-isolation.e2e` [TEST-PG] |
| Frontend routes (`App.tsx`) | 103 declarations | sidebar (`lib/navigation.ts`) 58 entries, including Operations (11), production runs and orders, maintenance, pilot readiness, run links, defect types, downtime reasons |
| Implemented reports | **25 of 55** catalogued | was 20 of 46; added B4, B7, F5, F8, H8 |

### Test results (re-run today)

| Check | Result |
|---|---|
| Backend `typecheck`, `lint`, `format:check` | clean |
| Unit | **256/256** in 34 suites |
| E2E on `neuraops_test` | **318/319 on the first run** in 25 suites. The failure is a flaky test (F1); the suite passes 12/12 on three re-runs |
| Frontend `tsc -b` | clean |
| Frontend `eslint` | 0 errors, 23 warnings (the baseline) |
| Browser walkthrough (`Frontend/scripts/production-run-smoke/run.sh`) | **95/95** on its own throwaway DB, which was dropped afterwards (none remain) |
| Smoke safety self-test | 8/8 |

#### Tests per suite

**Unit (256):**
- access.service 12, active-records 5, all-exceptions.filter 5, changeovers 5, configuration 6, convert 5;
- dashboard.access 3, dashboard.service 3, defects 9, downtime 8, finance.calc 3, fives 4, fmea 7;
- history-link 6, intelligence 29, machine.rules 3, maintenance 4, numbering 3, oee 6, operations 31;
- order.model 15, pilot-readiness.rules 9, planning 7, pokayoke 5, product-cost.service 5;
- product-production.rules 2, production-correction.rules 4, production-order.rules 9;
- production-run.rules 4, production-run.service 2, quality 18, receivables 7, route-coverage 6, validation 6.

**E2E (319):**
- auth 22, changeovers 6, defect-capture 10, downtime-reasons 6, fives 6, fmea 6, integrity 21;
- intelligence-reconciliation 10, intelligence 8, maintenance 8, masters 11, onboarding 40;
- operations-intelligence 14, operations 21, platform 11, pokayoke 5;
- production-corrections-reconciliation 6, production-corrections 12, production-history-link 6;
- production-orders 12, production-run-entry 9, production-runs 11, production-unified-mode 14;
- stock-ledger 9, tenancy-isolation 35.

## 4. Status definitions

These are the matrix's definitions, applied as on 2026-11-18:

| Status | Meaning |
|---|---|
| ✅ | The core workflow a moulding plant needs exists end to end (DB, rules, API, screen, permissions, audit) and is proven by PostgreSQL tests. The listed gaps are extensions. A plant can stop using a spreadsheet for it. |
| 🟨 | Built end to end, but part of the proof is missing: values tested on a fixture only, or not at all. |
| 🟧 | Part of the core workflow exists. A plant still needs paper or a spreadsheet for the rest. |
| ⬜ | Nothing usable: at most a field. |

## 5. The 35 capabilities

**Ownership rule (no double counting).** Each feature is counted once, under the capability that owns it, and cross-referenced (→) elsewhere. This is how D8 and Operations Intelligence (OI) are split:

| Feature | Owner | Cross-referenced from |
|---|---|---|
| Production orders, lifecycle, over-order override (D8 slice 5) | #13 | #15 (runs execute against orders), #3 (dashboard card), #32 (report B7) |
| Unified runs, idempotent save, history link, run entry, corrections, pilot readiness, sign-off, unified mode (D8 slices 1–4, 6, 7) | #15 | #33 (audited), #9 (stock moves) |
| Downtime reasons (D9), changeover detail (D11) | #15 (captured at execution) | #32 (Pareto, SMED view), #14 (future input) |
| Defect types and defect lines on machine entries (OI-3) | #20 | #19 |
| Check sheet, defect Pareto, scrap p-chart, FMEA, Poka-Yoke, 5 Whys (OI-3) | #19 | #32 |
| Maintenance jobs, measured MTBF/MTTR, machine release (D10) | #22 | #4 (machine status and dates) |
| OI core: detection rules, problem register, improvement projects (PDCA/DMAIC/A3), frameworks, KPI targets, 5S audits (OI-1, OI-2, D13) | #3 | #31 (stored problems), #32 |
| Capacity (B4), MRP (F8), inventory optimisation (F5), cost leakage (H8) reports (OI-2) | #32 | #13, #9, #27 (they do not raise those ratings by themselves) |
| Stock movement ledger (D6) | #9 | #11, #15, #24 |

### Status table

| # | Capability | 11-18 | **11-26** | Evidence | Main gap for a moulding plant |
|---|---|---|---|---|---|
| 1 | Company & tenant mgmt | ✅ | ✅ | onboarding.e2e 40, tenancy-isolation.e2e 35, platform.e2e 11 [TEST-PG] | billing, tenant export/offboarding |
| 2 | Users, roles, permissions | ✅ | ✅ | auth.e2e 22, onboarding.e2e; access.service.spec 12, route-coverage.spec 6 | MFA; static route test incomplete (F2) |
| 3 | Dashboard & mgmt intelligence | 🟨 | 🟨 | dashboard reconciled; OI 14 e2e + operations.spec 31; executive overview values fixture-only | e2e reconciliation of the executive overview |
| 4 | Machine mgmt | 🟨 | 🟨 | masters.e2e, machine.rules.spec 3, maintenance.e2e (release, interval) | hour rate, tonnage and shot size, status history, mould link |
| 5 | Mould mgmt | ⬜ | ⬜ | no model, no code | the whole capability |
| 6 | Product & SKU | ✅ | ✅ | masters, integrity, stock-ledger e2e; product-cost.service.spec 5 | HSN (#25) |
| 7 | BOM & recipes | ✅ | ✅ | integrity.e2e › BOM; production-runs.e2e "makes components before the products that use them" | BOM versions, scrap allowance |
| 8 | Material master | ✅ | ✅ | masters, integrity e2e | unit conversions |
| 9 | Inventory & warehouse | 🟧 | 🟧 | stock-ledger.e2e 9; corrections net-stock checks | warehouses/bins, batch and quarantine stock, count sheets |
| 10 | Procurement & POs | ⬜ | ⬜ | — | the whole capability |
| 11 | Goods receipt | ✅ | ✅ | operations, integrity, stock-ledger e2e | GRN reversal, receipt against a PO |
| 12 | Material inspection | ⬜ | ⬜ | fields only | inspection, quarantine, release |
| 13 | Production planning | ⬜ | **🟧** | production-orders.e2e 12, production-order.rules.spec 9 | orders from demand, material check at release, machine/mould allocation |
| 14 | Production scheduling | ⬜ | ⬜ | planned dates on orders only | machine/mould calendar, sequencing |
| 15 | Production execution | 🟧 | **✅** | 7 D8 suites (70 e2e), unit 42, browser 95/95 | mould on the run; operator hours; **not on the dev DB** |
| 16 | Shift mgmt | 🟧 | 🟧 | `Shift` enum in rules and reports | shift master, crews, handover |
| 17 | Parameter monitoring | ⬜ | ⬜ | — | readings, limits, alerts |
| 18 | IM process mgmt | ⬜ | ⬜ | — | process sheets |
| 19 | Quality mgmt | 🟧 | 🟧 | defect-capture, fmea, pokayoke e2e; quality.spec 18 | inspections, hold/release, NCR, complaints |
| 20 | Rejection & rework | 🟧 | 🟧 | defect-capture.e2e 10, defects.spec 9 | rework disposition, regrind |
| 21 | Batch & lot traceability | ⬜ | ⬜ | GRN batch field only | the whole capability |
| 22 | Maintenance | ⬜ | **✅** | maintenance.e2e 8, maintenance.spec 4 | PM plans that create jobs, spares, checklists; mould maintenance (#5) |
| 23 | Sales & customers | 🟧 | 🟧 | operations, integrity e2e; order.model.spec 15 | multi-line orders, quotations, returns (D3) |
| 24 | Dispatch & delivery | ✅ | ✅ | operations, stock-ledger e2e | challan, e-way bill |
| 25 | Invoicing | 🟧 | 🟧 | integrity.e2e; numbering.spec 3 | **IGST, place of supply, HSN (A1)** |
| 26 | Financial mgmt | 🟧 | 🟧 | operations.e2e › finance; finance.calc.spec 3 | GL or Tally export (Q2), D4, D5 |
| 27 | Product costing | 🟧 | 🟧 | integrity.e2e › BOM; product-cost.service.spec | packaging, hour rate, average cost (D4) |
| 28 | Supplier mgmt | ✅ | ✅ | integrity, masters e2e | supplier quality and delivery rating |
| 29 | Customer & supplier ledgers | ✅ | ✅ | integrity.e2e › receivables; receivables.spec 7 | statements, debit notes, TDS |
| 30 | Energy monitoring | ⬜ | ⬜ | fields only | meter readings |
| 31 | Notifications & alerts | 🟧 | 🟧 | dashboard alerts computed; OI problems stored (→ #3) | stored and acknowledged alerts, delivery, scheduler |
| 32 | Reports & analytics | 🟨 | 🟨 | 25/55 built; 11 value-reconciled on PG; all 25 run on PG | value reconciliation for 14 reports |
| 33 | Audit logs | ✅ | ✅ | append-only; D8/OI/maintenance actions asserted in e2e | **A5 gaps unchanged** (price, BOM, payments, GRN, finance) |
| 34 | System settings | ✅ | ✅ | onboarding.e2e; OI settings; recording mode (production-runs.e2e) | units and currency fixed |
| 35 | Integrations | 🟧 | 🟧 | Resend + signed webhooks | Tally, e-invoice, machine data, import |

**Totals: ✅ 13 · 🟨 3 · 🟧 11 · ⬜ 8 = 35.**

### Capability detail

Each capability below lists:
- **Exists**: what is built, with file paths;
- **Proof**: the tests that prove it;
- **Missing**: what a real injection-moulding plant still needs.

Paths are relative to `Backend/src/modules/` unless they say otherwise.

**1. Company & tenant management — ✅ (unchanged)**
- **Exists.** As on 2026-11-18:
  - `platform`, `companies`, `entitlements`, `invitations`, `email`;
  - Super Admin portal.

  New since then:
  - the Super Admin's **production recording mode** per company (legacy/pilot/unified, reason required, audited);
  - the unified-mode verification panel (D8 slices 2, 3 and 7).
- **Proof:**
  - onboarding.e2e 40;
  - tenancy-isolation.e2e 35 (was 19; it now includes the RLS sweep "every company table has forced RLS");
  - platform.e2e 11 [TEST-PG].
- **Missing:** billing or plans; tenant data export and offboarding.

**2. Users, roles, permissions — ✅ (unchanged)**
- **Exists:**
  - 9 system roles: the new **Maintenance** role, also created in existing companies by the boot sync;
  - new permissions `production.plan`, `production.override`, `production.correct`, `production.signoff`, `maintenance.*` and `operations.*` (view/manage/approve/configure);
  - deny-by-default guard (`common/auth/access.guard.ts:69`, 403 `NO_ACCESS_POLICY`).
- **Proof:**
  - auth.e2e 22, onboarding.e2e [TEST-PG];
  - access.service.spec 12, route-coverage.spec 6 [TEST-UNIT];
  - the permission tests in every D8 and OI suite, for example `production-orders.e2e` "needs production.plan to change orders; operators can read them".
- **Missing:**
  - MFA and SSO;
  - the static route test covers only 20 of 31 controllers (F2). At runtime the guard still fails closed.

**3. Dashboard & management intelligence — 🟨 (unchanged; much more content)**
- **Exists:**
  - dashboard summary, inventory and alerts;
  - production-order card and alerts (→ #13);
  - **Operations Intelligence core** (`operations/`, 11 sidebar pages under `/operations`):
    - 18 deterministic detection rules;
    - priority scoring;
    - problem register with triage and dismissal;
    - improvement projects with PDCA/DMAIC/A3 stages, append-only baselines and checks, causes, actions, RACI, decisions, verified vs estimated benefit and regression monitoring;
    - framework readiness;
    - KPI targets (append-only);
    - 5S audits (D13).
  - executive overview report.
- **Proof:**
  - operations-intelligence.e2e 14, fives.e2e 6 [TEST-PG]; operations.spec 31, fives.spec 4 [TEST-UNIT];
  - dashboard figures reconciled in integrity and intelligence-reconciliation e2e;
  - production-orders.e2e "lists, the dashboard and the order report show the same figures".
  - **The executive overview's values are tested only on a fixture** (`intelligence.spec`).
- **Missing:**
  - e2e reconciliation of the executive overview (the reason it stays 🟨);
  - plan vs actual by period;
  - profitability by order (D4);
  - detection runs on demand only (no scheduler);
  - OI-4 remainder (TOC, VSM, TPM metrics, Kanban, S&OP) and OI-5 (Balanced Scorecard, KPI trees, forecasting).

**4. Machine management — 🟨 (unchanged)**
- **Exists:**
  - machine master (`machines`, `/machine` CRUD);
  - `maintenanceIntervalDays`;
  - status set to *Running* only by a recorded maintenance release (→ #22);
  - routing to products.
- **Proof:** masters.e2e; machine.rules.spec 3; maintenance.e2e "declares the machine running only through a recorded release" [TEST-PG].
- **Missing:**
  - machine-hour rate (D4);
  - tonnage and shot size;
  - status history as data (today only the audit log has it);
  - mould compatibility (#5).
- **Known:** renaming a machine code fails for linked runs [DOC, D8 limitation].

**5. Mould management — ⬜ (unchanged)**
- **Exists:** nothing. There is no `Mould` model; `machines.number_of_cavities` is the only cavity data. The empty `src/modules/moulds/` directory is gone.
- **Missing:**
  - mould master;
  - active vs total cavities;
  - mould ↔ machine/product compatibility;
  - mould on each run;
  - shot counter, mould life and maintenance;
  - mould changes.
- **Blocked by:** the owner rule "no Mould Master until the D8 rollout is accepted". D12 is decided, and `neuraops_test` was reset.
- **Blocks:** #14, #18, a fully usable #13, mould maintenance in #22.

**6. Product & SKU — ✅ (unchanged).**
- **Proof:** masters, integrity, stock-ledger e2e; product-cost.service.spec 5.
- **Missing:** HSN (owned by #25), variants, units other than pieces.

**7. BOM & recipes — ✅ (unchanged).**
- **Exists:** cycle check, multi-level re-cost. Unified runs make components before the products that use them.
- **Proof:** integrity.e2e › BOM; production-runs.e2e.
- **Missing:** BOM versions and effective dates; scrap allowance in quantities.

**8. Material master — ✅ (unchanged).**
- **Proof:** masters, integrity e2e.
- **Missing:** unit conversions; alternate suppliers.

**9. Inventory & warehouse — 🟧 (unchanged)**
- **Exists:**
  - stock movement ledger (D6, append-only), stock card, counted adjustment with reason, reconciliation;
  - D8 corrections reverse and re-post stock and are checked on the net effect;
  - the ledger **is on the dev DB**: it was rebuilt on 2026-11-20 with the `stock_movements` migration [DOC]. `KNOWN_LIMITATIONS.md` and `Memory.md` §10 still say otherwise (F4).
- **Proof:**
  - stock-ledger.e2e 9;
  - production-corrections.e2e "checks stock on the net effect…" and "…stock reconciles";
  - the browser check "stock reconciliation stays available (0 mismatches)" [TEST-PG, TEST-BROWSER].
- **Missing:**
  - warehouses, bins and transfers;
  - batch and quarantine stock;
  - multi-item count sheets;
  - A8: master `PUT` still accepts a stock change (`masters/master-crud.service.ts:151`, re-verified);
  - A11: the data-quality check ignores counted adjustments (`intelligence/data-quality.ts:254`, re-verified).

**10. Procurement & purchase orders — ⬜ (unchanged).**
- **Exists:** only the replenishment and MRP reports, which suggest what to buy.
- **Missing:** requisition → PO → approval → receipt against the PO → status → purchase return.

**11. Goods receipt — ✅ (unchanged).**
- **Proof:** operations, integrity, stock-ledger e2e.
- **Missing:** GRN reversal and purchase return. A mis-keyed GRN can be corrected only by a stock count, which leaves the payable unchanged.

**12. Material inspection — ⬜ (unchanged).**
- **Exists:** `testingRequirements` and `qualityCheckRequired` fields, which no logic uses.
- **Needs:** quarantine stock (shared with D3).

**13. Production planning — ⬜ → 🟧**
- **Exists** (`production-orders/`, `/production-orders`, `/production-orders/:id`):
  - numbered orders `PO-<year>-0001` with product, quantity, planned quantity, priority and planned start/end;
  - optional customer, sales order and customer reference;
  - lifecycle draft → planned → released → in progress → completed / partially completed, and cancel without runs;
  - progress from active runs (a correction counts once);
  - over-order runs need `production.override` and a reason, are recorded and audited; the order row is locked against concurrent saves;
  - a per-order view: OEE and material use vs BOM;
  - append-only events and overruns; DB rules; no deletes.
- **Proof** [TEST-PG, TEST-UNIT, TEST-BROWSER]:
  - production-orders.e2e 12, including:
    - "two concurrent saves cannot both pass the order limit";
    - "corrections: the replacement keeps the order, counts once";
    - "the database keeps order links honest and the history append-only";
    - "isolates tenants…";
  - production-order.rules.spec 9;
  - the browser walkthrough's orders lifecycle checks.
- **Why only 🟧:**
  - orders are created by hand; a sales order can be linked but does not propose one;
  - there is no material availability check or reservation at release;
  - the MRP shortages (F8, → #32) do not create requisitions (#10 does not exist);
  - there is no machine or mould allocation;
  - orders are available **only to pilot/unified companies** (legacy → 409);
  - the orders page loads up to 200 orders.
- **Deployed on dev DB: no** (migration `20261125100000_d8_production_orders` pending, Stage A).

**14. Production scheduling — ⬜ (unchanged).**
- **Exists:** planned dates on production orders are planning attributes, not a schedule.
- **Missing:** machine/mould calendar, sequencing, changeover-aware planning (it would use D11 data).
- **Depends on:** #5, #13 and Stage B.

**15. Production execution — 🟧 → ✅**
- **Exists:**
  - **one run entry** (`POST /production/runs`, `/production-runs` page) saves the machine record (OEE) and the product record (stock) as a linked pair in one transaction. It is idempotent (a submission key) and keeps one lock order;
  - exact-match **history link** (`/run-links`);
  - **authorised corrections** (`production.correct`):
    - the original is kept and superseded;
    - stock is reversed and re-posted on the net effect;
    - a previous-period correction needs confirmation;
    - saved finance records are listed for review, never changed;
    - one shared `ACTIVE` filter across 15 analytic reads;
  - audited time edits;
  - recording modes legacy → pilot → unified:
    - 8 server-computed pilot readiness checks;
    - an audited sign-off by a Company Admin or Production Manager;
    - the Super Admin's move to unified re-checks everything under an exclusive lock;
  - in **unified** mode:
    - the legacy machine daily entry is closed;
    - legacy history is read-only;
    - machine-made product entries are refused (API 409 and DB triggers);
  - downtime reason lines (D9) and changeover detail (D11) on machine entries;
  - the legacy daily entries are unchanged for legacy companies.
- **Proof:**
  - [TEST-PG] production-runs.e2e 11, production-run-entry.e2e 9, production-corrections.e2e 12, production-corrections-reconciliation.e2e 6, production-history-link.e2e 6, production-unified-mode.e2e 14, operations.e2e (machine and product production), downtime-reasons.e2e 6, changeovers.e2e 6;
  - [TEST-UNIT] oee 6, production-run.rules 4, production-run.service 2, production-correction.rules 4, active-records 5 (a source scan), history-link 6, pilot-readiness.rules 9, downtime 8, changeovers 5, product-production.rules 2;
  - [TEST-BROWSER] 95/95 today.

  Key tests:
  - "never posts the same run twice across the legacy and unified paths";
  - "serialises concurrent saves in one lock order without deadlocks or double posting";
  - "two simultaneous corrections of one run: exactly one succeeds";
  - "refuses the same writes in the database, as the last line of defence".
- **Why ✅:** the D8 problem was two entries that could disagree. It is solved in code for any company moved to pilot or unified, and every reader is reconciled.
- **Remaining:**
  - mould on the run (#5);
  - operator and labour hours;
  - machine counters (#35);
  - D1 (OEE quality) is still open.
- **Deployed on dev DB: no.** The 7 D8 migrations are pending, every company is in legacy, and the history linker has not run. Stage A is waiting for approval; Stage B is gated behind a 10-production-day pilot.

**16. Shift management — 🟧 (unchanged).**
- **Exists:** the `Shift` enum (General/Day/Night) in the duplicate rule, OEE grouping, the shift report and the readiness checks.
- **Missing:** shift definitions (times, breaks), crews, attendance, handover.

**17. Machine parameter monitoring — ⬜** and **18. Injection-moulding process management — ⬜** (unchanged).
- **Exists:** no code. The empty `src/modules/process/` directory is gone.
- **Depends on:** #5.

**19. Quality management — 🟧 (unchanged; much more content)**
- **Exists** (Operations › Quality, FMEA, Poka-Yoke):
  - defect check sheet;
  - defect Pareto;
  - scrap p-chart (`operations/spc.ts`: varying 3σ limits, Western Electric rules, Laney p′);
  - FMEA register with the traditional RPN (OI-9; append-only ratings);
  - Poka-Yoke (verified only by an approver with evidence; also enforced in the DB);
  - 5 Whys chains;
  - A3/DMAIC one-pagers;
  - the quality report.
- **Proof:**
  - defect-capture.e2e (check sheet, p-chart), fmea.e2e 6, pokayoke.e2e 5, operations-intelligence.e2e 5 Whys [TEST-PG];
  - quality.spec 18, fmea.spec 7, pokayoke.spec 5 [TEST-UNIT].
- **Why still 🟧:** the core of plant QC is missing:
  - incoming, in-process and final inspection;
  - hold/quarantine with release/scrap;
  - NCR/CAPA tied to lots;
  - customer complaints.
- **Blocked by:** D3 (quarantine), D1.

**20. Rejection & rework — 🟧 (unchanged).**
- **Exists:** a defect-type master and optional defect lines on machine entries (Σ ≤ scrap/rework; the rest "not classified").
- **Proof:** defect-capture.e2e 10, defects.spec 9.
- **Missing:** rework disposition and re-inspection; regrind % tracking.

**21. Batch & lot traceability — ⬜ (unchanged).**
- **Exists:** the GRN batch and expiry fields only.
- **Depends on:** #12/#19 (hold) and #10.

**22. Maintenance — ⬜ → ✅**
- **Exists** (`maintenance/`, `/maintenance`, `/maintenance/:id`):
  - numbered jobs `MJ-` with the workflow reported → planned → in progress → completed → **approved** (Production Manager) or sent back, and cancel with a reason;
  - a **release** with an inspection note is the only step that sets the machine to Running;
  - approval sets the last-maintenance date; preventive jobs move the next date when the machine has an interval;
  - measured MTBF/MTTR are shown beside the declared values;
  - DB status-facts check; no delete; machine row locks; audited.
- **Who does what:**
  - operators report;
  - the Maintenance role runs the job;
  - the Production Manager approves.
- **Proof:**
  - maintenance.e2e 8 (step permissions, send-back, release, interval, cancel facts in the DB, measured MTTR, role sync) [TEST-PG];
  - maintenance.spec 4 [TEST-UNIT];
  - the browser walk-through on 2026-11-21 [DOC].
- **Why ✅:** the essential workflow missing on 2026-11-18 (work orders, breakdown events, MTBF/MTTR from events) exists and is tested.
- **Remaining:**
  - preventive plans that create jobs automatically;
  - checklists;
  - spare parts from stock;
  - linking a breakdown job to the run's downtime (A13);
  - mould maintenance (#5).
- **Deployed on dev DB:** the schema is there, but the `maintenance` module is not yet approved for the dev companies [DOC]. The TPM readiness text in the product still says no work orders exist (F3).

**23. Sales & customers — 🟧 (unchanged).**
- **Exists:** `Order.productId` is still a single column, so there is **one product per order** (re-verified).
- **Missing:**
  - multi-line orders (Q3);
  - quotations and price lists;
  - returns to stock (D3);
  - the D2 status.

**24. Dispatch & delivery — ✅ (unchanged).**
- **Missing:** challan, vehicle and transporter details, e-way bill; undo.

**25. Invoicing — 🟧 (unchanged).**
- **Exists:** numbering and the status rules, which are verified.
- **A1 is unchanged (re-verified today):**
  - `Invoice` stores a single `tax`;
  - `InvoiceItem` has no HSN;
  - the schema and code contain no IGST and no place of supply;
  - `Frontend/src/pages/FinancePages.tsx:368-374` always prints CGST/SGST and "Intra-state supply".
- **Also missing:** credit-note documents with their own numbers; e-invoice.

**26. Financial management — 🟧 (unchanged).**
- **Exists:** a manual monthly P&L with a pre-fill. Corrections never change saved finance; they list them for review.
- **Missing:** GL or Tally export (Q2), GST returns, bank reconciliation.
- **Blocked by:** D4, D5.

**27. Product costing — 🟧 (unchanged).**
- **New:** the cost-leakage report H8 (owned by #32).
- **Still:**
  - standard cost;
  - packaging excluded;
  - no machine-hour rate (D4).

**28. Supplier management — ✅** and **29. Customer & supplier ledgers — ✅** (unchanged).

**30. Energy monitoring — ⬜ (unchanged).**

**31. Notifications & alerts — 🟧 (unchanged).**
- **Exists:**
  - dashboard alerts, still computed on each request, now including production-order alerts;
  - the OI problem register stores detections with triage and dismissal (owned by #3). It is a stored register, not a notification system.
- **Missing:**
  - stored, acknowledged and assigned alerts;
  - email/WhatsApp delivery;
  - a scheduler: detection runs only when someone opens a page.

**32. Reports & analytics — 🟨 (unchanged).**
- **Exists:**
  - **25 of 55** catalogued reports, CSV export, KPI registry, data quality;
  - planning reports B4, F5, F8 and H8 (OI-2) and B7 (D8).
- **Proof:**
  - **values reconciled with operational data on PG for 11:** the 10 in intelligence-reconciliation.e2e plus B7 in production-orders.e2e;
  - planning reports run with their access rules in intelligence.e2e;
  - **all 25 run on PG**, and production-corrections-reconciliation.e2e shows they agree between corrected and directly saved data;
  - values tested on a fixture only: executive-overview, production-losses, inventory-ageing, replenishment, purchase-price-variance, product-cost-sheet, product-profitability, and the planning maths (planning.spec);
  - no value test at all: production-efficiency, supplier-scorecard, customer-profitability, shift-performance.
- **Missing:**
  - value reconciliation for 14 reports (the reason it stays 🟨);
  - 30 reports need data the system does not collect yet.

**33. Audit logs — ✅ (unchanged).**
- **Exists:** new audited actions for the mode change, run time edits, corrections, order lifecycle and overruns, sign-off, maintenance steps and OI decisions. They are asserted in their e2e suites.
- **A5 is unchanged (re-verified):** these are not audited:
  - price edits;
  - BOM edits;
  - order and purchase payments;
  - GRN creation;
  - monthly finance edits;
  - master-data deletions.

**34. System settings — ✅ (unchanged).**
- **Exists:** OI settings, the downtime-reason and defect-type masters, the 5S checklist, and the recording mode (Super Admin).
- **Missing:** configurable units and currency; GRN and order number series.

**35. Integrations — 🟧 (unchanged).**
- **Exists:** Resend email with signed webhooks.
- **Missing:** Tally export, e-invoice and e-way bill, machine data, bulk import.

## 6. Findings from this audit

| # | Finding | Kind | Evidence | Proposed fix (not done: docs-only task) |
|---|---|---|---|---|
| F1 | **Flaky e2e test**: `production-corrections.e2e` "corrects the quantities of a unified run…". Lines 125 and 166 compare two `stockMovement.findMany` results that have no `orderBy`. Both movements share one `createdAt`, so PostgreSQL may return them in either order. | test defect (not a product defect) | failed 1/319 on the first run (same two rows, swapped); 12/12 on three re-runs | add `orderBy: { id: 'asc' }` to both reads (S) |
| F2 | **`route-coverage.spec.ts` checks a hard-coded list of 20 controllers.** These 11 are not checked (88 of 267 routes): `Intelligence`, `Inventory`, `Maintenance`, `Operations`, `Fmea`, `FiveS`, `PokaYoke`, `ProductionOrder`, `DefectTypes`, `DowntimeReasons`, `PilotReadiness`. `CLAUDE.md` says the spec fails for any route without a decorator; that is true only for the 20. | test gap | ad-hoc check of all 31 controllers today: **0 problems** (every route has a policy, every permission exists, no unexpected public route); the guard fails closed at runtime (`access.guard.ts:69`) | discover controllers from the app module instead of a list (S) |
| F3 | **Stale TPM readiness text** (user-visible): `operations/frameworks.ts:174` says "No maintenance work orders or breakdown events…", but D9 and D10 exist. | stale text | read in code | update readiness, reason and data lists (S) |
| F4 | **Stale documents:** `KNOWN_LIMITATIONS.md`: stock-ledger migration "not applied to the dev DB", and production orders, maintenance and downtime reasons listed as missing; `FRONTEND_ROUTE_AUDIT.md`: no Operations, maintenance, production-order, run or readiness routes; `Memory.md` §3 (`moulds/`, `process/` directories) and §10 (Phase 1 "dev DB migration pending"); `API_DOCUMENTATION.md`: no `/health/ready` The matrix and Memory §5–§8 are fixed by this audit. | docs | compared with code | refresh with the next code commit (S) |
| — | Still open and re-verified: A1 (GST), A5 (audit gaps), A8 (master PUT stock edit), A11 (data-quality stock check) | known | see #25, #33, #9 | roadmap items 3, 4, 1 |

## 7. Ratings change log

| # | 11-18 | 11-26 | Why |
|---|---|---|---|
| 13 | ⬜ | 🟧 | Production orders: lifecycle, progress, over-order control, PG-tested (D8 slice 5). Partial: no demand-driven creation, availability check or allocation. |
| 15 | 🟧 | ✅ | D8 slices 1–4, 6, 7 remove the double entry for pilot/unified companies, reconciled across every reader, PG- and browser-tested. Not deployed on the dev DB. |
| 22 | ⬜ | ✅ | D10 maintenance jobs: work orders, approval, release, measured MTBF/MTTR, PG-tested. |

These kept their rating with substantial additions: #2 (roles, permissions), #3 (OI core, KPI targets, 5S), #4 (interval, release), #19 (SPC, FMEA, Poka-Yoke, 5 Whys), #20 (defect lines), #31 (OI problem register), #32 (5 reports), #33 (new audited actions), #34 (OI settings, recording mode).

## 8. Remaining roadmap

Ordered by dependency first, then business value. Sizes:
- **S**: up to 2 days;
- **M**: about a week;
- **L**: 2–4 weeks.

Each item is a full vertical slice (DB → rules → API → UI → permissions → audit → tests → docs).

| # | Item | Capabilities | Size | Blocking decision / gate | Depends on |
|---|---|---|---|---|---|
| 0 | **D8 Stage A** on the dev DB: backup, 7 migrations, link Shivneri (254), Shivneri to pilot. Then the pilot runs for 10 production days. | #13, #15 deployed | S (ops) | **owner approval of Stage A** | — |
| 1 | **Audit fixes:** F1 flaky test; F2 route coverage over all controllers; F3 TPM text; A11 data-quality check on `stock_movements`; F4 document refresh | #2, #3, #9 | S | none | — |
| 2 | **Report reconciliation:** e2e value checks for the executive overview and the 14 reports without one | #3, #32 → ✅ | M | none | — |
| 3 | **GST invoice correctness (A1):** customer state and place of supply; IGST vs CGST+SGST stored per invoice; HSN on product and invoice line; numbered credit-note documents | #25 (→ ✅), #6, #24 | M | **Q1:** how to treat already-issued intra-state invoices; is HSN mandatory? | — |
| 4 | **Audit gaps A5 + A8:** audit price, BOM, payment, GRN and finance edits and master deletions; stop stock edits through master `PUT` | #33, #9 | S–M | A8 removes an API behaviour: owner to confirm | — |
| 5 | **D8 Stage B:** pilot sign-off, then Shivneri to unified | #15 | S (ops) | pilot complete (10 production days, all checks), sign-off, **separate owner approval** | 0 |
| 6 | **Mould Master (D12):** moulds, active/total cavities; mould ↔ machine/product; mould on the run; shot counter, life alerts; mould maintenance through maintenance jobs | #5 (→ ✅), #4, #22, #15 | L | **D8 rollout accepted** (owner rule) | 0; ideally 5 |
| 7 | **Purchasing:** requisition (from MRP shortages) → PO → approval → receipt against the PO (partial); GRN reversal; purchase return | #10 (→ ✅), #11, #13 | L | **new decision:** GRN reversal and return rules (payable, `lastPurchasePrice`, stock already consumed); not yet in the register | — |
| 8 | **Quality and inspection:** receipt and in-process inspection; quarantine stock; hold/release/scrap; sales returns into quarantine; NCR | #12, #19, #9, #23 | L | **D3** (returns), **D1** (OEE quality) | 7 for receipt inspection |
| 9 | **Planning upgrade:** propose orders from open sales demand; material availability check and reservation at release; machine and mould allocation | #13 (→ ✅) | M | none new | 5, 6, 7 |
| 10 | **Shift master:** shift times, breaks, crews, handover | #16 (→ ✅) | S–M | decision if shift times change OEE planned time | — |
| 11 | **Production scheduling:** machine/mould calendar, sequencing using changeover (SMED) data | #14 | L | none new | 6, 9, 10 |
| 12 | **Batch and lot traceability:** batch stock, batch consumed per run, FG lot, lot on delivery, trace both ways | #21, #9 | L | D4 only if FIFO costing is chosen | 7, 8 |
| 13 | **Multi-line sales orders and D2 status** | #23 | L | **Q3** (history mapping), **D2** | 3 |
| 14 | **Process sheets, parameter readings and energy** | #17, #18, #30 | L | none | 6 |
| 15 | **Costing upgrade:** weighted-average material cost, machine-hour rate, packaging in standard cost | #27, #26 | M | **D4** | 6 for the hour rate per mould |
| 16 | **Money as `numeric`** | #26, all money | M | **D5** (backup, downtime window) | — |
| 17 | **Accounting scope:** GL or Tally export; GST return data | #26, #35 | M–L | **Q2** | 3 |
| 18 | **Alerts and scheduler:** stored and acknowledged alerts, delivery, scheduled detection (OI-5 needs it) | #31, #3 | M | none | — |
| 19 | **Go-live hardening:** MFA, CSP, frontend tests, server-side paging, error tracking | #2, cross-cutting | M | none | — |
| 20 | **OI-4 remainder and OI-5:** TOC, VSM, TPM metrics, Kanban, S&OP, Balanced Scorecard, KPI trees, forecasting | #3, #32 | L | none new | 6, 11, 18 |

### Recommended order

GST correctness comes before the Mould Master. The handoff listed "Mould Master, then GST" and asked the audit to confirm the order; this is a recommendation for the owner to confirm.

**Why:**
- Item 3 does not depend on D8.
- It fixes a compliance defect on every inter-state invoice the system issues.
- It can be built during the 10-day pilot, while the Mould Master is gated on D8 acceptance anyway.

**Suggested sequence:**
1. 0 (approval) and 1 in parallel;
2. then 2 and 3;
3. then 4;
4. the Mould Master (6) as soon as Stage B is accepted;
5. then 7 → 8 → 9.

### Decisions needed from the owner

| Decision | Unblocks | Recommendation (from the register or this audit) |
|---|---|---|
| Stage A approval | 0, then 5, 6 | approve: the preflight is ready, the procedure is rehearsed, and rollback is a backup restore |
| Q1 GST treatment of issued invoices; HSN mandatory? | 3 | keep issued invoices as they are (with a note); HSN required for new invoices |
| Roadmap order: GST before the Mould Master? | 3, 6 | yes (see above) |
| A8 removal of stock edits through master `PUT` | 4 | remove; corrections go through the stock card |
| New: GRN reversal and purchase-return rules | 7 | to be written up as D14 before item 7 |
| D3 sales returns | 8 | (b) quarantine |
| D1 OEE quality | 8 | (c) strict headline OEE, old figure kept |
| Q3 multi-line orders and history | 13 | — |
| D2 cancelled-order status | 13 | (b) new status |
| D4 costing basis | 15 | (b) weighted average + hour rate + packaging |
| D5 money precision | 16 | migrate, with a dry run |
| Q2 accounting scope | 17 | — |

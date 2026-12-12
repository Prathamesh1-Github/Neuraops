# Module completeness matrix

Assessed against the code on `feature/operations-intelligence` at `c2949a9` (2026-11-26), and updated after the stabilisation work the same day (`7d0054f`, [POST_D8_STABILISATION_REPORT.md](POST_D8_STABILISATION_REPORT.md)). The evidence for each rating, the feature-ownership rules and the full roadmap are in [CAPABILITY_AUDIT_2026-11-26.md](CAPABILITY_AUDIT_2026-11-26.md). "Verified" means automated tests that run real transactions against PostgreSQL; screens alone don't count.

**Status:**
- ✅ core workflow built end to end and verified on PostgreSQL;
- 🟨 built, not fully verified;
- 🟧 partial;
- ⬜ not implemented.

**Totals:**
- **2026-11-26 evening, after the final verification and the Stage A rehearsal:** ✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8 (unchanged: no capability was built; designs and rehearsals only);
- **2026-11-26, after A8/A11:** ✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8 (unchanged: #9 stays 🟧 for warehouses, batches and count sheets);
- **2026-11-26, after stabilisation:** ✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8;
- **2026-11-26, audit:** ✅ 13 · 🟨 3 · 🟧 11 · ⬜ 8;
- **2026-11-18:** ✅ 11 · 🟨 3 · 🟧 11 · ⬜ 10.

**Changed:**
- **audit:** #13 ⬜→🟧, #15 🟧→✅, #22 ⬜→✅;
- **stabilisation:** #3 🟨→✅ and #32 🟨→✅, because all 25 implemented reports, including the executive overview, are now value-checked on PostgreSQL (`report-values.e2e`).

**Release scope (2026-11-28):** what is offered in the first release, and what is held back, is in [RELEASE_SCOPE.md](RELEASE_SCOPE.md). **D8 Stage A was executed on 2026-11-28** ([D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §10): `neuraops` has all 20 migrations and Shivneri's history is linked; the pilot is the owner's next step. Before that, D8 (#13, #15) was built and tested but not deployed on the dev DB: its 7 migrations are pending Stage A. They were rehearsed in full on a restored copy of `neuraops` on 2026-11-26: no drift, data unchanged, 254 linked ([D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md)).

| # | Capability | Status | Where it lives / what exists | Gap |
|---|---|---|---|---|
| 1 | Company & tenant management | ✅ | `platform`, `companies`, `entitlements`; recording mode per company; e2e onboarding, isolation (35, incl. RLS sweep) | billing, tenant export |
| 2 | Users, roles, permissions | ✅ | `company-admin`, `access`; 9 system roles; deny-by-default guard; every route checked from the app's route inventory (unit) and called without access (`route-access.e2e`) | MFA |
| 3 | Dashboard & management intelligence | ✅ | `dashboard`, `intelligence`, `operations` (OI: 18 detection rules, problem register, improvement projects, KPI targets, 5S); executive overview value-checked | plan vs actual; scheduled detection |
| 4 | Machine management | 🟨 | `machines` master, maintenance interval, release sets status | hour rate, tonnage and shot size, status history |
| 5 | Mould management | ⬜ | cavities as one number on the machine | the whole capability |
| 6 | Product & SKU | ✅ | `products` | HSN (#25) |
| 7 | BOM & recipes | ✅ | BOM lines, components, routing; cycle check, multi-level costing | versioned BOMs |
| 8 | Material master | ✅ | raw and packaging materials | unit conversions |
| 9 | Inventory & warehouse | 🟧 | stock movement ledger, stock card, counted adjustment, reconciliation | warehouses/bins, batch and quarantine stock, count sheets; in-app correction of a ledger difference (A11-R: design ready, [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md), awaiting R1–R9). A8 and A11 closed 2026-11-26 and checked live on a copy of the dev data |
| 10 | Procurement & purchase orders | ⬜ | — | requisition → PO → approval → receipt against the PO |
| 11 | Goods receipt | ✅ | `stock-intake`; payable opened, unit check, receipt movement | GRN reversal, purchase return |
| 12 | Material inspection | ⬜ | fields only | inspection, quarantine (D3) |
| 13 | Production planning | 🟧 | `production-orders`: lifecycle, progress from active runs, over-order override (pilot/unified companies) | orders from demand, availability check, machine/mould allocation |
| 14 | Production scheduling | ⬜ | planned dates on production orders | machine/mould calendar |
| 15 | Production execution | ✅ | unified run entry, history link, corrections, pilot readiness, sign-off, unified mode; downtime reasons, changeovers | mould on the run, labour hours |
| 16 | Shift management | 🟧 | shift on each entry | shift definitions, crews, handover |
| 17 | Machine parameter monitoring | ⬜ | — | readings, limits, alerts |
| 18 | Injection-moulding process management | ⬜ | — | process sheets |
| 19 | Quality management | 🟧 | check sheet, defect Pareto, scrap p-chart, FMEA, Poka-Yoke, 5 Whys, quality report | inspections, hold/release, NCR (D3, D1) |
| 20 | Rejection & rework | 🟧 | defect types and defect lines on machine entries | rework disposition, regrind |
| 21 | Batch & lot traceability | ⬜ | GRN batch field | batch stock and trace |
| 22 | Maintenance | ✅ | `maintenance`: jobs, approval, release, measured MTBF/MTTR | PM plans, spares, checklists; mould maintenance |
| 23 | Sales & customers | 🟧 | `customers`, `orders` | multi-line orders (Q3), quotations, returns (D3), D2 |
| 24 | Dispatch & delivery | ✅ | delivery with stock, packaging, invoice; review step | challan, e-way bill |
| 25 | Invoicing | 🟧 | per-delivery invoices, numbering, status rules | **IGST, place of supply, HSN (A1)**, snapshot, credit-note documents (design ready: [GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md); milestone-1 contract: [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md); sign-off sheet: [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md)) |
| 26 | Financial management | 🟧 | monthly P&L, finance pre-fill | GL or Tally export (Q2); D4, D5 |
| 27 | Product costing | 🟧 | standard cost, multi-level | packaging, hour rate, average cost (D4) |
| 28 | Supplier management | ✅ | `suppliers` | supplier rating from inspections and POs |
| 29 | Customer & supplier ledgers | ✅ | sales/purchase ledgers, ageing, invoiced-basis receivable | statements, debit notes |
| 30 | Energy monitoring | ⬜ | fields only | meter readings |
| 31 | Notifications & alerts | 🟧 | computed dashboard alerts; stored OI problems (→ #3) | stored and acknowledged alerts, delivery, scheduler |
| 32 | Reports & analytics | ✅ | 25 of 55 reports, all value-checked on PostgreSQL; CSV, KPI registry, data quality | 30 catalogued reports need data not collected yet |
| 33 | Audit logs | ✅ | append-only (tested); ERP, D8, OI and maintenance actions; A5 closed (master data, payments, GRNs, deliveries, finance, machine-entry edits) | — |
| 34 | System settings | ✅ | company settings, numbering, OI settings, reason and defect masters | fixed units and currency |
| 35 | Integrations & automation | 🟧 | Resend email, webhooks | Tally, e-invoice, machine data, import |

## The order-to-intelligence chain

```
Customer order ✅ → Production planning 🟧 (production orders) → Material requirements 🟧 (report only) → Availability 🟧
→ Procurement ⬜ → Goods receipt ✅ → Inspection ⬜ → Inventory 🟧 → Machine & mould allocation ⬜
→ Execution ✅ (unified runs; dev DB pending) → Parameter monitoring ⬜ → Quality inspection ⬜ → Rejection/rework 🟧
→ Finished goods ✅ → Costing 🟧 → Dispatch ✅ → Invoice 🟧 (GST) → Payment ✅ → Financial reporting 🟧 → Intelligence ✅
```

**Missing links**, in order of operational impact:
1. **Moulds are not modelled.** Cavities, shot life and mould changes are the core of injection moulding. This blocks allocation, scheduling and process sheets.
2. **Invoices are not GST-correct for inter-state supply** (A1).
3. **No purchase order, GRN reversal or purchase return.**
4. **Quality has no hold.** Every good unit is immediately saleable, and receipts are never inspected.
5. **Demand reaches production only by hand.** Production orders exist, but nothing proposes them from sales orders or checks material at release.

## Roadmap

See [POST_D8_REMAINING_ROADMAP.md](POST_D8_REMAINING_ROADMAP.md). It is updated after the stabilisation and supersedes the ordering in the audit §8.

**Next steps:**
1. D8 Stage A approval (rehearsed on a copy 2026-11-26; freeze the dev app first);
2. GST milestone 1 (GST-1 to GST-3) once §1–§2 of [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md) are signed;
3. A11-R implementation once R1–R9 are decided (M);
4. Stage B;
5. Mould Master.

A8 and A11 were done on 2026-11-26.

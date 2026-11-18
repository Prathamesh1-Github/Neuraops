# Module completeness matrix

Assessed against the code on `audit/production-readiness` (2026-11-18). "Verified" means covered by automated tests that run real transactions against PostgreSQL; screens alone don't count.

**Status:** ✅ implemented and verified · 🟨 implemented, not fully verified · 🟧 partial · ⬜ not implemented · — not applicable

| # | Capability | Status | Where it lives / what exists | Gap |
|---|---|---|---|---|
| 1 | Company & tenant management | ✅ | `platform`, `companies`; e2e onboarding, isolation | — |
| 2 | Users, roles, permissions | ✅ | `company-admin`, `access`; deny-by-default guard, route-coverage test | — |
| 3 | Dashboard & management intelligence | ✅ | `dashboard`, `intelligence` (20 reports); reconciliation e2e | Profit by order/customer depends on D4 |
| 4 | Machine management | 🟨 | `machines` master | No machine-hour rate, no status history |
| 5 | Mould management | ⬜ | cavities as one number on the machine | Mould master, shot counter, life, mould ↔ machine/product |
| 6 | Product & SKU | ✅ | `products` | — |
| 7 | BOM & recipes | ✅ | BOM lines, components, routing; cycle check, multi-level costing | Versioned BOMs |
| 8 | Material master | ✅ | raw and packaging materials | — |
| 9 | Inventory & warehouse | 🟧 | balances, locks, valuation, reorder, EOQ; **stock movement ledger (in progress)** | Warehouses/bins, transfers, physical count workflow |
| 10 | Procurement & purchase orders | ⬜ | — | Requisition → PO → approval → receipt against PO |
| 11 | Goods receipt | ✅ | `stock-intake`; payable auto-opened, unit check | Receipt against PO, partial receipts |
| 12 | Material inspection | ⬜ | `testingRequirements` flag only | Inspection on receipt, quarantine stock (with D3) |
| 13 | Production planning | ⬜ | capacity/requirement estimates in reports | Production orders from sales demand, MRP |
| 14 | Production scheduling | ⬜ | — | Machine/mould calendar |
| 15 | Production execution | 🟧 | machine entries (OEE), product entries (stock) | Double entry (D8); no production order to execute against |
| 16 | Shift management | 🟧 | shift on each entry | Shift definitions, crews, handover |
| 17 | Machine parameter monitoring | ⬜ | — | Readings per shift, limits, alerts |
| 18 | Injection-moulding process management | ⬜ | — | Process sheets (setpoints per product/mould/machine) |
| 19 | Quality management | 🟧 | scrap/rework counts; quality report; credit-note claims | Inspections, defect codes, hold/release |
| 20 | Rejection & rework | 🟧 | counts per entry | Defect reasons, rework disposition |
| 21 | Batch & lot traceability | 🟧 | GRN batch and expiry recorded | Batch consumed in production, batch on delivery |
| 22 | Maintenance | 🟧 | dates and manual MTBF/MTTR on the machine; dashboard alerts | Work orders, breakdown events, MTBF/MTTR from events |
| 23 | Sales & customers | ✅ | `customers`, `orders` | Quotations; multi-line orders |
| 24 | Dispatch & delivery | ✅ | delivery with stock, packaging, invoice; review step | Delivery challan, vehicle/LR details |
| 25 | Invoicing | ✅ | per-delivery GST invoices, company numbering | e-invoice / IRN, credit-note documents |
| 26 | Financial management | 🟨 | monthly P&L, finance pre-fill | Not double-entry accounting (by design); D4/D5 |
| 27 | Product costing | 🟨 | standard cost, multi-level | D4: actual cost, machine-hour rate, packaging |
| 28 | Supplier management | ✅ | `suppliers` | Supplier scorecard exists in reports |
| 29 | Customer & supplier ledgers | ✅ | sales/purchase ledgers, ageing, invoiced-basis receivable | — |
| 30 | Energy monitoring | ⬜ | `energyConsumptionPerUnit` field only | Meter readings per machine |
| 31 | Notifications & alerts | 🟧 | dashboard alerts (computed), emails for platform events | Stored alerts, acknowledgement, assignment |
| 32 | Reports & analytics | ✅ | 20 reports, CSV export, KPI registry, data quality | — |
| 33 | Audit logs | ✅ | platform and company events; ERP actions since this branch | — |
| 34 | System settings | ✅ | company settings, invoice numbering, GST | Units/currency are fixed (INR, enum UOM) |
| 35 | Integrations & automation | 🟧 | Resend email, webhooks | Tally/accounting export, machine data (OPC-UA/MQTT) |

## The order-to-intelligence chain

```
Customer order ✅ → Production planning ⬜ → Material requirements 🟧 (report only) → Availability 🟧
→ Procurement ⬜ → Goods receipt ✅ → Inspection ⬜ → Inventory 🟧 → Machine & mould allocation ⬜
→ Execution 🟧 → Parameter monitoring ⬜ → Quality inspection ⬜ → Rejection/rework 🟧
→ Finished goods ✅ → Costing 🟨 → Dispatch ✅ → Invoice ✅ → Payment ✅ → Financial reporting 🟨 → Intelligence ✅
```

**Missing links**, in order of operational impact:

1. **Nothing connects demand to production.** Orders do not create production orders, so plants plan in spreadsheets.
2. **No purchase order.** Receipts can't be checked against what was ordered, and there's no approval.
3. **No movement history for stock** (being fixed: ledger D6). This blocks traceability, quarantine and counts.
4. **Moulds are not modelled.** Cavities, shot life and mould changes are the core of injection moulding.
5. **Quality has no hold.** Every good unit is immediately saleable, and receipts are never inspected.

## Roadmap

Each phase is a complete vertical slice (schema, rules, API, screens, audit, tests) and depends only on earlier ones. 🟥 marks phases waiting for a decision in [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md).

| Phase | Slice | Depends on | Why now |
|---|---|---|---|
| **1** | **Stock movement ledger**: stock card per item, adjustments with mandatory reason, reconciliation (balance = Σ movements) | — | Foundation for 2, 4, 5, 6; no rule decision needed. **In progress.** |
| 2 | Physical stock count: count sheet → variance review → posted adjustments | 1 | Storekeepers correct stock without editing master records |
| 3 | Mould management: mould master, mould ↔ machine/product, mould on machine entries, shot counter, life alerts | — | Core injection-moulding data; no historical change |
| 4 | Production orders: from sales demand, material check (BOM explosion vs stock), machine and mould allocation, entries recorded against the order | 1, 3, D8 🟥 | Closes the demand → production gap |
| 5 | Purchase orders: requisition from shortages, approval, receipt against PO (partial), PO status | 1 | Closes the procurement gap |
| 6 | Quality: receipt inspection and in-process inspections, defect codes, quarantine/hold, release/scrap; returns disposition | 1, D3 🟥 | Stops untested goods becoming saleable |
| 7 | Batch traceability: batch consumed per entry, batch on delivery, forward/backward trace | 1, 6 | A quality engineer can find affected batches |
| 8 | Maintenance: breakdown and preventive work orders, downtime events, MTBF/MTTR from events | 3 | Downtime reasons feed OEE losses |
| 9 | Process parameters & energy: process sheets, shift readings with limits, alerts | 3 | Process control |
| 10 | Costing upgrade: machine-hour rate, packaging in standard cost, weighted-average material cost | D4 🟥 | Actual product profitability |
| 11 | Money as `numeric` | D5 🟥 | Exact sums |

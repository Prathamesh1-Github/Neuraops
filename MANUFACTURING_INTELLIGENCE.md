# Manufacturing Intelligence — data audit, gap analysis and plan

Branch: `feat/manufacturing-intelligence`. Audit date: 2026-11-16.

This document is the starting point for the Reports & Manufacturing Intelligence module. It records what NeuraOps actually collects today (verified against `Backend/prisma/schema.prisma`, the services in `Backend/src/modules`, the entry forms in `Frontend/src/components/forms` and the demo data from `npm run seed`), which reports that data can honestly support, what is missing, and the order in which to build the rest.

Rules followed throughout: nothing is invented to fill a gap; estimates, standards and actuals are labelled separately; a report is only marked available when its calculations run against real application data.

---

## 1. Summary

**What is strong today**

- Machine production entries with server-calculated OEE (availability × performance × quality), aggregated correctly with sums rather than averaged percentages (`production/oee.ts`).
- Product production entries that consume the bill of materials and store BOM-estimated and actual quantity per material (`product_production_materials`), with material cost at the time of entry.
- Goods receipts (GRN) with batch number, expiry date, supplier, unit price, GST and a payable.
- Sales orders with a promised delivery date, dated deliveries, invoices per delivery, payments and credit notes with a reason (Cancellation, Return, Rate Difference, Quality Issue).
- Product standard cost sheet (material from BOM at master prices + labour + machine + overhead per unit).
- Monthly P&L from manually entered month-end costs.
- Multi-tenancy with row-level security, per-module entitlements and per-role permissions.

**Structural gaps that limit reporting** (in order of impact)

1. **No production order / plan entity.** "Planned" exists only as planned minutes on a machine entry. Plan-vs-actual quantity, schedule adherence, order-level costing and order profitability cannot be calculated.
2. **Machine entry and product entry are recorded separately and not linked.** The same run is typed twice (machine form for OEE, product form for stock). Totals can disagree and nothing reconciles them.
3. **No downtime events or reasons.** Downtime is one number in minutes per entry. Loss categories, Pareto of causes, MTBF and MTTR cannot be derived. The MTBF/MTTR on the machine master are typed in, not measured.
4. **No defect types.** Quality is scrap units and rework units per entry. Defect Pareto, defect cost by type and root-cause correlation need a defect record.
5. **No mould entity.** Cavities live on the machine (`number_of_cavities`). Mould life, cavity performance and mould-vs-machine comparison are impossible.
6. **No process-parameter data.** No setpoints or actual values for temperatures, pressures, speeds, times or cushion. Process-window, SPC and Cp/Cpk reports need these first (manual entry or machine integration).
7. **No stock movement ledger.** Stock levels are mutable numbers. Movements can be partly rebuilt (GRN in, BOM consumption out, deliveries out), but manual edits of stock on the material form leave no trace, so stock cannot be fully reconciled and inventory accuracy cannot be measured.
8. **Valuation uses the master price.** GRN updates `last_purchase_price` only; inventory value and material cost use `price_per_unit` from the material master. Neither FIFO nor weighted average is implemented.
9. **No purchase orders.** Only receipts exist, so supplier on-time delivery, open incoming quantities and lead-time actuals cannot be measured.
10. **No metered energy, labour hours or attendance.** Energy is a rated load (kW), a typed "energy per unit" and a typed monthly energy cost on the machine master; labour is a per-unit standard on the product and a monthly total in finance.
11. **Single plant.** No plant, production line, warehouse or cost-centre entities; `machine_location` and `stock_location` are free text.
12. **ERP edits are not audited.** The audit log covers platform and company-admin actions only.

---

## 2. Entity map

| Entity in the prompt | NeuraOps today | Status |
|---|---|---|
| Company | `companies` (tenant) | Fully implemented |
| Factory / plant | — | Not implemented (single plant implied) |
| Production line | `machines.machine_location` (free text) | Not implemented |
| Machine | `machines` | Fully implemented (master); condition data missing |
| Mould | `machines.number_of_cavities` only | Not implemented |
| Product | `products` + BOM (`product_raw_materials`, `product_components`), routing (`product_machines`, `product_manual_jobs`, `product_workflow_steps`) | Fully implemented |
| Material | `raw_materials`, `packaging_materials` | Fully implemented |
| Material batch | `stock_intakes.batch_number` at receipt only | Partial — not carried into consumption |
| Production order | — | Not implemented |
| Customer order | `orders` (one product per order) | Fully implemented |
| Supplier | `suppliers` | Fully implemented (GRN links by name) |
| Purchase order | — (GRN only) | Not implemented |
| Inventory transaction | rebuilt from GRN, product entries, deliveries | Partial — no ledger, manual edits untracked |
| Quality inspection | scrap/rework counts on entries | Partial — no inspection or defect record |
| Maintenance activity | last/next maintenance dates on machine | Partial — no maintenance log |
| Shift | `shift` enum on entries (General, Day, Night) | Partial — no shift calendar or roster |
| Employee | `users` / `company_memberships` (system users) | Partial — `operator_name` on machine entry is free text |
| Cost centre | — | Not implemented |

Relationships that exist and reports can use: machine entry → machine (code) and → product; product entry → product and → machine (code); product entry → materials (code, estimated and actual qty) and components; order → customer and product; delivery → order and invoice; invoice → items (product, qty, price); credit note → order; GRN → material (code), supplier (name) and payable; payable → supplier.

---

## 3. Data inventory

Status codes: **F** fully implemented · **P** partially implemented · **N** not implemented · **C** calculated from other inputs · **X** needs external integration · **M** needs manual measurement.

### 3.1 Machine master (`machines`, form `MachineInputForm`, edited rarely)

| Input | St. | Field · unit | Possible calculations | Reports enabled |
|---|---|---|---|---|
| Code, name, type, make, model, year, location | F | `machine_id` … text | grouping, age | all machine reports |
| Status | F | enum Running/Idle/Under Maintenance/Breakdown (current only, no history) | current state | machine overview |
| Cavities | F | `number_of_cavities` | ideal time per unit | capacity |
| Ideal cycle time | C | `ideal_cycle_time` s/unit = shot cycle ÷ cavities | capacity, performance | B2, B4, C1 |
| Available time | F | `available_machine_time` **hours/day** (entries use minutes) | available hours | B4, C1 |
| Max capacity | C | units/day | capacity utilisation | B4 |
| Connected load | F | `power_requirement` kW (rated) | energy **estimate** = kW × run hours | J1 (estimate only) |
| Energy per unit, energy cost/month | F | kWh, ₹/month (typed) | standard energy cost per unit | H1 standard, J1 baseline |
| Purchase cost, annual maintenance | F | ₹, ₹/yr (typed) | depreciation, machine hour rate | C6, H3 |
| Last / next maintenance, frequency | F | dates, text | maintenance due, overdue | K1 (schedule only) |
| MTBF, MTTR | P | hours (typed, not measured) | inherent availability | K1 (declared values) |
| Machine downtime, unplanned downtime | P | hours/month (typed summary) | — | superseded by entries |
| Operating pressure, chiller, air, cooling | F | bar, TR, CFM, text | utility planning | — |
| Tonnage, shot size, screw, platen | N (orphan columns from a discarded migration exist in some local DBs) | — | mould–machine compatibility | B4, D |

### 3.2 Machine production entry (`productions`, form `ProductionInputForm`, per machine per shift)

| Input | St. | Field · unit | Possible calculations | Reports |
|---|---|---|---|---|
| Date, shift, machine, product, operator | F / P | operator is free text | grouping by day/shift/machine/product | B1, L1 |
| Available machine time | F | minutes | planned-stop time = available − planned | B5 |
| Planned production time | F | minutes | availability denominator | C1 |
| Total downtime | F | minutes, **no reason** | availability loss | B5, C5 (no causes) |
| Changeover time | F | minutes | setup loss | B2, B5 |
| Ideal cycle time | F | s/unit (copied from machine) | performance, speed loss | B2, C1 |
| Total units, scrap units, rework units | F | units | good units, quality, FPY, scrap % | B1, E1 |
| Run time, good units, availability, performance, quality, OEE, capacity | C | stored | OEE, utilisation, units/hour, effective cycle time | B1–B5, C1, C4, L1 |
| Production order, mould, defect type, downtime reason, material batch | N | — | — | B3, B5, D, E2, E3, F6 |

### 3.3 Product production entry (`product_productions`, form `ProductProductionInputForm`, per product per shift)

| Input | St. | Field · unit | Possible calculations | Reports |
|---|---|---|---|---|
| Date, shift, product, machine | F | | grouping | B1 |
| Total, scrap, rework units | F | units | good units into stock | B1, E1 |
| Estimated material use | C | per material code, purchase UOM | standard consumption | F2, H4 |
| Actual material use | F | per material code (defaults to estimate if left blank) | consumption variance | F2, H4, H8 |
| Components consumed | C | units | component demand | F2 |
| Material cost | C | ₹ at master price at time of entry | actual material cost per good unit | H1, H7 |
| Material batch consumed | N | — | — | F6, E3 |

Note: if actual use is left blank it is stored equal to the estimate, so a zero variance can mean "not measured". Reports flag entries where actual equals estimate on every line.

### 3.4 Materials (`raw_materials`, `packaging_materials`, forms `MaterialForm`)

| Input | St. | Field · unit | Calculations | Reports |
|---|---|---|---|---|
| Code, name, category, UOM | F | Kg, Liters, Meters, Pieces, Rolls, Boxes, Other | grouping | F1–F5 |
| Price per unit | F | ₹ / purchase UOM (master, set by user) | valuation, cost | F1, H1 |
| Last purchase price | C | ₹ (updated by GRN) | price variance vs master | G3 |
| Current stock | F | purchase UOM (mutable, edits untracked) | valuation, cover | F1, F4 |
| Reorder point, safety stock, MOQ, lead time | F | UOM, UOM, UOM, days | ROP, reorder qty | F4, G5 |
| Scrap/wastage rate | F | % (standard) | standard wastage | H4 |
| Shelf life | P | free text | — (needs days) | F3 expiry |
| Quality standards, testing required, MSDS, storage | F | text | — | — |
| Preferred suppliers | F | list of names | dependency | G4 |
| Regrind / recycled flag | N | — | regrind utilisation | F2, J3 |

### 3.5 Goods receipt (`stock_intakes`, form `RawMaterialStockInputForm`, per receipt)

| Input | St. | Field · unit | Calculations | Reports |
|---|---|---|---|---|
| Material, batch, date received, expiry | F | | batch age, expiry | F3, F6 |
| Quantity, UOM, price, GST, totals | F / C | | spend, price trend, PPV | F1, G1, G3 |
| Supplier (by name), supplier invoice | F | | spend by supplier, price consistency | G1, G2 |
| Stock location | F | free text | stock by location | F1 |
| PO reference, promised date, accepted/rejected qty, inspection result | N | — | supplier OTD, supplier quality | G2, G4 |

### 3.6 Products (`products`, form `ProductDetailsInputForm`)

| Input | St. | Field · unit | Calculations | Reports |
|---|---|---|---|---|
| BOM lines, components | F | qty per unit | standard material, MRP explosion | F2, G5, H1 |
| Machine routing (cycle time), manual jobs | F | s/unit, min/unit | standard cycle, capacity | B4, H1 |
| Selling price | F | ₹ / unit (list price) | list margin | H5 |
| Labour, machine, overhead cost | F | ₹ / unit (typed standards) | standard conversion cost | H1 |
| Total material / production cost | C | ₹ / unit (re-costed when prices change) | standard cost | H1, H5, F1 FG value |
| Markup, final selling price | F / C | %, ₹ | suggested price | H5 |
| Weight | F | g | material yield check | F2 |
| Batch size, lead time, min stock, ROP | F | units, days | FG replenishment | F4, I3 |
| Quality check required, inspection criteria, defect tolerance | F | bool, text, % | rejection vs tolerance | E1 |
| Packaging per product | F | units per package | packaging demand | F2 |

### 3.7 Sales (`orders`, `order_deliveries`, `invoices`, `order_credit_notes`, payments)

| Input | St. | Calculations | Reports |
|---|---|---|---|
| Order date, promised delivery date, qty, price, GST, delivery charge | F | backlog, order value | I1, I2 |
| Deliveries (date, qty) and invoice per delivery | F | on-time delivery, fill rate, lead time | I2, I3 |
| Credit notes with reason | F | returns, quality claims, rate differences | E4, H6 |
| Payments, advance, credit period | F | DSO, overdue | finance |
| Multi-line orders, customer complaint record | N | — | I1 detail, E4 |

### 3.8 Finance (`finances`, form `FinanceForm`, monthly)

Raw material, packaging, labour, utility, logistics, overhead, maintenance, depreciation, marketing, warehousing and other fixed costs; revenue, production volume, units sold, opening/closing inventory, inflow/outflow (all **F**, monthly, ₹). Calculated: COGS, gross/net profit and margin, cost per unit, break-even, inventory turnover (**C**). These are the only actual cost totals for labour, energy and overhead in the system, at month level and not attributable to machines or products.

### 3.9 Not collected anywhere

Process parameters (setpoints and actuals), moulds and cavities, downtime events and reasons, defect types, maintenance work orders and costs, production orders and schedules, purchase orders, stock adjustments with reasons and physical counts, warehouses, material batch consumption, metered energy, attendance and labour hours, emission factors, budgets and targets.

---

## 4. Existing calculations and dashboards

| Where | What |
|---|---|
| `production/oee.ts` | Per-entry and aggregate OEE, utilisation, FPY, defect and rework rate, capacity utilisation, units/hour |
| `production/production.service.ts` | Daily trend and per-machine summary (`/production/summary`) |
| `product-production/*.service.ts` | BOM explosion, material usage per day and daily average |
| `products/product-cost.service.ts` | Standard cost and re-costing on price change |
| `dashboard/dashboard.service.ts` | Inventory days of cover, suggested ROP, EOQ, stock status; overview alerts (stock, overdue delivery, overdue payment, maintenance due) |
| `finance/finance.calc.ts` | Monthly P&L, break-even, inventory turnover; FG inventory value rebuilt at a past date |
| `orders/order.model.ts` | Order totals, balances, delayed flag |

---

## 5. Data quality observations (verified)

| # | Observation | Effect | Check added |
|---|---|---|---|
| DQ1 | Machine entries and product entries for the same date/machine/product can report different unit totals | Two "truths" for output | `production-entry-mismatch` |
| DQ2 | Machine available time is hours/day on the master and minutes on entries | Easy to mis-aggregate | documented; engine converts |
| DQ3 | Actual material use defaults to the BOM estimate | Zero variance may be unmeasured | `material-actual-equals-estimate` |
| DQ4 | Master price differs from last purchase price | Valuation and cost at a stale price | `price-master-vs-last-purchase` |
| DQ5 | Stock can be edited directly on the material | Movements cannot be reconciled | `stock-unreconciled` (rebuilt vs current) |
| DQ6 | Performance is capped at 100%; an ideal cycle time that is too slow hides speed losses | Overstated performance | `performance-capped` |
| DQ7 | Products without selling price or standard cost | Profitability incomplete | `product-missing-cost` |
| DQ8 | Machine entries without a product | Product-level reports incomplete | `production-missing-product` |
| DQ9 | Days with product entries but no machine entries (or the reverse) | Gaps in OEE | `production-missing-days` |
| DQ10 | Open orders past promised date | Delivery risk | `order-overdue` |
| DQ11 | GRN batches past expiry with stock possibly remaining | Quality risk | `batch-expired` |
| DQ12 | Duplicate machine entries (same machine, date, shift) | Double counting | `production-duplicate` |

---

## 6. Report catalogue — availability

Legend: **Now** = runs on existing data (partial where noted) · **Calc** = needs only new calculations · **Input** = needs new user inputs · **Sensor** = needs machine/meter integration · **External** = needs external financial or commercial data.

| ID | Report | Availability | What limits it today |
|---|---|---|---|
| A1 | Executive manufacturing overview | **Now (partial)** | No targets/budgets; gross profit only from monthly finance; energy is an estimate |
| A2 | Plant performance scorecard | Calc + Input (targets) | KPI targets need configuration |
| A3 | Management exception report | **Now (partial)** | Rule-based exceptions on existing data; supplier delays need POs |
| A4 | Management decision report | Calc (Phase 5) | Built on the insights engine |
| B1 | Production achievement | **Now (partial)** | Achievement is vs theoretical capacity; vs plan needs production orders |
| B2 | Production efficiency | **Now** | Effective cycle time = run time ÷ units (includes micro-stops) |
| B3 | Plan versus actual | Input | Production orders / plan |
| B4 | Scheduling and capacity | Input | Production orders, demand horizon, mould–machine compatibility |
| B5 | Production loss analysis | **Now (partial)** | Loss buckets by OEE category; causes need downtime reasons |
| B6 | Production cost variance | Calc + Input | Standard vs actual per order needs production orders |
| C1 | Machine performance | **Now** | Energy and operating cost are estimates |
| C2 | Process parameter report | Input / Sensor | Parameter setpoints and measurements |
| C3 | Process stability / SPC | Input / Sensor | Rational subgroups of measurements |
| C4 | Machine comparison | **Now** | Normalised by product where machines share products |
| C5 | Downtime analysis | **Now (partial)** | Minutes and frequency only; reasons, MTBF, MTTR need downtime events |
| C6 | Machine operating cost | Calc + Input | Machine hour rate policy; depreciation life |
| D1–D4 | Mould reports | Input | Mould master, mould on each run, cavity data |
| E1 | Quality performance | **Now** | |
| E2 | Defect Pareto | **Now (partial)** | Scrap by product/machine/shift; by defect type needs defect records |
| E3 | Quality root cause | Input | Defects, batches, parameters |
| E4 | Quality cost | **Now (partial)** | Scrap material cost and quality credit notes; inspection and rework cost need inputs |
| E5 | Product quality trend | **Now** | |
| F1 | Inventory valuation | **Now (partial)** | Valued at master price; FIFO/WAC needs a stock ledger |
| F2 | Raw material consumption | **Now** | Regrind needs a regrind flag |
| F3 | Inventory ageing | **Now (estimate)** | Ages assume FIFO issue (batches are not tracked into consumption) |
| F4 | Reorder and replenishment | **Now (partial)** | No open POs, so incoming supply is unknown |
| F5 | Inventory optimisation | **Now (partial)** | |
| F6 | Batch traceability | Input | Batch on consumption and on FG |
| F7 | Inventory accuracy | Input | Physical counts and adjustment reasons |
| G1 | Procurement spend | **Now** | |
| G2 | Supplier scorecard | **Now (partial)** | Price consistency and spend; OTD and quality need POs and inspection |
| G3 | Purchase price variance | **Now** | vs master (standard) price and previous receipt |
| G4 | Supplier risk | **Now (partial)** | Single-source dependency; delays need POs |
| G5 | Procurement recommendation | Calc (partial) | Without open POs, recommendations are conditional |
| H1 | Product cost sheet | **Now (partial)** | Standard cost + actual material cost; energy, packaging, mould, quality cost allocation need policy |
| H2 | Material cost | **Now (partial)** | Master price only |
| H3 | Machine hour rate | Calc + Input | Allocation policy |
| H4 | Actual vs standard cost | **Now (partial)** | Material quantity and cycle time variances |
| H5 | Product profitability | **Now** | Contribution on standard cost |
| H6 | Customer profitability | **Now** | Contribution on standard cost; delivery cost to us not recorded |
| H7 | Production order profitability | Input | Production orders |
| H8 | Cost leakage | Calc (Phase 4) | Built from H4, B5, E4 without double counting |
| I1 | Sales performance | **Now** | |
| I2 | Order fulfilment | **Now** | |
| I3 | Demand vs production | **Now (partial)** | Open orders vs FG stock and recent output; no plan |
| I4 | Customer and product profitability | **Now** | Same basis as H5/H6 |
| J1 | Energy consumption | Sensor (estimate now) | Metered kWh; today only rated-load estimates |
| J2 | Energy efficiency | Sensor | |
| J3 | Environmental metrics | Input + External | Emission factors; regrind |
| K1 | Maintenance performance | Input | Maintenance log; schedule only today |
| K2 | Machine reliability | Input | Breakdown events |
| K3 | Maintenance cost vs performance | Input | Maintenance cost per machine |
| K4 | Predictive maintenance readiness | Sensor | |
| L1 | Shift performance | **Now** | |
| L2 | Workforce productivity | Input | Attendance and labour hours |
| L3 | Operational accountability | Input | Entries record no "entered by"; ERP edits not audited |

Cross-module rules (section 5 of the brief) that existing data supports now: material consumption vs quality (per product/machine), cycle time vs cost per good part (standard conversion cost), machine vs machine for the same product, inventory vs open orders, quality vs material cost, procurement price vs product margin. Not yet: energy vs performance (needs meters), maintenance vs losses (needs maintenance and breakdown events).

---

## 7. Missing inputs, ranked by what they unlock

| # | New input | Unlocks | Effort |
|---|---|---|---|
| 1 | **Production order** (product, qty, machine, mould, planned start/end, customer order link) and link both entry forms to it | B1 vs plan, B3, B4, B6, H7, I3, order-level costing; removes double entry (DQ1) | High |
| 2 | **Downtime events** (machine, start, minutes, reason code, planned/unplanned) on the machine entry | B5 causes, C5 Pareto, MTBF, MTTR, K2 | Medium |
| 3 | **Defect records** (type, qty, machine/product/shift) on entries | E2 by type, E3, E4 by type | Medium |
| 4 | **Stock movement ledger** + adjustments with reasons + physical counts | F1 opening/closing, FIFO/WAC valuation, F7, DQ5 | High |
| 5 | **Mould master** + mould on runs | D1–D4, cavity-aware capacity | Medium |
| 6 | **Maintenance log** (planned/breakdown, start/end, cost) | K1–K3, C6 maintenance cost | Medium |
| 7 | **Purchase orders** (promised date, open qty) | G2 OTD, G4, G5 incoming supply, F4 | Medium |
| 8 | **KPI targets and budgets** per company | A2, status colours, actual vs target | Low |
| 9 | **Process parameter windows and measurements** (manual first) | C2, C3, SPC | Medium |
| 10 | Material batch on consumption | F6, E3 by batch | Medium |
| 11 | Energy meter readings per machine (manual or integration) | J1–J2 actuals | Medium / Sensor |
| 12 | Labour hours / attendance per shift | L2, actual labour cost | Medium |
| 13 | Costing policy (machine hour rate basis, overhead allocation, valuation method) | H1 full, H3, C6 | Low |

---

## 8. Costing methodology

**Today (implemented, standard costing):** standard cost per unit = Σ(BOM qty × master price) + Σ(component qty × component standard cost) + labour + machine + overhead (typed per unit). Actual material cost per entry = Σ(actual qty × master price at entry time) + components at standard cost.

**Used by the intelligence reports now:**

- *Actual material cost per good unit* = Σ material cost of product entries ÷ Σ good units. Scrap is already inside this figure because material is consumed for total (not good) units — scrap material cost is reported separately for information and is **not** added again.
- *Material quantity variance* = (actual qty − BOM qty) × master price.
- *Standard conversion cost* = (labour + machine + overhead) per unit × good units — labelled **standard**, because no actual labour, machine or overhead is recorded at product level.
- *Contribution* = net invoiced revenue (subtotal, excluding GST and delivery charge, less credit notes) − standard cost of units invoiced.
- *Purchase price variance* = (GRN price − master price) × qty received.

**Target (Phase 4):** configurable valuation method (FIFO or weighted average, one per company), machine hour rate = allocated machine cost ÷ applicable machine hours with a documented basis, overhead allocation basis, energy from meters, explicit fixed/variable split.

---

## 9. Implementation sequence

The phases follow the brief, re-ordered where the data makes it necessary: inputs that unlock many reports come before the reports that need them.

| Phase | Scope | Status |
|---|---|---|
| **1. Foundation** | This audit; KPI registry (code-defined, versioned); report catalogue with availability; pure calculation engine (unit-tested); data quality framework; report API with filters, completeness and methodology; CSV export; Reports & Intelligence UI shell | **In this branch** |
| **2. Operational reports on existing data** | B1, B2, B5, C1, C4, C5, E1, E2, E5, L1, A1 | **In this branch** |
| **3. Inventory and supply chain on existing data** | F1, F2, F3, F4, G1, G2, G3 | **In this branch** |
| **4. Costing and profitability on existing data** | H1, H4 (material), H5, H6, I1, I2, I3 | **In this branch** |
| 5. New inputs, part 1 | KPI targets per company; downtime events + reasons; defect records; mould master | Next |
| 6. New inputs, part 2 | Production orders linking both entry forms; stock movement ledger; purchase orders; maintenance log | Next |
| 7. Process intelligence | Parameter windows and measurements, process reports, SPC with valid subgrouping | After 5 |
| 8. Insights engine | Persisted insights with evidence, deduplication, acknowledge/assign/resolve; cross-module rules; A3, A4 | After 5 |
| 9. Advanced | ABC/XYZ, forecasting with confidence, scenario analysis, role dashboards, report builder, PDF/Excel, schedules | After 8 |

Tables proposed for later phases (created only when a phase needs them): `kpi_targets`, `downtime_events`, `defect_records`, `moulds`, `production_orders`, `stock_movements`, `purchase_orders`, `maintenance_events`, `parameter_windows`, `parameter_measurements`, `manufacturing_insights` (+ evidence), `report_configurations`, `report_schedules`. Phase 1–4 need no schema change: KPI definitions and the report catalogue are code, like the module catalogue.

---

## 10. What Phase 1–4 delivers (this branch)

### Access

Module **Reports & Intelligence** (`reports`, core — included for every company) with three permissions:

| Permission | Allows | System roles that get it |
|---|---|---|
| `reports.view` | Open reports, KPI definitions, data quality | Company Admin, Production / Inventory / Sales / Purchase Manager, Accountant, Viewer |
| `reports.export` | Download CSV | Company Admin, the five managers, Accountant |
| `reports.financial` | Cost sheets, margins, profitability, stock valuation, money columns in other reports | Company Admin, Inventory Manager, Accountant |

Each report **also** needs view access to every module it reads (e.g. product profitability needs `sales.view` + `products.view` + `reports.financial`), so reports never expose data a role cannot already see. The executive overview shows only the blocks the caller may see. Permissions introduced by a release are granted once to existing system roles at start-up (`AccessService.syncCatalog`); later changes by a Company Admin are never overridden. New companies' Accountant role also gets `products.view` (needed for costing).

### Implemented reports

| Key | Catalogue | Source data |
|---|---|---|
| `executive-overview` | A1 (+ exceptions from A3) | composed from the reports below |
| `production-achievement` | B1 | machine entries; cross-checked with product entries |
| `production-efficiency` | B2 | machine entries |
| `production-losses` | B5 | machine entries, product price and standard cost |
| `machine-performance` | C1, C4 | machine entries, machine master |
| `downtime-analysis` | C5 | machine entries, machine master |
| `shift-performance` | L1 | machine entries |
| `quality-performance` | E1, E2, E4, E5 | product entries (machine entries as fallback), credit notes |
| `inventory-valuation` | F1 | materials, products, GRN, product entries, deliveries |
| `material-consumption` | F2 | product entries, GRN, materials |
| `inventory-ageing` | F3 | GRN batches, materials, product entries |
| `replenishment` | F4, G5 | materials, consumption, open orders exploded through BOM |
| `procurement-spend` | G1 | GRN |
| `supplier-scorecard` | G2, G4 | GRN, suppliers |
| `purchase-price-variance` | G3 | GRN, materials |
| `product-cost-sheet` | H1, H2, H4 | product entries, machine entries, product costs |
| `product-profitability` | H5, I4 | invoices, credit notes, product costs |
| `customer-profitability` | H6 | invoices, credit notes, product costs |
| `sales-performance` | I1 | invoices, orders |
| `order-fulfilment` | I2, I3 | orders, deliveries, product stock, product entries |
| `capacity-analysis` | B4 | open orders, product stock and routing, machine entries (rates), machine master (hours) — added by Operations Intelligence phase 2 |
| `material-requirements` | F8 | open orders, multi-level BOM, stock, lead times, product entries |
| `inventory-optimisation` | F5 | stock movements (issues), materials (price, lead time, ROP, safety stock, MOQ) |
| `cost-leakage` | H8 | product entries, goods receipts, credit notes, machine entries (hours) |

Every report response carries: period and comparison period (previous period, same period last year, or none), filters applied, KPIs with comparison value, change, trend, target status and **basis** (actual / standard / estimate / declared), tables and charts, findings labelled **fact** or **association** with their evidence, data completeness with missing inputs, and the formulas used. CSV export adds company, period, generation time and KPI definition versions.

### API

All under `/api/v1`, all need `reports.view` (export also `reports.export`):

| Method | Path | Returns |
|---|---|---|
| GET | `/intelligence/catalog` | Every report (implemented or planned) with availability, limits, missing inputs and whether the caller can open it |
| GET | `/intelligence/kpis` | KPI registry |
| GET | `/intelligence/data-quality?days=90` | Data quality checks for modules the caller can view |
| GET | `/intelligence/reports/:key` | A report. Query: `from`, `to` (YYYY-MM-DD, default last 30 days), `compare` (`previous` · `last-year` · `none`), filters `machine`, `product`, `shift`, `customer`, `supplier`, `material` (those the report supports), report options (`ageLimit`, `nonMovingDays`, `serviceLevel`, `orderingCost`, `holdingRate`) |
| GET | `/intelligence/reports/:key/export` | Same report as CSV (UTF-8 with BOM; text cells starting with `= + - @` are prefixed with `'`) |

### Code

- `Backend/src/modules/intelligence/catalog/` — KPI registry and report catalogue (code, versioned, unit-tested for consistency).
- `engine/` — period resolution, dataset shape, statistics (Pareto/ABC, σ, CV, slope), report builder.
- `calc/` — production sums and ratios (cross-checked against `production/oee.ts`), stock rebuilding, FIFO layers, BOM explosion, EOQ.
- `reports/` — one pure builder per report; `data-quality.ts` — 14 checks.
- Frontend: `Frontend/src/pages/intelligence/` — catalogue, report view (filters in the URL, KPI cards, findings, charts with table view, methodology), KPI definitions, data quality. Navigation group **Intelligence**.

### Verification

- 108 backend unit tests pass, including 27 new ones on a hand-checkable fixture plant (OEE matches the production module exactly, stock rebuilding, FIFO, BOM explosion, on-time delivery, PPV, contribution, permission gating, CSV safety, catalogue ↔ KPI registry consistency).
- 144 e2e tests pass, including 7 new ones through the real HTTP stack: sign-in, per-report permissions (Production Manager gets machine reports, 403 on profitability; Production Operator 403), tenant isolation, filters, validation, CSV export.
- All 20 reports were run against the local company's real data (85 machine entries, 85 product entries, 26 GRNs, 20 orders, 56 invoices): each completes in 9–62 ms; usage variance agrees between the consumption report and the cost sheet (₹57,185); all 14 data quality checks pass on that data.
- Not yet verified: the new pages have not been looked at in a browser (type-check and production build pass).

### Known limitations (this branch)

- Reports load the period plus up to 400 days of history per request and calculate in memory — fine at current volumes; Phase 8+ should add aggregated daily summaries if entry volumes grow by orders of magnitude.
- KPI targets are not configurable yet: only OEE (existing 85 / 65 bands) and product defect tolerance give a target status; everything else shows trend only.
- No PDF or Excel generator: the page prints cleanly to PDF from the browser, and CSV opens in Excel. Scheduled reports, saved report configurations and the custom report builder are Phase 9.
- Automated insights are computed per report run, not persisted — acknowledging, assigning and de-duplicating them needs the `manufacturing_insights` table (Phase 8).

See section 6 for the exact scope of each report and its known limits.

# NeuraOps — Production-Readiness Audit

**Branch:** `audit/production-readiness` (from `feat/manufacturing-intelligence` @ `9fa74d5`) · **Date:** 2026-11-18

This audit read the backend, database schema and the frontend screens that call the changed endpoints. It checked every calculation on the money and stock paths against the code and against how an injection-moulding plant actually works. Defects were fixed in place, and each fix is pinned by a test that fails on the old code.

> **Update (second pass, 2026-11-18).** The audit continued: Super Admin and Company Admin workflows, every Intelligence report, the full frontend, infrastructure, and Phase 1 of the roadmap (stock movement ledger). Twelve more defects were fixed (R15–R26); tests are now 117 unit and 186 e2e. Start with [docs/REAL_WORLD_APPLICATION_AUDIT.md](docs/REAL_WORLD_APPLICATION_AUDIT.md). The open decisions in section 4 are analysed in [docs/BUSINESS_RULE_DECISIONS.md](docs/BUSINESS_RULE_DECISIONS.md), and every fix is logged with its evidence in [docs/REMEDIATION_LOG.md](docs/REMEDIATION_LOG.md). **Correction:** the first summary said frontend lint was clean, but only the changed files had been linted. Four pre-existing errors existed and are now fixed. Infrastructure items in the Gaps table (Dockerfile, CI, backups, readiness check) are done; see [docs/PRODUCTION_READINESS_CHECKLIST.md](docs/PRODUCTION_READINESS_CHECKLIST.md).

## Summary

| | Before | After |
|---|---|---|
| Backend typecheck / lint | clean | clean |
| Unit tests | 108 pass | **117 pass** |
| E2E tests (real PostgreSQL, RLS on) | 144 pass | **164 pass** |
| Frontend `tsc -b` | clean | clean |
| Defects fixed | — | **14** (3 high, 6 medium, 5 low) |

The new suite `Backend/test/e2e/integrity.e2e-spec.ts` was run against the pre-fix source: **19 of its 20 tests fail there**, so they really detect the defects below.

**Overall verdict.** The foundations are production-grade: multi-tenant isolation, authentication, transactional stock movement and the OEE maths are all correct. The defects found were on the **reporting and integrity edges**. The worst one misstated accounts receivable on the dashboard and the financial overview. Several modules named in the audit brief do not exist yet (see [Gaps](#gaps-modules-in-the-brief-that-do-not-exist)). They are listed as gaps, not built, because this was a correctness exercise and not feature work.

---

## 1. Architecture

| Layer | What is there | Assessment |
|---|---|---|
| API | NestJS 11, one module per business area, `/api/v1`, Swagger | Consistent conventions. Calculations live server-side, and the forms mirror them. |
| Data | PostgreSQL via Prisma 7; 2 migrations; ObjectId-style keys kept from the MongoDB era | Composite `(company_id, id)` FKs stop cross-tenant references at the database level. |
| Tenancy | 4 layers: app-level `companyId` filter → transaction-local `app.company_id` → row-level security → same-company triggers on nullable FKs | Strong. The service refuses to boot in production under a role that bypasses RLS. |
| AuthN | Argon2id (OWASP params), short-lived JWT plus rotating refresh tokens with replay detection, token versioning for "sign out everywhere", timing-equalised login, per-route throttling | No issues found. |
| AuthZ | One global guard, **deny by default**; the session is rebuilt from the DB on every request; module entitlement plus role permission; a unit test fails if any route lacks a policy | No issues found. Frontend hiding is never the only control. |
| Concurrency | Row locks (`FOR UPDATE`) on stock rows, advisory locks for document numbers, every multi-step write in one transaction | Sound. One gap was found and fixed (#4). |
| Intelligence | Report engine, KPI registry, data-quality checks (newest code) | Reviewed for the receivable defect; it does not compute receivables. Not re-audited in depth: it has its own audit in `MANUFACTURING_INTELLIGENCE.md`. |

**Data flow (as built):** GRN → material stock ↑ and payable opened · Machine entry → OEE (no stock) · Product entry → BOM consumed, finished goods ↑ · Order → receivable ledger opened for the full order value · Delivery → finished goods and packaging ↓, tax invoice raised · Payment / credit note → order and ledger updated together · Monthly finance → P&L from consumption, invoices and inventory rebuild.

**Technical debt noted (not changed):** money is stored as `double precision`, kept for parity with the legacy API. Stock balances are mutable fields with no movement ledger. Machine OEE entries and product stock entries record the same units twice, and the two can disagree. There is no Dockerfile or CI pipeline.

---

## 2. Defects found and fixed

### High

| # | Module | Defect | Impact | Fix |
|---|---|---|---|---|
| 1 | Finance, Dashboard | **Accounts receivable was the whole open order book.** A sales ledger is opened for the full order value at booking, and the dashboard and financial overview summed ledger balances. | A ₹10 L order booked today showed as ₹10 L receivable before anything shipped. Ageing, overdue amounts, top debtors and net position were all overstated. | New `ledgers/receivables.ts`: receivable = invoiced − received − credits. Ageing uses each invoice's due date, with FIFO settlement. Payments ahead of delivery are reported separately as `customerAdvances`, and the order book as `unbilledOrderValue`. |
| 2 | Dashboard alerts | **"Payment overdue" fired for undelivered goods.** The alert keyed on the ledger due date, which is the *promised delivery date* plus credit days. | A late shipment raised a payment-overdue alert to chase money the customer did not yet owe. | Payment alerts now come only from invoiced amounts past their invoice due date. A late shipment still raises its delivery alert. |
| 3 | Inventory | **Lost update on stock.** Master-data edits read the row without a lock and wrote every field back, including `currentStockLevel` / `currentStock`. | Editing a material's price while a GRN, production entry or delivery committed could silently reverse that stock movement. | Updates now lock the row (`FOR UPDATE`) before reading it. A concurrency test runs 8 receipts and 8 edits in parallel and checks the exact final stock. |

### Medium

| # | Module | Defect | Fix |
|---|---|---|---|
| 4 | Invoicing | `PUT /financial/invoice/:id/status` set any status freely. "Paid" with money outstanding, or "Cancelled" for a delivered tax invoice, left the ledger, stock and receivable unchanged. | Status now follows the money. **Paid** is allowed only when the order is settled, **Issued** only while money is pending. **Cancelled/Draft** are refused with "reverse it with a credit note". Every change is audited. The UI never called this endpoint. |
| 5 | Sales | A **Refunded** credit note was left out of the order's credits but still posted as a ledger adjustment, so order *pending* and ledger *balance* disagreed by the refund. It was also capped by the *pending* amount, so a refund after full payment was impossible. | Refunds are capped by the amount received and not yet refunded, and are not posted as ledger adjustments. Order and ledger now agree (tested). |
| 6 | Products / Costing | Only direct self-reference was blocked in BOMs. **Indirect cycles** (A → B → A) could be saved. | Cycle check across the whole component graph, with a clear message naming the offending component. |
| 7 | Products / Costing | Cost changes propagated **one level** up the BOM. With resin → preform → bottle → 12-pack, the pack kept its old cost. | Re-costing walks every level in dependency order (topological), and tolerates legacy cycles without looping. Tested end to end: ₹20/kg on resin gives +₹6 on the 12-pack. |
| 8 | GRN | A receipt in a unit other than the material's stock unit was added as-is (50 Boxes → +50 Kg). | Refused with the correct unit named. There are no conversion factors, so refusal is the only safe rule. The form already sends the material's unit. |
| 9 | Production | Nothing stopped the **same machine/day/shift/product** being entered twice, or more than 24 h being planned on one machine in a day. Duplicates double-count units, downtime and OEE everywhere. | Duplicates are refused and planned time is capped at 1,440 min per machine per day. Checks run under a per-machine-day advisory lock and also cover lines within one batch. A mould change (second product in the same shift) is still allowed. |

### Low

| # | Module | Defect | Fix |
|---|---|---|---|
| 10 | Production | A product entry accepted any machine code without checking it exists, which corrupted per-machine reports. | Validated and normalised to upper case. |
| 11 | Sales | A fractional delivery (2.7) was silently floored to 2. A delivery date before the order date was accepted. | Both refused with clear messages. The date rule applies to new orders only, so migrated data is never blocked. |
| 12 | Dashboard | Month revenue included cancelled invoices. The inventory usage window summed `days + 1` days but divided by `days`, which overstated daily usage, cover and suggested reorder points. | Cancelled invoices excluded; window fixed and clamped to 1–365. |
| 13 | Suppliers / Packaging | A supplier with payables became deletable after a **rename** (GRNs match by name). Packaging with receipt history could be deleted; raw materials could not, which was inconsistent. Raw-material deletion counted packaging GRNs that share a code. | Supplier deletion also checks payables by supplier id. Packaging gets the same receipt guard as raw materials. The raw check filters by material type. |
| 14 | Audit trail | **No ERP action was audited.** Only admin and platform events were recorded. | Audited, in the same transaction as the change: order cancellation, credit notes, invoice status changes, direct stock corrections, and deletion of machine and product production entries (the latter reverses stock). Visible in **Settings › Audit log**. |

---

## 3. Verified correct (no change needed)

- **OEE**: availability × performance × quality, aggregated from **sums**, not averages of percentages. Performance is capped at 100%.
- **Cavities**: the machine form takes the *shot* cycle time and divides by cavities before storing the per-unit ideal, so OEE uses the right basis.
- **Product production**: rows locked in sorted order (no deadlocks), all-or-nothing batches, negative stock refused, scrap consumes material, and deleting an entry reverses exactly what it moved.
- **Deliveries**: finished goods and packaging locked; whole packages consumed; the delivery charge is billed on the final invoice only; order, ledger and invoice all updated in one transaction.
- **Monthly P&L** (`finance.calc.ts`): every cost line lands in the P&L exactly once. COGS = opening FG + production cost − closing FG. "Fill from system data" uses **consumed** material, not purchases, and rebuilds FG inventory at standard cost.
- **Purchase ledger**: payment capped at the balance, row-locked, status derived.
- **Tenant isolation**: the existing 440-line isolation suite passes, and every new query runs through the scoped client.
- **Secrets**: `.env`, database dumps and the dev mailbox are all git-ignored; nothing sensitive is tracked.

---

## 4. Open issues: decisions for the team

These are real but need a product or accounting decision, not just a code fix:

1. **OEE quality counts reworked parts as good.** The strict definition counts only first-pass good units. First-pass yield is already reported separately. Changing it would shift every historical OEE figure.
2. **A fully cancelled, unpaid order shows financial status "Fully Paid"** (nothing is pending). It needs a "Cancelled" financial status, which means a migration.
3. **Sales returns do not restock.** A "Return" credit note reduces the receivable but no goods come back. Decide whether returns go to saleable stock, quarantine or scrap.
4. **Costing basis is standard cost** (material master `pricePerUnit`). The GRN price updates `lastPurchasePrice` only, and nothing reports purchase price variance. Labour, machine and overhead are manual per-unit inputs, not derived from machine-hour rates. Packaging and the material scrap allowance are not in the product standard cost. This is consistent, but should be documented to finance users or extended.
5. **Money in `double precision`.** Rounding is controlled (`round2`, ₹0.50 settle tolerance), but `numeric(14,2)` is the safer long-term type.
6. **No stock movement ledger.** Balances are fields updated in place. The Intelligence module reconstructs movements for reporting, but an append-only movement table would make reconciliation exact.
7. **The legacy-parity harness** (`test/regression/write-suite.ts`) sets an invoice to *Cancelled*. That step now diverges from the old API **by design** (#4).

## Gaps: modules in the brief that do not exist

Not built, as this was not a feature exercise. In priority order for an injection-moulding plant:

| Brief module | Status today |
|---|---|
| Mould management (cavities active/total, shot counter, mould life, mould ↔ machine/product) | Not present. Cavities are a single number on the machine. *Note:* the local dev DB still has orphan `moulds`/`parameter_*` tables from a discarded attempt; resolve them before the next `prisma migrate dev`. |
| Process parameters (setpoints, actuals, thresholds, alerts) | Not present. |
| Quality (inspections, defect codes, hold/quarantine) | Only scrap/rework counts and product-level `qualityCheckRequired`. Good units go straight to saleable stock. |
| Maintenance (work orders, breakdowns, MTBF/MTTR from events) | Only dates and manual MTBF/MTTR fields on the machine. Downtime is a single number per entry. |
| Procurement (requisitions, POs, approvals, partial receipts, purchase returns) | GRN plus payable only. |
| Production planning / scheduling | Not present (the Intelligence module estimates capacity). |
| Warehouses, batch/lot consumption, expiry enforcement | One location string. The GRN records a batch and expiry, but consumption is not batch-tracked. |
| Notifications (persisted alerts, acknowledgement, email) | Dashboard alerts are computed on each request and not stored. |
| Infrastructure | No Dockerfile, CI pipeline, structured log shipping or automated backups. The health endpoint is liveness only (no DB check). |

---

## 5. Changed files

**Backend:** `ledgers/receivables.ts` (new), `ledgers/invoices.service.ts`, `dashboard/dashboard.service.ts`, `orders/order-finance.service.ts`, `masters/master-crud.service.ts`, `materials/raw-materials.service.ts`, `materials/packaging-materials.service.ts`, `products/products.service.ts`, `products/product-cost.service.ts`, `stock-intake/stock-intake.service.ts`, `production/production.service.ts`, `production/production.rules.ts`, `product-production/product-production.service.ts`, `suppliers/suppliers.service.ts`, `database/locks.ts`.
**Tests:** `test/e2e/integrity.e2e-spec.ts` (new, 20), `ledgers/receivables.spec.ts` (new, 7), `products/product-cost.service.spec.ts` (+2).
**Frontend:** Receivable tile wording, and customer advances shown on the Financial Overview.
**Docs:** `API_DOCUMENTATION.md` rows for the changed endpoints.

No schema or migration changes, so nothing has to run against existing databases.

> The audit brief this work followed was cut off partway through Phase 3 (at "Workflow A: Procurement to Inventory"). The cross-module workflows that exist (GRN → stock → production → delivery → invoice → payment → P&L) are covered by the e2e suites above. Phases defined after that point in the brief were not available.

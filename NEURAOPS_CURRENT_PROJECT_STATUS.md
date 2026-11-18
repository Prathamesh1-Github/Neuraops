# NeuraOps — Current Project Status

**Audit date:** 2026-11-18 · **Branch:** `audit/production-readiness` @ `6e5dbc4` (clean tree; 16 commits ahead of `origin/main`; **never pushed**)
**Method:** source code, Prisma schema, migrations, tests and documents read directly; all automated checks re-run during this audit; local dev database inspected with **read-only** queries. No application code, schema or data was changed.

**Evidence labels used throughout**

| Label | Meaning |
|---|---|
| **[TEST-PG]** | Proven by an automated test that runs real transactions against PostgreSQL with row-level security on, and that test passed during this audit |
| **[TEST-UNIT]** | Proven by a unit test (no database) that passed during this audit |
| **[CODE]** | Read in the source code; no automated test proves it |
| **[DOC]** | Stated in project documentation; not re-verified in code during this audit |
| **[DB-RO]** | Observed on the local dev database with read-only queries |

---

## 1. Executive summary

NeuraOps is a working, well-engineered multi-tenant ERP for the **sales → dispatch → invoice → payment → ledger** chain, **goods receipt**, **BOM-driven production stock**, **shift OEE**, **stock movement history** and **management reports**. Its foundations (tenant isolation, authentication, transactional stock and money updates, document numbering, audit trail) are strong and are proven by **303 passing automated tests (117 unit + 186 end-to-end against PostgreSQL)**, re-run today.

It is **not yet a complete manufacturing ERP**. The planning and shop-floor half of the lifecycle — production orders, scheduling, purchase orders, inspection/quarantine, batch traceability, moulds, maintenance, process parameters, energy — **does not exist**. A plant would still run those in spreadsheets.

**Capability totals (recalculated from this audit):** ✅ 11 · 🟨 3 · 🟧 11 · ⬜ 10 (of 35).
This is **stricter than `docs/MODULE_COMPLETENESS_MATRIX.md`** (✅ 15 · 🟨 3 · 🟧 9 · ⬜ 8). Eight ratings changed; each change is justified in §4.2.

**Most important findings of this audit**

1. **GST invoices are always printed as intra-state (CGST + SGST).** There is no IGST, no place of supply and no HSN code anywhere in the schema. An invoice to an out-of-state customer is wrong. *(New finding; not in any existing document.)*
2. **The local dev database cannot run any stock-moving action today.** `stock_movements` does not exist there **[DB-RO]**, but GRN, production, delivery and stock-count code all insert into it. The blocking orphan migration left 11 tables, all confirmed **empty**, plus 21 extra `machines` columns (none of the sampled columns hold values) and `productions.mould_code` (all NULL) **[DB-RO]**. That makes the documented fix low-risk once you approve it and take a backup.
3. **CI has never run.** The workflow file exists, but the branch has never been pushed. "CI runs on every push" is configured, not proven. Docker images have never been run.
4. **Six business-rule decisions (D1–D5, D8) are still waiting for the owner.** D8 blocks the most important next feature (production orders).
5. **Nothing links demand to production, and nothing links purchasing to receipt.** These are the two biggest functional gaps.

---

## 2. Technology and architecture (verified against the repository)

| Area | Brief said | Repository today | Match |
|---|---|---|---|
| Frontend | React 18, TS, Vite 5, React Router 7, Tailwind, shadcn/Radix, Axios, Recharts | `react ^18.3.1`, `vite ^5.4.8`, `react-router-dom ^7.2.0`, `tailwindcss ^3.4.13`, `@radix-ui/*`, `axios ^1.8.2`, `recharts ^2.12.7`, `typescript ^5.5.3` | ✅ |
| Backend | NestJS 11, TS strict, Prisma 7, PostgreSQL | `@nestjs/* 11.2.10`, `prisma/@prisma/client 7.10.1` with `@prisma/adapter-pg`, `typescript 5.9.3` | ✅ |
| Other | Resend, Swagger, Jest | `resend 6.37.0`, `@nestjs/swagger 11.4.8`, `jest 30.5.2` + `supertest` | ✅ |
| Security | RLS, tenant-scoped Prisma, composite FKs, Argon2id, JWT, refresh rotation, CSRF | All present in code (see §10) | ✅ |
| Also present (not in brief) | — | `helmet`, `@nestjs/throttler`, `class-validator`; Docker + Compose; GitHub Actions CI; `backup.sh` / `restore.sh` | — |
| Not present | — | **No frontend test runner** (no Vitest/Playwright/Cypress); no MFA; no CSP header; no error tracker | — |

**Backend modules** (`Backend/src/modules/`): `access`, `audit`, `auth`, `companies`, `company-admin`, `customers`, `dashboard`, `email`, `entitlements`, `finance`, `health`, `intelligence`, `inventory`, `invitations`, `ledgers`, `machines`, `manual-jobs`, `masters`, `materials`, `orders`, `platform`, `product-production`, `production`, `products`, `stock-intake`, `suppliers`. (`moulds/` and `process/` are **empty, untracked directories** left from a discarded attempt — no code.)

**Database:** 1,711-line `prisma/schema.prisma`; 36 tenant models listed in `src/database/tenant-models.ts`; migrations `20261113172038_init`, `20261114120000_multi_tenancy`, `20261118120000_stock_movements` (plus an **empty** folder `20261115120000_process_intelligence`).

**Tenancy in four layers [CODE + TEST-PG]:**
1. `PrismaService` proxy (`src/database/prisma.service.ts`) refuses any tenant-model query without a company in the request context and adds `companyId` to every `where`.
2. Each query/transaction first runs `set_config('app.company_id', …, true)` (transaction-local).
3. **Forced** row-level security on every ERP table, policy `company_id = current_company_id()`. Fails closed: with no setting, `current_company_id()` is NULL and no rows match.
4. Composite `(company_id, id)` foreign keys, plus `assert_same_company()` triggers on the 6 nullable single-column FKs (`multi_tenancy/migration.sql:1044-1081`).
The API refuses to boot in production under a role with `rolsuper`/`rolbypassrls`.
Tests: `tenancy-isolation.e2e` (19), including "the database enforces isolation on its own".

**Transactions and locks [CODE + TEST-PG]:** `prisma.transaction()` (60 s timeout); `src/database/locks.ts` row locks (`FOR UPDATE`, sorted ids); per-machine-day advisory lock for production entries; numbering via advisory lock + numeric max (`src/database/numbering.ts`).

---

## 3. Verified progress (what was re-run today)

| Check | Result |
|---|---|
| `npm run typecheck` (Backend) | ✅ clean |
| `npm run lint` (Backend) | ✅ clean |
| `npm run format:check` | ✅ clean |
| `npm test` (unit) | ✅ **117 / 117** in 17 suites |
| `npm run test:e2e` (PostgreSQL `neuraops_test`, RLS on) | ✅ **186 / 186** in 10 suites (~20 s) |
| Frontend `npx tsc -b` | ✅ clean |
| Frontend `npx eslint .` | ✅ 0 errors, 23 warnings (`react-refresh/only-export-components`) |
| Frontend automated tests | ⬜ none exist |
| Browser click-through | ⬜ never done |
| CI on GitHub | ⬜ never run (branch not pushed) |
| Docker images run | ⬜ never run |
| Legacy parity harness (`test/regression`) | ⬜ not run (needs the old MongoDB API) |

**E2E suites:** `onboarding` 40 · `auth` 22 · `integrity` 21 · `operations` 21 · `tenancy-isolation` 19 · `masters` 11 · `platform` 11 · `intelligence-reconciliation` 10 · `stock-ledger` 9 · `intelligence` 7.
**Unit suites (largest):** `intelligence.spec` 27 · `order.model.spec` 15 · `access.service.spec` 9 · `receivables.spec` 7 · `oee.spec` 6 · `route-coverage.spec` 6 · `configuration.spec` 6 · `validation.spec` 6.

Observed warning: e2e runs print `pg` *DeprecationWarning: Calling client.query() when the client is already executing a query*. Source not pinned down (likely inside the Prisma pg adapter's batch transactions). Harmless today; it becomes an error in `pg@9`.

---

## 4. The 35 capabilities

### 4.1 Status table

| # | Capability | Status | One-line evidence |
|---|---|---|---|
| 1 | Company & tenant management | ✅ | `platform`, `companies`, `entitlements`; `onboarding.e2e` (40), `tenancy-isolation.e2e` (19) |
| 2 | Users, roles and permissions | ✅ | `company-admin`, `access`, `auth`; `auth.e2e` (22), `onboarding.e2e`, `route-coverage.spec` |
| 3 | Dashboard & management intelligence | 🟨 | Dashboard reconciled e2e; executive overview and half the reports only fixture-tested |
| 4 | Machine management | 🟨 | Master CRUD + cavity rule (`machine.rules.spec`); no status history, no hour rate |
| 5 | Mould management | ⬜ | No model, no code. Cavities = one number on `Machine` |
| 6 | Product & SKU | ✅ | `products`; `masters.e2e`, `integrity.e2e` |
| 7 | BOM & recipes | ✅ | BOM lines/components, cycle check, multi-level re-cost; `integrity.e2e` › bill of materials |
| 8 | Material master | ✅ | `materials` (raw + packaging); `masters.e2e`, `integrity.e2e` › master data |
| 9 | Inventory & warehouse | 🟧 | Stock ledger verified; single location, no warehouses, no batch stock, no multi-item counts |
| 10 | Procurement & purchase orders | ⬜ | No PO model or code |
| 11 | Goods receipt | ✅ | `stock-intake`; payable, unit check, receipt movement; `operations.e2e`, `stock-ledger.e2e` |
| 12 | Material inspection | ⬜ | `testingRequirements` field only; no inspection, no quarantine |
| 13 | Production planning | ⬜ | No production order; capacity estimate in reports only |
| 14 | Production scheduling | ⬜ | Nothing |
| 15 | Production execution | 🟧 | Machine entries (OEE) + product entries (stock) recorded separately (D8) |
| 16 | Shift management | 🟧 | `Shift` enum on entries, used for OEE grouping and duplicate rule; no shift master/crews |
| 17 | Machine parameter monitoring | ⬜ | Nothing (orphan empty tables in dev DB only) |
| 18 | Injection-moulding process management | ⬜ | Nothing |
| 19 | Quality management | 🟧 | Scrap/rework counts; quality report; no inspections, no hold |
| 20 | Rejection & rework | 🟧 | Counts only; no defect codes, no rework disposition |
| 21 | Batch & lot traceability | ⬜ | Batch/expiry stored on GRN only; never consumed or traced |
| 22 | Maintenance | ⬜ | Dates + typed MTBF/MTTR on machine + "maintenance due" alert; no work orders |
| 23 | Sales & customers | 🟧 | Verified order workflow, but **one product per order**; no quotations |
| 24 | Dispatch & delivery | ✅ | Delivery with FG + packaging, invoice; `operations.e2e`, `stock-ledger.e2e` |
| 25 | Invoicing | 🟧 | Verified numbering/status rules, but **no IGST / place of supply / HSN** |
| 26 | Financial management | 🟧 | Monthly P&L from manually entered costs + pre-fill; no GL, no GST returns, no bank recon |
| 27 | Product costing | 🟧 | Standard cost, multi-level; **packaging excluded**, manual labour/machine/overhead (D4) |
| 28 | Supplier management | ✅ | `suppliers`; deletion guards tested |
| 29 | Customer & supplier ledgers | ✅ | Sales/purchase ledgers, invoiced-basis receivable; `receivables.spec`, `integrity.e2e` |
| 30 | Energy monitoring | ⬜ | `energyConsumptionPerUnit` field only |
| 31 | Notifications & alerts | 🟧 | Dashboard alerts computed per request; platform emails; nothing stored |
| 32 | Reports & analytics | 🟨 | 20 of 46 catalogued reports built; 10 reconciled e2e, 10 fixture-only |
| 33 | Audit logs | ✅ | Append-only; ERP actions audited; `integrity.e2e`, `stock-ledger.e2e` (gaps in §10) |
| 34 | System settings | ✅ | Company settings, invoice numbering/prefix, GST; `onboarding.e2e` |
| 35 | Integrations & automation | 🟧 | Resend email + signed webhook only |

**Totals: ✅ 11 · 🟨 3 · 🟧 11 · ⬜ 10 = 35.**

### 4.2 Corrections to `docs/MODULE_COMPLETENESS_MATRIX.md`

| # | Matrix | This audit | Reason |
|---|---|---|---|
| 3 | ✅ | 🟨 | The executive overview and 10 of the 20 reports are proven only by unit tests on a fixture (`intelligence.spec`), not against PostgreSQL. 26 catalogued reports are unbuilt. |
| 32 | ✅ | 🟨 | Same evidence as #3 (`docs/DATA_ACCURACY_AUDIT.md` itself says so). |
| 23 | ✅ | 🟧 | `Order.productId` is a single column: a customer PO for preforms + caps needs two orders and produces two invoices. No quotations or price lists. |
| 25 | ✅ | 🟧 | `Frontend/src/pages/FinancePages.tsx:368-374` always splits GST 50/50 into CGST/SGST and prints "Intra-state supply". `Invoice` stores one `tax` figure. No IGST, place of supply or HSN field exists. Inter-state invoices are wrong. |
| 26 | 🟨 | 🟧 | P&L lines are typed in monthly (`Finance` model), with an optional pre-fill. There is no general ledger, no GST return data, no bank reconciliation and no Tally export. These are important workflows, not verification gaps. |
| 27 | 🟨 | 🟧 | Packaging and scrap allowance are not in product standard cost, so product cost is understated and margins overstated. Labour/machine/overhead are typed per unit. |
| 21 | 🟧 | ⬜ | A batch number field on the GRN is the only element. By this audit's rule, a field alone is not an implementation. |
| 22 | 🟧 | ⬜ | Date fields, typed MTBF/MTTR and a due-date alert. The essential workflow (work orders, breakdown events) does not exist. |

### 4.3 Capability detail

Format: **Implemented** · **Frontend** · **Backend/API** · **DB** · **Tests** · **Missing** · **Depends on / blocked by** · **Next action**.

**1. Company & tenant management — ✅**
- Implemented: Super Admin creates/activates/suspends/archives companies, invites Company Admins, approves module requests, grants/suspends/revokes modules, platform-wide module switch, email delivery log, platform audit. Conditional status update prevents races (R16).
- Frontend: `pages/platform/*` — `/super-admin`, `/super-admin/companies[/new|/:companyId|/:companyId/modules]`, `modules`, `module-requests`, `invitations`, `audit-logs`, `emails`.
- Backend: `platform.controller.ts` (`/platform/*`, 26 routes), `companies`, `entitlements`, `invitations`, `email` (+ `/webhooks/resend`).
- DB: `Company`, `Module`, `ModuleDependency`, `CompanyModule`, `ModuleRequest`, `ModuleEntitlementEvent`, `Invitation`, `EmailMessage`, `EmailWebhookEvent` (`multi_tenancy` migration).
- Tests: `onboarding.e2e` (40) [TEST-PG]; `tenancy-isolation.e2e` (19) [TEST-PG].
- Missing: billing/subscription plans; tenant data export/offboarding.
- Next: none urgent.

**2. Users, roles and permissions — ✅**
- Implemented: deny-by-default global guard; every route needs `@Public/@Authenticated/@PlatformOnly/@ModuleAccess/@RequirePermission`; session rebuilt from DB per request; 8 system roles (`access/catalog.ts`); no privilege escalation; last-admin protection.
- Frontend: `/settings/employees`, `/settings/roles`, `/settings/permissions`, `/account`; actions hidden per permission (R20).
- Backend: `company-admin.controller.ts` (`/company/roles`, `/company/employees`, `/company/invitations`…), `access`, `auth` (`/auth/*`).
- DB: `User`, `CompanyMembership`, `Role`, `Permission`, `RolePermission`, `AuthToken`, `RefreshToken`.
- Tests: `auth.e2e` (22), `onboarding.e2e` › "employees, roles and permissions" [TEST-PG]; `access.service.spec` (9), `route-coverage.spec` (6) [TEST-UNIT].
- Missing: **MFA**; SSO.
- Next: MFA for Company Admins and Super Admins before go-live.

**3. Dashboard & management intelligence — 🟨**
- Implemented: dashboard summary (sales, receivables, advances, unbilled value, production, inventory, alerts) and inventory analytics; executive overview report composed from other reports; KPI registry; data-quality page.
- Frontend: `pages/Dashboard.tsx` `/dashboard`; `pages/intelligence/*` `/reports`, `/reports/kpis`, `/reports/data-quality`, `/reports/:key`.
- Backend: `dashboard` (`GET /dashboard/summary`, `GET /dashboard/inventory`); `intelligence` (`/intelligence/catalog|kpis|data-quality|reports/:key|reports/:key/export`).
- Tests: `integrity.e2e` › receivables (dashboard figures), `operations.e2e` › "payables, invoices, finance and dashboards", `intelligence-reconciliation.e2e` [TEST-PG]; `dashboard.service.spec`, `dashboard.access.spec` [TEST-UNIT]. Executive overview: fixture only.
- Missing: KPI targets/budgets; plan-vs-actual (needs production orders); profitability by order (needs D4).
- Next: add an e2e reconciliation of the executive overview and the 10 fixture-only reports.

**4. Machine management — 🟨**
- Implemented: machine master (cavities, ideal cycle time per cavity, capacity, maintenance dates, cost fields). Machine code validated on product entries (R10).
- Frontend: `/machines`, `/machine-entry[/:id]` (`forms/MachineInputForm.tsx`).
- Backend: `machines` (`/machine` CRUD through `masters/crud-controller.factory.ts`).
- DB: `Machine` (init migration).
- Tests: `machine.rules.spec` (3) [TEST-UNIT]; machines used throughout `operations.e2e` [TEST-PG].
- Missing: status history, machine-hour rate, tonnage/shot size, link to moulds.
- Depends on: Phase 3 (moulds), Phase 10 (hour rate).

**5. Mould management — ⬜**
- Implemented: nothing. `Machine.numberOfCavities` is the only cavity data. `src/modules/moulds/` is an empty untracked directory. The dev DB has empty orphan tables `moulds`, `mould_events` from a discarded migration [DB-RO].
- Missing: mould master, cavities active/total, shot counter, mould life, mould ↔ machine/product compatibility, mould on each production entry, mould changes.
- Blocks: production orders (allocation), scheduling, maintenance, process sheets.
- Next: Roadmap Phase 3 (no owner decision needed). Resolve the orphan tables first.

**6. Product & SKU — ✅**
- Implemented: product master with unique code and SKU per company, stock, reorder fields, cost roll-up; opening stock recorded as an `OPENING` movement.
- Frontend: `/products`, `/product-entry[/:id]` (`forms/ProductDetailsInputForm.tsx`; stock field locked on edit).
- Backend: `products` (`/product` CRUD + `POST /product/cost-preview`), `product-cost.service.ts`.
- DB: `Product`, `CustomerProduct`, `PackagingProductUsage`.
- Tests: `masters.e2e`, `integrity.e2e`, `stock-ledger.e2e` [TEST-PG]; `product-cost.service.spec` (5) [TEST-UNIT].
- Missing: HSN code (see #25); product variants as structured data; units other than pieces.

**7. BOM & recipes — ✅**
- Implemented: raw-material lines, component products (bottle = preform + cap), routing to machines/manual jobs, workflow steps; graph cycle detection (R6); topological multi-level re-costing (R7).
- Frontend: product form BOM sections; `/manualjobs`, `/manualjob-entry`.
- Backend: `products`, `manual-jobs` (`/manualjob`).
- DB: `ProductRawMaterial`, `ProductComponent`, `ProductMachine`, `ProductManualJob`, `ProductWorkflowStep`, `ManualJob*`.
- Tests: `integrity.e2e` › bill of materials (resin → preform → bottle → 12-pack) [TEST-PG]; `product-cost.service.spec` [TEST-UNIT].
- Missing: BOM versions/effective dates; scrap allowance in BOM quantity; packaging in standard cost (D4).

**8. Material master — ✅**
- Implemented: raw and packaging materials, codes, UOM, price, last purchase price, reorder/safety stock; deletion blocked while receipts exist; row lock before edit (R3).
- Frontend: `/rawmaterial`, `/rawmaterial-entry[/:id]`, `/packaging`, `/packaginrawmaterial-entry[/:id]` (`forms/MaterialForm.tsx`).
- Backend: `materials/materials.controllers.ts` (`/rawmaterial`, `/rawmaterial/low-stock`, `/packaging-materials`).
- DB: `RawMaterial`, `PackagingMaterial`.
- Tests: `masters.e2e`, `integrity.e2e` › stock (8 receipts racing 8 edits), › master data [TEST-PG].
- Missing: unit conversions (GRN in another unit is refused, R8); alternate suppliers per material.

**9. Inventory & warehouse — 🟧**
- Implemented: append-only stock movement ledger (D6) recording receipt, production issue/output/reversal, delivery, adjustment and opening movements in the same transaction as the balance change; stock card per item; counted adjustment with mandatory reason, audited; reconciliation (balance = Σ movements); valuation, reorder, days-of-cover analytics.
- Frontend: `pages/InventoryPage.tsx` `/inventory` (shows reconciliation mismatches), `pages/StockCardPage.tsx` `/inventory/:type/:id` (stock card + count).
- Backend: `inventory` (`GET /inventory/movements`, `GET /inventory/reconciliation`, `POST /inventory/adjustments` with `inventory.edit`); `inventory/stock-ledger.ts` `recordMovements()`; callers in `stock-intake`, `product-production`, `orders/order-finance.service.ts`, `masters/master-crud.service.ts`.
- DB: `StockMovement` (`20261118120000_stock_movements`: forced RLS, append-only trigger, `neuraops_app` SELECT/INSERT only, opening rows inserted before RLS).
- Tests: `stock-ledger.e2e` (9) incl. "movements cannot be changed or deleted, even by the database owner" and "every balance equals the sum of its movements" [TEST-PG].
- Missing: warehouses/bins and transfers; batch-level stock; quarantine stock; multi-item count sheets; stock valuation history; **migration not applied to the dev DB** [DB-RO].
- Known caveat: `PUT /rawmaterial/:id` etc. still accept a direct stock change via the API (recorded as an `ADJUSTMENT` with the generic reason "Changed on the master record", and audited). The UI locks the field. [CODE]
- Next: apply the migration on dev (with backup + approval); Phase 2 count sheets.

**10. Procurement & purchase orders — ⬜**
- Implemented: nothing. Replenishment report suggests what to order [CODE].
- Missing: requisition → PO → approval → receipt against PO (partial) → PO status → purchase return.
- Depends on: Phase 1 (done). No owner decision needed.
- Next: Roadmap Phase 5.

**11. Goods receipt — ✅**
- Implemented: GRN with batch, expiry, supplier, price, GST; stock up under row lock; `lastPurchasePrice` updated; purchase ledger (payable) opened with the supplier's credit days; unit must equal the material's stock unit (R8); receipt movement recorded; GRN number via `nextNumber`.
- Frontend: `/rawmaterialstock-entry` (`forms/RawMaterialStockInputForm.tsx`), `/stock-intake`.
- Backend: `stock-intake` (`GET/POST /rawmaterialstock`).
- DB: `StockIntake`, `PurchaseLedger`, `PurchaseLedgerItem`.
- Tests: `operations.e2e` › stock intake (GRN); `integrity.e2e` › GRN unit; `stock-ledger.e2e` › receipt [TEST-PG].
- Missing: **GRN reversal / purchase return** (a mis-keyed GRN can only be corrected by a stock count, which leaves the payable unchanged); receipt against PO; inspection hold (#12).
- Next: GRN reversal belongs in Phase 5.

**12. Material inspection — ⬜**
- Implemented: `testingRequirements` field on materials; `qualityCheckRequired`/`inspectionCriteria` fields on products. No logic uses them.
- Missing: inspection on receipt, quarantine stock, release/reject.
- Depends on: Phase 1 (done), D3 (quarantine model shared with returns).
- Next: Roadmap Phase 6.

**13. Production planning — ⬜**
- Implemented: capacity/requirement estimates inside reports only.
- Missing: production orders created from sales demand, BOM explosion vs stock (MRP), shortages → requisitions.
- Blocked by: **D8** (one entry or two), Phase 3 (moulds).
- Next: Roadmap Phase 4 after D8.

**14. Production scheduling — ⬜**
- Missing: machine/mould calendar, sequencing, changeover planning.
- Depends on: Phases 3 and 4.

**15. Production execution — 🟧**
- Implemented: machine entries (per machine/day/shift/product: time, units, scrap, rework → OEE, server-calculated, sums not averages); product entries (consume BOM materials and components, add good units, material cost at time of entry, refuse negative stock, deletion reverses every movement and is audited); duplicate and >24 h rules under an advisory lock (R9).
- Frontend: `pages/ProductionPage.tsx` `/production`; `/production-entry` (`ProductionInputForm.tsx`); `/productproduction-entry` (`ProductProductionInputForm.tsx`). Machine entries cannot be edited in the UI (API supports `PUT /production/:id`).
- Backend: `production` (`/production`, `/production/batch`, `/summary`, `/latest`, `/machineaverage`), `production/oee.ts`, `production.rules.ts`; `product-production` (`/productproduction`, `/batch`, `/estimated`, `/actual`, `/productproductionusage`).
- DB: `Production`, `ProductProduction`, `ProductProductionMaterial`, `ProductProductionComponent`.
- Tests: `operations.e2e` › machine production (OEE), › product production; `integrity.e2e` › production; `stock-ledger.e2e` [TEST-PG]; `oee.spec` (6), `product-production.rules.spec` (2) [TEST-UNIT].
- Missing: execution against a production order; single entry (D8); downtime events with reasons; operator/labour hours; mould on entry.
- Blocked by: D8, Phase 3, Phase 4.

**16. Shift management — 🟧**
- Implemented: `Shift` enum on entries; used in OEE grouping, the shift performance report and the duplicate rule.
- Missing: shift definitions (times, breaks), crews/operators, attendance, shift handover notes.
- Next: small slice; can be folded into Phase 4.

**17. Machine parameter monitoring — ⬜** · **18. Injection-moulding process management — ⬜**
- Implemented: nothing in code. `src/modules/process/` is empty. Dev DB has empty orphan tables `parameter_configs`, `parameter_config_versions`, `parameter_measurements`, `parameter_alerts`, `custom_parameters`, `company_parameter_bundles`, `process_settings` [DB-RO].
- Missing: process sheets (setpoints per product/mould/machine: barrel zones, injection/hold pressure, speeds, cooling, cushion), shift readings, limits, alerts, SPC.
- Depends on: Phase 3. Next: Roadmap Phase 9.

**19. Quality management — 🟧**
- Implemented: scrap and rework counts on both entry types; quality report (source stated; machine-entry figure shown when it differs, R17); first-pass yield KPI; "Quality Issue" credit-note reason.
- Tests: `intelligence-reconciliation.e2e` (quality rate) [TEST-PG].
- Missing: inspection plans, in-process inspections, defect codes, hold/quarantine, release/scrap, NCR/CAPA, customer complaints.
- Blocked by: D3 (quarantine), D1 (headline OEE quality definition). Next: Phase 6.

**20. Rejection & rework — 🟧**
- Implemented: scrap units consume material; rework units counted (treated as good for OEE — D1).
- Missing: defect reason codes, rework disposition and re-inspection, regrind tracking (important for PET: regrind % back into the hopper).
- Next: Phase 6.

**21. Batch & lot traceability — ⬜**
- Implemented: `StockIntake.batchNumber` and `expiryDate`; inventory-ageing report estimates ageing from GRNs.
- Missing: batch stock, batch consumed per production entry, finished-goods lot, lot on delivery, forward/backward trace, expiry enforcement.
- Depends on: Phase 1 (done), Phase 6. Next: Phase 7.

**22. Maintenance — ⬜**
- Implemented: `lastMaintenanceDate`, `nextScheduledMaintenanceDate`, typed `mtbf`/`mttr` on `Machine`; a "maintenance" dashboard alert.
- Missing: preventive plans, breakdown and preventive work orders, spares, downtime events, MTBF/MTTR calculated from events, mould maintenance.
- Depends on: Phase 3. Next: Phase 8.

**23. Sales & customers — 🟧**
- Implemented: customers with credit terms; orders with GST, credit period, advance; status and financial status derived (`orders/order.model.ts`); cancellation of the undelivered part (audited); payments and credit notes on order and ledger together; customer insights and churn.
- Frontend: `pages/OrdersPages.tsx` `/ordermanagement`, `/orderupdate`, `/in-progressorders`, `/completedorders`, `/orders/:orderId`; `/customerinsights`; `/businesscustomers`, `/businesscustomer-entry[/:id]`.
- Backend: `orders` (`/orders`, `/orders/:id/payments`, `/orders/:id/credit-notes`, `/orders/cancel/:id`, `/orders/deliver/:id`, `/orders/bulk-deliver`, metrics), `customers` (`/businessCustomer`).
- DB: `BusinessCustomer`, `Order`, `OrderPayment`, `OrderCreditNote`.
- Tests: `operations.e2e` › orders… (7) and concurrency; `integrity.e2e` › orders and invoices [TEST-PG]; `order.model.spec` (15) [TEST-UNIT].
- Missing: **multi-line orders**, quotations, price lists/contracts, customer PO reference, sales returns to stock (D3), D2 status.
- Blocked by: D2, D3.

**24. Dispatch & delivery — ✅**
- Implemented: delivery consumes finished goods and whole packaging packages under locks; raises a tax invoice per delivery; delivery charge on the final invoice; whole units only; review dialog before posting (R18); delivery date ≥ order date for new orders.
- Frontend: order update page with review dialog.
- Backend: `PUT /orders/deliver/:id`, `PUT /orders/bulk-deliver` (`order-finance.service.ts`).
- DB: `OrderDelivery`, `Invoice`, `InvoiceItem`, `StockMovement`.
- Tests: `operations.e2e` (incl. "simultaneous deliveries of the last units: exactly one succeeds"); `stock-ledger.e2e` › delivery [TEST-PG].
- Missing: delivery challan, vehicle/LR/transporter details, e-way bill, undo (reverse via credit note + count).

**25. Invoicing — 🟧**
- Implemented: invoice per delivery, company prefix and numbering basis, `nextInvoiceNumber` (numeric max, past padding: R15); status follows money (Paid only when settled; Cancelled/Draft refused → credit note; audited: R4/D7); printable invoice.
- Frontend: `pages/FinancePages.tsx` `/invoices`, `/invoicedetails/:id`.
- Backend: `ledgers/invoices.service.ts` (`/financial/invoice`, `PUT /financial/invoice/:id/status`).
- Tests: `integrity.e2e` › "an invoice cannot be marked Paid while money is pending, nor Cancelled", › "keeps counting past the padding" [TEST-PG]; `numbering.spec` [TEST-UNIT].
- Missing (**compliance**): IGST for inter-state supply; place of supply and customer state; HSN code per item; stored CGST/SGST/IGST split; credit-note documents with their own numbers; e-invoice (IRN/QR) where turnover requires it.
- Next: GST correctness slice (recommended task #2 in §14).

**26. Financial management — 🟧**
- Implemented: monthly finance record (11 cost lines), COGS = opening FG + production cost − closing FG, gross/net profit, break-even, inventory turnover; "Fill from system data" pre-fill; financial overview (receivables, advances, unbilled value, payables).
- Frontend: `/finance` (`forms/FinanceForm.tsx`), `/financialdashboard`, `/ledgermanagement`.
- Backend: `finance` (`/finance`, `/finance/suggest`, `/finance/latest`), `ledgers` (`/financial/overview`).
- Tests: `operations.e2e` › finance [TEST-PG]; `finance.calc.spec` (3) [TEST-UNIT].
- Missing: general ledger / journals, GST return data (GSTR-1/3B), TDS, bank reconciliation, expense booking, Tally/accounting export.
- Blocked by: D4, D5; **scope question** (full accounting vs export to Tally) — not yet in the decision register.

**27. Product costing — 🟧**
- Implemented: standard cost = BOM material at master price + components + manual labour/machine/overhead per unit; multi-level re-cost on price change; product cost sheet, purchase price variance and profitability reports.
- Tests: `integrity.e2e` › bill of materials [TEST-PG]; `product-cost.service.spec` [TEST-UNIT].
- Missing: packaging in standard cost, scrap allowance, machine-hour rate × cycle time, weighted-average material cost, actual cost per production order.
- Blocked by: D4.

**28. Supplier management — ✅**
- Implemented: supplier master (GSTIN unique per company, credit days); deletion blocked while GRNs or payables exist, checked by id (R13); supplier scorecard report.
- Frontend: `/suppliers`, `/supplier-entry[/:id]`. Backend: `suppliers` (`/suppliers`). DB: `Supplier`.
- Tests: `integrity.e2e` › master data; `masters.e2e` [TEST-PG].
- Missing: approved-supplier list per material, supplier quality rating from inspections (needs #12), supplier delivery performance (needs POs).

**29. Customer & supplier ledgers — ✅**
- Implemented: sales ledger per order kept equal to the order; receivable = invoiced − received − non-refund credits (`ledgers/receivables.ts`), FIFO ageing by invoice due date; advances and unbilled value separate; purchase ledger with payments capped and row-locked.
- Frontend: `/ledgermanagement`, `/financialdashboard`. Backend: `/financial/sales-ledger*`, `/financial/purchase-ledger*`, `/financial/overview`.
- DB: `SalesLedger`, `SalesLedgerPayment`, `SalesLedgerAdjustment`, `PurchaseLedger`, `PurchasePayment`.
- Tests: `integrity.e2e` › receivables (4), refund test; `operations.e2e` › payables [TEST-PG]; `receivables.spec` (7) [TEST-UNIT].
- Missing: customer statements (PDF), supplier debit notes, TDS.

**30. Energy monitoring — ⬜**
- Implemented: `Machine.energyConsumptionPerUnit`, `totalEnergyCostPerMonth` fields; an *estimated* kWh KPI.
- Missing: meter readings per machine/shift, kWh per kg, energy cost allocation. Next: Phase 9.

**31. Notifications & alerts — 🟧**
- Implemented: dashboard alerts (low stock raw/product, delivery late, payment overdue on invoiced amounts only (R2), maintenance due) computed on each request; transactional emails with delivery status.
- Missing: stored alerts, acknowledgement/assignment, email/WhatsApp alert delivery, user preferences.

**32. Reports & analytics — 🟨**
- Implemented: 20 reports built out of 46 catalogued (`intelligence/catalog/report-catalog.ts`; the other 26 declare their `missingInputs`), CSV export with formula-injection protection, KPI registry, data-quality checks.
- Tests: `intelligence-reconciliation.e2e` (10 reports vs operational data), `intelligence.e2e` (7) [TEST-PG]; `intelligence.spec` (27) [TEST-UNIT] for the other 10.
- Missing: e2e reconciliation for 10 reports; 26 reports that need data the system does not collect.

**33. Audit logs — ✅**
- Implemented: append-only `audit_logs` (trigger); platform, company and ERP events: `order.cancelled`, `order.credit_note_added`, `invoice.status_changed`, `inventory.stock_adjusted`, `production.machine_entry_deleted`, `production.product_entry_deleted`, auth, roles, invitations, company settings; secrets scrubbed.
- Frontend: `/settings/audit`, `/super-admin/audit-logs`. Backend: `audit/audit.service.ts`, `GET /company/audit-logs`, `GET /platform/audit-logs`.
- Tests: `integrity.e2e` audit assertions; `stock-ledger.e2e` (count audited) [TEST-PG].
- Gaps [CODE]: **not audited** — material/product price edits (which re-cost every product above), BOM edits, payments recorded on orders and purchase ledgers, GRN creation, monthly finance edits, master-data deletions. GRNs, deliveries and production are traceable through their own documents and the stock ledger, but price and payment changes have no who/when record.

**34. System settings — ✅**
- Implemented: company profile, GSTIN, logo, invoice prefix and year basis, module requests.
- Frontend: `/settings/company`, `/settings/modules`, `/onboarding`. Backend: `GET/PUT /company`, `/company/modules`, `/company/module-requests`.
- Tests: `onboarding.e2e` [TEST-PG].
- Missing: configurable units/currency (INR and the `Uom` enum are fixed), shift definitions, numbering for GRN/order series.

**35. Integrations & automation — 🟧**
- Implemented: Resend email with Svix-signed delivery webhooks processed once.
- Missing: Tally/accounting export, GST e-invoice/e-way bill APIs, machine data (OPC-UA/MQTT), bulk import of master data, public API keys/webhooks.

---

## 5. Completed functionality (verified)

All items below are **[TEST-PG]** unless marked.

- **Multi-tenancy:** four isolation layers; cross-company read/write/delete/reference attempts refused; no tenant leak across 200 pooled requests; DB rejects cross-company rows on its own.
- **Onboarding and entitlements:** company → admin invitation → onboarding → module request → approval → active; effective access = active company + active module + approved entitlement + permission.
- **Authentication:** Argon2id; equal-timing login; lockout after 5 failures; rotating refresh token in httpOnly cookie + CSRF header; reuse of a rotated token revokes the session family; token version revokes all sessions.
- **Goods receipt → stock → payable** with unit check and receipt movement.
- **Product entry → BOM consumption → finished goods**, negative stock refused, deletion reverses movements.
- **Machine entry → OEE** (sums, performance capped at 100%), duplicate and >24 h refused.
- **Order → delivery → invoice → payment/credit note → ledger**, with concurrency (last units delivered once) and numbering past padding.
- **Receivables on invoiced basis** with advances and unbilled value separate.
- **Stock movement ledger, stock card, counted adjustment, reconciliation**, append-only even for the DB owner.
- **Multi-level BOM costing** with cycle detection.
- **10 management reports reconciled** with operational data.
- **Monthly P&L** maths ([TEST-UNIT] `finance.calc.spec` + `operations.e2e`).
- **Infrastructure:** readiness check, request ids, graceful shutdown (`platform.e2e`); backup/restore round trip ([DOC] — scripts exist, not re-run today).

## 6. Partially implemented functionality

| Area | Exists | Outstanding |
|---|---|---|
| Inventory | Ledger, card, single-item count | Warehouses, transfers, batch stock, quarantine, count sheets, dev-DB migration |
| Production execution | Two separate entries | One entry (D8), production orders, downtime reasons, mould on entry |
| Shift | Enum on entries | Shift master, crews, attendance |
| Quality, rejection | Counts, report | Inspections, defect codes, hold/release, disposition |
| Sales | Single-product orders | Multi-line orders, quotations, returns (D3), cancelled status (D2) |
| Invoicing | Numbering, status rules | IGST, place of supply, HSN, credit-note documents, e-invoice |
| Finance | Manual monthly P&L | GL, GST returns, bank recon, Tally export |
| Costing | Standard cost | Packaging, hour rate, average cost (D4) |
| Notifications | Computed alerts | Stored, acknowledged, delivered alerts |
| Reports | 20 built | 10 need e2e reconciliation; 26 need new data |
| Integrations | Email | Accounting, GST portals, machines, import |

## 7. Completely missing functionality

Mould management · purchase orders and requisitions · purchase returns / GRN reversal · material inspection and quarantine · production orders and MRP · production scheduling · machine parameter monitoring · process sheets · batch/lot traceability · maintenance work orders · energy metering · sales returns to stock · multi-line orders · quotations · MFA · frontend automated tests.

---

## 8. Business-rule decision tracker (D1–D8)

Source: `docs/BUSINESS_RULE_DECISIONS.md` (dated 2026-11-18, newest). Code verified in this audit.

| # | Decision | Approval | Current implementation (verified) | Migrated | Tests | Remaining | Blocks |
|---|---|---|---|---|---|---|---|
| D1 | OEE quality and rework | 🟥 **awaiting owner** | `production/oee.ts:47,139`: quality = good ÷ total, rework counted as good; FPY = (good − rework) ÷ total reported separately | — | `oee.spec` (6) | Owner choice; if (c): add strict headline OEE + keep old as "OEE (rework accepted)"; migration to recompute stored `quality`/`oee` | Changing OEE; Quality phase headline metric |
| D2 | Cancelled order financial status | 🟥 **awaiting owner** | `orders/order.model.ts:249`: pending ≤ ₹0.50 → `FULLY_PAID`, so a fully cancelled unpaid order reads "Fully Paid". `FinancialStatus` enum has no `CANCELLED` | — | none for this case | New enum value + migration relabelling rows + report updates | Correct collection-rate reports |
| D3 | Sales returns | 🟥 **awaiting owner** | A `RETURN` credit note reduces the receivable; no stock movement is recorded (`recordMovements` is only called for deliveries in `order-finance.service.ts:523`) | — | none | Quarantine stock model, return receipt, inspection → release/scrap | Sales returns, Phase 6 quarantine design |
| D4 | Costing methodology | 🟥 **awaiting owner** | Standard cost at master `pricePerUnit`; GRN updates `lastPurchasePrice` only; labour/machine/overhead typed per unit; packaging and scrap allowance not in standard cost | — | `product-cost.service.spec`, `integrity.e2e` › BOM | Average cost, hour rate, packaging in cost | Phase 10; accurate profitability |
| D5 | Financial precision | 🟥 **awaiting owner** | All money and quantities are `double precision` (incl. the new `stock_movements.quantity`); `round2`/`round4`; ₹0.50 settle tolerance | — | — | Dry run on a production copy, backup, migration to `numeric(14,2)`/`numeric(14,4)`, reconciliation | Phase 11 |
| D6 | Stock movement ledger | 🟩 approved | **Implemented** (see #9). Every stock-changing path records a movement in the same transaction; opening movements from existing balances | ✅ test DB; ⬜ **dev DB** (table absent [DB-RO]); production: no production DB known | `stock-ledger.e2e` (9) | Apply on dev after backup; count sheets (Phase 2); API docs | Phases 2, 6, 7; D3; D4(c) |
| D7 | Invoice cancellation | 🟩 approved | `ledgers/invoices.service.ts:93-113`: Cancelled/Draft refused with "add a credit note"; Paid only when settled; audited. Declared as an intentional legacy difference in `test/regression/run.ts` | n/a (no schema change) | `integrity.e2e` › "an invoice cannot be marked Paid while money is pending, nor Cancelled" | Credit-note *documents* with numbers (not required by D7) | — |
| D8 | Machine entry vs product entry | 🟥 **awaiting owner** | Two independent entries (`production`, `product-production`); can disagree; Quality report and data-quality page flag the gap | — | `intelligence-reconciliation.e2e` shows the difference is explained | Unified entry; link historical pairs | **Phase 4 (production orders)**, Phase 3 integration of mould on entry |

**Questions not yet in the register (raised by this audit, for the owner):**
- **GST place of supply.** Fixing IGST is a legal requirement, not a policy choice. The owner should still decide how existing invoices are handled (leave as issued; report differences; never rewrite issued invoices) and whether HSN is mandatory on products.
- **Accounting scope.** Should NeuraOps become a full accounting system (GL, GST returns), or export to Tally/another package? This decides what "Financial management complete" means.
- **Multi-line sales orders.** This changes the order, ledger and invoice models, and how historical single-line orders map.

---

## 9. Order-to-intelligence workflow assessment

| Transition | State | How it happens today | Tests |
|---|---|---|---|
| Customer order | ✅ system | `POST /orders` | `operations.e2e` |
| → Production planning | ⬜ missing | **Spreadsheet / supervisor** | — |
| → Material requirements | 🟧 report only | Replenishment / capacity reports estimate | fixture |
| → Material availability | 🟧 manual | Stock visible; no reservation against orders | — |
| → Procurement | ⬜ missing | **Phone / email / spreadsheet PO** | — |
| → Goods receipt | ✅ system | GRN | `operations.e2e`, `stock-ledger.e2e` |
| → Material inspection | ⬜ missing | **Paper**; goods are usable immediately | — |
| → Inventory | ✅ system | Balance + ledger | `stock-ledger.e2e` |
| → Machine & mould allocation | ⬜ missing | **Supervisor / whiteboard** | — |
| → Production execution | 🟧 double entry | Machine entry + product entry | `operations.e2e` |
| → Parameter monitoring | ⬜ missing | **Paper process sheets** | — |
| → Quality inspection | ⬜ missing | **Paper**; counts typed afterwards | — |
| → Rejection / rework | 🟧 counts | Scrap/rework numbers | `operations.e2e` |
| → Finished goods | ✅ system | Product entry adds good units | `stock-ledger.e2e` |
| → Costing | 🟧 standard | Master prices | `integrity.e2e` |
| → Dispatch | ✅ system | Delivery | `operations.e2e` |
| → Invoice | 🟧 | Raised automatically; **GST split wrong for inter-state** | `integrity.e2e` |
| → Payment | ✅ system | Order payments/credit notes | `operations.e2e`, `integrity.e2e` |
| → Financial reporting | 🟧 | Monthly P&L partly typed in | `operations.e2e` |
| → Manufacturing intelligence | 🟨 | 20 reports | 10 reconciled |

**Where wrong data can be produced today**

| Risk | Area | Mechanism |
|---|---|---|
| High | Tax | Inter-state invoices show CGST/SGST instead of IGST; no HSN |
| High | Stock | A mis-keyed GRN cannot be reversed; the payable remains while stock is corrected by a count |
| High | Production | Output typed twice; OEE (machine entries) and stock (product entries) can disagree (D8) |
| Medium | Quality | Good units become saleable immediately; no hold or inspection |
| Medium | Cost/margin | Packaging not in product cost → margins overstated (D4) |
| Medium | Reports | Cancelled unpaid orders count as "Fully Paid" (D2) |
| Medium | Stock | Returned goods never re-enter stock (D3); handled by manual counts |
| Low | Money | Floating-point storage (D5), mitigated by rounding and tolerance |
| Low | Audit | Price and payment edits leave no who/when record |

---

## 10. Technical and security findings

### Verified controls (code read + passing PostgreSQL tests)
Tenant isolation (4 layers, fails closed) · deny-by-default authorisation with route-coverage test · Argon2id, equal timing, lockout · refresh rotation with reuse detection and family revocation · CSRF header on cookie-authenticated refresh/logout (`auth.controller.ts`) · row locks on all stock rows, sorted to avoid deadlocks · advisory-locked numbering with numeric max · append-only `audit_logs` and `stock_movements` (owner cannot update/delete) · Helmet, CORS allow-list, 1 MB body limit, rate limiting, request ids · CSV formula-injection guard · production boot refuses RLS-bypassing roles and missing secrets.

### Findings

| # | Finding | Severity | Evidence | Status |
|---|---|---|---|---|
| A1 | GST always CGST+SGST; no IGST, place of supply or HSN | **High (compliance)** | `FinancePages.tsx:368-374`; `Invoice` has one `tax`; no HSN/IGST in schema [CODE] | **New**, open |
| A2 | Dev DB lacks `stock_movements`; every stock-moving action fails there | **High (operational, dev only)** | `_prisma_migrations` and `to_regclass` [DB-RO] | Documented; open. Orphan tables confirmed empty today |
| A3 | Branch never pushed; CI never executed; Docker images never run | Medium | `git` (no upstream; 16 commits ahead) | **New**, open |
| A4 | No frontend automated tests; no browser click-through | Medium | No test runner in `Frontend/package.json` | Open |
| A5 | Audit gaps: price/BOM edits, payments, GRN creation, finance edits, deletions | Medium | Audit actions grep [CODE] | **New**, open |
| A6 | No MFA | Medium | No MFA code in `auth` [CODE] | Open (S6) |
| A7 | No Content-Security-Policy | Medium | `Frontend/nginx.conf` has no CSP header [CODE] | Open (S8) |
| A8 | API still accepts a direct stock change on master `PUT` (generic reason) | Low | `master-crud.service.ts` `recordStockEdit` [CODE] | **New**, open |
| A9 | `pg` "concurrent client.query" deprecation during e2e | Low | e2e output | **New**; breaks on `pg@9` |
| A10 | Lists load every company record; no server paging | Low now / Medium at scale | No `take/skip` in list services [CODE] | Documented; open |
| A11 | Each standalone tenant query is a 2-statement batch transaction (`set_config` + query) | Low (performance, unmeasured) | `prisma.service.ts:128` | Design choice; not measured |
| A12 | `stock_movements.item_id` has no FK | Info | By design (history survives item deletion); rows written only from locked items | Accepted |
| A13 | Main web bundle 571 kB, no route code-splitting | Low | [DOC] `KNOWN_LIMITATIONS.md` | Open |
| A14 | No error tracker or log shipping | Low | [DOC] | Open |

**Not verified in this audit:** load/performance under realistic volumes; backup/restore round trip (scripts exist; documented as tested); Docker runtime; email delivery through Resend; real browser behaviour.

### Documentation found outdated or contradictory

| Document | Problem | Newer source |
|---|---|---|
| `AUDIT_REPORT.md` summary table | Says **164** e2e; actual and its own update note say **186** | Test run today: 186 |
| `AUDIT_REPORT.md` §1 / §4.6 / Gaps | "No stock movement ledger", "No Dockerfile or CI" | Its update note, `REMEDIATION_LOG.md` R22–R25 |
| `API_DOCUMENTATION.md` | Missing `/inventory/movements`, `/inventory/reconciliation`, `/inventory/adjustments` and `/health/ready` | Controllers; Swagger at `/api/docs` is generated from code and is current |
| `MANUFACTURING_INTELLIGENCE.md` (2026-11-16) | Lists "stock adjustments with reasons and physical counts" as missing | Built in `06b94d7` |
| `docs/MODULE_COMPLETENESS_MATRIX.md` | 8 ratings (see §4.2); invoicing ✅ despite missing IGST | This report |
| `CLAUDE.md` / memory | "Orphan migration folder is empty" — still true; orphan tables now confirmed **empty** | [DB-RO] today |
| `Backend/README.md` | "PostgreSQL ≥ 14"; root `README.md` says "PostgreSQL 16" | Minor; both work |

---

## 11. Development roadmap

Each phase is a vertical slice: **Database → Business rules → Backend API → Frontend → Permissions → Audit → Tests → Documentation.** A phase is done only when every layer is done and an e2e test on PostgreSQL proves its workflow.

| # | Phase | Status | Depends on | Owner approval |
|---|---|---|---|---|
| 1 | Stock movement ledger | 🟨 built and tested; **not deployed to dev DB** | — | D6 approved; backup + approval to fix dev DB |
| 2 | Physical stock count | 🟧 single-item count only | 1 | No |
| 3 | Mould management | ⬜ | — (resolve orphan tables) | No |
| 4 | Production orders | ⬜ | 1, 3, **D8** | **D8** |
| 5 | Purchase orders (+ GRN reversal, purchase returns) | ⬜ | 1 | No |
| 6 | Quality management | ⬜ | 1, **D3** (and D1 for headline OEE) | **D3**, D1 |
| 7 | Batch traceability | ⬜ | 1, 6 | No (FIFO valuation would need D4) |
| 8 | Maintenance | ⬜ | 3 | No |
| 9 | Process parameters & energy | ⬜ | 3 | No |
| 10 | Costing upgrade | ⬜ | **D4** (packaging + hour rate could start earlier as additive) | **D4** |
| 11 | Financial precision migration | ⬜ | **D5**; best after 10 | **D5** |
| — | **Proposed insert: GST invoice correctness** | ⬜ | — | Confirm approach for issued invoices |

### Phase 1 — Stock movement ledger (🟨)
- Completed: `StockMovement` model + migration (RLS, append-only, grants, opening rows); `recordMovements()` called by GRN, product entry (issue/output), product entry deletion (reversal), delivery, counted adjustment, master create (opening) and master stock edit (adjustment); stock card, reconciliation, count UI; 9 e2e tests; seed run (393 movements, 0 mismatches) and migration on a copy of dev data (14 items, 0 mismatches) [DOC].
- Remaining: back up and resolve the dev DB orphan migration, then apply `20261118120000_stock_movements` (needs owner approval); update `API_DOCUMENTATION.md`; decide whether API-level stock edits on master `PUT` should be refused (A8); click-through.
- DoD: migration applied on every live database with 0 reconciliation mismatches; docs updated.

### Phase 2 — Physical stock count (🟧)
- Completed: single-item counted adjustment with reason, audited.
- DB: `StockCount` (number, date, status Draft/Counting/Review/Posted, scope), `StockCountLine` (item, system qty at freeze, counted qty, variance qty/value, reason).
- Rules: freeze snapshot; movements during counting handled (compare at post); variance approval above a threshold; post = one `ADJUSTMENT` per line referencing the count; numbering via `nextNumber`.
- API: create/list/get count, enter lines, submit, approve, post (`inventory.edit` / new `inventory.approve`).
- Frontend: count sheet (printable), entry grid, variance review.
- Audit: post and approve. Tests: e2e post → balances = counted; concurrent movement during count; RLS.
- DoD: storekeeper counts a whole location in one document; ledger reconciles after posting.

### Phase 3 — Mould management (⬜)
- Pre-step: back up, then drop the orphan objects on dev (11 empty tables `moulds`, `mould_events`, `parameter_*`, `process_settings`, `kpi_results`, `kpi_settings`, `custom_parameters`, `company_parameter_bundles`; 21 extra `machines` columns such as `clamping_force`, `screw_diameter`, `barrel_zones`; `productions.mould_code`) and the orphan `_prisma_migrations` rows (owner approval). Some of those machine columns (tonnage, shot weight, platen/tie-bar sizes) are worth re-adding deliberately in Phase 3 for mould–machine compatibility.
- DB: `Mould` (code, product(s), cavities total/active, shot counter, life shots, status, location), `MouldMachine` compatibility, `MouldEvent` (mount/unmount/repair, cavity blocked), `mould_id` on production entries (nullable for history).
- Rules: performance uses active cavities; shot counter = units ÷ active cavities; life alerts; one mould mounted per machine at a time.
- API/UI: mould master, compatibility, mount/unmount, mould on entry form.
- Tests: e2e shot counting, active-cavity OEE, compatibility refusal, RLS. Docs: KPI definitions.
- DoD: OEE and capacity use the mould's active cavities; mould life visible.

### Phase 4 — Production orders (⬜, blocked by D8)
- DB: `ProductionOrder` (number, product, qty, due, status, sales order link(s), machine, mould, planned start/end); entries reference the order.
- Rules: BOM explosion vs available stock; material reservation (optional); status from entries; over-production tolerance; D8 decides whether one entry moves both time and stock.
- API/UI: create from sales demand, material check, release, progress, close.
- Tests: order → entries → stock → completion; shortages; concurrency.
- DoD: every production entry belongs to an order; plan-vs-actual report is built.

### Phase 5 — Purchase orders (⬜)
- DB: `PurchaseRequisition`, `PurchaseOrder`, `PurchaseOrderLine`; `StockIntake.purchaseOrderLineId`; `PurchaseReturn`.
- Rules: approval limits; receipt ≤ open qty (+ tolerance); PO status from receipts; GRN reversal = reversing movement + payable reduction (audited); price variance at receipt.
- API/UI: requisition from shortages/replenishment, PO approve/print/email, receive against PO, return.
- Tests: partial receipts, over-receipt refusal, reversal reconciles stock and payable.
- DoD: no GRN without a PO (configurable), and a wrong GRN can be reversed.

### Phase 6 — Quality management (⬜, blocked by D3)
- DB: stock status (`AVAILABLE`/`QUARANTINE`/`REJECTED`) or a separate quarantine balance; `Inspection`, `InspectionResult`, `DefectCode`, `Disposition`.
- Rules: receipt into quarantine when the material requires testing; release/reject moves; in-process inspection on entries; returns into quarantine (D3).
- Tests: quarantined stock cannot be consumed or delivered.
- DoD: untested goods cannot be used or shipped.

### Phase 7 — Batch traceability (⬜)
- DB: batch balance per item; batch on issue movements; FG lot per production entry; lot on delivery.
- Rules: FEFO/FIFO suggestion; expiry block.
- Tests: forward trace (resin batch → customers) and backward trace (delivery → resin batches).
- DoD: a quality engineer finds every affected delivery in one screen.

### Phase 8 — Maintenance (⬜)
- DB: `MaintenancePlan`, `WorkOrder`, `DowntimeEvent` (start, end, reason, planned/unplanned, machine, mould).
- Rules: MTBF/MTTR from events; downtime events feed OEE losses.
- DoD: MTBF/MTTR are calculated, not typed.

### Phase 9 — Process parameters & energy (⬜)
- DB: `ProcessSheet` (+ versions), `ParameterReading`, `EnergyReading`.
- Rules: limits → alerts; kWh per kg.
- DoD: out-of-window readings raise stored alerts.

### Phase 10 — Costing upgrade (⬜, blocked by D4)
- Additive parts that change no history (could start before D4 with approval of the approach): packaging in standard cost, machine-hour rate × cycle time.
- Policy part (D4): weighted-average material cost from GRNs.

### Phase 11 — Financial precision (⬜, blocked by D5)
- Dry run on a production copy; backup; one migration to `numeric(14,2)`/`numeric(14,4)` including `stock_movements`; reconciliation report before/after; Prisma `Decimal` handling across services.

**Suggested order:** Phase 1 close-out → GST correctness → Phase 2 → Phase 3 → Phase 5 → (after D8) Phase 4 → (after D3) Phase 6 → Phase 7 → Phase 8 → Phase 9 → (after D4) Phase 10 → (after D5) Phase 11.

---

## 12. Dependencies and blockers

| Blocker | Blocks | Who |
|---|---|---|
| D8 decision | Phase 4 production orders, single production entry | Owner |
| D3 decision | Phase 6 quarantine and sales returns | Owner |
| D1 decision | Headline OEE definition in Phase 6 | Owner |
| D4 decision | Phase 10 | Owner / accountant |
| D5 decision | Phase 11 | Owner |
| D2 decision | Cancelled financial status | Owner |
| Dev-DB orphan migration | Using the app locally; Phase 3 schema | Owner approval + backup |
| Accounting-scope question | Definition of done for #26 | Owner |
| Branch not merged/pushed | CI evidence, team visibility | Owner |

## 13. Critical risks

1. **Tax compliance:** wrong GST type on inter-state invoices; no HSN.
2. **Operational continuity on dev:** stock-moving actions fail on the dev DB until the ledger migration is applied.
3. **Unproven delivery pipeline:** CI never run; Docker never run; screens never clicked through; no frontend tests.
4. **Data consistency by design:** double production entry (D8); no GRN reversal; returns not restocked (D3).
5. **Shop-floor blind spots:** no quality hold, no traceability. In a recall, the plant cannot say which customers received a bad resin batch.
6. **Scale:** all lists unpaged; untested above demo volumes.

## 14. Recommended next five development tasks

1. **Close out Phase 1 safely (no code change):** with your approval, `backup.sh` the dev DB, remove the orphan objects (11 empty tables, 21 extra `machines` columns, `productions.mould_code`) and the orphan `_prisma_migrations` rows, apply `20261118120000_stock_movements`, and confirm `/inventory/reconciliation` shows 0 mismatches. Then push the branch so CI runs, and update `API_DOCUMENTATION.md`.
2. **GST invoice correctness:** company and customer state; place of supply; IGST vs CGST+SGST stored per invoice; HSN on products and invoice items; tests for intra- and inter-state invoices. Issued invoices are never rewritten.
3. **Phase 2: stock count sheets** (multi-item, freeze, variance review, post).
4. **Phase 3: mould management** (no decision needed; unblocks 4, 8, 9).
5. **Phase 5: purchase orders, with GRN reversal and purchase returns.**

In parallel (owner, not development): a decision session on **D8 and D3** first (they unblock Phases 4 and 6), then D1, D2, D4, D5, plus the accounting-scope and multi-line-order questions.

## 15. Definition of production-ready

NeuraOps can be called production-ready for a plastics injection-moulding plant only when **all** of the following are true:

**Correctness and compliance**
- [ ] GST invoices correct for intra- and inter-state supply, with HSN, proven by e2e tests.
- [ ] D1, D2, D3, D5 and D8 decided and implemented. D4 decided, with costing documented to finance users.
- [ ] Every stock change is in the ledger, and reconciliation shows 0 mismatches on every live database.
- [ ] GRN reversal/purchase return and sales return workflows exist (no stock or money fixed only by manual counts).

**Workflow completeness (minimum)**
- [ ] Production orders link demand to production (Phase 4).
- [ ] Purchase orders link purchasing to receipt (Phase 5).
- [ ] Quality hold: untested material and product cannot be consumed or shipped (Phase 6).
- [ ] Batch trace from resin lot to customer delivery (Phase 7).
- [ ] Mould master with active cavities used by OEE and capacity (Phase 3).

**Verification**
- [ ] CI green on the merged default branch, including e2e on PostgreSQL.
- [ ] Every report reconciled end to end (not fixture-only).
- [ ] Frontend: automated smoke tests of critical flows, plus a recorded browser click-through of every route in `docs/FRONTEND_ROUTE_AUDIT.md`.
- [ ] Load test at the largest expected tenant volume; server-side paging where needed.

**Security and operations**
- [ ] MFA for Company Admins and Super Admins; CSP on the web app.
- [ ] HTTPS termination; `COOKIE_SECURE`; Resend domain verified; webhook secret set.
- [ ] Scheduled off-host backups, with a restore tested monthly.
- [ ] Error tracking and log shipping with request ids.
- [ ] Docker images run in a staging environment that mirrors production; release and rollback rehearsed.
- [ ] Audit log covers price, BOM and payment changes.

**Documentation**
- [ ] `API_DOCUMENTATION.md`, `MODULE_COMPLETENESS_MATRIX.md`, `KNOWN_LIMITATIONS.md` and `Memory.md` agree with the code.

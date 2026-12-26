# Migration Plan — Express + MongoDB → NestJS + TypeScript + Prisma + PostgreSQL

> **History.** The application now runs on MongoDB again: see [docs/MONGODB.md](docs/MONGODB.md). Commands and database details below describe the PostgreSQL version.

Branch: `feat/best-practices` (created from `feature/erp-overhaul` @ `c9b432f`, clean tree).
Status: written **before** implementation (phase results added at the end of §10–11), from a full read of `Backend/` and the frontend API layer, plus captured responses from the running legacy server against a copy of the database (`neuraop_regression`).

---

## 1. Existing architecture overview

```
Frontend (React + Vite + axios)  ──HTTP JSON──▶  Backend (Express 4, CommonJS)  ──Mongoose 8──▶  MongoDB (db "neuraop")
  src/lib/api.ts  baseURL = VITE_API_URL ?? http://localhost:3000/api/v1
```

| Layer | Files | Notes |
|---|---|---|
| Entry | `app.js` | `dotenv`, `express-async-errors`, `cors({origin: CORS_ORIGIN or *})`, `express.json({limit:'1mb'})`, router at `/api/v1`, 404 + error middleware. `PORT` default 3000. |
| DB | `db/connect.js` | `mongoose.connect(MONGO_URI)` |
| Routes | `routes/index.js` | 106 routes, one router. `resource()` helper mounts list/create/get/update(PUT+PATCH)/delete. |
| Controllers | `controllers/*.js` | `crudFactory` (generic CRUD with `prepare`/`afterSave`/`beforeDelete` hooks), masters, production, productProduction, rawmaterialstock, order, customerInsights, financialController, finance, dashboard |
| Services | `services/*.js` | `productCost` (BOM costing), `inventory` (production consumption, GRN), `orderFinance` (orders, deliveries, invoices, payments, credit notes, cancellation), `metrics` (OEE aggregation) |
| Models | `models/*.js` | 15 Mongoose models; derived fields computed in `pre('validate')` hooks and virtuals |
| Errors | `errors/*`, `middleware/error-handler.js` | Every error → `{ message, fields? }`. Validation 400, duplicate key 409, CastError 400, custom errors with status, others 500. |
| Utils | `utils/helpers.js` | `round2`, `safeDiv`, date helpers, `nextNumber` (sequential doc numbers), `runInTransaction` (falls back to no transaction on standalone Mongo) |
| Seed | `scripts/seed.js` | Wipes ERP collections, replays 45 days of plant activity **through the real services** |

**Not present** (verified by reading every file): authentication, authorization, users, sessions, JWT, file uploads, email, SMS, cloud storage, payment gateways, background jobs, schedulers, WebSockets. `package.json` lists `bcryptjs`, `jsonwebtoken`, `fast-two-sms`, `helmet`, `express-rate-limit`, `xss-clean`, `joi`, `swagger-ui-express`, `yamljs`, `moment`, `rate-limiter` but **none of them are imported anywhere**.

## 2. Existing backend modules (business domains)

| Domain | Responsibilities |
|---|---|
| Master data | Machines, raw materials, packaging materials (+ product mapping), suppliers, business customers, manual jobs, products (BOM: raw materials by code, component products, machines by code, manual jobs, workflow) |
| Product costing | Material/production cost, suggested price, cycle time; re-costs dependants when a material price or component changes |
| Machine production | Daily per-machine entries; OEE calc (availability × performance × quality); summaries |
| Product production | Daily product output; consumes raw materials + components, adds finished stock; delete reverses stock |
| Stock intake (GRN) | Adds stock, sets last purchase price, opens purchase-ledger payable (due after supplier credit days); GRN numbering `GRN-YYYYMM-NNN` |
| Orders | Create (`SO-YYYY-NNNN`, sales ledger, advance), deliver (stock + packaging consumption, invoice `INV-YYYY-NNNN`), complete, cancel (credit note), payments, credit notes, bulk updates, analytics |
| Ledgers & invoices | Sales/purchase ledgers with payments, aging, overview; invoice listing and status |
| Monthly finance | One record per `YYYY-MM`, P&L calc, "suggest" from live data, inventory valuation at a date |
| Dashboard | Summary + inventory analytics (EOQ, days of cover, alerts) |

## 3. API endpoint inventory (all under `/api/v1`)

Response bodies are JSON. Unless noted, success is 200; create = 201. Errors: `{ message, fields? }`.

### 3.1 Generic resources (`resource(path)` → 6 routes each)

| Path | List key | Item key | Label | Sort | Populate | Hooks |
|---|---|---|---|---|---|---|
| `/machine` | `machines` | `machine` | Machine | `machineId` ↑ | – | delete blocked if production entries or product routing use it |
| `/rawmaterial` | `rawMaterials` | `rawMaterial` | Raw material | `rawMaterialCode` ↑ | – | lists normalised; after save re-costs products using it (+ their dependants); delete blocked by BOM / GRN |
| `/packaging-materials` | `materials` | `material` | Packaging material | `rawMaterialCode` ↑ | `productsUsedFor.productId` (productName, productId) | lists normalised; `productsUsedFor` cleaned |
| `/suppliers` | `suppliers` | `supplier` | Supplier | `supplierName` ↑ | – | `materialsSupplied` normalised; delete blocked by GRN |
| `/businessCustomer` | `customers` | `customer` | Customer | `customerName` ↑ | – | delete blocked by orders |
| `/manualjob` | `jobs` | `job` | Manual job | `jobName` ↑ | – | delete blocked by product routing |
| `/product` | `products` | `product` | Product | `productId` ↑ | components.productId, manualJobs.jobId | costs computed; workflow renumbered; after save re-costs dependants; delete blocked by orders / production / component use |

Routes per resource: `GET path` → `{[listKey], count}`, `POST path` → 201 `{message: "<Label> saved", [itemKey]}`, `GET path/:id` → `{[itemKey]}`, `PUT|PATCH path/:id` → `{message: "<Label> updated", [itemKey]}`, `DELETE path/:id` → `{message: "<Label> deleted"}`. (7 × 6 = 42 routes)

### 3.2 Other routes

| Method | Path | Response |
|---|---|---|
| GET | `/rawmaterial/low-stock` | `{ lowStockMaterials }` (stock ≤ reorder point) |
| POST | `/product/cost-preview` | `{ costs }` |
| GET | `/production?from&to&machineId` | `{ productions }` (product populated) |
| POST | `/production` | 201 `{ message, productionData }` |
| POST | `/production/batch` | 201 `{ message, productions }` all-or-nothing |
| PUT | `/production/:id` | `{ message, productionData }` |
| DELETE | `/production/:id` | `{ message }` |
| GET | `/production/summary?days` | `{ days, overall, trend, perMachine, latest, previous }` |
| GET | `/production/latest` | `{ latestProductions }` |
| GET | `/production/machineaverage` | `[ {machineId, ...oee} ]` |
| GET | `/productproduction?from&to&productId` | `{ productions }` |
| POST | `/productproduction` | 201 `{ message, productionData }` (moves stock) |
| POST | `/productproduction/batch` | 201 `{ message, productions }` |
| POST | `/productproduction/estimated` | `{ perProduct, estimatedMaterialUsage }` |
| POST | `/productproduction/actual` | `{ actualMaterialUsage }` |
| GET | `/productproduction/productproductionusage?days` | `{ days, rawMaterialUsage, dailyRawMaterialUsage }` |
| DELETE | `/productproduction/:id` | `{ message }` (reverses stock) |
| GET / POST | `/rawmaterialstock` | `{ stockEntries }` / 201 `{ message, stockEntry, purchaseLedger }` |
| GET / POST | `/orders` | `{ orders }` / 201 `{ success, message, order, ledger }` |
| GET | `/orders/in-progress`, `/orders/completed` | `{ orders }` |
| GET | `/orders/orders-by-product`, `/orders/orders-by-customer` | `{ orders }` (current-month aggregates) |
| GET | `/orders/status-metrics` | `{ ordersByStatus, metrics }` |
| GET | `/orders/in-progress-metrics` | `{ totalOrders, totalValue, delayedOrders, onTimeDeliveries }` |
| GET | `/orders/customer-insights` | `{ activeCustomers, totalCustomers, avgOrderQuantity, avgOrderValue, topCustomers }` |
| GET | `/orders/sales-pipeline` | `{ pipelineMetrics, totalPipelineValue, openValue }` |
| PUT | `/orders/bulk-deliver` | `{ success, message, summary }` all-or-nothing |
| PUT | `/orders/deliver/:id` | `{ message, order, invoice }` |
| PUT | `/orders/complete/:id` | `{ message, order }` |
| PUT | `/orders/cancel/:id` | `{ message, order }` |
| POST | `/orders/:id/payments` | 201 `{ message, order }` |
| POST | `/orders/:id/credit-notes` | 201 `{ message, order }` |
| GET | `/orders/customer/:id` | `[order]` (bare array) |
| GET | `/orders/:id` | `{ order, invoices }` |
| GET | `/customer-insights/churn` | churn stats |
| GET | `/customers/:id` | bare customer object |
| GET | `/financial/overview` | receivable/payable/aging/monthly/topDebtors |
| GET | `/financial/sales-ledger`, `/financial/sales-ledger/active` | `{ success, ledgers }` |
| POST | `/financial/sales-ledger` | 400 "Sales ledgers are created automatically with each order" |
| GET / PUT | `/financial/sales-ledger/:id` | `{ success, ledger }` / `{ success, message, ledger, order }` |
| GET / POST | `/financial/purchase-ledger` | `{ success, ledgers }` / 201 `{ success, ledger }` |
| GET / PUT | `/financial/purchase-ledger/:id` | `{ success, ledger }` (grn populated) / `{ success, message, ledger }` |
| GET | `/financial/invoice` | `{ success, invoices }` |
| POST | `/financial/invoice` | 400 "Invoices are raised automatically when a delivery is recorded" |
| GET | `/financial/invoice/:id` | `{ success, invoice }` |
| GET | `/financial/invoice/order/:orderId` | `{ success, invoices }` |
| PUT | `/financial/invoice/:id/status` | `{ success, invoice }` |
| GET | `/finance` | `{ Finances, records }` |
| POST | `/finance` | 201 new / 200 upsert by period `{ message, Finance, record }` |
| GET | `/finance/latest` | `{ record }` (+ `previous`) |
| GET | `/finance/suggest?period` | `{ period, suggestion, sources }` |
| GET / PUT / DELETE | `/finance/:id` | `{ Finance, record }` / `{ message, Finance, record }` / `{ message }` |
| GET | `/dashboard/summary` | production/inventory/cost/sales/machines/alerts |
| GET | `/dashboard/inventory?orderingCost&setupCost&holdingRate&days` | `{ assumptions, materials, products, totals }` |
| GET | `/health` | `{ ok: true, time }` |

Total: **106 routes**. Unknown routes → 404 `{ message: "Route <METHOD> <url> does not exist" }`.

### 3.3 Frontend usage
Every route above except `/production/latest`, `/production/machineaverage`, `/productproduction/estimated|actual|productproductionusage`, `/orders/status-metrics|in-progress-metrics|sales-pipeline|orders-by-product|complete/:id|deliver/:id|:id/payments|:id/credit-notes|customer/:id`, `/customers/:id`, `/rawmaterial/low-stock` is called by the current frontend. The unused ones are still preserved (legacy/external clients).

## 4. MongoDB collection inventory (live data in `neuraop`)

| Collection | Docs | Embedded / refs | Unique indexes |
|---|---|---|---|
| suppliers | 5 | `materialsSupplied[]` | supplierName, email, gstNumber |
| rawmaterials | 5 | `preferredSuppliers[]`, `qualityStandards[]` | rawMaterialCode |
| packagingrawmaterials | 3 | + `productsUsedFor[{productId→Product, unitsPerPackage}]` | rawMaterialCode |
| machines | 4 | – | machineId |
| manualjobs | 3 | `rawMaterials[{rawMaterialId→RawMaterial, rawMaterialName}]`, `toolRequirement[]` | – |
| products | 6 | `rawMaterials[{rawMaterialId=CODE, quantity}]`, `components[{productId→Product}]`, `machines[{machineId=CODE, cycleTime}]`, `manualJobs[{jobId→ManualJob}]`, `productionWorkflow[{type, refId, stepName, order}]` | productId, productSKU |
| businesscustomers | 5 | `productsOrdered[{productId→Product, productName, averageQuantity}]` | phoneNumber, email, gstNumber, fssaiNumber (sparse), cinNumber (sparse) |
| productions | 85 | `machineId`=CODE, `productId`→Product | – (idx productionDate, machineId+productionDate) |
| productproductions | 85 | 3 maps: `estimatedMaterialUsed`/`actualMaterialUsed` (code→qty), `componentsConsumed` (productId→qty) | – (idx productionDate) |
| rawmaterialstocks | 26 | `rawMaterialId`=CODE of raw **or** packaging material, `purchaseLedger`→PurchaseLedger | grnNumber |
| purchaseledgers | 26 | `supplierId`→Supplier, `supplier{}` snapshot, `grn`→GRN, `paidPayments[]`, `items[]` | purchaseRef |
| orders | 20 | `customerId`, `productId`, `salesLedger` refs; `deliveries[{invoice→Invoice}]`, `advancePayment{}`, `payments[]`, `creditNotes[{adjustmentOrderId→Order}]`, `paymentTerms{}` | orderNumber |
| salesledgers | 20 | `order`, `customer` refs; `receivedPayments[]`, `adjustments[]` | – |
| invoices | 56 | `order`, `salesLedger`, `customer` refs; `items[{product→Product}]` | invoiceNumber |
| finances | 2 | `upcomingPayments[]`, `costReductionSuggestions[]` | period |

Orphaned collections from an older version (no model/code references): `companies` (**1 doc**, contains a credential field), `semifinishedproducts`, `scrapreasons`, `fixedcosts`, `variablecosts`, `manualjobproductions`, `airesponses`, `materialusages`, `chatmessages` (all 0 docs). They will be archived, not dropped (see §5.4).

No aggregation is stored; two aggregation pipelines exist in code (`orders-by-product`, `orders-by-customer`) and are re-implemented with Prisma `groupBy` + lookups.

## 5. Proposed PostgreSQL schema

### 5.1 Identity strategy (key compatibility decision)
Primary keys stay **24-char hex ObjectId strings** (`CHAR(24)`), and every migrated row — including embedded array elements, which have their own `_id` in the API — keeps its original id. New rows get an ObjectId-compatible id from a database function (`generate_object_id()`: 4-byte timestamp + 8 random bytes), so ids still sort by creation time.

Why: the frontend stores ids in URLs (`/orders/:id`, `*-entry/:id`), autosaved drafts (localStorage), and `componentsConsumed` is keyed by product id. Keeping ids makes every existing link and draft valid and makes the data migration idempotent (upsert by id). The original id *is* the legacy identifier, so no separate `legacy_id` column is needed for migrated collections.

### 5.2 Tables (normalised from embedded documents)

| Table | From | Key relations |
|---|---|---|
| `suppliers` | suppliers | `materials_supplied text[]` |
| `raw_materials`, `packaging_materials` | separate collections (codes unique per collection) | `preferred_suppliers text[]`, `quality_standards text[]` |
| `packaging_product_usages` | packaging.productsUsedFor[] | FK packaging (cascade), FK product (restrict) |
| `machines` | machines | `machine_id` unique business code |
| `manual_jobs` + `manual_job_raw_materials` | manualjobs.rawMaterials[] | FK raw_material |
| `products` | products | business codes `product_id`, `product_sku` unique |
| `product_raw_materials` | products.rawMaterials[] | FK → `raw_materials.raw_material_code` (ON UPDATE CASCADE) |
| `product_components` | products.components[] | FK component product |
| `product_machines` | products.machines[] | FK → `machines.machine_id` (ON UPDATE CASCADE) |
| `product_manual_jobs` | products.manualJobs[] | FK manual_job |
| `product_workflow_steps` | products.productionWorkflow[] | polymorphic `ref_id` (machine code or job id) — no FK |
| `business_customers` + `customer_products` | productsOrdered[] | FK product (SET NULL) |
| `productions` | productions | FK → machine code (ON UPDATE CASCADE), FK product (SET NULL) |
| `product_productions` | productproductions | FK product |
| `product_production_materials` | estimated/actual maps | per material code: estimated + actual qty, `position` keeps key order |
| `product_production_components` | componentsConsumed map | component product id + qty, `position` |
| `stock_intakes` (GRN) | rawmaterialstocks | material code polymorphic over raw/packaging (`material_type`) |
| `purchase_ledgers` + `purchase_payments` + `purchase_ledger_items` | purchaseledgers | FK supplier (SET NULL), FK GRN (unique, 1:1) |
| `orders` + `order_deliveries` + `order_payments` + `order_credit_notes` | orders | FK customer, product; `advance_*` and `payment_terms_*` columns from embedded objects |
| `sales_ledgers` + `sales_ledger_payments` + `sales_ledger_adjustments` | salesledgers | FK order (unique, 1:1), FK customer |
| `invoices` + `invoice_items` | invoices | FK order, sales ledger, customer, product |
| `finances` + `finance_upcoming_payments` + `finance_cost_reductions` | finances | `period` unique |
| `legacy_documents` | orphaned collections | `(collection, legacy_id)` unique, `document jsonb` |

Cyclic 1:1 references in Mongo (GRN ↔ purchase ledger, order ↔ sales ledger) are stored once (on the ledger side); the API still renders both directions.

Types: PostgreSQL enums for every Mongoose `enum` (values with spaces mapped via `@map`), `timestamptz(3)` for dates, `double precision` for all numeric fields (see risk R4), `text` for strings, `text[]` for string lists. `createdAt`/`updatedAt` preserved. Indexes: all Mongo unique indexes as unique constraints (sparse uniques become nullable uniques — PostgreSQL treats NULLs as distinct), all Mongo secondary indexes, plus FK indexes and indexes for the hot filters (`orders.status, order_date`, `invoices.issue_date`, `product_productions.production_date`).

### 5.3 Data migration utility
`Backend/tools/mongo-migration/` — standalone TypeScript CLI (not imported by the app). Reads Mongo (read-only), transforms, upserts into PostgreSQL in dependency order in batches, child rows replaced per parent inside one transaction per batch (idempotent, safe to re-run / resume), records failures with reasons in a `migration_runs` / report file instead of skipping silently, then runs a verification pass (counts, FK integrity, orphans, uniqueness, per-record checksum of key business fields and derived values) and writes `MONGODB_TO_POSTGRESQL_MIGRATION_REPORT.md`.

### 5.4 Orphaned collections
Archived as raw JSON into `legacy_documents` (one row per document). Nothing is dropped from MongoDB. The `companies` document contains a password field from an older registration feature; it is archived as-is (it is not exposed by any endpoint) and flagged in the report for a decision.

## 6. Existing authentication flow
**There is none.** No route checks credentials; the frontend sends no `Authorization` header or cookies (`withCredentials` is not set). CORS is `origin: CORS_ORIGIN || '*'`.

Decision: preserve this behaviour (adding auth would break every frontend call — a breaking change the brief forbids doing silently). It is documented as the top security risk with a recommended follow-up. Hardening that does **not** affect the frontend is added: Helmet headers, rate limiting (generous default, configurable), 1 MB body limit (as before), strict CORS when `CORS_ORIGIN` is set, no stack traces / internal messages in production responses.

## 7. External integration inventory
None in use. Unused dependencies to drop: `bcryptjs`, `jsonwebtoken`, `fast-two-sms`, `joi`, `swagger-ui-express`, `yamljs`, `moment`, `rate-limiter`, `xss-clean` (deprecated), `express-async-errors`, `http-status-codes`, `mongoose`, `nodemon`. Environment variables in use: `MONGO_URI`, `PORT`, `CORS_ORIGIN`. New: `DATABASE_URL`, `NODE_ENV`, optional rate-limit settings. `MONGO_URI` remains only for the migration tool.

## 8. Migration risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Response-shape drift (Mongoose `toJSON` quirks: `_id`, `id` virtual on some models only, virtuals recomputed on partially-populated docs, empty maps as `{}`, omitted unset fields) | Serializers reproduce `toJSON` per model; **regression harness** runs legacy (Mongo copy) and new (Postgres migrated from the same copy) side by side and diffs every GET plus a scripted write scenario |
| R2 | Validation semantics (Mongoose casting, `trim`/`uppercase`, defaults, cross-field `invalidate`, error message texts and field order) | Domain validators per model port every rule and custom message; ValidationPipe errors mapped to `{message, fields}` |
| R3 | Sort order differences (Mongo binary string compare vs PostgreSQL locale collation) | Sort-key columns declared `COLLATE "C"` |
| R4 | Numeric precision (Mongo doubles) | `double precision` everywhere so arithmetic and rounding are bit-identical; a later move of money columns to `numeric` is a contained change |
| R5 | Transactions: legacy silently ran **without** a transaction on standalone Mongo (local dev) | PostgreSQL always transactional — strictly safer. Sequence numbers (`SO-`, `INV-`, `GRN-`) protected by advisory locks; stock rows locked `FOR UPDATE` during movements |
| R6 | Dangling references that Mongo tolerates but FKs reject | Migration reports orphans; app returns 400 "does not exist" where Mongo would have stored a dangling id |
| R7 | Concurrent writes during migration | Run migration with the legacy app stopped (or re-run: the tool is idempotent) |
| R8 | No auth (pre-existing) | Documented; not changed silently |
| R9 | `__v` version key disappears from responses | Frontend never reads it (verified by grep); documented |

## 9. Proposed NestJS architecture

```
Backend/
├── prisma/ schema.prisma, migrations/, seed.ts
├── prisma.config.ts
├── src/
│   ├── main.ts, app.module.ts
│   ├── config/            env schema + typed config
│   ├── common/            filters (legacy error format), pipes (ObjectId, validation), errors, utils (math/date), serialization helpers
│   ├── database/          PrismaModule, PrismaService, tx helpers (advisory lock, row lock), numbering
│   └── modules/
│       ├── machines/ raw-materials/ packaging-materials/ suppliers/ customers/ manual-jobs/ products/
│       ├── production/ (machine OEE) product-production/ stock-intake/
│       ├── orders/ (orders + order finance service) customer-insights/
│       ├── ledgers/ (sales, purchase, invoices, overview) finance/ dashboard/ health/
├── tools/mongo-migration/ standalone CLI (migrate, verify, report)
└── test/ unit, e2e (Supertest on isolated DB), regression (legacy vs new)
```

Controllers only map HTTP ↔ service; services own business rules; one serializer per entity; DTOs (class-validator) for structural validation, domain validators for business rules on the merged record (PUT semantics = load, merge, validate whole record, as Mongoose did).

## 10. Migration phases
1. Analysis + this plan ✅
2. Prisma schema, enums, constraints, initial migration (+ `generate_object_id()`, `COLLATE "C"`), reviewed ✅ — `prisma migrate diff` reports no drift
3. Data migration tool + verification + report ✅ — 351/351 documents, verification PASSED, idempotent re-run confirmed
4. Nest foundation ✅
5. Module-by-module port ✅ — each module compared against the legacy API as it was finished
6. Seed ported to TypeScript using the new services ✅ — seeded state identical to the legacy seed (29/29)
7. Quality ✅ — ESLint, Prettier, strict TS, 55 unit + 41 e2e tests, regression harness
8. Verification ✅ — see MIGRATION.md §1
9. Cleanup ✅ — legacy JS removed from the branch (kept in git history at `c9b432f`; `test/regression/start-legacy.sh` runs it from there), MongoDB runtime dependencies removed, docs written

## 11. Functional compatibility checklist
Tracked in `MIGRATION.md` (§ compatibility) with per-endpoint status from the regression run. Items:
- [x] All 106 routes respond with legacy status codes and body shapes — 68/68 read cases, 118/118 write steps identical (documented exceptions: MIGRATION.md §4)
- [x] Error format `{message, fields}` incl. 400 invalid id, 404 not found, 409 duplicate, route-not-found text
- [x] Calculations identical (OEE, costing, order totals, ledgers, finance P&L, inventory EOQ, dashboard)
- [x] Stock movements identical (production, GRN, delivery incl. packaging, delete reversal)
- [x] Document numbering identical (`SO-`, `INV-`, `GRN-`)
- [x] Transactions all-or-nothing for batch endpoints (now also on any PostgreSQL server)
- [x] Frontend builds unchanged; every field it sends is accepted — live click-through **not performed** (MIGRATION.md §6)
- [x] Seed produces the same demo dataset (29/29 endpoints identical)

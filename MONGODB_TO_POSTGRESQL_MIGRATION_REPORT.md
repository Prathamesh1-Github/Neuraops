# MongoDB → PostgreSQL Migration Report

**Status: PASSED — all records migrated and verified**

| | |
|---|---|
| Source (MongoDB) | `mongodb://127.0.0.1:27017/neuraop / neuraop` (read-only; not modified) |
| Target (PostgreSQL) | `postgresql://***@localhost:5432/neuraops` |
| Started | 2026-11-13T18:24:52.036Z |
| Finished | 2026-11-13T18:24:52.800Z |
| Run id | 6af755f4b7810ca5ae56f4e2 (table `data_migration_runs`; failures in `data_migration_failures`) |
| Batch size | 200 (one transaction per batch; failing documents retried individually) |
| Failed documents | 0 |
| Data warnings | 0 |

## 1. Collection-by-collection statistics

Steps run in foreign-key order. Collections with embedded lists that reference other collections are migrated in two passes (parent rows first, lines after the referenced rows exist).

| Step | Source collection | Target table(s) | Discovered | Migrated | Failed |
|---|---|---|---:|---:|---:|
| suppliers | suppliers | suppliers | 5 | 5 | 0 |
| rawmaterials | rawmaterials | raw_materials | 5 | 5 | 0 |
| packagingrawmaterials | packagingrawmaterials | packaging_materials | 3 | 3 | 0 |
| machines | machines | machines | 4 | 4 | 0 |
| manualjobs | manualjobs | manual_jobs, manual_job_raw_materials | 3 | 3 | 0 |
| products | products | products | 6 | 6 | 0 |
| product-lines | products | product_raw_materials, product_components, product_machines, product_manual_jobs, product_workflow_steps | 6 | 6 | 0 |
| packaging-usages | packagingrawmaterials | packaging_product_usages | 3 | 3 | 0 |
| businesscustomers | businesscustomers | business_customers, customer_products | 5 | 5 | 0 |
| productions | productions | productions | 85 | 85 | 0 |
| productproductions | productproductions | product_productions, product_production_materials, product_production_components | 85 | 85 | 0 |
| rawmaterialstocks | rawmaterialstocks | stock_intakes | 26 | 26 | 0 |
| purchaseledgers | purchaseledgers | purchase_ledgers, purchase_payments, purchase_ledger_items | 26 | 26 | 0 |
| orders | orders | orders | 20 | 20 | 0 |
| salesledgers | salesledgers | sales_ledgers, sales_ledger_payments, sales_ledger_adjustments | 20 | 20 | 0 |
| invoices | invoices | invoices, invoice_items | 56 | 56 | 0 |
| order-lines | orders | order_deliveries, order_payments, order_credit_notes | 20 | 20 | 0 |
| finances | finances | finances, finance_upcoming_payments, finance_cost_reductions | 2 | 2 | 0 |

## 2. Record-level verification

Every migrated row is compared field-by-field with its source document (enum labels, dates, numbers, references), and every embedded list length with its child-row count.

| Collection | Source docs | Rows in PostgreSQL | Missing | Field mismatches | Child-count mismatches | Rows not from source | OK |
|---|---:|---:|---:|---:|---:|---:|:-:|
| suppliers | 5 | 5 | 0 | 0 | 0 | 0 | ✅ |
| rawmaterials | 5 | 5 | 0 | 0 | 0 | 0 | ✅ |
| packagingrawmaterials | 3 | 3 | 0 | 0 | 0 | 0 | ✅ |
| machines | 4 | 4 | 0 | 0 | 0 | 0 | ✅ |
| manualjobs | 3 | 3 | 0 | 0 | 0 | 0 | ✅ |
| products | 6 | 6 | 0 | 0 | 0 | 0 | ✅ |
| businesscustomers | 5 | 5 | 0 | 0 | 0 | 0 | ✅ |
| productions | 85 | 85 | 0 | 0 | 0 | 0 | ✅ |
| productproductions | 85 | 85 | 0 | 0 | 0 | 0 | ✅ |
| rawmaterialstocks | 26 | 26 | 0 | 0 | 0 | 0 | ✅ |
| purchaseledgers | 26 | 26 | 0 | 0 | 0 | 0 | ✅ |
| orders | 20 | 20 | 0 | 0 | 0 | 0 | ✅ |
| salesledgers | 20 | 20 | 0 | 0 | 0 | 0 | ✅ |
| invoices | 56 | 56 | 0 | 0 | 0 | 0 | ✅ |
| finances | 2 | 2 | 0 | 0 | 0 | 0 | ✅ |

## 3. Relationship validation

Foreign keys, unique constraints and NOT NULL rules are enforced by PostgreSQL, so an orphaned or duplicate row cannot be stored (a violation fails that document and is listed in §5). Cyclic references that MongoDB stored on both sides are stored once in PostgreSQL; they are checked here against the source:

| Check | Checked | Problems | OK |
|---|---:|---:|:-:|
| GRN ↔ purchase ledger (1:1) | 26 | 0 | ✅ |
| Order ↔ sales ledger (1:1) | 20 | 0 | ✅ |
| Order deliveries → invoices | 56 | 0 | ✅ |

## 4. Business totals (computed independently in each database)

| Metric | MongoDB | PostgreSQL | OK |
|---|---:|---:|:-:|
| Raw material stock (Σ currentStockLevel) | 31,688.13 | 31,688.13 | ✅ |
| Packaging stock (Σ currentStockLevel) | 4,852 | 4,852 | ✅ |
| Finished goods stock (Σ currentStock) | 1,413,729 | 1,413,729 | ✅ |
| Ordered quantity (Σ quantityOrdered) | 4,940,000 | 4,940,000 | ✅ |
| Delivered quantity (Σ quantityDelivered) | 4,500,000 | 4,500,000 | ✅ |
| Advance payments (Σ advancePayment.amount) | 1,281,670 | 1,281,670 | ✅ |
| Order payments (Σ payments.amount) | 6,934,950 | 6,934,950 | ✅ |
| Order credit notes (Σ creditNotes.amount) | 18,000 | 18,000 | ✅ |
| Invoiced (Σ invoices.totalAmount) | 19,135,660 | 19,135,660 | ✅ |
| Customer receipts (Σ salesledger.receivedPayments) | 8,216,620 | 8,216,620 | ✅ |
| Customer adjustments (Σ salesledger.adjustments) | 18,000 | 18,000 | ✅ |
| Payables (Σ purchaseledger.totalAmount) | 15,918,731 | 15,918,731 | ✅ |
| Supplier payments (Σ paidPayments.amount) | 4,186,227 | 4,186,227 | ✅ |
| Material consumed (Σ actualMaterialUsed) | 98,841.87 | 98,841.87 | ✅ |

## 5. Failed documents

None.

## 6. Data warnings (records migrated with a correction)

None — no dangling references were found in the source data.

## 7. Collections not used by the application (archived)

These collections have no model or code reference in the current application. Their documents are copied verbatim (Extended JSON) into `legacy_documents` so nothing from the source database is lost.

| Collection | Documents | Archived | OK |
|---|---:|---:|:-:|
| airesponses | 0 | 0 | ✅ |
| chatmessages | 0 | 0 | ✅ |
| companies | 1 | 1 | ✅ |
| fixedcosts | 0 | 0 | ✅ |
| manualjobproductions | 0 | 0 | ✅ |
| materialusages | 0 | 0 | ✅ |
| scrapreasons | 0 | 0 | ✅ |
| semifinishedproducts | 0 | 0 | ✅ |
| variablecosts | 0 | 0 | ✅ |

## 8. Remaining manual actions

- Keep the MongoDB database untouched as the fallback until the new API has passed acceptance testing against this data. The tool only reads from it.
- Production cut-over is **not** performed by this tool: stop writes to the legacy API, run `npm run migrate:mongo` once more (idempotent — it re-syncs every record), check this report shows PASSED, then switch the frontend to the new API.
- `companies` (archived) contains a `password` field from an earlier registration feature. It is not exposed by any endpoint. Decide whether to keep or purge `legacy_documents` rows for this collection.

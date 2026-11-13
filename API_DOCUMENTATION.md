# NeuraOps ERP API

Base URL: `http://<host>:<PORT>/api/v1` (default `http://localhost:3000/api/v1`). The frontend reads it from `VITE_API_URL`.

## Interactive documentation (OpenAPI / Swagger)

| | |
|---|---|
| Swagger UI | `GET /api/docs` |
| OpenAPI JSON | `GET /api/docs-json` |

Enabled by default outside production; set `SWAGGER_ENABLED=true` to enable it in production. Every endpoint below is documented there with its request body (DTO), path/query parameters, response description and error responses, grouped by module.

## Conventions

**Authentication** — none. The API is open to whoever can reach it (unchanged from the previous backend; see MIGRATION.md §6).

**JSON** — request and response bodies are JSON; bodies are limited to 1 MB.

**Ids** — every record has a 24-character hex id returned as `_id`; models that exposed it before also return the same value as `id`. Embedded lines (order payments, BOM lines, …) have their own `_id`. A malformed id in the path answers `400 { "message": "Invalid value for _id" }`; an unknown id answers 404 (`"<Thing> not found"`).

**Enumerations** use human-readable labels, e.g. `"In Progress"`, `"Net 30"`, `"Bank Transfer"`. An invalid label is reported as `Choose one of: …`.

**Dates** — ISO 8601 strings. Date filters (`from`, `to`) are calendar days in the server's time zone, both inclusive. Monthly periods are `YYYY-MM`.

**Numbers** — money in ₹; quantities in each material's purchase unit; production times in minutes except `idealCycleTime`/`cycleTime` (seconds per unit).

**Partial updates** — `PUT` and `PATCH` change only the fields sent; the merged record is validated. Send `null` or `""` to clear an optional field.

**Calculated fields** are always computed by the server (costs, OEE, totals, balances, statuses, document numbers); values sent for them are ignored.

**Errors** — always:

```json
{ "message": "Service contact is required", "fields": { "supplierContact": "Service contact is required", "machineName": "Machine name is required" } }
```

| Status | When |
|---|---|
| 400 | Validation failed (`fields` maps each invalid field — dotted paths for lists, e.g. `rawMaterials.0.quantity`), a business rule blocked the action (e.g. not enough stock, delete blocked), or a malformed id/JSON body |
| 404 | Record not found, or unknown route: `Route <METHOD> <url> does not exist` |
| 409 | A unique value is already used: `A record with <field> "<value>" already exists` |
| 413 | Body larger than 1 MB |
| 429 | Rate limit exceeded (default 1000 requests per minute per client IP) |
| 500 | Unexpected error (details are not exposed in production) |

**Atomicity** — every write that touches several records (stock movements, orders and their ledgers, batches) is a single database transaction: it either fully succeeds or changes nothing.

## Endpoints (106)

Generated from the OpenAPI document of the running API.

### Health

| Method | Path | Summary |
|---|---|---|
| GET | `/health` | Liveness check |

### Machines

| Method | Path | Summary |
|---|---|---|
| GET | `/machine` | List machines |
| POST | `/machine` | Create a machine |
| GET | `/machine/:id` | Get a machine |
| PUT | `/machine/:id` | Update a machine |
| PATCH | `/machine/:id` | Update a machine (same as PUT) |
| DELETE | `/machine/:id` | Delete a machine |

### Raw materials

| Method | Path | Summary |
|---|---|---|
| GET | `/rawmaterial/low-stock` | Raw materials at or below their reorder point |
| GET | `/rawmaterial` | List rawMaterials |
| POST | `/rawmaterial` | Create a raw material |
| GET | `/rawmaterial/:id` | Get a raw material |
| PUT | `/rawmaterial/:id` | Update a raw material |
| PATCH | `/rawmaterial/:id` | Update a raw material (same as PUT) |
| DELETE | `/rawmaterial/:id` | Delete a raw material |

### Packaging materials

| Method | Path | Summary |
|---|---|---|
| GET | `/packaging-materials` | List materials |
| POST | `/packaging-materials` | Create a packaging material |
| GET | `/packaging-materials/:id` | Get a packaging material |
| PUT | `/packaging-materials/:id` | Update a packaging material |
| PATCH | `/packaging-materials/:id` | Update a packaging material (same as PUT) |
| DELETE | `/packaging-materials/:id` | Delete a packaging material |

### Suppliers

| Method | Path | Summary |
|---|---|---|
| GET | `/suppliers` | List suppliers |
| POST | `/suppliers` | Create a supplier |
| GET | `/suppliers/:id` | Get a supplier |
| PUT | `/suppliers/:id` | Update a supplier |
| PATCH | `/suppliers/:id` | Update a supplier (same as PUT) |
| DELETE | `/suppliers/:id` | Delete a supplier |

### Business customers

| Method | Path | Summary |
|---|---|---|
| GET | `/businessCustomer` | List customers |
| POST | `/businessCustomer` | Create a customer |
| GET | `/businessCustomer/:id` | Get a customer |
| PUT | `/businessCustomer/:id` | Update a customer |
| PATCH | `/businessCustomer/:id` | Update a customer (same as PUT) |
| DELETE | `/businessCustomer/:id` | Delete a customer |

### Manual jobs

| Method | Path | Summary |
|---|---|---|
| GET | `/manualjob` | List jobs |
| POST | `/manualjob` | Create a manual job |
| GET | `/manualjob/:id` | Get a manual job |
| PUT | `/manualjob/:id` | Update a manual job |
| PATCH | `/manualjob/:id` | Update a manual job (same as PUT) |
| DELETE | `/manualjob/:id` | Delete a manual job |

### Products

| Method | Path | Summary |
|---|---|---|
| POST | `/product/cost-preview` | Preview product costs |
| GET | `/product` | List products |
| POST | `/product` | Create a product |
| GET | `/product/:id` | Get a product |
| PUT | `/product/:id` | Update a product |
| PATCH | `/product/:id` | Update a product (same as PUT) |
| DELETE | `/product/:id` | Delete a product |

### Machine production (OEE)

| Method | Path | Summary |
|---|---|---|
| GET | `/production/summary` | Production summary |
| GET | `/production/latest` | Entries from the most recent production day |
| GET | `/production/machineaverage` | All-time aggregated OEE per machine |
| POST | `/production/batch` | Save a shift for several machines |
| GET | `/production` | List production entries |
| POST | `/production` | Save one production entry |
| PUT | `/production/:id` | Update a production entry |
| DELETE | `/production/:id` | Delete a production entry |

### Product production (stock movements)

| Method | Path | Summary |
|---|---|---|
| GET | `/productproduction/productproductionusage` | Raw-material consumption per day and daily average |
| POST | `/productproduction/estimated` | Estimate material needs for planned production |
| POST | `/productproduction/actual` | Sum actual material usage over posted entries (legacy helper) |
| POST | `/productproduction/batch` | Save a day of product production |
| GET | `/productproduction` | List product production entries |
| POST | `/productproduction` | Save one product production entry |
| DELETE | `/productproduction/:id` | Delete an entry and reverse its stock movements |

### Stock intake (GRN)

| Method | Path | Summary |
|---|---|---|
| GET | `/rawmaterialstock` | List goods received notes |
| POST | `/rawmaterialstock` | Record a goods received note |

### Orders

| Method | Path | Summary |
|---|---|---|
| GET | `/orders/in-progress` | Open orders |
| GET | `/orders/completed` | Completed and cancelled orders |
| GET | `/orders/orders-by-product` | This month’s orders grouped by product |
| GET | `/orders/orders-by-customer` | This month’s orders grouped by customer and product |
| GET | `/orders/status-metrics` | Order counts by status, average age of open orders, today vs yesterday |
| GET | `/orders/in-progress-metrics` | Open-order value and delays |
| GET | `/orders/customer-insights` | Customer activity and top customers by order value |
| GET | `/orders/sales-pipeline` | Order value by status (incl. GST) |
| PUT | `/orders/bulk-deliver` | Apply deliveries, payments and credit notes to several orders |
| PUT | `/orders/deliver/:id` | Deliver units against an order |
| PUT | `/orders/complete/:id` | Deliver everything that remains |
| PUT | `/orders/cancel/:id` | Cancel the undelivered part of an order |
| POST | `/orders/:id/payments` | Record a customer payment |
| POST | `/orders/:id/credit-notes` | Add a credit note |
| GET | `/orders/customer/:id` | Orders of one customer |
| GET | `/orders/:id` | One order with its sales ledger and invoices |
| GET | `/orders` | All orders |
| POST | `/orders` | Create a sales order |

### Customer insights

| Method | Path | Summary |
|---|---|---|
| GET | `/customer-insights/churn` | Churn and volume trend |
| GET | `/customers/:id` | One customer (bare object) |

### Ledgers & invoices

| Method | Path | Summary |
|---|---|---|
| GET | `/financial/overview` | Financial dashboard |
| GET | `/financial/sales-ledger/active` | Receivables with an outstanding balance |
| GET | `/financial/sales-ledger` | All receivables |
| POST | `/financial/sales-ledger` | Not supported |
| GET | `/financial/sales-ledger/:id` | One receivable |
| PUT | `/financial/sales-ledger/:id` | Record a customer payment against a receivable |
| GET | `/financial/purchase-ledger` | All payables |
| POST | `/financial/purchase-ledger` | Create a manual payable |
| GET | `/financial/purchase-ledger/:id` | One payable (GRN populated) |
| PUT | `/financial/purchase-ledger/:id` | Record a supplier payment |
| GET | `/financial/invoice/order/:orderId` | Invoices of one order |
| PUT | `/financial/invoice/:id/status` | Change an invoice status |
| GET | `/financial/invoice` | All invoices |
| POST | `/financial/invoice` | Not supported |
| GET | `/financial/invoice/:id` | One invoice |

### Monthly finance

| Method | Path | Summary |
|---|---|---|
| GET | `/finance/suggest` | Suggest a month’s figures from system data |
| GET | `/finance/latest` | Latest month, with the previous month for comparison |
| GET | `/finance` | All monthly records |
| POST | `/finance` | Save a month |
| GET | `/finance/:id` | One monthly record, with the previous month |
| PUT | `/finance/:id` | Update a monthly record |
| DELETE | `/finance/:id` | Delete a monthly record |

### Dashboard

| Method | Path | Summary |
|---|---|---|
| GET | `/dashboard/summary` | Overview page data |
| GET | `/dashboard/inventory` | Inventory analytics |

## Examples

Create an order (order number, GST, totals, receivable and financial status are calculated; the credit period defaults to the customer's terms):

```http
POST /api/v1/orders
Content-Type: application/json

{ "customerId": "6af6ecbe4c28fc854ff14286", "productId": "6af6ecbe4c28fc854ff14265",
  "quantityOrdered": 160000, "sellingPrice": 5.5, "gstRate": 18, "deliveryCost": 4500,
  "deliveryDate": "2026-11-19T11:30:00.000Z",
  "advancePayment": { "amount": 100000, "mode": "NEFT", "transactionId": "ADV-1" } }
```

```json
{ "success": true, "message": "Order SO-2026-0021 created",
  "order": { "_id": "…", "orderNumber": "SO-2026-0021", "subtotal": 880000, "taxAmount": 158400,
             "totalOrderValue": 1042900, "totalPaidAmount": 100000, "pendingAmount": 942900,
             "status": "In Progress", "financialStatus": "Advance Received", "…": "…" },
  "ledger": { "_id": "…", "totalAmount": 1042900, "balance": 942900, "status": "Partially Paid", "…": "…" } }
```

Deliver part of it (finished goods and whole packages are consumed; a tax invoice is raised):

```http
PUT /api/v1/orders/deliver/<orderId>
Content-Type: application/json

{ "quantityDelivered": 60000 }
```

Record a day of machine production for several machines, all-or-nothing:

```http
POST /api/v1/production/batch
Content-Type: application/json

{ "entries": [ { "machineId": "IMM-01", "productId": "…", "productionDate": "2026-11-13", "shift": "Day",
                 "availableMachineTime": 720, "plannedProductionTime": 690, "totalDowntime": 25,
                 "changeoverTime": 0, "idealCycleTime": 0.275, "totalUnitsProduced": 140000, "scrapUnits": 900 } ] }
```

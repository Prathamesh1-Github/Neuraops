# NeuraOps ERP API

Base URL: `http://<host>:<PORT>/api/v1` (default `http://localhost:3000/api/v1`). The frontend reads it from `VITE_API_URL`.

## Interactive documentation (OpenAPI / Swagger)

| | |
|---|---|
| Swagger UI | `GET /api/docs` |
| OpenAPI JSON | `GET /api/docs-json` |

Enabled by default outside production; set `SWAGGER_ENABLED=true` to enable it in production. Every endpoint below is documented there with its request body (DTO), path/query parameters, response description and error responses, grouped by module.

## Conventions

**Multi-tenancy** — every company sees only its own data. The company of a request is the signed-in user's company, taken from the database on every request — never from the request body, query or headers. Ids of another company's records answer 404, exactly like ids that do not exist. Two companies can use the same codes, SKUs, GST numbers and document numbers.

**Authentication** — every route except `/health`, the `/auth/*` sign-in and token routes and `/webhooks/resend` needs `Authorization: Bearer <accessToken>`.

| Step | Request |
|---|---|
| Sign in (Company Admins, employees) | `POST /auth/login { email, password, rememberMe? }` |
| Sign in (Super Admins) | `POST /auth/platform/login { email, password, rememberMe? }` |
| Response | `{ accessToken, expiresIn: 900, scope, home }` and an `httpOnly`, `SameSite=Strict` refresh cookie on `/api/v1/auth` |
| New access token | `POST /auth/refresh` with the cookie and header `X-NeuraOps-CSRF: 1` (rotates the cookie) |
| Sign out | `POST /auth/logout` with the cookie and `X-NeuraOps-CSRF: 1` |

Browsers must call the API from an origin listed in `CORS_ORIGIN` with credentials enabled. Access tokens last 15 minutes; deactivating a user, changing a password or suspending a company stops existing tokens on the next request.

**Authorization** — a company route works only when all of these hold: the company is `ACTIVE`, the route's module is active in the catalogue and `APPROVED` for the company (with its dependencies), and the user's role has the route's permission. Each section below names its module; unless stated otherwise `GET` needs `<module>.view`, `POST` `<module>.create`, `PUT`/`PATCH` `<module>.edit` and `DELETE` `<module>.delete`. Super Admin routes (`/platform/*`) need a Super Admin session and are refused to company users; ERP routes are refused to Super Admins.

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

Authentication and access errors also carry a machine-readable `code`, for example `{ "message": "Finance & P&L is not enabled for your company.", "code": "MODULE_NOT_ENABLED" }`.

**Release scope** ([docs/RELEASE_SCOPE.md](docs/RELEASE_SCOPE.md)): a module this release does not offer is refused with `403 MODULE_NOT_RELEASED` ("Invoicing is not available in this release of NeuraOps.") for every company and role, before entitlement and permission are checked. In this release that is Invoicing and Goods receipt, until the owner approves them with `RELEASE_APPROVED_MODULES`. `GET /auth/me`, `GET /company/modules` and the platform module endpoints give each module a `release` object: `{ status, available, approved, planned }`.

| Status | `code` values |
|---|---|
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `INVALID_CREDENTIALS` |
| 403 | `MODULE_NOT_RELEASED`, `MODULE_NOT_ENABLED`, `PERMISSION_DENIED`, `PLATFORM_ONLY`, `COMPANY_ONLY`, `COMPANY_ONBOARDING`, `COMPANY_SUSPENDED`, `COMPANY_ARCHIVED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DEACTIVATED`, `EMAIL_NOT_VERIFIED`, `PRIVILEGE_ESCALATION`, `SELF_CHANGE`, `CSRF` |
| 404 / 410 | Links from emails: `TOKEN_INVALID`, `TOKEN_EXPIRED`, `TOKEN_USED`, `INVITATION_INVALID`, `INVITATION_EXPIRED`, `INVITATION_REVOKED`, `INVITATION_ACCEPTED` |
| 400 / 409 | Workflows: `DEPENDENCY_MISSING`, `INVALID_TRANSITION`, `LAST_ADMIN`, `ONBOARDING_INCOMPLETE` |

| Status | When |
|---|---|
| 400 | Validation failed (`fields` maps each invalid field — dotted paths for lists, e.g. `rawMaterials.0.quantity`), a business rule blocked the action (e.g. not enough stock, delete blocked), or a malformed id/JSON body |
| 404 | Record not found, or unknown route: `Route <METHOD> <url> does not exist` |
| 409 | A unique value is already used: `A record with <field> "<value>" already exists` |
| 413 | Body larger than 1 MB |
| 401 / 403 | See the `code` table above |
| 429 | Rate limit exceeded (default 1000 requests per minute per client IP; sign-in, reset and invitation routes allow 5–30 per minute) |
| 500 | Unexpected error (details are not exposed in production) |

**Atomicity** — every write that touches several records (stock movements, orders and their ledgers, batches) is a single database transaction: it either fully succeeds or changes nothing.

## Endpoints

The API registers **267 routes** (2026-11-26). This list was generated from the OpenAPI document and is kept by hand since; Swagger is the complete reference. The authoritative inventory is the one the tests use (`src/common/auth/route-inventory.ts`): `route-coverage.spec.ts` checks every route's access policy, and `route-access.e2e-spec.ts` checks it against the running router and calls every route without the required access.

### Health

Public.

| Method | Path | Summary |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/health/ready` | Readiness: the database answers (503 otherwise) |

### Reports & intelligence

Module: `reports` (included for every company). Every route needs `reports.view`; export also needs `reports.export`. Each report additionally needs view access to every module it reads, and `reports.financial` for cost, margin and valuation reports (403 `PERMISSION_DENIED` otherwise). Details: [MANUFACTURING_INTELLIGENCE.md](MANUFACTURING_INTELLIGENCE.md) §10.

| Method | Path | Summary |
|---|---|---|
| GET | `/intelligence/catalog` | Report catalogue with availability and whether the caller can open each report |
| GET | `/intelligence/kpis` | KPI registry (formula, unit, inputs, aggregation, thresholds, version) |
| GET | `/intelligence/data-quality` | Data quality checks (`days`, 7–365, default 90). A11: with `inventory.view`, `stock-unreconciled` compares every item's stored balance with the sum of its stock movements (all time; same tolerance as `/inventory/reconciliation`; zero stock without movements is in order) and names the cause per item (no movement, changed after the last movement, movements do not add up); `stock-ledger-duplicate` lists documents that moved the same item the same way more than once and items with several opening balances. Report only: nothing is repaired |
| GET | `/intelligence/reports/:key` | Run a report (`from`, `to`, `compare`, filters, options) |
| GET | `/intelligence/reports/:key/export` | The same report as CSV |

Planning reports (Operations Intelligence phase 2): `capacity-analysis` (options `horizonDays`, `workingDaysPerWeek`, `historyDays`), `material-requirements` (`usageDays`), `inventory-optimisation` (`serviceLevel`, `orderingCost`, `holdingRate`, `nonMovingDays`), `cost-leakage` (financial).

### Operations Intelligence

Module: `operations` (requested by the company and approved by the Super Admin, owner decision OI-1). Deterministic: no AI is called anywhere. Permissions: `operations.view` (read), `operations.manage` (run detection, validate/dismiss/resolve problems, create and run projects), `operations.approve` (approval stages, decisions, verified benefits, priority overrides), `operations.configure` (detection thresholds, priority weights). Every figure also needs view access to the module it comes from, and `reports.financial` for money. Details: [docs/OPERATIONS_INTELLIGENCE_PLAN.md](docs/OPERATIONS_INTELLIGENCE_PLAN.md).

| Method | Path | Permission | Summary |
|---|---|---|---|
| GET | `/operations/overview` | view | Dashboard: open problems by priority and area, active projects (baseline → latest → target), actions, benefits (estimated vs verified), data quality |
| POST | `/operations/problems/scan` | manage | Run every enabled detection rule; signals become problems (deduplicated, suppressed after dismissal, recurrences linked) |
| GET | `/operations/problems` | view | Problems the caller can see (`status` comma list, default open; `category`) |
| GET | `/operations/problems/:id` | view | Problem with evidence, limitations, confidence, priority breakdown, frameworks, report link |
| POST | `/operations/problems/:id/validate` · `/dismiss` · `/resolve` | manage | Review a problem (`note`; dismiss needs `reason`, `suppressDays`) |
| POST | `/operations/problems/:id/priority` | approve | Override the level (`level` 1–4 or null) with a `rationale` |
| GET | `/operations/pareto/measures` · `/operations/pareto` | view | Pareto of a loss (`measure`, `by`, `from`, `to`, `compare`). `scrap-by-defect` / `rework-by-defect` rank by `defect` or `category`, with units no defect line classifies as "Not classified" |
| GET | `/operations/quality/check-sheet` | view + `production.view` | Defect tally by type × `by` = day (≤ 62 days) \| machine \| shift \| product; `disposition` = scrap \| rework \| all; `from`, `to`, `machine`, `product`. Returns the not-classified row and the classified share |
| GET | `/operations/5s/items` | view | 5S checklist (creates the 20 standard items if missing), pillars, score scale |
| POST / PATCH | `/operations/5s/items[/:id]` | configure | Add a company item (`pillar`, `text`); change a company item, or switch any item on/off (standard items keep their wording) |
| GET / POST | `/operations/5s/audits` | view / manage | Audits with trend per area (`area` filter); record an audit: `area`, `machineCode`, `auditedOn`, `scores: [{ itemId, score 0–4 or null }]` covering every active item. Append-only; stored with scoring method v1 |
| GET | `/operations/5s/audits/:id` | view | Audit with item texts as audited, pillar and overall scores |
| GET | `/operations/smed` | view + `production.view` + `machines.view` | SMED: changeovers recorded with detail per machine and product transition (count, avg internal/external, internal share, best internal, gap to best); `from`, `to`, `machine` |
| GET | `/operations/quality/p-chart` | view + `production.view` | Scrap fraction per machine entry with varying 3σ limits; `method` = p \| laney; optional `baselineFrom` + `baselineTo`; Western Electric signals; σz; product defect tolerance as a separate `specification` (never a control limit) |
| GET | `/operations/frameworks` · `/operations/measures` · `/operations/people` | view | Framework readiness with data coverage; measurable KPIs; company members |
| GET / PUT | `/operations/settings` | view / configure | Rule parameters and priority weights |
| GET / POST | `/operations/targets` | view / configure | Company KPI targets with the last-30-day value; POST adds a history row (`kpiId`, `machineCode` or `productId`, `target` or null to clear, `reason`) |
| GET / POST | `/operations/projects` | view / manage | Continuous improvement register; create manually or from a validated problem (`problemId`) |
| GET / PATCH | `/operations/projects/:id` | view / manage | Project detail with evaluation and the next allowed stages; edit fields |
| POST | `/operations/projects/:id/stage` | manage (approve for approved, standardised, closed, cancelled, reopen) | Move through the stage gates (`to`, `note`) |
| POST | `/operations/projects/:id/measurements` | manage | Baseline, check or monitor measurement (`kind`, `from`, `to`, `reason` to re-baseline). Append-only |
| POST | `/operations/projects/:id/decision` · `/verified-benefit` | approve | Adopt/adapt/abandon with a note; verified ₹ with evidence (also needs `reports.financial`) |
| POST / PATCH | `/operations/projects/:id/actions[/:actionId]` · `/causes[/:causeId]` | manage | Action plan; causes (verifying needs evidence) |
| POST / DELETE | `/operations/projects/:id/members[/:memberId]` | manage | RACI |
| POST / PUT / DELETE | `/operations/projects/:id/whys[/:chainId]` | manage | 5 Whys chains (`effect`, `steps: [{ answer, evidence }]`, ≤ 10). Edit/delete refused (409) once concluded |
| GET / POST | `/operations/fmea` | view / manage | FMEA register (filters `status`, `projectId`, `problemId`), open items first by current RPN. Create with `processStep`, `failureMode`, `effect`, `cause` (+ controls, links to `problemId`, `projectId`, `defectTypeId`, `machineCode`, `productId`) and optional `initial` assessment. Numbered `FMEA-0001` per company |
| GET / PATCH | `/operations/fmea/:id` | view / manage | Item with assessment history and recorded occurrence (ppm of the linked defect type, last 90 days, lower bound; needs `production.view`). PATCH edits fields or `status` (open → action_planned needs a recommended action, action_taken needs the action taken, closed needs a rating); closed items must be reopened first |
| POST | `/operations/fmea/:id/ratings` | manage | Append-only assessment: `stage` initial \| revised (revised needs the action taken), `severity`, `occurrence`, `detection` (1–10), `rationale`. Stored with method `rpn` v1 and its result. **Traditional RPN, not AIAG & VDA 2019 Action Priority** (owner decision OI-9) |
| GET / POST | `/operations/poka-yoke` | view / manage | Poka-Yoke proposals (`title`, `description`, `kind` prevention \| detection, `method` contact \| fixed_value \| motion_step, links to defect type, FMEA item, project, problem, machine, product). Numbered `PY-0001` |
| GET / PATCH | `/operations/poka-yoke/:id` | view / manage | Proposal with recorded scrap and defect rates before vs during the trial (evidence, needs `production.view`). PATCH: proposed ⇄ trial (needs `trialFrom`), → rejected (needs `rejectionReason`), rejected → proposed; verified proposals cannot change |
| POST | `/operations/poka-yoke/:id/verify` | **approve** | Verify a proposal on trial; `evidence` mandatory (owner decision OI-10; the database also refuses a verified row without evidence) |
| POST | `/operations/projects/:id/whys/:chainId/conclude` | manage | Records the last answer as a **suspected** cause (`category` = 6M) and freezes the chain; audited `oi.whys.concluded` |

### Maintenance

Module: `maintenance` (owner decision D10). Permissions: `view`, `create` (report), `manage` (jobs), `approve` (approve & release).

| Method | Path | Permission | Summary |
|---|---|---|---|
| GET | `/maintenance/jobs` · `/maintenance/jobs/:id` | view | Jobs (filters `status`, `machine`); `awaitingRelease` when approved work has not released a stopped machine |
| GET | `/maintenance/summary` | view | Per machine: dates, interval, overdue, open jobs, measured MTBF/MTTR (breakdown jobs, 365 days) next to the declared values |
| POST | `/maintenance/jobs` | create (breakdown, request) / manage (preventive, inspection) | `machineId`, `type`, `title`, `description`; numbered `MJ-0001` |
| PATCH | `/maintenance/jobs/:id` | manage | Title, description, assignee, planned date (not after approval or cancellation) |
| POST | `/maintenance/jobs/:id/plan` · `start` · `complete` · `cancel` | manage | `plannedDate`; —; `workDone` (required); `note` (required) |
| POST | `/maintenance/jobs/:id/approve` · `reject` | approve | Approval sets the machine's last-maintenance date (next date only for preventive jobs with `maintenanceIntervalDays`); never the status. Reject needs `note` |
| POST | `/maintenance/jobs/:id/release` | approve | `inspection` (required); sets the machine to Running; once per job |

### Machines

Module: `machines`.

| Method | Path | Summary |
|---|---|---|
| GET | `/machine` | List machines |
| POST | `/machine` | Create a machine |
| GET | `/machine/:id` | Get a machine |
| PUT | `/machine/:id` | Update a machine |
| PATCH | `/machine/:id` | Update a machine (same as PUT) |
| DELETE | `/machine/:id` | Delete a machine |

### Raw materials

Module: `inventory`.

**Stock (A8, 2026-11-26):** `PUT`/`PATCH` never change stock. A `currentStockLevel` that differs from the stored value is refused (400, code `STOCK_EDIT_REFUSED`, field error on `currentStockLevel`) and nothing in the request is saved; the unchanged value is accepted. Correct stock with a counted adjustment, `POST /inventory/adjustments` (`inventory.edit`, reason required, audited as `inventory.stock_adjusted`). Opening stock on `POST` is unchanged (an `OPENING` movement).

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

Module: `inventory`.

**Stock (A8, 2026-11-26):** `PUT`/`PATCH` never change stock. A `currentStockLevel` that differs from the stored value is refused (400, code `STOCK_EDIT_REFUSED`, field error on `currentStockLevel`) and nothing in the request is saved; the unchanged value is accepted. Correct stock with a counted adjustment, `POST /inventory/adjustments` (`inventory.edit`, reason required, audited as `inventory.stock_adjusted`). Opening stock on `POST` is unchanged (an `OPENING` movement).

| Method | Path | Summary |
|---|---|---|
| GET | `/packaging-materials` | List materials |
| POST | `/packaging-materials` | Create a packaging material |
| GET | `/packaging-materials/:id` | Get a packaging material |
| PUT | `/packaging-materials/:id` | Update a packaging material |
| PATCH | `/packaging-materials/:id` | Update a packaging material (same as PUT) |
| DELETE | `/packaging-materials/:id` | Delete a packaging material |

### Suppliers

Module: `suppliers`.

| Method | Path | Summary |
|---|---|---|
| GET | `/suppliers` | List suppliers |
| POST | `/suppliers` | Create a supplier |
| GET | `/suppliers/:id` | Get a supplier |
| PUT | `/suppliers/:id` | Update a supplier |
| PATCH | `/suppliers/:id` | Update a supplier (same as PUT) |
| DELETE | `/suppliers/:id` | Delete a supplier |

### Business customers

Module: `customers`.

| Method | Path | Summary |
|---|---|---|
| GET | `/businessCustomer` | List customers |
| POST | `/businessCustomer` | Create a customer |
| GET | `/businessCustomer/:id` | Get a customer |
| PUT | `/businessCustomer/:id` | Update a customer |
| PATCH | `/businessCustomer/:id` | Update a customer (same as PUT) |
| DELETE | `/businessCustomer/:id` | Delete a customer |

### Manual jobs

Module: `products`.

| Method | Path | Summary |
|---|---|---|
| GET | `/manualjob` | List jobs |
| POST | `/manualjob` | Create a manual job |
| GET | `/manualjob/:id` | Get a manual job |
| PUT | `/manualjob/:id` | Update a manual job |
| PATCH | `/manualjob/:id` | Update a manual job (same as PUT) |
| DELETE | `/manualjob/:id` | Delete a manual job |

### Products

Module: `products` (`POST /product/cost-preview` needs `products.view`).

**Stock (A8, 2026-11-26):** `PUT`/`PATCH` never change stock. A `currentStock` that differs from the stored value is refused (400, code `STOCK_EDIT_REFUSED`, field error on `currentStock`) and nothing in the request is saved; the unchanged value is accepted. Correct stock with a counted adjustment, `POST /inventory/adjustments` (`inventory.edit`, reason required, audited as `inventory.stock_adjusted`). Opening stock on `POST` is unchanged (an `OPENING` movement).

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

Module: `production`.

| Method | Path | Summary |
|---|---|---|
| GET | `/production/summary` | Production summary |
| GET | `/production/latest` | Entries from the most recent production day |
| GET | `/production/machineaverage` | All-time aggregated OEE per machine |
| POST | `/production/batch` | Save a shift for several machines (one entry per machine, day, shift and product; at most 1,440 planned minutes per machine per day). D8 slice 7: refused (409 `UNIFIED_RECORDING`) for a company in `unified` mode (also refused by a database trigger) |
| GET | `/production` | List production entries. Each has `recordedVia`: `machine_entry` (machine daily entry) or `run_entry` (D8 production run entry). Records replaced by a correction (D8 slice 4) are left out unless `includeCorrected=true`; they carry `supersededAt` and `supersededById` (the replacement). A linked run's row also has `productEntryId` (its stock record; absent on unlinked entries, which cannot be corrected), and a replacement has `correctedFromId` (the record it replaced). D8 slice 5: `productionOrderId` and `productionOrderNumber` when the run was saved against an order |
| POST | `/production` | Save one production entry. D8 slice 7: refused (409 `UNIFIED_RECORDING`) for a company in `unified` mode (also refused by a database trigger) |
| PUT | `/production/:id` | Update a production entry. On a `run_entry` run (D8 Q6) only `operatorName`, `availableMachineTime`, `plannedProductionTime`, `totalDowntime`, `changeoverTime` and the `defects` / `downtimes` / `changeovers` lines change; `reason` is required (≤ 500), quantities, product, machine, shift, date and `idealCycleTime` are refused (400, "use a correction"), an edit that changes nothing is refused, and the change is audited (`production.run_times_edited`: reason, changed fields, before/after, availability and OEE before/after) in the same transaction. Machine daily entries: unchanged, `reason` ignored. A record replaced by a correction (D8 slice 4) → 409: it is history; edit the current record. D8 slice 7: in `unified` mode a `machine_entry` record is history → 409 `UNIFIED_RECORDING` (a database trigger also refuses changes to its run, times and quantities); `run_entry` time edits are unchanged |
| DELETE | `/production/:id` | Delete a production entry. A `run_entry` run is refused (409; also refused by a database trigger): it is corrected, never deleted. A corrected original or a replacement (any recording source) is refused too (409; the correction record's foreign keys also refuse it in the database). D8 slice 7: in `unified` mode every `machine_entry` record is history → 409 `UNIFIED_RECORDING` (and a database trigger) |
| POST | `/production/:id/corrections` | D8 slice 4 correction (`production.correct`: Company Admin, Production Manager). `:id` = the machine entry of a **linked** run (unified or history-linked; unlinked entries → 409). Body `{ reason (required, ≤ 500), confirmPreviousPeriod?, productId?, machineId?, productionDate?, shift?, totalUnitsProduced?, scrapUnits?, reworkUnits?, idealCycleTime?, defects?, downtimes?, changeovers?, actualMaterialUsed? }`; omitted fields keep the original's values, lines are copied unless sent; material defaults to the original actuals when product and total are unchanged, else the BOM estimate. One transaction: lock the original rows → machine-day locks (sorted) → product and raw-material rows (sorted); the original pair is kept and marked superseded (frozen in the database); a new linked pair with the same `recordedVia` holds the corrected figures and passes every save rule (validation, duplicate, 1,440 minutes, stock clash); stock is reversed (`PRODUCTION_REVERSAL`, dated at the original run) and re-posted and checked on the **net** effect (refused only if an item would end below zero); a `production_corrections` row and audit `production.run_corrected` (reason, changed fields, before/after, stock effect, periods). A previous reporting month without `confirmPreviousPeriod: true` → 409 `PREVIOUS_PERIOD_CONFIRMATION_REQUIRED` naming the original and corrected periods. Saved `finances` rows are never changed; the response lists the ones to review. Already corrected → 409 naming the current record; nothing changed → 400. Returns `{ message, correctionId, changedFields, before, after, stockEffect: [{ itemType, code, name, before, after, change }], periods: { original, replacement, current, previous, confirmationRequired, confirmed }, financeReview: { note, records: [{ period, figures }] } }`. D8 slice 5: a run saved against a production order keeps it (the replacement inherits the order; its product cannot change → 400); a correction that raises the order's good units above the ordered quantity needs `production.override` and `orderOverrideReason` (403 / 409 as for runs; recorded with `source: correction`); the response and preview carry `productionOrder: { id, number, ordered, goodBefore, goodAfter, excess, needsOverride, canOverride }` |
| POST | `/production/:id/corrections/preview` | Same body and checks (`production.correct`), run in a transaction that is always rolled back: `{ canCorrect: true, … as above, correctionId: null }` or `{ canCorrect: false, refusal: { status, message, fields } }`. A previous period is reported (`periods.confirmationRequired`), not refused. Writes nothing |
| GET | `/production/:id/corrections` | Correction history (`production.view`) of the chain `:id` belongs to (original or any replacement): `{ productionId, currentProductionId, recordedVia, corrected, corrections: [{ reason, changedFields, before, after, stockEffect, originalPeriod, replacementPeriod, previousPeriodConfirmed, correctedBy, correctedAt, original/replacement ids }] }` |
| GET | `/production/recording-mode` | D8: the company's production recording mode (`legacy` / `pilot` / `unified`) and when it changed. In `unified` mode also `machineMadeProductIds`: products recorded with the run entry only (a machine routing, or ever recorded on a machine) |
| POST | `/production/runs` | D8 unified run save (`production.create`; pilot/unified only, 409 in legacy). Body `{ idempotencyKey, entries: [machine entry fields + productId (required) + actualMaterialUsed? + notes? + productionOrderId? + orderOverrideReason?] }` (≤ 100). D8 slice 5: `productionOrderId` links the run to a released or in-progress order for the same product (else 400/409 on `entries.<i>.productionOrderId`); a run that takes the order's good units above the ordered quantity needs `production.override` (403 `ORDER_OVERRUN_NOT_AUTHORISED`, also for operators who send a reason) and `orderOverrideReason` (409 `ORDER_OVERRUN_REASON_REQUIRED` on `entries.<i>.orderOverrideReason`); authorised overruns are recorded (`production_order_overruns`, order history, audit `production.order_overrun`). Order rows are locked after the machine-day locks, so concurrent saves cannot both pass the limit; the first run of a released order moves it to in progress (recorded). Results carry `productionOrderId`. One transaction writes each run's machine entry and stock record with the same quantities, linked; all or nothing. Same key + same content → stored result (`replayed: true`); same key + other content → 409 |
| POST | `/production/runs/preview` | D8 slice 3, read-only (`production.create`; 409 in legacy). Body `{ entries }` as for `/production/runs`. Returns `{ runs, materials: [{ code, name, uom, inStock, consumed, after, short }], products: [{ productId, code, name, inStock, added, consumed, after, short }], shortages, problems, notices, warnings, orders: [{ orderId, number, ordered, goodBefore, goodAfter, remaining, excess, runs, overrunRuns, authorisation: not_needed | not_allowed | reason_needed | given }], canSave, note }`: an over-order run without the permission or the reason is a problem (blocks `canSave`), an authorised one a notice; the save's stock maths (actual usage or BOM estimate, components made first, good = total − scrap) and the refusals it would give (same run already recorded, more than 1,440 planned minutes a machine-day). Nothing is saved or locked; the save recalculates and checks everything again. Field errors name the run (`entries.<i>`), as on `/production/runs` |
| GET | `/production/history-links` | D8: linked runs, exact matches not yet linked, and every unmatched machine/product entry with the reason (review only; linking is done by `npm run production:link-history` after a backup). For a linked run, `PUT /production/:id` refuses quantity, product, machine, shift and date changes |
| GET / POST / PUT / DELETE | `/downtime-reasons[/:id]` | Downtime reasons (D9): the list creates the company's 7 standard reasons if missing. `code`, `name`, `planned`, `description`, `active`. Standard reasons keep code and name and cannot be deleted. Reading needs `production.view`; changes need `production.edit` |
| GET / POST / PUT / DELETE | `/defect-types[/:id]` | Defect-type master (`code`, `name`, `category`, `description`, `active`). Reading needs `production.view`; changes need `production.edit`. Delete refused while a defect line uses the type |

Entries accept optional `changeovers: [{ fromProductId, toProductId, totalMinutes, internalMinutes, externalMinutes, activities: [{ description, minutes, kind: "internal" | "external" }] }]` (D11: total = internal + external; Σ internal ≤ `changeoverTime`; activities add up), optional `downtimes: [{ reasonId, minutes, note }]` (D9: Σ minutes ≤ `totalDowntime` + `changeoverTime`, the rest unclassified) and optional `defects: [{ defectTypeId, disposition: "Scrap" | "Rework", quantity }]` (owner decision OI-7). Σ Scrap lines ≤ `scrapUnits` and Σ Rework lines ≤ `reworkUnits`; the rest stays not classified. On update, omit `defects` to keep the saved lines, send `[]` to clear them. Responses include the lines with the type's `code` and `name`.

### Production pilot verification

Module: `production` (D8 slice 7; owner decision 2026-11-25). The checks a company must pass before a Super Admin may move it from `pilot` to `unified`, computed from its records each time (counts only).

| Method | Path | Summary |
|---|---|---|
| GET | `/production-readiness` | `production.view`. `{ mode, pilotStartedAt, ready, minimumDays: 10, checks: [{ id, label, passed, detail }], signoff, signoffs: [{ id, at, by, role, note, confirmations, pilotStartedAt, report }] }`. Checks: `pilot_days` (≥ 10 distinct production days with active unified runs since the pilot started), `unlinked_entries` (Run links review, all time: exact matches not yet linked + unmatched entries, except machine-less product entries of products never made on a machine), `stock_ledger` (`/inventory/reconciliation` 0 mismatches), `production_stock` (each stock record's net finished-goods movements = its good units, 0 once superseded; linked pairs agree), `correction_audit` (each correction has its audit row, superseded originals and stock reversal), `reports_reconcile` (pilot period: machine-entry good = stock-record good = ledger output; stored OEE = recomputed), `critical_defects` (no high-severity production data-quality finding in the pilot period), `signoff` (a sign-off during the current pilot). Outside the pilot `checks` is empty |
| POST | `/production-readiness/signoff` | `production.signoff` (Company Admin, Production Manager). `{ note (required, ≤ 1,000), operationalReadiness: true, noCriticalDefects: true }` → 201 `{ id, at, by, role, note, confirmations: { operationalReadiness, noCriticalDefects }, checks }`. Pilot companies only and only when checks 0–6 all pass now (409 otherwise, naming the failing checks); a missing note or either confirmation → 400. Append-only (insert-only for the app role; the DB refuses a row without the readiness confirmation), stores the report as signed, audited `production.pilot_signed_off` with `signer { id, email, role }`, `signedAt`, `confirmations`, note and checks |

### Production orders

Module: `production` (D8 slice 5; plan decisions Q4, Q5). Pilot and unified companies only: 409 for legacy companies. Reading needs `production.view`; every change needs `production.plan` (Company Admin, Production Manager). Orders are cancelled or closed, never deleted; every step is in the order history and the audit log (`production_order.<action>`). Quantities come from the order's **active** runs (stock records; a corrected run counts once, with its corrected figures): `progress = { ordered, planned, runs, produced, good, scrap, rework, remaining = max(ordered − good, 0), overproduction = max(good − ordered, 0), completion = good ÷ ordered %, plannedRemaining }`.

| Method | Path | Summary |
|---|---|---|
| GET | `/production-orders` | List. `status` (comma list of draft, planned, released, in_progress, completed, partially_completed, cancelled), `productId`, `customerId`, `q` (number, product, customer, reference), `overdue=true`, `sort` (number, plannedEndDate, priority, status, createdAt, completion), `dir`, `page`, `pageSize` (≤ 200, default 50). `{ items, total, page, pageSize, summary: { byStatus, overdue, overproduced } }` |
| GET | `/production-orders/open` | Released and in-progress orders (`productId` optional): the run entry screen's choices |
| GET | `/production-orders/:id` | The order with `progress`, `runs` (active), `oee` (aggregateOee of its runs), `materials` (used vs BOM for planned and produced), `materialCost`, `correctedRuns`, `overruns`, `history`, `actions` allowed now, `editable` fields |
| POST | `/production-orders` | Create a draft numbered `PO-<year>-0001`. `{ productId, quantity (whole ≥ 1), plannedQuantity? (≥ quantity), priority? (low, normal, high, urgent), plannedStartDate?, plannedEndDate? (YYYY-MM-DD, end ≥ start), customerId?, salesOrderId? (same product; sets the customer), customerReference?, notes? }` |
| PATCH | `/production-orders/:id` | Edit. Draft/planned: every field. Released/in progress: reference, quantities (never below the good units made), priority, dates, notes. Closed: none (400). Before/after in the history |
| POST | `/production-orders/:id/notes` | `{ note }` added to the history (any status) |
| POST | `/production-orders/:id/:action` | `plan` (draft → planned; needs both dates), `release` (planned → released), `unrelease` (released → planned; no runs), `complete` (in_progress → completed; good ≥ ordered), `close` (in_progress → partially_completed; `reason`; good < ordered), `cancel` (draft/planned/released → cancelled; `reason`; no runs). Wrong status → 409; missing date or reason → 400. released → in_progress happens when the first run is saved |

### Product production (stock movements)

Module: `production` (`POST /productproduction/estimated` and `/actual` need `production.view`).

| Method | Path | Summary |
|---|---|---|
| GET | `/productproduction/productproductionusage` | Raw-material consumption per day and daily average |
| POST | `/productproduction/estimated` | Estimate material needs for planned production |
| POST | `/productproduction/actual` | Sum actual material usage over posted entries (legacy helper) |
| POST | `/productproduction/batch` | Save a day of product production. D8 slice 7: in `unified` mode an entry for a machine-made product (named machine, machine routing, or ever recorded on a machine) → 409 `UNIFIED_RECORDING`, whole batch; other products are saved as before. A database trigger refuses the same rows |
| GET | `/productproduction` | List product production entries. Records replaced by a correction (D8 slice 4) are left out unless `includeCorrected=true` (then marked `supersededAt`, `supersededById`). A replacement also has `correctedFromId` (the record it replaced). D8 slice 5: rows carry `productionOrderId` when the run was saved against an order |
| POST | `/productproduction` | Save one product production entry. D8 slice 7: as for the batch in `unified` mode |
| DELETE | `/productproduction/:id` | Delete an entry and reverse its stock movements. Refused (409) for the stock record of a `run_entry` run, and for a corrected original or a replacement (D8 slice 4). The list (`GET /productproduction`) adds `productionId` and `recordedVia` for linked entries. D8 slice 7: in `unified` mode a machine-made product's entry is history → 409 `UNIFIED_RECORDING` (and a database trigger) |

### Stock intake (GRN)

Module: `grn`.

| Method | Path | Summary |
|---|---|---|
| GET | `/rawmaterialstock` | List goods received notes |
| POST | `/rawmaterialstock` | Record a goods received note (the unit must be the material's stock unit) |

### Orders

Module: `sales` (`PUT /orders/cancel/:id` needs `sales.cancel`; payments and credit notes need `sales.edit`).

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
| PUT | `/orders/deliver/:id` | Deliver units against an order (whole units only) |
| PUT | `/orders/complete/:id` | Deliver everything that remains |
| PUT | `/orders/cancel/:id` | Cancel the undelivered part of an order |
| POST | `/orders/:id/payments` | Record a customer payment |
| POST | `/orders/:id/credit-notes` | Add a credit note (a `Refunded` note is capped by the amount received and not posted to the ledger as an adjustment) |
| GET | `/orders/customer/:id` | Orders of one customer |
| GET | `/orders/:id` | One order with its sales ledger and invoices |
| GET | `/orders` | All orders |
| POST | `/orders` | Create a sales order |

### Customer insights

Module: `sales`.

| Method | Path | Summary |
|---|---|---|
| GET | `/customer-insights/churn` | Churn and volume trend |
| GET | `/customers/:id` | One customer (bare object) |

### Ledgers & invoices

Module: `ledgers`; the `/financial/invoice…` routes belong to `invoicing` (`invoicing.view`, `.create`, `.edit` for status).

| Method | Path | Summary |
|---|---|---|
| GET | `/financial/overview` | Financial dashboard. `receivable` = invoiced and unpaid (aged by invoice due date); `customerAdvances` = received ahead of delivery; `unbilledOrderValue` = open orders not yet invoiced |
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
| PUT | `/financial/invoice/:id/status` | Change an invoice status. `Paid` only when the order is settled, `Issued` only while money is pending; `Cancelled`/`Draft` are refused (reverse with a credit note) |
| GET | `/financial/invoice` | All invoices |
| POST | `/financial/invoice` | Not supported |
| GET | `/financial/invoice/:id` | One invoice |

### Monthly finance

Module: `finance`.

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

Module: `dashboard`. Sections of `/dashboard/summary` the user cannot see (module not enabled or no view permission) are `null` and their alerts are left out. D8 slice 5: `productionOrders: { open, planned, overdue, overproduced, goodToMake }` (`production.view`; `null` for legacy companies) and `production_order` alerts for open orders past their planned end date. `GET /dashboard/inventory` needs `inventory.view`.

| Method | Path | Summary |
|---|---|---|
| GET | `/dashboard/summary` | Overview page data |
| GET | `/dashboard/inventory` | Inventory analytics |

### Authentication

Public unless marked. Responses never reveal whether an email address has an account.

| Method | Path | Summary |
|---|---|---|
| POST | `/auth/login` | Sign in to the company portal; sets the refresh cookie |
| POST | `/auth/platform/login` | Sign in to the Super Admin portal |
| POST | `/auth/refresh` | New access token from the refresh cookie (needs `X-NeuraOps-CSRF: 1`); rotates the cookie, and reuse of a rotated token revokes the session |
| POST | `/auth/logout` | Revoke this browser's session (needs `X-NeuraOps-CSRF: 1`) |
| GET | `/auth/me` | Signed in: user, scope, company profile, role, effective permissions and module statuses |
| POST | `/auth/password/change` | Signed in: change password; signs out every other session |
| POST | `/auth/password/forgot` | Email a reset link (always 202 with the same message) |
| GET | `/auth/password/reset/:token` | Check a reset link |
| POST | `/auth/password/reset` | Set a new password with a reset link (single use, 1 hour) |
| GET | `/auth/email/verify/:token` | Check a confirmation link (`needsPassword` for new Super Admins) |
| POST | `/auth/email/verify` | Confirm an email address (and set the password of a new Super Admin) |
| POST | `/auth/email/resend` | Send a new confirmation link (always 202) |
| GET | `/auth/invitations/:token` | Open an invitation: company, email, role, expiry, whether terms must be accepted |
| POST | `/auth/invitations/accept` | Accept: create the account and sign in when the company allows it |

### Company administration

The company is always the signed-in user's. Available while the company is onboarding.

| Method | Path | Permission | Summary |
|---|---|---|---|
| GET | `/company` | `settings.view` | Company profile and settings |
| PUT | `/company` | `settings.edit` | Update profile, GST, invoice numbering, logo, preferences |
| GET | `/company/onboarding` | `settings.view` | Onboarding checklist |
| POST | `/company/onboarding/complete` | `settings.edit` | Submit onboarding (profile complete, at least one module requested) |
| GET | `/company/modules` | `settings.modules` | Catalogue with this company's status, dependencies and blockers |
| GET | `/company/module-requests` | `settings.modules` | Request history (without the platform's internal notes) |
| POST | `/company/module-requests` | `settings.modules` | Request modules `{ moduleKeys, reason? }`; dependencies must be approved, pending or requested together |
| POST | `/company/module-requests/:id/cancel` | `settings.modules` | Cancel a pending request |
| GET | `/company/permissions` | `employees.view` | Permission catalogue grouped by module |
| GET | `/company/roles` | `employees.view` | Roles with permissions and member counts |
| POST | `/company/roles` | `employees.roles` | Create a custom role (only with permissions you hold) |
| PUT | `/company/roles/:id` | `employees.roles` | Change a role (the Company Admin role is locked) |
| DELETE | `/company/roles/:id` | `employees.roles` | Delete an unused custom role |
| GET | `/company/employees` | `employees.view` | Employees |
| PATCH | `/company/employees/:id` | `employees.edit` | Edit name, phone, job title, role (not your own role; never demote the last Company Admin) |
| POST | `/company/employees/:id/deactivate` | `employees.deactivate` | Deactivate and sign out everywhere |
| POST | `/company/employees/:id/activate` | `employees.deactivate` | Reactivate |
| GET | `/company/invitations` | `employees.view` | Invitations with state and email delivery status |
| POST | `/company/invitations` | `employees.invite` | Invite `{ email, name, roleId, jobTitle? }` |
| POST | `/company/invitations/:id/resend` | `employees.invite` | New link and expiry; the old link stops working |
| POST | `/company/invitations/:id/revoke` | `employees.invite` | Revoke a pending invitation |
| GET | `/company/audit-logs` | `settings.audit` | This company's audit log (paginated) |

**Audited ERP events** (`action`, recorded in the same transaction as the change; `metadata` holds the record and, for edits, `changes: { field: { from, to } }`). Added 2026-11-26 (A5):
- master data: `raw_material.*`, `packaging_material.*`, `product.*`, `machine.*`, `supplier.*`, `customer.*`, `manual_job.*`, `defect_type.*`, `downtime_reason.*` with `.created`, `.updated` (changed fields only; stock levels cannot change here since A8 and are audited as `inventory.stock_adjusted` on the stock card), `.deleted`;
- money and documents: `order.created`, `order.delivered` (invoice number and totals), `order.payment_recorded` (also for payments entered on the sales ledger; pending before and after), `purchase_ledger.payment_recorded` (balance before and after), `purchase_ledger.created`, `grn.created` (stock and last purchase price before and after), `finance.created` / `finance.updated` / `finance.deleted`;
- production: `production.machine_entry_updated` (changed fields, OEE before and after).

Already audited before: `order.cancelled`, `order.credit_note_added`, `invoice.status_changed`, `inventory.stock_adjusted`, production deletions, corrections, run edits, orders, sign-off, recording mode, maintenance, Operations Intelligence, roles, employees, invitations, modules and company settings. The audit log is append-only (database trigger, also for the owner; the API role has no TRUNCATE).

### Platform (Super Admin)

Paginated lists accept `page`, `pageSize` (≤ 100), `search`, `order` and answer `{ items, total, page, pageSize }`.

| Method | Path | Summary |
|---|---|---|
| GET | `/platform/dashboard` | Platform metrics and monthly series |
| GET | `/platform/companies` | Companies (`status`, `sort` = `createdAt` / `name` / `status`) |
| POST | `/platform/companies` | Create a company (INVITED) and invite its Company Admin |
| GET | `/platform/companies/:id` | Company details (no operational data) |
| PUT | `/platform/companies/:id` | Edit the company profile |
| POST | `/platform/companies/:id/status` | `activate`, `suspend`, `reactivate`, `archive`, `unarchive` (`reason` required to suspend or archive) |
| GET | `/platform/companies/:id/employees` | Who works there: names, roles, status |
| GET | `/platform/companies/:id/invitations` | Invitations of the company |
| POST | `/platform/companies/:id/invitations` | Invite another Company Admin |
| GET | `/platform/companies/:id/production-recording-mode` | D8 rollout (Super Admin): `{ companyId, mode, readiness, changedAt, changedBy, reason, history: [{ at, by, role, from, to, reason }] }` from the audit log. D8 slice 7: in the pilot `readiness = { ready, pilotStartedAt, checks: [{ id, label, passed, detail }], signoff: { at, by, role, note } }` (results and counts only), else null. No ERP records |
| POST | `/platform/companies/:id/production-recording-mode` | D8 rollout: `{ mode: legacy\|pilot\|unified, reason }` (reason required). Moves: legacy ⇄ pilot ⇄ unified only (409 otherwise; also a database trigger). D8 slice 7: `unified` re-runs every pilot check, the sign-off included, in the same transaction under the exclusive recording-mode lock (production writes wait) → 409 `PILOT_VERIFICATION_FAILED` naming the failing checks; the database also refuses unified without a sign-off from the current pilot. Audited (with the checks and the sign-off for unified); returns only the mode, time, actor and reason |
| GET | `/platform/companies/:id/modules` | Every module and the company's entitlement |
| POST | `/platform/companies/:id/modules/:key` | `grant`, `suspend`, `restore`, `revoke` a module (`reason` required to suspend or revoke) |
| GET | `/platform/companies/:id/module-history` | Entitlement history (append-only) |
| GET | `/platform/modules` | Module catalogue with usage counts |
| PATCH | `/platform/modules/:key` | Switch a module off for everyone, hide it, or change its description |
| GET | `/platform/module-requests` | Requests (`status`, `companyId`, `moduleKey`) |
| POST | `/platform/module-requests/decide` | Approve or reject `{ requestIds, decision, decisionNote?, internalNote? }` (bulk) |
| GET | `/platform/invitations` | All invitations (`state`, `kind`) |
| POST | `/platform/invitations/:id/resend` | Resend an invitation |
| POST | `/platform/invitations/:id/revoke` | Revoke an invitation |
| GET | `/platform/admins` | Super Admin accounts |
| POST | `/platform/admins` | Add a Super Admin (emailed a link to confirm and set a password) |
| POST | `/platform/admins/:id/suspend` | Suspend a Super Admin (not yourself, not the last one) |
| POST | `/platform/admins/:id/activate` | Reactivate a Super Admin |
| GET | `/platform/emails` | Email outbox with delivery status |
| POST | `/platform/emails/:id/retry` | Retry a failed notification (emails with one-time links are re-issued instead) |
| GET | `/platform/audit-logs` | Platform audit log (`companyId`, `actorId`, `action`) |

### Webhooks

| Method | Path | Summary |
|---|---|---|
| POST | `/webhooks/resend` | Resend delivery events, verified with `RESEND_WEBHOOK_SECRET` (Svix signature), applied once per event id. Not in Swagger. |

## Examples

Sign in (company user), then send the token with every request:

```http
POST /api/v1/auth/login
Content-Type: application/json

{ "email": "priya@acme-plastics.example", "password": "…", "rememberMe": false }
```

```json
{ "accessToken": "eyJhbGciOiJIUzI1NiIs…", "expiresIn": 900, "scope": "company", "home": "/dashboard" }
```

The examples below omit it, but each one needs `Authorization: Bearer <accessToken>`, and the module and permission listed for its section.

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

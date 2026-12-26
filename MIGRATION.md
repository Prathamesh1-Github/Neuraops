# Backend migration: Express + MongoDB → NestJS + TypeScript + Prisma + PostgreSQL

> **History.** The application now runs on MongoDB again: see [docs/MONGODB.md](docs/MONGODB.md). Commands and database details below describe the PostgreSQL version.

Branch `feat/best-practices`. Plan and inventories: [MIGRATION_PLAN.md](MIGRATION_PLAN.md). Data migration results: [MONGODB_TO_POSTGRESQL_MIGRATION_REPORT.md](MONGODB_TO_POSTGRESQL_MIGRATION_REPORT.md). API reference: [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## 1. Outcome

| Area | Result |
|---|---|
| API compatibility | All **106** legacy routes ported. A side-by-side harness ran the legacy API (MongoDB) and the new API (PostgreSQL, migrated from the same data): **68/68** read cases and **118/118** write-scenario steps return identical status codes and JSON bodies (see §4 for the documented exceptions it accounts for). |
| Data | 351 documents in 15 application collections migrated (756 rows in PostgreSQL including the normalised child rows) and verified field-by-field: 0 failures, 0 mismatches; 1 document from an unused collection archived. |
| Seed | The TypeScript seed reproduces the legacy demo data exactly: **29/29** aggregate endpoints identical after seeding both stacks. |
| Tests | 55 unit tests, 41 e2e tests (real app + PostgreSQL), all passing. |
| Quality gates | `tsc --strict` clean, ESLint (type-aware) clean, Prettier clean, production build succeeds. |
| Frontend | No changes required; it type-checks and builds unchanged. |

## 2. Architecture

```
Backend/
├── prisma/            schema.prisma, migrations/, seed.ts
├── prisma.config.ts   Prisma 7 configuration (DATABASE_URL, migrations, seed)
├── src/
│   ├── main.ts, app.module.ts, app.setup.ts   bootstrap; app.setup is shared with e2e tests
│   ├── config/        env validation (fails fast) + typed config
│   ├── common/        enums (label codecs), errors, exception filter, validation (DTO field
│   │                  decorators, record validator), ObjectId pipe, serialization, Swagger helpers
│   ├── database/      PrismaModule/Service, transaction helper, row/advisory locks, document numbering
│   └── modules/       machines · materials (raw + packaging) · suppliers · customers · manual-jobs ·
│                      products (+ costing) · production (OEE) · product-production (stock moves) ·
│                      stock-intake (GRN) · orders (+ order finance, customer insights) ·
│                      ledgers (sales, purchase, invoices, overview) · finance · dashboard · health
├── tools/mongo-migration/   standalone MongoDB → PostgreSQL migration CLI (not loaded by the API)
└── test/              e2e/ (Jest + Supertest), regression/ (legacy-vs-new harness)
```

Per module: `*.dto.ts` (request shape + casting), `*.rules.ts` (business validation on the merged record + JSON serialization), `*.service.ts` (business logic, transactions), `*.controller.ts` (HTTP only), `*.module.ts`. Master data shares a typed CRUD base (`MasterCrudService`) and a controller factory — the successors of the legacy `crudFactory` / `resource()` helpers.

## 3. Key decisions

| Decision | Why |
|---|---|
| **NestJS 11** (not 12) | Nest 12 packages are ESM-only; Jest/ts-jest would need experimental VM-modules mode. Nest 11 is maintained and CommonJS. Upgrade path: switch the project to ESM (`"type": "module"`, `.js` import suffixes) and Jest's ESM mode, then bump. |
| **TypeScript 5.9** | TypeScript 7 (native compiler) is not supported by ts-jest yet; 5.9 fully supports decorator metadata. |
| **Prisma 7.10 + `@prisma/adapter-pg`** | Current stable Prisma (8 is RC). Client generated into `src/generated/prisma` (git-ignored, generated on `npm install`). |
| **Primary keys stay ObjectId-compatible** (`CHAR(24)`) | Every URL, autosaved form draft and id-keyed map (`componentsConsumed`) in the frontend keeps working; migrated rows keep their original `_id` (so the original id *is* the legacy identifier) and the migration is idempotent. New ids come from a `generate_object_id()` SQL default (timestamp + random, so they sort by creation time). |
| **Normalised schema** | 38 tables: every embedded array became a child table with a `position` column (order preserved) and its own id (the API exposes them); FKs with explicit `RESTRICT` / `CASCADE` / `SET NULL`; JSONB used only for the archive of unused legacy collections. |
| **PostgreSQL enums with legacy labels** | `@map("In Progress")` etc.; a codec (`src/common/enums.ts`) converts keys ↔ labels so the API keeps the exact strings. |
| **`double precision` for numbers** | Legacy values are JS doubles rounded by the app to 2/4 dp; keeping doubles makes every calculation bit-identical (verified). Moving money columns to `numeric` later is a contained change. |
| **`COLLATE "C"` on sorted code columns** | Byte-wise ordering identical to MongoDB for `machineId`, material codes, product codes, names, document numbers. |
| **Validation in two layers** | DTOs (class-validator) cast and type-check input exactly as Mongoose did (`''`/`null` clear a field, numeric strings → numbers, `trim`/`uppercase`); business rules run on the *merged* record (create and partial update alike), with the legacy messages and field order. |
| **Serialisers reproduce Mongoose `toJSON`** | `_id`, `id` alias where the legacy model had virtuals, virtuals recomputed from whatever fields a populate selected (e.g. an invoice's `order` has `subtotal: 0` because price wasn't selected), unset fields omitted. |
| **Transactions + locks** | Every multi-step write is one PostgreSQL transaction. Stock rows are locked `FOR UPDATE` during movements; `SO-`/`INV-`/`GRN-` numbers are generated under an advisory lock. |
| **No authentication** | The legacy API had none and the frontend sends no credentials. Adding auth would break the frontend, so it was not added silently — see §6. |

## 4. API compatibility notes

Response shapes, status codes, messages and calculations are unchanged. The differences below are deliberate; none affects the current frontend (verified by grepping its usage and by the regression harness).

| # | Difference | Legacy | New | Impact |
|---|---|---|---|---|
| 1 | `__v` version key | returned | not returned | Frontend never reads it. |
| 2 | Malformed JSON body / body > 1 MB | 500 | 400 / 413 | Correct status codes. |
| 3 | Batch endpoints (`/production/batch`, `/productproduction/batch`, `/orders/bulk-deliver`) and every multi-step write | atomic only on a replica set; on a standalone MongoDB (local dev) a failure part-way left partial writes | always atomic | Bug fix. The harness compares against legacy on a replica set (its intended setup), where behaviour is identical. |
| 4 | Order of records with **equal** sort keys (e.g. two ledgers due the same day) | unspecified (MongoDB's in-memory sort is not stable) | creation time, then id | Deterministic. |
| 5 | BOM line `_id`s (`rawMaterials[]`, `components[]`) | regenerated on every re-cost | stable | Nothing references BOM line ids. |
| 6 | Input of the wrong *type* (e.g. `"abc"` for a number) | Mongoose cast message | `Must be a number` / `Must be a valid date` … (same `{ message, fields }` shape and field path) | Messages only. Required/enum/range/business-rule messages are unchanged. |
| 7 | References to records that don't exist | stored as dangling ids | rejected: `Selected product does not exist` (production entries) or 400 `A referenced record does not exist or is still in use` | Referential integrity. |
| 8 | Renaming a machine / raw-material **code** | product routings, BOMs and production entries kept the old code (orphaned) | renamed along (FK `ON UPDATE CASCADE`), products re-costed | Bug fix. |
| 9 | Clearing (sending `null`) a numeric field that has a default (e.g. `reorderPoint`, finance cost lines) | stored `null` | stores the default (`0`) | Calculations already treated `null` as 0. |
| 10 | `POST /orders` body fields `status`, `financialStatus`, `quantityDelivered`, `remainingQuantity` | `status` was accepted (an order could be created already cancelled) | ignored (derived) | Closes a loophole; frontend never sends them. |
| 11 | `PUT /financial/invoice/:id/status` without a valid `status` | removed the status | 400 `Choose one of: Draft, Issued, Paid, Cancelled` | Validation. |
| 12 | Duplicate with several unique fields colliding at once | names one of them (database's choice) | names one of them (database's choice) | Unspecified in both; single-field duplicates are identical. |
| 13 | `Machine X does not exist` message | echoed the input as typed | shows the code upper-cased | Cosmetic. |
| 14 | Rate limiting | none | 1000 requests / 60 s per IP (configurable) | Far above normal use. |

Unchanged: `/api/v1` prefix, every path and method, `{ message, fields? }` errors, 400 `Invalid value for _id` for malformed ids, `Route <METHOD> <url> does not exist` for unknown routes, `Access-Control-Allow-Origin: *` unless `CORS_ORIGIN` is set (now also accepts a comma-separated list).

## 5. Data migration

`npm run migrate:mongo` (in `Backend/`) — see the report for the latest run.

- Reads MongoDB only; never modifies or deletes it.
- Upserts by original `_id` in foreign-key order, one transaction per batch (default 200); if a batch fails, documents are retried one by one and each failure is stored with its reason and the full document in `data_migration_failures` — nothing is skipped silently.
- Idempotent and resumable: re-running re-syncs every record (used for the final sync at cut-over).
- Dangling optional references are cleared and dangling embedded lines dropped **with a warning that includes the original data**; documents missing a required parent fail and are reported.
- Collections the application doesn't use are archived verbatim (Extended JSON) in `legacy_documents`.
- Verification: counts, field-by-field comparison of every row with its source document, embedded-list counts, both directions of 1:1 references, and 14 business totals computed independently in each database. Exit code 1 unless everything passes.

## 6. Known limitations and follow-ups

1. **No authentication or authorisation (pre-existing).** Anyone who can reach the API can read and change all ERP data. This is the most important follow-up: add login (e.g. JWT in an `Authorization` header or an HTTP-only cookie) and role guards, together with the frontend changes. Until then, deploy the API only on a trusted network or behind an authenticating proxy.
2. **`pg` deprecation warning** — Prisma 7's query interpreter runs some relation loads concurrently inside an interactive transaction, which `pg` 8 reports once per process (`Calling client.query() when the client is already executing a query`). No functional effect; it will be resolved by a Prisma/adapter update.
3. **Money columns are `double precision`** (see §3). Values are rounded by the application exactly as before.
4. **The UI was not clicked through by hand.** Compatibility is verified at the API-contract level (every route, identical payloads) and the frontend builds unchanged.
5. **`companies` archive** — the one archived legacy document contains a `password` field from an earlier feature; it is not exposed by the API. Decide whether to keep or delete it (`DELETE FROM legacy_documents WHERE collection = 'companies'`).
6. Upgrading to NestJS 12 requires moving to ESM (see §3).

## 7. Cut-over runbook

1. Provision PostgreSQL; in `Backend/.env` set `DATABASE_URL` (and `CORS_ORIGIN` to the frontend origin).
2. `npm ci && npm run db:deploy` — creates the schema (`prisma migrate deploy`; never auto-sync in production).
3. Put the legacy API in maintenance (stop writes), then `npm run migrate:mongo -- --mongo-uri <MongoDB URI>`. Proceed only if the report says **PASSED**.
4. `npm run build && npm run start:prod` (port from `PORT`). The frontend keeps `VITE_API_URL=…/api/v1`.
5. Smoke-test the main flows. Keep MongoDB untouched as the fallback; rollback = point the frontend back to the legacy API.
6. After acceptance, decommission MongoDB on your own schedule.

## 8. Dependencies

Removed (unused or replaced): `mongoose`, `express-async-errors`, `http-status-codes`, `joi`, `jsonwebtoken`, `bcryptjs`, `fast-two-sms`, `swagger-ui-express`, `yamljs`, `moment`, `rate-limiter`, `xss-clean`, `express-rate-limit`, `cors`, `nodemon`.

Added (runtime): `@nestjs/{core,common,platform-express,config,swagger,throttler}` (framework, config, OpenAPI, rate limiting), `@prisma/client` + `@prisma/adapter-pg` (ORM + PostgreSQL driver), `class-validator` + `class-transformer` (validation), `helmet` (security headers), `dotenv`, `reflect-metadata`, `rxjs` (Nest peer deps).
Added (development): `typescript`, `@nestjs/{cli,schematics,testing}`, `prisma`, `jest`, `ts-jest`, `supertest`, `eslint`, `typescript-eslint`, `prettier`, `tsx` (scripts), `mongodb` (migration tool only — not loaded by the API).

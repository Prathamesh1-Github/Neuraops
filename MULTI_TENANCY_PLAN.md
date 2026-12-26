# NeuraOps multi-tenancy plan

> **History.** The application now runs on MongoDB again: see [docs/MONGODB.md](docs/MONGODB.md). Commands and database details below describe the PostgreSQL version.

Branch `feat/multi-tenancy`, created from `feat/best-practices` at `9c0c8c1`.

This document is the Phase 1 audit and the design that the later phases implement. It describes the code as it is on the base branch, then what changes. Where the implementation differs from the first draft of this plan, the section says so (marked **As built**).

## Audit findings that change the brief

Four things in the repository differ from what the brief assumes. Each one changes the scope of the work.

| Brief assumes | Repository has | Consequence |
|---|---|---|
| Existing authentication to extend | No authentication at all. No users table, no login, no guards. Swagger states "The API has no authentication". | Auth (users, password hashing, JWT, refresh, guards) is built from scratch. |
| Existing users to migrate | No user records | The migration creates the initial company and moves the ERP data into it. Its first Company Admin and the first Super Admin are created by a bootstrap command, not migrated. |
| Resend already in use | No email code, `resend` not installed | The email module is new. |
| File uploads, background jobs, WebSockets, caches, PDFs to isolate | None on the server. CSV export and invoice PDF (`jspdf`) are generated in the browser from API responses. | Section 20 of the brief reduces to: the API responses those exports are built from must be tenant-scoped. Logo upload is the only new file workflow. |

## 1. Existing architecture

**Backend** (`Backend/`, NestJS 11, Prisma 7 with the `pg` driver adapter, PostgreSQL 18 locally)

- `src/app.module.ts` wires 13 feature modules plus `HealthController`. The only global guard is `ThrottlerGuard`.
- `src/app.setup.ts` sets the `api/v1` prefix, helmet, CORS, a global validation pipe, `AllExceptionsFilter` and Swagger at `/api/docs`. It is shared by `main.ts` and the e2e tests.
- `src/config/configuration.ts` validates environment variables at boot with `class-validator`.
- `src/database/prisma.service.ts` is a `PrismaClient` subclass injected everywhere. Every multi-step write goes through `PrismaService.transaction(fn)`.
- `src/database/locks.ts` holds the only raw SQL in the API: one advisory lock and five `SELECT … FOR UPDATE` row locks.
- `src/database/numbering.ts` generates `SO-`, `INV-` and `GRN-` numbers as "highest existing number with this prefix + 1" under an advisory lock.
- `src/modules/masters/` provides `MasterCrudService` and `CrudController`, the base for the six master-data resources.
- Errors are `{ message, fields? }` everywhere (`common/errors`, `common/filters`).
- There are about 215 Prisma call sites across 19 service files.
- No interceptors, middleware, background jobs, schedulers, WebSockets, file handling or outbound integrations.

**Frontend** (`Frontend/`, React 18, Vite 5, react-router 7, Tailwind, shadcn/Radix, axios, recharts)

- `src/App.tsx` declares every route under one `AppLayout`. There is no route protection.
- `src/lib/api.ts` is one axios instance with no auth header and no interceptors.
- `src/lib/navigation.ts` is the single static `NAV` definition used by the sidebar, command menu, breadcrumbs and the "All modules" page.
- `AppLayout` polls `GET /dashboard/summary` for header alerts.
- Shared building blocks: `DataTable` (search, sort, pagination, CSV export), `PageHeader`, `KpiTile`, `Panel`, `StatusBadge`, `EmptyState`, `ErrorState`, `LoadingState`, `FormShell` with draft autosave, the `fields.tsx` inputs and the chart kit.

**Tests**: 55 unit tests and 41 e2e tests (Jest and Supertest against a `neuraops_test` database). All pass on the base branch. There is also a legacy parity suite under `test/regression`.

## 2. Existing Prisma models

38 models. Primary keys are 24-character hex strings from `generate_object_id()`.

| Group | Models |
|---|---|
| Masters | `Supplier`, `RawMaterial`, `PackagingMaterial`, `PackagingProductUsage`, `Machine`, `ManualJob`, `ManualJobRawMaterial`, `Product`, `ProductRawMaterial`, `ProductComponent`, `ProductMachine`, `ProductManualJob`, `ProductWorkflowStep`, `BusinessCustomer`, `CustomerProduct` |
| Production | `Production`, `ProductProduction`, `ProductProductionMaterial`, `ProductProductionComponent` |
| Purchasing | `StockIntake`, `PurchaseLedger`, `PurchasePayment`, `PurchaseLedgerItem` |
| Sales | `Order`, `OrderDelivery`, `OrderPayment`, `OrderCreditNote`, `SalesLedger`, `SalesLedgerPayment`, `SalesLedgerAdjustment`, `Invoice`, `InvoiceItem` |
| Finance | `Finance`, `FinanceUpcomingPayment`, `FinanceCostReduction` |
| Migration bookkeeping | `LegacyDocument`, `DataMigrationRun`, `DataMigrationFailure` |

Points that matter for tenancy:

- **18 globally unique business columns** must become unique per company: supplier name, email and GST; raw and packaging material codes; machine code; product code and SKU; customer phone, email, GST, FSSAI and CIN; GRN number; purchase reference; order number; invoice number; finance period.
- **Three foreign keys reference a business code, not an id**: `ProductRawMaterial → RawMaterial.rawMaterialCode`, `ProductMachine → Machine.machineId`, `Production → Machine.machineId`. Once codes are unique only per company, these must become composite `(company_id, code)` keys.
- **Several references have no foreign key by design** (historical records): `StockIntake.rawMaterialId` and `.supplierName`, `ProductProduction.machineId`, `ProductProductionMaterial.materialCode`, `ProductProductionComponent.componentProductId`, `ProductWorkflowStep.refId`, `PurchaseLedgerItem.materialCode`. The services resolve them with code lookups, so those lookups must be company-scoped.
- Stock lives in columns on `RawMaterial`, `PackagingMaterial` and `Product`. There is no stock-movement table.

Development database today: 5 suppliers, 5 raw materials, 3 packaging materials, 4 machines, 6 products, 5 customers, 85 machine entries, 85 product entries, 26 GRNs, 20 orders, 56 invoices, 2 finance periods.

## 3. Existing API endpoint inventory

All under `/api/v1`, all unauthenticated today.

| Controller path | Routes | Target module |
|---|---|---|
| `machine` | CRUD (list, create, get, put, patch, delete) | `machines` |
| `rawmaterial` | CRUD, `GET low-stock` | `inventory` |
| `packaging-materials` | CRUD | `inventory` |
| `suppliers` | CRUD | `suppliers` |
| `businessCustomer` | CRUD | `customers` |
| `manualjob` | CRUD | `products` |
| `product` | CRUD, `POST cost-preview` | `products` |
| `production` | `GET`, `POST`, `PUT :id`, `DELETE :id`, `POST batch`, `GET summary`, `GET latest`, `GET machineaverage` | `production` |
| `productproduction` | `GET`, `POST`, `DELETE :id`, `POST batch`, `POST estimated`, `POST actual`, `GET productproductionusage` | `production` |
| `rawmaterialstock` | `GET`, `POST` | `grn` |
| `orders` | `GET`, `POST`, `GET :id`, `GET in-progress`, `GET completed`, `GET orders-by-product`, `GET orders-by-customer`, `GET status-metrics`, `GET in-progress-metrics`, `GET customer-insights`, `GET sales-pipeline`, `GET customer/:id`, `PUT bulk-deliver`, `PUT deliver/:id`, `PUT complete/:id`, `PUT cancel/:id`, `POST :id/payments`, `POST :id/credit-notes` | `sales` |
| `customer-insights/churn`, `customers/:id` | `GET` each | `sales` |
| `financial` | `GET overview`; sales-ledger list, active, get, create, update; purchase-ledger list, get, create, update | `ledgers` |
| `financial/invoice` | list, get, create, `GET order/:orderId`, `PUT :id/status` | `invoicing` |
| `finance` | list, get, upsert, update, delete, `GET suggest`, `GET latest` | `finance` |
| `dashboard` | `GET summary`, `GET inventory` | `dashboard` (sections filtered by entitlement) |
| `health` | `GET` | public |

Existing request and response shapes do not change. The only contract change is that every route except `health` requires a bearer token.

## 4. Proposed tenant architecture

Shared database, shared schema, `company_id` on every tenant-owned row. Isolation is enforced in four independent layers, so a mistake in one does not expose data.

1. **Request context.** A global guard verifies the JWT, loads the user, membership and company from the database, and stores a trusted `TenantContext` in `AsyncLocalStorage`. Nothing the client sends (body, query, header) is ever used as the company id.
2. **Scoped Prisma client.** `PrismaService` routes every access to a tenant model: it adds `companyId = <context>` to the `where` of every read, update and delete, and runs the query in a short transaction that first sets `app.company_id` (which RLS checks and which fills `company_id` on insert through the column default). `transaction(fn)` sets it once at the start and hands `fn` a client with the same `where` filter. Tenant models cannot be queried without a tenant context: the call is rejected. This is centralised on purpose. With about 215 call sites, one audited rule is safer than 215 hand-written filters, and a new query added later is scoped without anyone remembering to do it. Lookups by business code moved from `findUnique` to `findFirst`, which the TypeScript compiler forced once the codes stopped being globally unique.

   **As built:** a Proxy returned by `PrismaService` (`src/database/prisma.service.ts`) rather than a Prisma client extension, so the existing services and their `Tx` types stay unchanged.
3. **Composite foreign keys.** Every tenant table gets `UNIQUE (company_id, id)`. Every required relation between tenant tables becomes `FOREIGN KEY (company_id, x_id) REFERENCES parent (company_id, id)`. PostgreSQL then rejects an order that points at another company's customer, whatever the application does. Optional relations keep their existing `ON DELETE SET NULL` key and get a trigger that checks the company matches, because a composite `SET NULL` would null `company_id`.
4. **Row-level security.** Every tenant table has `FORCE ROW LEVEL SECURITY` with the policy `company_id = current_company_id()`, where the function reads the transaction-local setting `app.company_id`. The API connects as a non-owner role without `BYPASSRLS`. Every query runs in a transaction that sets the value with `set_config(…, true)`, so it cannot leak through the connection pool. The `company_id` column defaults to `current_company_id()`, so nested and bulk inserts are filled in by the database and checked by the policy. With no context set, the function returns null: reads return nothing and writes fail.

Platform tables (companies, users, modules, audit log and so on) are not under RLS. They are reached only through platform services behind the Super Admin guard, or through company services that filter by the context company explicitly.

Super Admin has no tenant context by default, so tenant tables are empty to a Super Admin session. Platform analytics use counts on platform tables only. Break-glass access to a company's operational data is out of scope for the first release; if added, it requires a reason, a time limit and an audit record.

## 5. Company ownership mapping

| Class | Tables |
|---|---|
| Tenant-owned (get `company_id`, composite keys, RLS) | All 35 ERP tables in section 2, including child tables |
| Company-owned administration (have `company_id`, filtered explicitly, no RLS) | `company_modules`, `module_requests`, `module_entitlement_events`, `roles`, `company_memberships`, `invitations` |
| Platform | `companies`, `users`, `modules`, `module_dependencies`, `permissions`, `role_permissions`, `refresh_tokens`, `auth_tokens`, `email_messages`, `email_webhook_events`, `audit_logs` (carries a nullable `company_id` for filtering) |

**As built:** RLS covers the 35 ERP tables. The administration tables are read by the authentication guard before a tenant is known and by Super Admin services across companies, so they are filtered explicitly by the session's company in every company service instead. One request per module replaced the separate `module_request_items` table (requests sent together share a `batchId`). No `company_sequences` table: numbering stays "highest number + 1" with the advisory lock keyed by company and prefix, which is safe and keeps existing numbers valid.
| Bookkeeping, untouched | `legacy_documents`, `data_migration_runs`, `data_migration_failures` |

Per-company unique keys replace the 18 global ones, for example `UNIQUE (company_id, invoice_number)`. Two companies can both have `INV-2026-0001`.

## 6. User hierarchy

- `User` is a global identity: email (unique), password hash, status, `isSuperAdmin`, `tokenVersion`.
- `CompanyMembership` links a user to a company with a role and a status (`ACTIVE`, `DEACTIVATED`). In this release a user has at most one membership, enforced by a unique key on `user_id`. Dropping that key later allows one person to work for several companies without a redesign.
- A Super Admin is a user with `isSuperAdmin = true` and no membership. Platform routes and company routes use different guards, so a Super Admin token is rejected by ERP routes and a company token is rejected by platform routes.

## 7. Role and permission architecture

- **Permissions** are a fixed catalogue defined in code and mirrored to the `permissions` table, because each one corresponds to a guard on real routes. Format `module.action`, for example `sales.create`, `finance.view`, `employees.invite`. Each permission belongs to a module.
- **Roles** are rows per company. Eight system roles are created with each company: Company Admin, Production Manager, Production Operator, Inventory Manager, Sales Manager, Purchase Manager, Accountant, Viewer. Company Admins can edit the permission set of any role except Company Admin, and create custom roles.
- Rules enforced on the server: nobody can change their own role or status; the last active Company Admin cannot be demoted or deactivated; a role can only be assigned inside its own company.
- Routes declare what they need with one decorator, `@RequirePermission('sales.create')`. The module is derived from the permission, so an entitlement check cannot be forgotten.

Mapping of HTTP methods on existing routes: `GET` needs `view`; `POST` needs `create`; `PUT` and `PATCH` need `edit`; `DELETE` needs `delete` (or `edit` where the brief lists no delete action). Preview and calculation POSTs (`cost-preview`, `estimated`) need `view`.

## 8. Module catalogue architecture

The catalogue is a database table (`modules`) seeded by migration. Fields: key, name, description, category, icon, display order, `isActive`, `isVisible`, `isImplemented`, `isCore`, timestamps. Dependencies are rows in `module_dependencies`.

The catalogue in the brief is adapted to what the application really contains. OEE is calculated inside production entries, BOM is part of the product record, and there is no purchasing or reports module, so those are not separate entries.

| Key | Name | Covers | Depends on |
|---|---|---|---|
| `dashboard` | Dashboard | Overview page; each section appears only if its module is entitled | none (core) |
| `machines` | Machines | Machine master | none |
| `products` | Products & BOM | Products, bill of materials, routing, manual jobs, costing | none |
| `inventory` | Inventory | Raw and packaging materials, stock overview, reorder and EOQ | none |
| `production` | Production & OEE | Machine daily entry with OEE, product daily entry, production records | `machines`, `products`, `inventory` |
| `suppliers` | Suppliers | Supplier master | none |
| `grn` | Goods Receipt (GRN) | Stock intake and intake history | `inventory`, `suppliers` |
| `customers` | Customers | Customer master | none |
| `sales` | Sales | Orders, deliveries, payments, credit notes, customer insights | `customers`, `products`, `inventory` |
| `invoicing` | GST & Invoicing | Tax invoices | `sales` |
| `ledgers` | Ledgers | Customer and supplier ledgers, receivables and payables overview | none |
| `finance` | Finance & P&L | Monthly finance, P&L, break-even, inventory turnover | none |
| `employees` | Employee Management | Employees, roles, invitations | none (core) |
| `settings` | Company Settings | Company profile, modules page | none (core) |

Core modules are entitled automatically when a company is created and cannot be suspended one by one. Purchasing and Reports can be added later as catalogue rows with `isImplemented = false`; such rows cannot be granted.

## 9. Module entitlement workflow

`company_modules` holds one row per company and module with the current status. `module_requests` and `module_request_items` hold what the Company Admin asked for and why. `module_entitlement_events` is the append-only history of every status change with actor, note and reason.

```text
NOT_REQUESTED ──request──▶ PENDING ──approve──▶ APPROVED ──suspend──▶ SUSPENDED
                              │                    │  ▲                  │
                              └──reject──▶ REJECTED│  └─────restore──────┘
                                              │    └──revoke──▶ REVOKED
                                              └──request again──▶ PENDING  (also from REVOKED)
```

- Only a Super Admin can approve, reject, suspend, restore or revoke. These routes sit behind the platform guard, so a Company Admin cannot approve their own request.
- Approving a module requires its dependencies to be approved already or approved in the same action. Otherwise the API answers 409 and lists what is missing.
- Suspending or revoking a module that others depend on does not change the dependants' rows. They become inaccessible, because effective access needs every dependency to be effective, and the API reports them as "blocked by <module>". Restoring the dependency restores them. Nothing is removed silently.
- Effective access, checked on every request: company `ACTIVE` and module `isActive` and entitlement `APPROVED` and all dependencies effective and the user holds the permission.

## 10. Resend integration design

`src/modules/email/` with `EmailModule`, `EmailService`, `email.templates.ts` and `email.constants.ts`, using the official `resend` SDK.

- Environment: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME`, `APP_URL`, `RESEND_WEBHOOK_SECRET`. Validated at boot. Required in production; in development and test, with no key, emails are written to the log (without tokens) and stored as `SKIPPED`.
- Every send is first written to `email_messages` (an outbox): template, recipient, company, a dedupe key, status, attempts, provider id and last error. Statuses: `QUEUED`, `SENT` (Resend accepted the request), `DELIVERED`, `BOUNCED`, `COMPLAINED`, `FAILED`.
- `SENT` is never shown as "delivered". `DELIVERED` comes only from the Resend webhook, verified with the Svix signature and applied idempotently by event id.
- An invitation is saved before the email is attempted and stays valid if sending fails. The UI shows the delivery status and a resend action. Resending rotates the token.
- Retries: three attempts with backoff inside the request for transient errors; after that the row is `FAILED` and can be retried from the UI. The dedupe key is passed to Resend as the idempotency key.
- Templates: one responsive HTML layout with a plain-text twin. Company invitation, employee invitation, invitation accepted, module request submitted, approved, rejected, suspended, restored, password reset, company activated, company suspended.

## 11. Database migration strategy

One reviewed, hand-edited Prisma migration, additive only. No table or column is dropped.

1. Create platform tables, enums and helper functions (`current_company_id()`).
2. Insert the initial company with a fixed id and status `ACTIVE`, with all implemented modules `APPROVED` so that current behaviour is unchanged.
3. Add `company_id` to each ERP table as nullable, backfill with the initial company id, then set `NOT NULL` and the default.
4. Replace the 18 global unique indexes with per-company ones. Add `UNIQUE (company_id, id)` everywhere.
5. Replace foreign keys with composite ones. Add the same-company triggers for optional relations.
6. Add tenant indexes: existing list and filter indexes get `company_id` as the leading column.
7. Enable and force RLS, create policies, create the `neuraops_app` role and grants.
8. Seed the module and permission catalogues.

Before it runs anywhere: `pg_dump` of the database (the recoverable original), then a rehearsal on a restored copy, with row counts and financial and stock totals compared before and after. The results go into `MULTI_TENANCY_DATA_MIGRATION_REPORT.md`. Existing ids are unchanged.

**As built:** one connection string. The API, seed and bootstrap tool switch each pooled connection to `neuraops_app` with `SET ROLE` (`DATABASE_APP_ROLE`, default `neuraops_app`); `prisma migrate` runs as the `DATABASE_URL` role itself. The migration creates `neuraops_app` and grants it to the role that ran the migration. The API refuses to start in production if its effective role bypasses RLS.

## 12. Security architecture

- **Passwords**: Argon2id. Minimum 10 characters. Checked on invitation acceptance and reset.
- **Access token**: JWT, 15 minutes, signed with `JWT_ACCESS_SECRET`. Claims: user id, `tokenVersion`, scope (`platform` or `company`). Company and permissions are **not** trusted from the token; the guard reloads user, membership, company status, entitlements and permissions on each request (one indexed query, cached for a few seconds per user and invalidated on change).
- **Refresh token**: opaque random value, stored hashed, rotated on every use, with reuse detection that revokes the whole family. Sent as an `httpOnly`, `Secure`, `SameSite=Strict` cookie scoped to the auth path. "Remember me" sets a 30-day cookie; without it the cookie is a session cookie with a 12-hour server-side limit.
- **Token storage in the browser**: the access token is kept in memory only, never in `localStorage`. A page reload gets a new one from the refresh cookie.
- **CSRF**: the only cookie-authenticated routes are `/auth/refresh` and `/auth/logout`. They require the custom header `X-NeuraOps-CSRF: 1` and, when the browser sends an `Origin`, one of the configured origins; on top of `SameSite=Strict` and an exact CORS allow-list. A cross-site form cannot set a custom header, and CORS lets only the configured origins add it. Every other route uses the bearer header. **As built:** the custom-header check replaced the double-submit cookie, because the frontend cannot read a cookie set by an API on a different subdomain.
- **Login**: one endpoint per portal, `POST /auth/login` (company users) and `POST /auth/platform/login` (Super Admins). Each rejects the other kind of account with the same generic "Invalid email or password" as a wrong password. Failed attempts are rate limited per IP and per email.
- **Forgot password**: always answers with the same message and similar timing, whether or not the account exists.
- **Email verification**: accepting an invitation proves ownership of the invited address, so invited accounts are verified at acceptance. Verification emails (24-hour, single-use token, resend action) are used for Super Admins created by the bootstrap command and for any later change of email address. An unverified account cannot log in.
- **Revocation**: deactivating an employee, changing a password or suspending a company bumps `tokenVersion` or is caught by the per-request status check, so old access tokens stop working immediately.
- **Invitation and reset tokens**: 32 random bytes, only the SHA-256 hash stored, single use, expiry (7 days for invitations, 1 hour for resets), revocable. Acceptance is rate limited.
- **Guards**, in order: throttler, authentication, scope (platform or company), company status, permission and entitlement. Routes are closed by default; public ones are marked `@Public()`.
- **Audit log**: append-only. A database trigger rejects `UPDATE` and `DELETE`. Never contains passwords, tokens or secrets.
- **CORS**: must name the frontend origin once cookies are used. The wildcard default is removed.

## 13. Frontend implementation plan

- `AuthProvider` holds the session (`/auth/me`: user, company, entitlements, permissions). The axios instance adds the bearer token and refreshes once on 401.
- Public pages, sharing one branded `AuthLayout`: `/login` (Company Admins and employees), `/super-admin/login`, `/accept-invitation` and `/accept-invitation/:token` (one page; the copy and steps differ for Company Admin and employee invitations), `/forgot-password`, `/reset-password/:token`, `/verify-email/:token`.
- Each form has inline validation, show and hide password, a loading state and specific error states (invalid, expired, revoked, already used, suspended account, suspended company). Password creation shows a strength meter and a confirm field. Company Admin acceptance includes terms acceptance.
- After login: Super Admin goes to `/super-admin`; company users go to `/dashboard` (a new alias of the existing `/` dashboard), or to the first page they are allowed to open if they lack the dashboard permission. A saved "return to" path is honoured only if the session may open it.
- Two protected trees with separate layouts: `/super-admin/*` (`PlatformLayout`) and the existing ERP under `AppLayout`. A company session opening `/super-admin/*`, or the reverse, is redirected to its own home. No session redirects to the matching login page.
- `navigation.ts` gains `module` and `permission` on each item. The sidebar, command menu, "New" menu and "All modules" page filter from the session. A route guard shows "Module not enabled" or "No access" for direct URLs.
- New company pages: `/settings/company`, `/settings/modules`, `/settings/employees`, `/settings/roles` (the role editor covers `/settings/permissions`).
- New platform pages: dashboard, companies list, new company, company detail with tabs, company modules, module catalogue, module requests, invitations, audit logs, settings (Super Admin accounts).
- Built from the existing components (`DataTable`, `Panel`, `KpiTile`, `StatusBadge`, `FormShell`, chart kit). No redesign of ERP pages.

## 14. Testing strategy

- Existing unit tests stay as they are. Existing e2e tests run authenticated as a Company Admin of a fully entitled company and must keep passing unchanged in their assertions.
- New e2e suites, each with two companies that hold distinct data:
  - **Isolation**: read, update and delete of the other company's records by id, by nested id in bodies, by query parameter, for every resource family, expecting 404.
  - **Database**: cross-company foreign keys rejected, per-company unique keys, RLS as the real `neuraops_app` role with and without context, 200 interleaved requests from two companies on a small pool to prove the context does not leak.
  - **Entitlements**: each status, dependencies, permission denial inside an approved module, dashboard sections omitted.
  - **Invitations**: valid, expired, revoked, reused, duplicate, failed email then resend.
  - **Authentication**: Super Admin, Company Admin and employee login; wrong portal; invalid credentials; suspended account; suspended company; password reset (valid, expired, reused, unknown email gives the same answer); email verification; refresh rotation and reuse detection; logout; expired session; CSRF header missing on refresh.
  - **Authorization**: employee on platform routes, self role change, self approval, suspended company, deactivated employee with a still-valid JWT.
- Results are reported from real runs only.

## 15. Migration risks

| Risk | Mitigation |
|---|---|
| A query path misses tenant scope | Four layers; RLS denies by default; isolation tests cover every resource family |
| RLS context leaks across pooled connections | Transaction-local setting only; concurrency test on a small pool |
| Every query now runs in a transaction (one extra round trip) | Measured in the e2e run; acceptable at this scale; the alternative is no database-level isolation |
| Composite keys interact badly with `ON DELETE SET NULL` | Optional relations keep single-column keys plus a same-company trigger |
| Enabling auth breaks the current frontend and e2e tests at once | Backend and frontend auth land together on this branch; test fixtures log in first |
| The owner role bypasses RLS if the API is pointed at it | `FORCE ROW LEVEL SECURITY`; the API refuses to boot in production if its role is a superuser or has `BYPASSRLS` |
| Number generation collides across companies | Advisory lock key and the "highest number" query both include the company id |
| Dashboard and finance "suggest" read across modules | Sections are computed only for entitled modules |
| Seed script truncates ERP tables | Seed is rewritten to target one named company |

## Delivery order

1. Git and audit (this document).
2. Schema and migration.
3. Data migration rehearsal and report.
4. Tenant context, scoped client, RLS wiring; existing e2e suite green again.
5. Auth, invitations, email.
6. Modules, entitlements, roles, permissions, guards on existing routes.
7. Platform API and audit log.
8. Frontend: auth, navigation, settings pages, Super Admin portal.
9. Security test suites, Swagger, README.

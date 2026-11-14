# NeuraOps ERP — API

NestJS 11 · TypeScript (strict) · Prisma 7 · PostgreSQL (row-level security) · Resend · Swagger · Jest

The API behind the NeuraOps frontend, multi-tenant: many manufacturing companies, each with its own users, roles, approved modules and completely separate data. Covers master data, production & OEE, bill-of-materials stock consumption, goods receipt, sales orders with GST invoicing, customer/supplier ledgers and monthly P&L, plus a Super Admin platform for companies and module entitlements.

Endpoints and conventions: [../API_DOCUMENTATION.md](../API_DOCUMENTATION.md). Multi-tenancy design: [../MULTI_TENANCY_PLAN.md](../MULTI_TENANCY_PLAN.md). Migration notes: [../MIGRATION.md](../MIGRATION.md).

## Requirements

- Node.js ≥ 20.19
- PostgreSQL ≥ 14 (developed on 18). The role that runs migrations needs `CREATEROLE` once, to create the `neuraops_app` role.

## Setup

```bash
cd Backend
cp .env.example .env          # set DATABASE_URL and JWT_ACCESS_SECRET (openssl rand -base64 48)
npm install                   # also generates the Prisma client
npm run db:migrate            # create/upgrade the schema (development)
npm run seed -- --yes         # optional: demo company "NeuraOps Demo Plastics" with 45 days of activity
npm run start:dev             # http://localhost:3000/api/v1 · Swagger UI at http://localhost:3000/api/docs
```

### First Super Admin and first Company Admin

There are no accounts after migrating. Create them with the bootstrap command; it sends the emails through the normal email service:

```bash
# 1. The first Super Admin — they get a link to confirm the address and choose a password
npm run tenancy:bootstrap -- --super-admin-email you@example.com --super-admin-name "Your Name"

# 2. Optional: an admin for a company (e.g. the company created for data that existed before multi-tenancy)
npm run tenancy:bootstrap -- --company 000000000000000000000001 --company-name "Acme Plastics" \
  --company-email office@acme.example --admin-email owner@acme.example --admin-name "Owner Name"
```

To sign in to the demo company, create a Super Admin, open the Super Admin portal, open the company and invite an admin; or use step 2 with the demo company's id (printed by the seed).

Without `RESEND_API_KEY`, development writes every email (with its links) to `Backend/.dev-mailbox/` instead of sending it. That folder is git-ignored; delete it when you are done because its links are live.

### Environment

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | – | `postgresql://USER:PASSWORD@HOST:5432/DB?schema=public` |
| `DATABASE_APP_ROLE` | no | `neuraops_app` | Role every pooled connection switches to (`SET ROLE`). It has no `BYPASSRLS`, so row-level security applies. Empty = use the `DATABASE_URL` role as is |
| `JWT_ACCESS_SECRET` | yes | – | Signs access tokens; at least 32 characters |
| `JWT_ACCESS_TTL_SECONDS` | no | `900` | Access-token lifetime |
| `REFRESH_REMEMBER_DAYS` / `REFRESH_SESSION_HOURS` | no | `30` / `12` | Session length with / without "remember me" |
| `COOKIE_SECURE` | no | on in production | Send the refresh cookie over HTTPS only |
| `INVITATION_TTL_DAYS` | no | `7` | Invitation link lifetime |
| `APP_URL` | production | `http://localhost:5173` | Frontend URL used in email links |
| `CORS_ORIGIN` | production | `APP_URL` | Comma-separated frontend origins (no `*`: the refresh cookie needs credentialed CORS) |
| `RESEND_API_KEY` | production | – | Resend API key (sending access) |
| `RESEND_FROM_EMAIL` / `RESEND_FROM_NAME` | production / no | – / `NeuraOps` | Sender; the domain must be verified in Resend |
| `RESEND_WEBHOOK_SECRET` | no | – | Signing secret of the Resend webhook (delivered, bounced, complained) |
| `PORT` | no | `3000` | HTTP port |
| `NODE_ENV` | no | `development` | `production` hides internal error details, disables Swagger, requires the "production" variables |
| `RATE_LIMIT_TTL_SECONDS` / `RATE_LIMIT_MAX` | no | `60` / `1000` | Requests allowed per client IP per window (sign-in and token routes are stricter) |
| `SWAGGER_ENABLED` | no | on outside production | Force Swagger on/off |
| `MONGO_URI` | only for `migrate:mongo` | – | Source for the one-off data migration; never read by the API |

The app validates its environment at startup and refuses to start with a clear message if something is missing.

### Resend

1. In Resend, **Domains → Add domain**, add the DNS records it lists (SPF, DKIM) and wait for "Verified".
2. **API keys → Create** with sending access; set `RESEND_API_KEY` and a `RESEND_FROM_EMAIL` on that domain.
3. Optional: **Webhooks → Add** `https://<api-host>/api/v1/webhooks/resend` with the `email.*` events; set `RESEND_WEBHOOK_SECRET` to its signing secret.

Every email is first stored in `email_messages`. `SENT` means Resend accepted it; only a webhook makes it `DELIVERED`. A failed email never undoes the action that sent it: an invitation stays valid and can be resent.

## Scripts

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with watch mode |
| `npm run build` / `npm run start:prod` | Compile to `dist/` / run the compiled app |
| `npm run db:migrate` | `prisma migrate dev` — create and apply migrations (development only) |
| `npm run db:deploy` | `prisma migrate deploy` — apply pending migrations (production / CI) |
| `npm run seed -- --yes [--company <id>]` | Replace ONE company's ERP data with the demo plant (default: the demo company) |
| `npm run tenancy:bootstrap -- …` | Create the first Super Admin / invite a company's first admin (see above) |
| `npm run tenancy:report -- snapshot\|report …` | Before/after verification of the multi-tenancy data migration |
| `npm run migrate:mongo` | One-off MongoDB → PostgreSQL data migration with verification report |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests against an isolated test database |
| `npm run test:regression` | Compare this API with the legacy API (see `test/regression/README.md`) |
| `npm run lint` · `npm run format:check` · `npm run typecheck` | Code quality gates |

## Multi-tenancy

Isolation is enforced in four independent layers (details in `../MULTI_TENANCY_PLAN.md` §4):

1. **Request context** — `AccessGuard` (`src/common/auth/access.guard.ts`) verifies the token and reloads the user, membership, role, company status and module entitlements from the database on every request. The company never comes from client input.
2. **Scoped Prisma client** — `PrismaService` adds `companyId` to every ERP query and runs it in a transaction that sets `app.company_id`. ERP models cannot be queried without a company.
3. **Composite foreign keys** — ERP rows reference `(company_id, id)`, so a row can never point at another company's row. Optional references have a same-company trigger.
4. **Row-level security** — every ERP table has `FORCE ROW LEVEL SECURITY` with the policy `company_id = current_company_id()`.

Every route declares its access: `@Public()`, `@Authenticated()`, `@PlatformOnly()`, `@ModuleAccess('sales')` (permission from the HTTP method) or `@RequirePermission('sales.cancel')`. Routes without one are refused, and a unit test checks that every route has one. The module and permission catalogue, and the eight system roles, are defined in `src/modules/access/catalog.ts`.

Business keys (codes, SKUs, GST numbers, document numbers) are unique per company. Invoice numbering follows each company's prefix, padding and year basis.

## Database

- Schema: `prisma/schema.prisma`; migrations in `prisma/migrations/` (review the generated SQL before committing). Never use `prisma db push` against shared databases.
- Primary keys are 24-character hex ObjectId-style strings (`generate_object_id()` default) so ids stay compatible with existing links and the migrated data.
- Every multi-record write runs in one transaction; stock rows are locked while they move; document numbers (`SO-`, `INV-`, `GRN-`) are generated under a per-company advisory lock.
- `audit_logs` and `module_entitlement_events` are append-only (a trigger rejects `UPDATE` and `DELETE`).

### Upgrading an existing database to multi-tenancy

The migration `20261114120000_multi_tenancy` is additive. If the database already holds ERP data, it creates the company "NeuraOps Plastics" (`000000000000000000000001`) with every module approved and assigns every existing row to it. Back up first, and verify:

```bash
pg_dump -Fc -d neuraops -f backups/neuraops-before-multi-tenancy.dump   # backups/ is git-ignored
npm run tenancy:report -- snapshot backups/before.json
npm run db:deploy
npm run tenancy:report -- report backups/before.json ../MULTI_TENANCY_DATA_MIGRATION_REPORT.md
npm run tenancy:bootstrap -- --super-admin-email … --super-admin-name …
```

The report compares row counts, a checksum of every row, financial and stock totals, relationship integrity and row-level security before and after.

## Migrating existing MongoDB data

```bash
npm run db:deploy
npm run migrate:mongo -- --mongo-uri "mongodb://HOST:27017/neuraop" [--company-id <id>]   # add --dry-run to only validate
```

The tool reads MongoDB (never writes to it), upserts by original id (safe to re-run), archives collections the app no longer uses, verifies every record and writes `../MONGODB_TO_POSTGRESQL_MIGRATION_REPORT.md`. Rows go into `--company-id` (default: the initial company, which must exist). It exits non-zero unless verification passes. Options: `--database-url`, `--batch-size`, `--skip-verify`, `--report <path>`.

## Testing

```bash
npm test                    # unit: calculations, rules, access computation, route policies, config, numbering
createdb neuraops_test      # once
npm run test:e2e            # boots the real app against TEST_DATABASE_URL (default: local neuraops_test)
```

E2E tests refuse to run unless the database name contains `test`. They apply migrations, truncate tables, run the API as `neuraops_app` (so row-level security applies) and send emails to an in-memory transport. Suites:

| Suite | Covers |
|---|---|
| `masters`, `operations`, `platform` | The ERP behaviour, unchanged, as a signed-in Company Admin |
| `tenancy-isolation` | Two companies; cross-company reads, writes, deletes and nested ids (IDOR); lists and dashboards; composite keys, triggers, RLS as `neuraops_app`; no tenant leak across 200 pooled requests |
| `auth` | Both portals, wrong portal, invalid credentials, lockout, suspended/deactivated accounts, suspended companies, forged/expired tokens, refresh rotation and reuse, CSRF, logout, password reset, email verification |
| `onboarding` | Company creation → invitation → onboarding → module requests and decisions → activation; entitlement states and dependencies; roles, permissions and privilege escalation; invitation expiry, revocation, resend, failed and retried emails; Resend webhooks |

## Deployment

1. `npm ci && npm run build`
2. `npm run db:deploy` (as a role that owns the schema)
3. Connect the API as a role that can `SET ROLE neuraops_app` (or as `neuraops_app` itself with `LOGIN`). The API refuses to start in production if its effective role bypasses row-level security.
4. `NODE_ENV=production DATABASE_URL=… JWT_ACCESS_SECRET=… APP_URL=… CORS_ORIGIN=… RESEND_API_KEY=… RESEND_FROM_EMAIL=… npm run start:prod`
5. `npm run tenancy:bootstrap -- --super-admin-email … --super-admin-name …` once.

Run behind HTTPS (TLS-terminating proxy) so the refresh cookie is `Secure`. Serve the frontend and API on the same site (e.g. `app.example.com` and `api.example.com`) so the `SameSite=Strict` refresh cookie is sent.

## Project layout

```
prisma/              schema, migrations, demo seed
src/config/          environment validation and typed configuration
src/common/auth/     access guard, route policy decorators, session, password and token helpers
src/common/context/  request context (who is calling, which company)
src/common/          enums, errors and exception filter, validation, serialization, pagination, Swagger helpers
src/database/        Prisma service (tenant scoping), tenant model list, locks, document numbering
src/modules/         one folder per business domain (dto · rules · service · controller · module)
  access/            module/permission catalogue, system roles, effective-access computation
  auth/ invitations/ email/ audit/ entitlements/ companies/ company-admin/ platform/   multi-tenancy
tools/               MongoDB → PostgreSQL migration CLI; tenancy/ bootstrap and migration report
test/e2e/            end-to-end tests      test/regression/   legacy-vs-new comparison harness
```

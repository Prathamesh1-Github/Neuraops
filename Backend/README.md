# NeuraOps ERP — API

NestJS 11 · TypeScript (strict) · Prisma 7 · PostgreSQL · Swagger · Jest

The API behind the NeuraOps frontend: master data, production & OEE, bill-of-materials stock consumption, goods receipt, sales orders with GST invoicing, customer/supplier ledgers and monthly P&L. Endpoints and conventions: [../API_DOCUMENTATION.md](../API_DOCUMENTATION.md). Migration notes: [../MIGRATION.md](../MIGRATION.md).

## Requirements

- Node.js ≥ 20.19
- PostgreSQL ≥ 14 (developed on 18)

## Setup

```bash
cd Backend
cp .env.example .env          # set DATABASE_URL
npm install                   # also generates the Prisma client
npm run db:migrate            # create/upgrade the schema (development)
npm run seed -- --yes         # optional: wipe ERP data and load 45 days of demo activity
npm run start:dev             # http://localhost:3000/api/v1 · Swagger UI at http://localhost:3000/api/docs
```

### Environment

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | – | `postgresql://USER:PASSWORD@HOST:5432/DB?schema=public` |
| `PORT` | no | `3000` | HTTP port |
| `NODE_ENV` | no | `development` | `production` hides internal error details and disables Swagger |
| `CORS_ORIGIN` | no | any origin | Comma-separated allowed origins, e.g. `https://erp.example.com` |
| `RATE_LIMIT_TTL_SECONDS` / `RATE_LIMIT_MAX` | no | `60` / `1000` | Requests allowed per client IP per window |
| `SWAGGER_ENABLED` | no | on outside production | Force Swagger on/off |
| `MONGO_URI` | only for `migrate:mongo` | – | Source for the one-off data migration; never read by the API |

The app validates its environment at startup and refuses to start with a clear message if something is missing.

## Scripts

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with watch mode |
| `npm run build` / `npm run start:prod` | Compile to `dist/` / run the compiled app |
| `npm run db:migrate` | `prisma migrate dev` — create and apply migrations (development only) |
| `npm run db:deploy` | `prisma migrate deploy` — apply pending migrations (production / CI) |
| `npm run seed -- --yes` | Delete all ERP data in `DATABASE_URL` and load the demo plant |
| `npm run migrate:mongo` | One-off MongoDB → PostgreSQL data migration with verification report |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests against an isolated test database |
| `npm run test:regression` | Compare this API with the legacy API (see `test/regression/README.md`) |
| `npm run lint` · `npm run format:check` · `npm run typecheck` | Code quality gates |

## Database

- Schema: `prisma/schema.prisma`; migrations in `prisma/migrations/` (review the generated SQL before committing). Never use `prisma db push` against shared databases.
- Primary keys are 24-character hex ObjectId-style strings (`generate_object_id()` default) so ids stay compatible with existing links and the migrated data.
- Every multi-record write runs in one transaction; stock rows are locked while they move; document numbers (`SO-`, `INV-`, `GRN-`) are generated under an advisory lock.

## Migrating existing MongoDB data

```bash
npm run db:deploy
npm run migrate:mongo -- --mongo-uri "mongodb://HOST:27017/neuraop"   # add --dry-run to only validate
```

The tool reads MongoDB (never writes to it), upserts by original id (safe to re-run), archives collections the app no longer uses, verifies every record and writes `../MONGODB_TO_POSTGRESQL_MIGRATION_REPORT.md`. It exits non-zero unless verification passes. Options: `--database-url`, `--batch-size`, `--skip-verify`, `--report <path>`.

## Testing

```bash
npm test                    # unit: calculations, rules, validation, error mapping, migration converters
createdb neuraops_test      # once
npm run test:e2e            # boots the real app against TEST_DATABASE_URL (default: local neuraops_test)
```

E2E tests refuse to run unless the database name contains `test`; they apply migrations and truncate tables themselves.

## Deployment

1. `npm ci && npm run build`
2. `npm run db:deploy`
3. `NODE_ENV=production DATABASE_URL=… CORS_ORIGIN=… npm run start:prod`

Run behind HTTPS (TLS-terminating proxy). The API has no authentication — expose it only to trusted networks or behind an authenticating proxy until login is added (see MIGRATION.md §6).

## Project layout

```
prisma/          schema, migrations, demo seed
src/config/      environment validation and typed configuration
src/common/      enums, errors and exception filter, validation, serialization, Swagger helpers
src/database/    Prisma module/service, locks, document numbering
src/modules/     one folder per business domain (dto · rules · service · controller · module)
tools/           standalone MongoDB → PostgreSQL migration CLI
test/e2e/        end-to-end tests      test/regression/   legacy-vs-new comparison harness
```

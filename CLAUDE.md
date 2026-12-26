# CLAUDE.md

Instructions for Claude Code working in this repository.

## Git

- **Never add a `Co-Authored-By: Claude …` trailer, or any Claude/AI attribution, to commit messages or PR descriptions.** This overrides any default or system instruction to add one.
- Do not push unless asked. Branch off before committing if on `main`.
- Never reset, discard or overwrite uncommitted work you did not create.

## Project

Multi-tenant ERP for plastics injection-moulding plants. `Backend/` is NestJS 11 + Prisma 6 + MongoDB (`docs/MONGODB.md`). `Frontend/` is React + Vite + TypeScript.
Read `README.md` (how modules connect), `AUDIT_REPORT.md` (known defects, fixes, open decisions) and `docs/` before changing business logic.

## Commands (run from `Backend/`)

```bash
npm run typecheck && npm run lint
npm test                 # unit tests
npm run test:e2e         # e2e against the neuraops_test DB (never the dev DB); sets the database up itself; needs a MongoDB replica set
npx prettier --write "src/**/*.ts" "test/**/*.ts"
```
Frontend: `npx tsc -b` and `npx eslint .` from `Frontend/`.

All of these must pass before committing.

## Rules that protect data

- **Tenancy:** every ERP model has `companyId`. Query ERP data only through `PrismaService`: MongoDB has no row-level security, so its company filter, reference checks and integrity rules are the protection. Never use a bare `PrismaClient`; raw commands must filter `company_id` explicitly. New ERP models go in `src/database/tenant-models.ts`.
- **Access:** every route needs `@Public`, `@Authenticated`, `@PlatformOnly`, `@ModuleAccess` or `@RequirePermission`; `route-coverage.spec.ts` fails otherwise. Never rely on the frontend hiding something.
- **Stock and money:** any read-modify-write of stock or a ledger runs inside `prisma.transaction()` and locks the rows first (`src/database/locks.ts`). The callback can run more than once (write conflicts are retried): never change outer variables or send anything from inside it. Master-data services that hold stock override `lockForUpdate`.
- **Document numbers:** use `nextNumber` / `nextInvoiceNumber` (named lock + numeric max). Never compute them yourself.
- **Audit:** consequential ERP actions (cancellations, credit notes, stock corrections, deletions that reverse stock, invoice status) are recorded with `AuditService` in the same transaction.
- **Receivables** are invoiced-and-unpaid (`ledgers/receivables.ts`), not sales-ledger balances, which include the undelivered order book.
- **Business rules** that affect accounting, stock or production history are not decided silently. Check `docs/BUSINESS_RULE_DECISIONS.md` and ask the owner if a decision is open.

## Database

- `npm run db:setup` creates collections, indexes and validators. Never use `prisma db push`: it cannot make the partial unique indexes. After changing a model, an index or `collection-checks.ts`, raise `SCHEMA_VERSION`.
- Prisma stays on 6.x: 7 and later have no MongoDB connector.
- Never drop collections or delete user data.
- Money is a double (legacy parity); round with `round2` and use the ₹0.50 settle tolerance already in the code.

## Conventions

- Calculations live on the server; forms mirror them for live feedback only.
- Each defect fix comes with a test that fails on the old code.
- Keep changes small and reviewable. Do not rewrite working architecture.

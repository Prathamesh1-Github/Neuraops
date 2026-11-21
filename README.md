# NeuraOps

A project by Prathamesh, Smit and Yash.

Multi-tenant ERP for plastics injection-moulding plants (PET preforms, closures, bottles): production with live OEE, bill-of-materials stock consumption, goods receipt, sales orders with GST invoicing, customer and supplier ledgers, monthly P&L, and manufacturing reports.

Many manufacturing companies share one NeuraOps. Each company has its own users, roles and approved modules, and its data is kept completely separate — down to the database row. The NeuraOps team runs a Super Admin portal to onboard companies and decide which modules each one gets.

## Run it locally

Requires Node.js ≥ 20.19 and PostgreSQL 16.

```bash
# 1. Backend — NestJS + Prisma + PostgreSQL (port 3000)
cd Backend
cp .env.example .env        # set DATABASE_URL and JWT_ACCESS_SECRET (openssl rand -base64 48)
npm install
npm run db:migrate          # create the database schema
npm run seed -- --yes       # optional: demo company with 45 days of plant activity
# or, on an EMPTY migrated database, a full test environment: Super Admin + 2 companies, 16 employees, ~3 months of activity
# (including weekly Operations Intelligence detection runs, triage and 5 improvement projects at different stages)
npm run demo:environment -- --yes --password '<employees>' --super-admin-password '<super admin>'
npm run tenancy:bootstrap -- --super-admin-email you@example.com --super-admin-name "Your Name"
npm run start:dev           # API at /api/v1, Swagger UI at http://localhost:3000/api/docs

# 2. Frontend (Vite)
cd Frontend
npm install
npm run dev                 # VITE_API_URL defaults to http://localhost:3000/api/v1
```

Without `RESEND_API_KEY`, emails (invitations, password resets, confirmations) are written to `Backend/.dev-mailbox/` instead of being sent; open the link from there. Then:

1. Confirm the Super Admin email and sign in at `/super-admin/login`.
2. Create a company and invite its Company Admin (or invite an admin to the demo company).
3. Accept the invitation, complete onboarding and request modules; approve them in the Super Admin portal.
4. The Company Admin invites employees from **Settings › Employees** and gives them roles.

`npm run seed` replaces the ERP data of one company only (the demo company, or `--company <id>`). It asks for `--yes`.

Upgrading a database that already has data? See *Upgrading an existing database to multi-tenancy* in [Backend/README.md](Backend/README.md): the existing data becomes the company "NeuraOps Plastics". The verified result is in [MULTI_TENANCY_DATA_MIGRATION_REPORT.md](MULTI_TENANCY_DATA_MIGRATION_REPORT.md). Coming from the MongoDB version? `npm run migrate:mongo` — see [MIGRATION.md](MIGRATION.md).

## Test it

```bash
cd Backend
npm run typecheck && npm run lint && npm run format:check
npm test                    # unit tests
npm run test:e2e            # end-to-end against a separate neuraops_test database (migrated automatically)
# If migrate deploy fails on neuraops_test with an old 20261115120000_process_intelligence migration,
# recreate the test DB only: see docs/LEFTOVER_TABLES_IMPACT_ASSESSMENT.md (never on dev/production DBs).

cd ../Frontend
npx eslint . && npm run build
```

The e2e suite runs the real application against PostgreSQL with row-level security on. It refuses any database whose name doesn't contain `test`; set `TEST_DATABASE_URL` to point it elsewhere. CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of the above on every push and pull request, and builds the Docker images.

## Deploy it

A single-host deployment with Docker Compose: PostgreSQL, a one-off migration job, the API and the web app.

```bash
cp deploy.env.example deploy.env      # fill in the secrets — deploy.env is git-ignored
docker compose --env-file deploy.env up -d --build
```

- `migrate` applies pending migrations and exits; the API starts only if it succeeded.
- The API image runs as a non-root user. The web image is static files behind unprivileged nginx (port 8080) with client-side routing.
- In production the API refuses to start without `JWT_ACCESS_SECRET`, `APP_URL`, `RESEND_API_KEY` and a sender address, or if its database role bypasses row-level security.

**Before every upgrade, take a backup.**

## Operate it

| | |
|---|---|
| **Liveness** | `GET /api/v1/health`: the process is up (no database call). |
| **Readiness** | `GET /api/v1/health/ready`: answers 503 when the database is unreachable. Point load balancers here. |
| **Backups** | `DATABASE_URL=… Backend/scripts/backup.sh [dir]` writes a verified, compressed dump and keeps the newest 14 (`KEEP=` to change). Schedule it and copy the dumps off the machine. |
| **Restore** | `TARGET_DATABASE_URL=… Backend/scripts/restore.sh <dump>` restores into an **empty** database (it refuses one that has tables) and re-applies the API role's privileges. Check the result, then point `DATABASE_URL` at it. |
| **Logs** | Written to stdout. Every response carries an `X-Request-Id` (a caller's own id is kept if it is safe). Server errors are logged with that id, the user and the company, and the id is returned in the error body so a user can quote it. |
| **Email** | Sent through Resend and recorded with its delivery status (Super Admin › Emails). Set `RESEND_WEBHOOK_SECRET` to receive delivery, bounce and complaint events. |
| **Audit trail** | Settings › Audit log (company) and Super Admin › Audit log (platform). It is append-only at the database level. |

## Who can do what

| | Signs in at | Can |
|---|---|---|
| **Super Admin** (NeuraOps team) | `/super-admin/login` | Create, activate, suspend and archive companies; invite Company Admins; approve or reject module requests; grant, suspend or revoke modules; switch modules off platform-wide; see platform metrics, invitations, email delivery and the audit log. Never sees a company's orders, stock or finance. |
| **Company Admin** | `/login` | Everything in their company: settings (GST, invoice numbering, logo), module requests, employees, roles and permissions, audit log, and all approved modules. |
| **Employee** | `/login` | What their role allows, in the modules their company has. |

Someone can use a module only when **the company is active**, **the module is active**, **the company's entitlement is approved** (with the modules it depends on) and **their role includes the permission**. The API checks this on every request. The menus, and the Edit, Delete, Cancel and Add buttons, are hidden when a role can't use them.

## How the pieces connect

| You record | What happens automatically |
|---|---|
| **Stock intake (GRN)** | Material stock goes up, the last purchase price updates, and a supplier payable opens (due after the supplier's credit days). The quantity must be in the unit the material is stocked in. |
| **Machine daily entry** | Run time, good units, availability, performance, quality and OEE are calculated per machine. One entry per machine, day, shift and product; at most 24 hours of planned time per machine per day. |
| **Product daily entry** | Raw materials and components (e.g. preform + cap for a bottle) are consumed and good units are added to stock. Blocked if stock would go negative. Deleting an entry reverses its stock movements and is audited. |
| **Sales order** | Order number, GST and totals are calculated, the sales ledger opens for the order, and an advance is recorded if received. |
| **Delivery** | Reviewed before saving. Finished goods and packaging (in whole packages) are consumed, and a tax invoice is raised with the company's invoice prefix (delivery charge on the final one). Whole units only. A delivery can't be undone; reverse it with a credit note. |
| **Payment / credit note** | Recorded on the order and the sales ledger together; invoices are marked paid when the order is settled. A *Refunded* credit note is limited to the money received. |
| **Invoice status** | Follows the money: Paid only when the order is settled. A delivered tax invoice can't be set to Cancelled; use a credit note. |
| **Product cost** | Material, component, labour, machine and overhead cost per unit. A material price change re-costs every product built from it, at every level of the BOM. |
| **Stock count** | On an item's stock card (Inventory › click the item): the counted quantity becomes the balance and the difference is recorded with your reason. Every receipt, issue, delivery and adjustment is on the stock card; Inventory warns if any balance doesn't match its movements. |
| **Run detection** (Operations Intelligence) | Fixed, documented rules compare recent production, quality, stock, delivery and purchase records with their own baseline or a standard, target or promise. Each finding becomes a *problem* with evidence, confidence, data limits and a transparent priority score. A person validates or dismisses it (with a reason), then starts an improvement project: baseline, target, causes (verified only with evidence), actions, approval, check measurement, decision, standard, monitoring. Measurements use the same calculations as the reports and are never overwritten. No AI is involved. |
| **Monthly finance** | COGS, gross/net profit, break-even and inventory turnover are calculated. "Fill from system data" pre-fills revenue, volumes, material cost, inventory and cash flow. |
| **Module request** | The NeuraOps team is emailed; approval enables the module (and activates a newly onboarded company). |
| **Invitation** | Saved first, then emailed through Resend; the email status is shown, and it can be resent if delivery fails. |

**Receivable** means money invoiced and not yet paid. Money received before delivery is shown separately as **customer advances**, and the undelivered part of open orders as **unbilled order value**.

Every calculation lives on the server (`Backend/src/modules`); forms show the same formulas live so users can check numbers before saving. Every multi-step update runs in a single PostgreSQL transaction, and stock rows are locked while they move, so two users can't oversell the same units and an edit can't undo a receipt saved at the same moment. Codes, SKUs and document numbers are per company.

## Forms

Every ERP form saves a draft in the browser as you type. Leave, refresh or close the tab and it's restored next time; it's cleared once saved. Password and account forms are never saved. `Ctrl/⌘ + S` saves; `/` or `⌘K` opens page search (it only lists pages you can open).

## Documentation

| Document | What's in it |
|---|---|
| [AUDIT_REPORT.md](AUDIT_REPORT.md) | Production-readiness audit: defects found and fixed, areas verified, missing modules. |
| [docs/REAL_WORLD_APPLICATION_AUDIT.md](docs/REAL_WORLD_APPLICATION_AUDIT.md) | Second audit pass: where the app stands for daily plant use, and an index of the documents below. |
| [docs/BUSINESS_RULE_DECISIONS.md](docs/BUSINESS_RULE_DECISIONS.md) | Accounting, stock and production rules awaiting the owner's decision, with options and recommendations. |
| [docs/MODULE_COMPLETENESS_MATRIX.md](docs/MODULE_COMPLETENESS_MATRIX.md) | 35 ERP capabilities rated, missing links, phased roadmap. |
| [docs/REMEDIATION_LOG.md](docs/REMEDIATION_LOG.md) | Every defect fixed: original behaviour, cause, fix, impact, evidence. |
| [docs/PRODUCTION_READINESS_CHECKLIST.md](docs/PRODUCTION_READINESS_CHECKLIST.md) | Go-live checklist, release, rollback and recovery steps. |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | What NeuraOps doesn't do yet, and workarounds. |
| [docs/](docs/) | Also: security, data accuracy, frontend routes, user personas, workflow tests. |
| [MANUFACTURING_INTELLIGENCE.md](MANUFACTURING_INTELLIGENCE.md) | Reports, KPI definitions and data audit behind them. |
| [docs/OPERATIONS_INTELLIGENCE_PLAN.md](docs/OPERATIONS_INTELLIGENCE_PLAN.md) | Operations Intelligence: ERP assessment, readiness of the 26 frameworks, architecture and phases. |
| [API_DOCUMENTATION.md](API_DOCUMENTATION.md) | Every endpoint, with examples. Live Swagger UI at `/api/docs` outside production. |
| [MULTI_TENANCY_PLAN.md](MULTI_TENANCY_PLAN.md) | How companies are isolated (application filter, row-level security, composite keys, triggers). |
| [MIGRATION.md](MIGRATION.md) | MongoDB → PostgreSQL migration and compatibility notes. |
| [Backend/README.md](Backend/README.md) | Backend internals and upgrading existing databases. |
| [CLAUDE.md](CLAUDE.md) | Rules for AI-assisted changes to this repository. |

# NeuraOps

A project by Prathamesh, Smit and Yash.

Multi-tenant ERP for plastics injection-moulding plants (PET preforms, closures, bottles): production with live OEE, bill-of-materials stock consumption, goods receipt, sales orders with GST invoicing, customer and supplier ledgers, and monthly P&L.

Many manufacturing companies share one NeuraOps. Each company has its own users, roles and approved modules, and its data is kept completely separate — down to the database row. The NeuraOps team runs a Super Admin portal to onboard companies and decide which modules each one gets.

## Run it

Requires Node.js ≥ 20.19 and PostgreSQL.

```bash
# 1. Backend — NestJS + Prisma + PostgreSQL (port 3000)
cd Backend
cp .env.example .env        # set DATABASE_URL and JWT_ACCESS_SECRET (openssl rand -base64 48)
npm install
npm run db:migrate          # create the database schema
npm run seed -- --yes       # optional: demo company with 45 days of plant activity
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

Design: [MULTI_TENANCY_PLAN.md](MULTI_TENANCY_PLAN.md). API reference: [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

Reports & Manufacturing Intelligence (data audit, report catalogue, KPI definitions, roadmap): [MANUFACTURING_INTELLIGENCE.md](MANUFACTURING_INTELLIGENCE.md).

Production-readiness audit (defects fixed, verified areas, open decisions, missing modules): [AUDIT_REPORT.md](AUDIT_REPORT.md).

## Who can do what

| | Signs in at | Can |
|---|---|---|
| **Super Admin** (NeuraOps team) | `/super-admin/login` | Create, activate, suspend and archive companies; invite Company Admins; approve or reject module requests; grant, suspend or revoke modules; switch modules off platform-wide; see platform metrics, invitations, email delivery and the audit log. Never sees a company's orders, stock or finance. |
| **Company Admin** | `/login` | Everything in their company: settings (GST, invoice numbering, logo), module requests, employees, roles and permissions, audit log, and all approved modules. |
| **Employee** | `/login` | What their role allows, in the modules their company has. |

Someone can use a module only when **the company is active**, **the module is active**, **the company's entitlement is approved** (with the modules it depends on) and **their role includes the permission**. The API checks this on every request; the menus just hide what isn't available.

## How the pieces connect

| You record | What happens automatically |
|---|---|
| **Stock intake (GRN)** | Material stock goes up, last purchase price updates, a supplier payable opens (due after the supplier's credit days). |
| **Machine daily entry** | Run time, good units, availability, performance, quality and OEE are calculated per machine. |
| **Product daily entry** | Raw materials and components (e.g. preform + cap for a bottle) are consumed; good units are added to stock. Blocked if stock would go negative. |
| **Sales order** | Order number, GST and totals calculated; a receivable opens; an advance is recorded if received. |
| **Delivery** | Finished goods and packaging are consumed, a tax invoice is raised with the company's invoice prefix (delivery charge on the final one). |
| **Payment / credit note** | Recorded on the order and the sales ledger together; invoices are marked paid when settled. |
| **Monthly finance** | COGS, gross/net profit, break-even and inventory turnover are calculated. "Fill from system data" pre-fills revenue, volumes, material cost, inventory and cash flow. |
| **Module request** | The NeuraOps team is emailed; approval enables the module (and activates a newly onboarded company). |
| **Invitation** | Saved first, then emailed through Resend; the email status is shown, and it can be resent if delivery fails. |

Every calculation lives on the server (`Backend/src/modules`); forms show the same formulas live so users can check numbers before saving. Every multi-step update runs in a single PostgreSQL transaction, and stock is locked while it moves, so two users can't oversell the same units. Codes, SKUs and document numbers are per company.

## Forms

Every ERP form saves a draft in the browser as you type. Leave, refresh or close the tab and it's restored next time; it's cleared once saved. Password and account forms are never saved. `Ctrl/⌘ + S` saves; `/` or `⌘K` opens page search (it only lists pages you can open).

# NeuraOps

A project by Prathamesh, Smit and Yash.

ERP for a plastics injection-moulding plant (PET preforms, closures, bottles): production with live OEE, bill-of-materials stock consumption, goods receipt, sales orders with GST invoicing, customer and supplier ledgers, and monthly P&L.

## Run it

Requires Node.js ≥ 20.19 and PostgreSQL.

```bash
# 1. Backend — NestJS + Prisma + PostgreSQL (port 3000)
cd Backend
cp .env.example .env        # set DATABASE_URL
npm install
npm run db:migrate          # create the database schema
npm run seed -- --yes       # optional: wipes ERP data and loads 45 days of demo activity
npm run start:dev           # API at /api/v1, Swagger UI at http://localhost:3000/api/docs

# 2. Frontend (Vite)
cd Frontend
npm install
npm run dev                 # VITE_API_URL defaults to http://localhost:3000/api/v1
```

`npm run seed` deletes the ERP data in the database named by `DATABASE_URL` before loading demo data. It asks for `--yes`.

Coming from the MongoDB version? `npm run migrate:mongo` copies and verifies the existing data — see [MIGRATION.md](MIGRATION.md). Backend details: [Backend/README.md](Backend/README.md); API reference: [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## How the pieces connect

| You record | What happens automatically |
|---|---|
| **Stock intake (GRN)** | Material stock goes up, last purchase price updates, a supplier payable opens (due after the supplier's credit days). |
| **Machine daily entry** | Run time, good units, availability, performance, quality and OEE are calculated per machine. |
| **Product daily entry** | Raw materials and components (e.g. preform + cap for a bottle) are consumed; good units are added to stock. Blocked if stock would go negative. |
| **Sales order** | Order number, GST and totals calculated; a receivable opens; an advance is recorded if received. |
| **Delivery** | Finished goods and packaging are consumed, a tax invoice is raised (delivery charge on the final one). |
| **Payment / credit note** | Recorded on the order and the sales ledger together; invoices are marked paid when settled. |
| **Monthly finance** | COGS, gross/net profit, break-even and inventory turnover are calculated. "Fill from system data" pre-fills revenue, volumes, material cost, inventory and cash flow. |

Every calculation lives on the server (`Backend/src/modules`); forms show the same formulas live so users can check numbers before saving. Every multi-step update runs in a single PostgreSQL transaction, and stock is locked while it moves, so two users can't oversell the same units.

## Forms

Every form saves a draft in the browser as you type. Leave, refresh or close the tab and it's restored next time; it's cleared once saved. `Ctrl/⌘ + S` saves; `/` or `⌘K` opens page search.

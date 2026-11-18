# Known limitations

What NeuraOps does not do yet, or does with a caveat. Items marked 🟥 wait for an owner decision ([BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md)). Phases refer to the roadmap in [MODULE_COMPLETENESS_MATRIX.md](MODULE_COMPLETENESS_MATRIX.md).

## Business workflows

| Limitation | Workaround today | Fix |
|---|---|---|
| A goods receipt can't be reversed (no GRN cancel, no purchase return) | Correct stock with a count on the stock card; adjust the payable by agreement with the supplier | Phase 5 (purchase orders and returns) |
| Sales returns don't bring goods back 🟥 | Credit note for the money; count the returned goods in | D3 |
| A delivery can't be undone | Credit note for the money; count the goods back in | With D3 |
| Machine entries can't be edited in the UI (the API supports it) | Delete and re-enter | Small UI task; or D8 |
| Output is entered twice (machine and product entries) 🟥 | The Quality report and data-quality page show disagreements | D8 |
| No production orders, schedule, purchase orders, inspections, batch trace, maintenance work orders, moulds, process parameters, energy readings | Spreadsheets | Phases 3–9 |
| One product per sales order | One order per product | — |
| No bulk import of master data | Enter one by one, or the seed/migration tools | Phase 2 |
| Costs are standard costs 🟥 | Purchase price variance report | D4 |

## Data and accuracy

- OEE quality counts reworked parts as good 🟥 (D1); first-pass yield is shown alongside.
- A fully cancelled, unpaid order reads "Fully Paid" 🟥 (D2).
- Money is floating point 🟥 (D5), rounded to paise, settled within ₹0.50.
- **Stock history starts when the ledger migration runs.** Older history is summarised in one opening movement per item; the Intelligence module still reconstructs older movements from the transaction tables.
- **Re-seeding the demo company** (`npm run seed`) replaces its items but cannot delete their old stock movements (the ledger is append-only). They don't affect any balance or the reconciliation.
- Lists load every record of the company (search, sort and paging happen in the browser). Fine for thousands of records; large plants will need server-side paging on orders, invoices and entries.

## Operations

- **The new migration (`20261118120000_stock_movements`) has not been applied to the local development database.** That database has an orphan applied migration (`20261115120000_process_intelligence`, empty folder locally). Before applying: take a backup (`Backend/scripts/backup.sh`), confirm the orphan tables are empty, then either remove the orphan objects and its `_prisma_migrations` row, or apply with `prisma migrate deploy` (which does not check drift). Until then, the Inventory stock card and every stock-moving action will fail on that database. The migration was verified on a copy of it.
- Docker images are built in CI but were not run locally during the audit.
- No external error tracker, metrics or log shipping; logs go to stdout with request ids.
- No MFA; no Content-Security-Policy on the web app.
- The web bundle's main chunk is 571 kB (156 kB gzip); routes are not code-split.
- The legacy parity harness needs the old MongoDB API and was not run.

## Verification gaps

- Screens were not clicked through in a browser or on a phone; they are verified by typecheck, lint, build and code review.
- 10 of the 20 reports are verified by calculation tests on a fixture, not by end-to-end reconciliation.

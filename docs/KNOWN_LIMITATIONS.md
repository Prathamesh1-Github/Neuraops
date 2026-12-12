# Known limitations

What NeuraOps does not do yet, or does with a caveat.
- Items marked 🟥 wait for an owner decision ([BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md), [POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md)).
- The roadmap is [POST_D8_REMAINING_ROADMAP.md](POST_D8_REMAINING_ROADMAP.md).

**Last reviewed:** 2026-11-26, against the code on `feature/operations-intelligence`. The change log at the end lists what was removed and why.

## Business workflows

| Limitation | Workaround today | Fix |
|---|---|---|
| **Invoices are always printed as intra-state** (CGST + SGST): no IGST, place of supply or HSN (A1) 🟥 | Inter-state invoices must be corrected outside the system | GST invoice correctness ([GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md)); decisions G1–G7 |
| **A printed invoice shows today's company and customer details**, not those at issue (no snapshot) 🟥 | Avoid editing a customer's GSTIN or address while invoices are open; keep the PDF printed at issue | Part of the GST work (G3) |
| Freight on the final invoice is added after tax (not part of the taxable value) 🟥 | Confirm the treatment with the company's CA | GST decision G5 |
| A goods receipt can't be reversed (no GRN cancel, no purchase return) 🟥 | Correct stock with a count on the stock card; settle the payable with the supplier | Purchasing; decision D14 |
| Sales returns don't bring goods back 🟥 | Credit note for the money; count the returned goods in | D3 |
| A delivery can't be undone | Credit note for the money; count the goods back in | With D3 |
| Daily machine entries (legacy recording) can't be edited in the UI; the API allows it and audits it | Delete and re-enter, or edit through the API | Small UI task; companies in unified recording use authorised corrections instead |
| Output is entered twice (machine and product entries) for companies in **legacy** recording | The Quality report and data-quality page show disagreements | D8 built (pilot/unified recording, one entry per run); **not yet on the dev DB** (Stage A awaits approval) |
| No scheduling, purchase orders, inspections, batch traceability, moulds, process parameters or energy readings | Spreadsheets | Roadmap; Mould Master after D8 acceptance |
| Production orders exist (D8) but are created by hand, with no material check at release or machine/mould allocation, and only for pilot/unified companies | Plan material and machines outside | Planning upgrade (roadmap) |
| Maintenance jobs exist (D10) but there are no preventive plans that create jobs, no checklists and no spare parts | Create preventive jobs by hand; the due-date alert shows what is due | Roadmap |
| One product per sales order 🟥 | One order per product | Q3 |
| No bulk import of master data | Enter one by one, or the seed/migration tools | Roadmap |
| Costs are standard costs 🟥 | Purchase price variance and cost leakage reports | D4 |
| A confirmed difference between an item's balance and its stock ledger cannot be corrected in the app (a counted adjustment moves both by the same amount) 🟥 | The data-quality check and Inventory › reconciliation show it; correct outside the app with a backup. Design for the in-app correction: [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md) (awaiting R1–R9) | A11-R |

## Data and accuracy

- OEE quality counts reworked parts as good 🟥 (D1). First-pass yield is shown alongside.
- A fully cancelled, unpaid order reads "Fully Paid" 🟥 (D2).
- Money is floating point 🟥 (D5), rounded to paise and settled within ₹0.50.
- **Stock history starts when the ledger migration ran.** Older history is summarised in one opening movement per item. The Intelligence module still reconstructs older movements from the transaction tables.
- **Re-seeding the demo company** (`npm run seed`) replaces its items but cannot delete their old stock movements (the ledger is append-only). They don't affect any balance or the reconciliation.
- Lists load every record of the company (search, sort and paging happen in the browser). The production orders page loads up to 200 orders. Large plants will need server-side paging.

## Operations

- **The dev DB `neuraops` has all 20 migrations** since D8 Stage A on 2026-11-28 ([D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §10). Shivneri's history is linked (254), and both companies stay `legacy` until the owner starts Shivneri's pilot. There are no down-migrations, so rollback after pilot use is a backup restore.
- **Release scope** ([RELEASE_SCOPE.md](RELEASE_SCOPE.md)): Invoicing is held back in this release (GST, A1). Goods receipt is released with its limitations (REL-1). Planned reports are hidden.
- Renaming a machine code fails for runs that are linked to their stock record.
- The browser walkthrough (`Frontend/scripts/production-run-smoke/run.sh`) must run before 20:15 local time.
- Docker images were built in CI but not run locally. CI is disabled on GitHub at the owner's request.
- No external error tracker, metrics or log shipping; logs go to stdout with request ids.
- No MFA; no Content-Security-Policy on the web app.
- The web bundle's main chunk is 901 kB (237 kB gzip); routes are not code-split.
- Detection (Operations Intelligence) and alerts run when a page asks for them; there is no scheduler.
- The legacy parity harness needs the old MongoDB API and was not run.

## Verification gaps

- No automated frontend unit tests.
- The browser walkthrough covers the D8 production screens (95 checks). The Operations pages were clicked through on 2026-11-21. Other screens are verified by typecheck, lint, build and code review.
- All 25 implemented reports have their values checked on PostgreSQL (since 2026-11-26).

## Change log

| Date | Change |
|---|---|
| 2026-11-28 | Dev DB now 20/20 migrations (Stage A executed). Release-scope line added (Invoicing held, GRN released with limitations). |
| 2026-11-27 | A11-R row links the correction design (not implemented). No limitation added or removed: the final verification and the Stage A rehearsal found no new defect. |
| 2026-11-26 | **Removed** A8 (master updates no longer change stock, `7f7a35e`) and A11 (the stock data-quality checks read the ledger, `0f85ec6`). **Added** A11-R (no in-app correction of a ledger difference). |
| 2026-11-26 | Reviewed against the code after D8. **Removed:** "stock ledger migration not applied to the dev DB" (it was applied when the DB was rebuilt on 2026-11-20); production orders and maintenance work orders from the missing list (D8 slice 5, D10); "10 of the 20 reports are verified by fixture only" (all 25 are value-checked); "screens were not clicked through" (D8 and Operations browser checks). **Added:** GST printing and snapshot (A1, G3), freight tax (G5), A8 detail including the `products.edit` path, A11, D8 dev-DB status, production order and maintenance gaps, bundle size 571 → 901 kB. |
| 2026-11-18 | First version (production-readiness audit). |

# User persona audit

For each role: what they do daily, where NeuraOps already serves them, and where they would still reach for a spreadsheet or a developer. ✚ = improved in this audit. Roadmap phases refer to [MODULE_COMPLETENESS_MATRIX.md](MODULE_COMPLETENESS_MATRIX.md).

| Role | Daily tasks | Main screens | Works well | Still painful (→ roadmap) |
|---|---|---|---|---|
| **Company owner** | Cash, margin, overdue money, big customers | Dashboard, Financial overview, Reports › Executive overview | One overview with alerts; ✚ receivable is now real money owed, advances shown separately | Profit per order/customer depends on standard cost (D4); no daily email digest |
| **Plant manager** | Output vs plan, OEE, downtime, late orders | Dashboard, Production, Reports | OEE by machine and shift from sums; late-delivery alerts | No plan to measure against (phase 4); downtime has no reasons (phase 8) |
| **Production manager** | Plan the day, record shifts, chase materials | Machine entry, Product entry, Inventory | Live OEE while typing; material needs vs stock shown before saving; ✚ duplicate shifts refused with guidance | Types output twice (D8); no production order or schedule (phase 4); machine entries can only be deleted, not edited |
| **Machine operator** | Record readings, rejects | Machine entry | Fast per-machine card with calculated OEE | No parameter readings (phase 9); no defect reasons (phase 6) |
| **Storekeeper** | Receive goods, issue, count, find stock | GRN, Inventory, ✚ Stock card | ✚ Stock card shows every movement with its document; ✚ record a count with a reason (no master-record editing); ✚ warning when anything doesn't reconcile; wrong unit refused | No bins/warehouses; **a wrong GRN can't be reversed** (only stock corrected by a count); no batch issue (phase 7) |
| **Quality engineer** | Inspect, hold, trace complaints | Reports › Quality performance | Rejection, rework, first-pass yield, scrap cost; claims from credit notes; ✚ source of the rejection rate explained | No inspections, hold or quarantine (phase 6); can't trace affected batches (phase 7) |
| **Purchase manager** | What to buy, from whom, at what price | Reports › Replenishment, Supplier scorecard, Purchase price variance | Reorder suggestions from open orders and BOM; price variance | No purchase orders or approvals (phase 5); no purchase returns |
| **Sales manager** | Book orders, promise dates, dispatch, collect | Orders, Deliveries & payments, Customer insights | Order totals and credit terms automatic; ✚ deliveries reviewed before invoicing; at-risk orders in Order fulfilment | One product per order; no quotations; returns don't restock (D3) |
| **Accountant** | Invoices, receivables, payables, monthly P&L | Ledgers, Invoices, Financial overview, Finance | Ledger and order always agree; P&L pre-filled from system data; ✚ ageing by invoice due date; ✚ invoice status can't contradict payments | Cost of a product is a standard, not actual (D4); no export to accounting software |
| **Company Admin** | People, roles, modules, settings | Settings | Invitations, roles, permission limits, audit log; ✚ ERP actions in the audit log | No MFA; no bulk import of masters |

## Repeated data entry and shortcuts

- Output typed twice (machine and product entry): the biggest daily cost. Decision D8.
- Credit period, GST rate and prices default from customer/product. ✔
- Drafts survive refresh on every form; `Ctrl/⌘+S` saves; `⌘K` page search. ✔
- No bulk import (CSV) for materials, products or customers when onboarding a plant. → add to phase 2.

## Terminology fixed or still inconsistent

- ✚ "Receivable" now means invoiced and unpaid everywhere; the Deliveries page tile says "Unpaid order value".
- Route names are legacy (`/packaginrawmaterial-entry`, `/ledgermanagement`); the labels users see are correct, so URLs were left alone to keep bookmarks working.

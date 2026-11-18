# Data accuracy audit

How the figures NeuraOps shows were checked. "Reconciled" means an automated test runs real transactions through the API, then compares the figure with the same number computed independently from the operational endpoints (not by the code under test).

## Reports reconciled with operational data

Suite: `Backend/test/e2e/intelligence-reconciliation.e2e-spec.ts`. Data: 3 GRNs, 3 machine shifts over 2 days, 2 product entries, 2 orders (one part-delivered and part-paid).

| Report | Figure | Compared with | Result |
|---|---|---|---|
| Production achievement | total, good, scrap units | Σ machine entries (`GET /production`) | ✅ exact |
| Machine performance | OEE, availability, performance | Production summary (`/production/summary`) | ✅ equal |
| Downtime analysis | downtime, changeover hours | Σ entry minutes ÷ 60 | ✅ equal |
| Quality performance | rejection rate | Σ scrap ÷ Σ total of **product entries** (its stated source) | ✅ equal; ✚ machine-entry figure shown when it differs (R17) |
| Inventory valuation | material and FG value today | Dashboard inventory totals | ✅ exact |
| Procurement spend | spend, receipts | Σ GRN value ex-GST, GRN count | ✅ exact |
| Sales performance | revenue, units | Σ invoice subtotals ex-GST and quantities | ✅ exact |
| Order fulfilment | backlog units | Σ remaining qty of open orders | ✅ exact |
| Material consumption | actual usage | Σ actual usage on product entries | ✅ matches |
| (any) | empty period | — | ✅ reports "insufficient data", not zeros |

The remaining 10 reports (shift performance, production efficiency, production losses, inventory ageing, replenishment, supplier scorecard, purchase price variance, product cost sheet, product/customer profitability, executive overview) are covered by **calculation-level** unit tests on a fixture (`intelligence.spec.ts`, 30 tests), not by end-to-end reconciliation.

## Money figures

| Figure | Definition (after fixes) | Evidence |
|---|---|---|
| Receivable | Invoiced − received − non-refund credit notes; advances and unbilled order value separate; aged by invoice due date (FIFO) | `receivables.spec` (7), `integrity.e2e` (4) |
| Payable | GRN grand total − supplier payments | `operations.e2e` |
| Order pending vs ledger balance | Always equal, including refunds | `integrity.e2e` refund test |
| Month revenue (dashboard) | Σ non-cancelled invoice subtotals this month | code (R12) |
| Monthly P&L | Each of 11 cost lines in the P&L exactly once; COGS = opening FG + production cost − closing FG | `finance.calc.spec`, review |

## Stock figures

| Check | Result |
|---|---|
| Balance = Σ movements, every item, after the test scenario | ✅ 0 mismatches (`stock-ledger.e2e`) |
| Same, after the 45-day demo seed (393 movements) | ✅ 0 mismatches, max drift 0 |
| Same, on a copy of the development data after the ledger migration | ✅ 14 items, 0 mismatches |
| Concurrent receipts and edits | ✅ exact (`integrity.e2e`) |

## Known accuracy limits (not defects; see BUSINESS_RULE_DECISIONS.md)

- **Standard cost** everywhere (D4). Stock value and margins use master prices, not what was paid.
- **Output is recorded twice** (D8). Machine and product entries can disagree; the Quality report and the data-quality page point it out.
- **OEE quality counts reworked parts as good** (D1). First-pass yield is reported next to it.
- **Money in floating point** (D5), rounded to paise; settled within ₹0.50.

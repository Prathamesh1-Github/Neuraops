# Real-world workflow tests

Each business workflow, the automated tests that prove it end to end (real API, real PostgreSQL with row-level security), and what is not covered. Run them with `cd Backend && npm run test:e2e` (186 tests, about 20 s).

## Covered end to end

| Workflow | Steps proven | Tests (file › test) |
|---|---|---|
| **Onboard a plant** | Super Admin creates company → admin invited by email → accepts → completes profile → requests modules → Super Admin approves → company active → employees invited with roles | `onboarding.e2e` (40 tests) |
| **Procurement → inventory** | GRN adds stock at the right unit, sets last price, opens payable due after supplier credit days, records a receipt movement; unknown supplier / wrong unit / expiry before receipt refused | `operations.e2e` › stock intake; `integrity.e2e` › GRN unit; `stock-ledger.e2e` › receipt |
| **Production → inventory** | Product entry consumes BOM materials and components, adds good units, costs material; refuses negative stock; deletion reverses every movement; can't undo output already consumed | `operations.e2e` › product production; `stock-ledger.e2e` |
| **Shift recording → OEE** | Machine entry calculates availability, performance, quality, OEE; batch all-or-nothing; duplicate shift and > 24 h refused | `operations.e2e` › machine production; `integrity.e2e` › production |
| **Order → delivery → invoice → payment** | Order with GST, credit terms and advance → whole-package delivery → partial invoice → payments and credit notes on order and ledger together → final invoice with delivery charge → invoices marked paid; cancellation credits the undelivered part | `operations.e2e` › orders… (7 tests) |
| **Receivables** | Booking isn't a receivable; delivery is; payment reduces it; prepayment is an advance; late delivery isn't a payment alert | `integrity.e2e` › receivables (4) |
| **Refunds and invoice status** | Refund after full payment; order = ledger; Paid/Cancelled rules | `integrity.e2e` › orders and invoices |
| **Costing** | BOM cost; multi-level re-cost after a price change; loops refused | `masters.e2e`; `integrity.e2e` › bill of materials |
| **Stock count** | Count with reason; refused without reason / negative / fractional products; audited; balance = Σ movements | `stock-ledger.e2e` |
| **Month end** | P&L from inputs; pre-fill from system data | `operations.e2e` › payables, invoices, finance and dashboards |
| **Management reports** | 10 headline KPIs equal the operational figures | `intelligence-reconciliation.e2e` |
| **Concurrency** | Simultaneous deliveries of the last units: exactly one succeeds; unique order numbers under concurrent creation; receipts racing edits | `operations.e2e` › concurrency; `integrity.e2e` |
| **Tenant isolation** | Company A can't read, change, delete or reference B's records by id or in bodies; DB rejects cross-company FKs and rows; no tenant leak across 200 pooled requests | `tenancy-isolation.e2e` (19 tests) |
| **Access** | Roles only reach what they're allowed; suspended company/user locked out at once | `auth.e2e`, `onboarding.e2e` |

## Not covered (workflow does not exist yet)

Purchase order → receipt against PO · production order → material check → allocation · receipt inspection and quarantine · in-process quality hold · batch trace · maintenance work order → downtime · sales return to stock · GRN reversal / purchase return. See the roadmap in [MODULE_COMPLETENESS_MATRIX.md](MODULE_COMPLETENESS_MATRIX.md).

## Not covered by automation

- **Browser click-through** of the web app. Screens are verified by typecheck, lint, build and code review only.
- **Docker images** are built in CI; they were not run locally (Docker daemon not available during the audit).
- **Legacy parity harness** (`test/regression`) needs the legacy MongoDB API running; not run in this audit. Intentional differences are declared.

# Real-world application audit

**Question:** can a plastics injection-moulding company run its daily operations on NeuraOps without spreadsheets or developer help?

**Answer today:** for **sales, dispatch, invoicing, ledgers, receipts, stock and shift OEE**, yes, and the figures are now accurate and traceable. For **planning, purchasing, quality, traceability, maintenance and moulds**, not yet: those workflows don't exist, so a plant would still keep spreadsheets for them. Five accounting/production rules need an owner decision before the next phases.

## What this second pass covered

| Area | Done | Document |
|---|---|---|
| Super Admin and Company Admin workflows | Code reviewed; 40 onboarding and 22 auth e2e tests confirmed; status race fixed | [SECURITY_AUDIT.md](SECURITY_AUDIT.md) |
| Intelligence reports | Every report's source reviewed; 10 reconciled end to end with operational data; quality source made explicit | [DATA_ACCURACY_AUDIT.md](DATA_ACCURACY_AUDIT.md) |
| Frontend | All routes; all 76 API calls matched to backend routes; form ↔ DTO fields matched; states, confirmations, permissions; lint and dependencies fixed | [FRONTEND_ROUTE_AUDIT.md](FRONTEND_ROUTE_AUDIT.md) |
| Business rules | 8 decisions analysed; 2 decided, 6 need approval | [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md) |
| Capabilities | 35 capabilities rated; missing links in the order-to-cash chain; phased roadmap | [MODULE_COMPLETENESS_MATRIX.md](MODULE_COMPLETENESS_MATRIX.md) |
| People | 10 roles: daily tasks, what works, what still hurts | [USER_PERSONA_AUDIT.md](USER_PERSONA_AUDIT.md) |
| Workflows | Which business workflows are proven by which tests | [REAL_WORLD_WORKFLOW_TESTS.md](REAL_WORLD_WORKFLOW_TESTS.md) |
| Implementation | Phase 1 (stock movement ledger) built end to end | [REMEDIATION_LOG.md](REMEDIATION_LOG.md) R25 |
| Infrastructure | Docker, Compose, CI, backup/restore (round-trip tested), readiness, request ids | [PRODUCTION_READINESS_CHECKLIST.md](PRODUCTION_READINESS_CHECKLIST.md) |
| Previous 14 fixes | Each re-checked against its regression test; full suites green | [REMEDIATION_LOG.md](REMEDIATION_LOG.md) R1–R14 |
| Legacy parity at invoice cancel | New rule correct; legacy behaviour was a defect; declared as intentional | [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md) D7 |

## Defects found in this pass

12 more defects were fixed (R15–R26 in the remediation log). The most serious:

- **R15:** document numbers broke once a series outgrew its padding, so every later GRN, order or invoice in that series failed.
- **R18:** one click raised irreversible invoices, including from a restored draft.
- **R26:** two critical and fourteen high dependency advisories, including XSS.

## Status of the numbers

| | Before this branch | Now |
|---|---|---|
| Unit tests | 108 | 117 |
| E2E tests | 144 | 186 |
| Defects fixed | — | 26 (+ 4 frontend lint errors) |
| Frontend prod-dependency advisories | 20 (2 critical) | 3 moderate (build tooling) |

## What the owner needs to decide

D1 OEE and rework · D2 cancelled-order status · D3 sales returns · D4 costing basis · D5 money type · D8 single production entry. Phases 4, 6 and 10 of the roadmap wait on them; phases 2, 3, 5, 7, 8 and 9 do not.

## Remaining limits

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). The two that matter before go-live:
1. Apply the stock-ledger migration to existing databases after a backup. The local dev database has an orphan migration to resolve first.
2. Click through every screen in a browser. This audit verified screens by code, typecheck, lint and build only.

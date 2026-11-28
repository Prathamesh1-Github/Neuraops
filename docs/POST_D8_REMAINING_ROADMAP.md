# Remaining roadmap after D8

**Updated:** 2026-11-26 evening, after the final verification ([STABILISATION_VERIFICATION_REPORT.md](STABILISATION_VERIFICATION_REPORT.md)), the Stage A rehearsal, the A11-R design and the GST approval checklist. Before that: after the stabilisation work ([POST_D8_STABILISATION_REPORT.md](POST_D8_STABILISATION_REPORT.md)). It supersedes the ordering in `docs/CAPABILITY_AUDIT_2026-11-26.md` §8 and keeps its numbering.

**Not to start yet:** the Mould Master (needs the D8 rollout accepted) and procurement (owner instruction).

**Sizes:**
- **S**: up to 2 days;
- **M**: about a week;
- **L**: 2–4 weeks.

Each item is a full vertical slice: DB → rules → API → UI → permissions → audit → tests → docs.

**Current capability totals** (matrix, 2026-11-26 after stabilisation): ✅ 15 · 🟨 1 · 🟧 11 · ⬜ 8.

## Done on 2026-11-26

| Item | Result |
|---|---|
| 1 Audit fixes | F1 flaky test, F2 route coverage over all 267 routes, F3 TPM readiness, F4 documents. **A11 still open** (moved to item 4b) |
| 2 Report reconciliation | All 25 implemented reports value-checked on PostgreSQL (15 new). #3 and #32 → ✅ |
| 4 (part) A5 audit gaps | Closed: master data, payments, receipts, deliveries, finance, machine-entry edits |
| GST preparation | Design and decisions ready (GST-1…6, G1–G10); milestone-1 contract; **approval checklist** ([GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md)) |
| 4a, 4b A8 and A11 | Done (`7f7a35e`, `0f85ec6`); re-verified in the evening: e2e, and live on a restored copy of the dev data |
| Final verification | Full gate re-run, A8/A11 suites, live stock-card and master-data checks, A11 on realistic data ([STABILISATION_VERIFICATION_REPORT.md](STABILISATION_VERIFICATION_REPORT.md)) |
| Stage A rehearsal | All 7 migrations, the Shivneri link (254/0) and reconciliation on a restored copy of `neuraops`; `neuraops` unchanged ([D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md)) |
| A11-R design | Correction model, approval, concurrency, accounting, schema, API, tests ([A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md)); not implemented |

## Next, in order

| # | Item | Capabilities | Size | Blocking decision / gate | Depends on |
|---|---|---|---|---|---|
| 0 | **D8 Stage A** on the dev DB (freeze the dev app, backup, 7 migrations, link Shivneri 254, Shivneri to pilot); then 10 production days of pilot. Rehearsed on a copy 2026-11-26 | #13, #15 deployed | S (ops) | **Owner approval of Stage A** | — |
| 3a | **GST milestone 1** (sign-off: [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md)): GST-1 masters (state codes, customer registration type and billing/ship-to state, product HSN/rate/taxability), GST-2 calculation + invoice snapshot + immutability + legacy flag, GST-3 printed invoice / bill of supply | #25 → ✅, #6, #24 | M+M+S | **G2, G3, G4, G5, G6, G7, G9** | — |
| 3b | GST-4 credit and debit notes as GST documents | #25, #29 | M | **G8** | 3a |
| 3c | GST-5 history (review list; any correction workflow) and GST-6 tax reports | #25, #32 | S–M | **G1** | 3a |
| 4a | ✅ **A8** done 2026-11-26 (`7f7a35e`): master `PUT/PATCH` refuse stock changes | #9 | S | — | — |
| 4b | ✅ **A11** done 2026-11-26 (`0f85ec6`): stock data-quality checks on the ledger | #9, #3 | S | — | — |
| 4c | **A11-R**: correct a confirmed stock-ledger difference (case, count, ledger-only correction, four-eyes approval, reversal, register for the CA) | #9 | M | **R1–R9** ([design](A11R_LEDGER_CORRECTION_DESIGN.md) §11) | — (migration after the D8 ones) |
| 5 | **D8 Stage B**: sign-off, Shivneri to unified | #15 | S (ops) | pilot complete, sign-off, separate approval | 0 |
| 6 | **Mould Master (D12)**: moulds, cavities, mould ↔ machine/product, mould on the run, shot counter, mould maintenance | #5 → ✅, #4, #22, #15 | L | **D8 rollout accepted** | 0, 5 |
| 7 | **Purchasing**: requisition → PO → approval → receipt against PO; GRN cancel; purchase return | #10 → ✅, #11 | L | **D14**; owner said not yet | — |
| 8 | **Quality and inspection**: receipt and in-process inspection, quarantine, hold/release/scrap, returns into quarantine | #12, #19, #9, #23 | L | **D3, D1** | 7 for receipt inspection |
| 9 | **Planning upgrade**: orders proposed from demand, material check at release, machine/mould allocation | #13 → ✅ | M | — | 5, 6, 7 |
| 10 | **Shift master** | #16 → ✅ | S–M | decision if shift times change OEE planned time | — |
| 11 | **Scheduling** | #14 | L | — | 6, 9, 10 |
| 12 | **Batch and lot traceability** | #21, #9 | L | D4 only for FIFO costing | 7, 8 |
| 13 | **Multi-line sales orders and D2** | #23 | L | **Q3, D2** | 3a |
| 14 | **Process sheets, parameters, energy** | #17, #18, #30 | L | — | 6 |
| 15 | **Costing upgrade** | #27, #26 | M | **D4** | 6 |
| 16 | **Money as `numeric`** | all money | M | **D5** | — |
| 17 | **Accounting export (Tally) / GL** | #26, #35 | M–L | **Q2** | 3a |
| 18 | **Alerts and scheduler** | #31, #3 | M | — | — |
| 19 | **Go-live hardening**: MFA, CSP, frontend tests, server-side paging, error tracking, code splitting (main chunk 901 kB) | cross-cutting | M | — | — |
| 20 | **OI-4 remainder and OI-5** (TOC, VSM, TPM metrics, Kanban, S&OP, scorecard, KPI trees, forecasting) | #3, #32 | L | — | 6, 11, 18 |

## Recommended next milestone

**GST milestone 1 (3a)**, once G2–G7 and G9 are decided as proposed in [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md) (sign-off sheet: [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md), with its open questions and the CA items).

**In parallel:**
- Stage A (owner approval; rehearsed);
- A11-R (4c) if R1–R9 are decided first: it is small and independent, and pilot-readiness check 3 has no in-app remedy without it.

A8 and A11 are done.

GST comes before the Mould Master because:
- it fixes a compliance defect on every inter-state invoice;
- it does not depend on D8;
- it can be built during the 10-day pilot, while the Mould Master waits for D8 acceptance anyway.

## Decisions awaiting the owner

**One register since 2026-11-28:** [OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md). It covers every item below in one format, says what each approval authorises, and has a sign-off sheet. The readiness reviews are [GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md) and [A11R_IMPLEMENTATION_READINESS.md](A11R_IMPLEMENTATION_READINESS.md).

The detailed analysis stays in [POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md) and [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md):
- Stage A (with sub-choices A2–A5);
- G1–G10 (and the contract's questions Q-G4a…Q-CUT, plus T1, new on 2026-11-28);
- A11-R (R1–R9 in the design §11);
- D1–D5;
- D14;
- Q2;
- Q3.

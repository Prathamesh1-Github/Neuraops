# Business-rule decisions

Rules that change accounting, stock or production history are not chosen silently. Each entry gives the current behaviour, the options, their effect, a recommended default, and whether the owner's approval is needed.

**Status key:** 🟥 needs owner approval (dependent work blocked) · 🟩 decided (no approval needed: no historical figure changes) · ⬜ informational

| # | Decision | Status | Blocks |
|---|---|---|---|
| D1 | OEE quality: count reworked parts as good? | 🟥 approval | Changing OEE formula |
| D2 | Financial status of a cancelled order | 🟥 approval | Migration adding a status |
| D3 | Where do sales returns go? | 🟥 approval | Sales-returns workflow |
| D4 | Costing basis (standard vs actual / moving average) | 🟥 approval | Actual costing, variance postings |
| D5 | Money stored as `double precision` | 🟥 approval | Column-type migration |
| D6 | Stock movement ledger | 🟩 decided: implement | — (in progress, see REMEDIATION_LOG) |
| D7 | Legacy parity at invoice cancel | 🟩 decided: new rule is correct | — |
| D8 | Machine entry vs product entry as the source of output | 🟩 decided 2026-11-21: unified production record + production orders; **migration approach proposed, awaiting approval** ([proposal](D8_UNIFIED_PRODUCTION_PROPOSAL.md)) | Building the unified entry and production orders |
| D9 | Downtime reasons | 🟩 decided 2026-11-21 | — |
| D10 | Maintenance jobs and machine maintenance dates | 🟩 decided 2026-11-21 | — |
| D11 | Changeover detail (SMED) | 🟩 decided 2026-11-21 | — |
| D12 | Mould master; leftover empty tables | 🟩 decided 2026-11-21 (mould master in Phase 4; no table dropped without impact assessment + approval) | Dropping any table |
| D13 | 5S audits | 🟩 decided 2026-11-21 | — |

---

## D1 — OEE quality and reworked parts 🟥

**Current:** Quality = good ÷ total, where good = total − scrap, so reworked parts count as good. First-pass yield (good − rework) ÷ total is reported separately.

**Options:** (a) keep it; (b) strict OEE: quality = first-pass good ÷ total, with rework as a quality loss; (c) show both, using (b) for the headline OEE.

| Effect on | (a) keep | (b) strict | (c) both |
|---|---|---|---|
| Production | none | rework becomes visible as an OEE loss | same as (b) |
| Inventory | none | none (reworked parts still go to stock) | none |
| Costing | none | none | none |
| OEE / reports | — | headline OEE drops by the rework rate (typically 0.2–1 pt); **all historical OEE changes** | same as (b), with the old value kept as "OEE (rework accepted)" |

**Recommendation:** (c). It matches the standard definition and still lets plants compare with their old figures. **Approval needed** because every historical OEE number changes. The stored per-entry `quality`/`oee` columns would be recalculated by a migration.

## D2 — A cancelled order's financial status 🟥

**Current:** A fully cancelled order with nothing paid has no pending amount, so its status reads **Fully Paid**.

**Options:** (a) keep; (b) add a `Cancelled` financial status (new enum value plus a migration that relabels existing rows); (c) show "Cancelled" in the UI only.

Effect: no change to stock, costing, OEE or receivable amounts. Reports that count "Fully Paid" orders (collection rate, payment behaviour) currently overstate settled orders.

**Recommendation:** (b). **Approval needed** because it relabels existing records and changes report counts.

## D3 — Sales returns 🟥

**Current:** A "Return" credit note reduces the receivable. No goods come back into stock.

**Options:** (a) back to saleable stock; (b) to a **quarantine** (non-saleable) stock pending inspection, then released or scrapped; (c) straight to scrap.

| Effect on | (a) saleable | (b) quarantine | (c) scrap |
|---|---|---|---|
| Inventory | FG ↑ immediately | quarantine ↑; FG ↑ only on release | none |
| Costing | FG value ↑ at standard cost | value held until disposition | loss written off |
| Quality | defects can be re-shipped | inspected before resale ✔ | — |
| Reports | — | returns rate and disposition visible | scrap ↑ |

**Recommendation:** (b), which is standard for moulded packaging where contamination matters. It needs quarantine stock, which also serves goods-receipt inspection (capability #12). **Approval needed.**

## D4 — Costing basis 🟥

**Current:** **Standard cost.** Material is valued at the master `pricePerUnit`. A GRN updates `lastPurchasePrice` only. Labour, machine and overhead are manual per-unit inputs. Packaging and the material scrap allowance are not in the product standard cost. Purchase price variance is visible in the Intelligence report *Purchase price variance*, but nothing is posted.

**Options:** (a) keep standard cost, documented, with variances reported (today); (b) **weighted-average actual cost**: each GRN updates the material's average cost, and consumption and valuation use it; (c) FIFO by batch (needs batch-level stock, capability #21).

| Effect on | (a) standard | (b) weighted average | (c) FIFO |
|---|---|---|---|
| Inventory value | stable, can drift from what was paid | tracks purchases | most accurate |
| Product cost | changes only when the master price is edited | changes with every receipt | per batch |
| P&L | variances outside COGS | variance inside COGS | inside COGS |
| History | unchanged | historical valuations change if recomputed | needs batch history |

Independent of the basis: machine cost should come from a machine-hour rate × cycle time, and packaging should be part of standard cost. Both are additions that do not change history.

**Recommendation:** (b) for materials, plus a machine-hour rate and packaging in standard cost. **Approval needed** (accounting policy; it changes inventory and COGS figures from the switch-over date).

## D5 — Money as `double precision` 🟥

**Current:** Amounts are binary floating point (legacy parity) and rounded to paise in code, with a ₹0.50 settle tolerance.

**Option:** Migrate money columns to `numeric(14,2)` (quantities to `numeric(14,4)`). Effect: no visible change if done carefully. Sums become exact, and the tolerance could later drop to ₹0.01.

**Recommendation:** Do it, in one migration with a dry run on a copy of production. **Approval needed** because it rewrites every financial column (with a backup and downtime window).

## D6 — Stock movement ledger 🟩

**Current (before this work):** Balances were fields updated in place, so there was no record of *why* a balance is what it is.

**Decision:** Add an append-only stock movement ledger, with one row for every receipt, consumption, output, delivery, reversal and adjustment. Existing balances are carried in as opening movements. **No approval needed:** it does not change any balance, cost or report figure; it records what already happens. It is the foundation for stock cards, adjustments with reasons, reconciliation, batch traceability, quarantine (D3) and FIFO (D4c).

## D7 — Legacy parity at invoice cancel 🟩

**Finding:** The legacy API let an invoice be set to "Cancelled" while its delivery stood, its goods stayed out of stock and the ledger still counted it as owed. The new rule (Paid only when settled; Cancelled refused, reverse with a credit note) is correct. The legacy step is not stale: it records a defect. It is declared as an intentional difference in `test/regression/run.ts`.

## D8 — Machine entry vs product entry 🟥

**Current:** Output is recorded twice. **Machine entries** (per machine and shift, with time) drive OEE. **Product entries** (per product) move stock and cost. They can disagree (e.g. 1.5% vs 1.0% rejection in the reconciliation test), and operators type the units twice. The Quality report now explains the gap, but the double entry remains.

**Options:** (a) keep both, plus a data-quality check (today); (b) **one shift entry per machine and product** that records time *and* moves stock, so the machine entry becomes the stock transaction; (c) the product entry carries time and creates the machine entry.

**Recommendation:** (b), because it removes double entry for operators and makes OEE and stock agree by construction. **Approval needed**: it changes how the plant records production, and historical pairs would be linked rather than merged.

**Decision (owner, 2026-11-21):** adopt a **unified production record**: one run/shift record linked to machine, product, mould, shift and, where there is one, the production order. The same record drives machine performance (OEE), product output, production KPIs and stock. No duplicate machine and product entries. **Production orders** are the planning and execution layer and are linked to the actual production records. Traceability and historical data are preserved. **Before any existing workflow changes**, the current implementation is inspected and a migration approach proposed: see [D8_UNIFIED_PRODUCTION_PROPOSAL.md](D8_UNIFIED_PRODUCTION_PROPOSAL.md) (awaiting approval of the approach; no workflow has changed yet).

---

## D9 — Downtime reasons 🟩

**Decision (owner, 2026-11-21):** every company starts with seven standard reasons — Breakdown, Mould change, Material shortage, No operator, Power cut, Quality hold, Planned maintenance — and can add and manage its own. Reason lines on a machine entry are optional. Σ reason minutes ≤ downtime + changeover minutes of the entry; the rest stays **unclassified** (users are never forced to pick a reason). Existing downtime totals and OEE are unchanged.

## D10 — Maintenance jobs 🟩

**Decision (owner, 2026-11-21):** a **Maintenance** role records and manages maintenance jobs; **Production Managers** oversee and approve; **Operators** report machine problems and maintenance requests. When a job is completed **and approved**: the machine's last-maintenance date is set automatically; the next-maintenance date is set only when a maintenance interval is configured for the machine; history is kept; the machine is **not** declared operational automatically — that needs a recorded inspection/release.

## D11 — Changeovers 🟩

**Decision (owner, 2026-11-21):** changeover lines record from-product, to-product, total minutes, internal minutes (machine stopped) and external minutes (machine running), with activities. Times are validated so totals are consistent (see the implementation notes in the OI plan).

## D12 — Mould master and leftover tables 🟩

**Decision (owner, 2026-11-21):** the mould master (with machine/product relationships and mould history) is part of Phase 4. No existing empty or leftover table is dropped without an inspection of its dependencies, migration history and references, a documented impact assessment, a safe migration and approval.

## D13 — 5S audits 🟩

**Decision (owner, 2026-11-21):** a standard 5S checklist and scoring method is the default; companies may customise checklist items while the scoring structure stays consistent.

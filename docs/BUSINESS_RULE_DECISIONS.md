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
| D8 | Machine entry vs product entry as the source of output | 🟩 decided; approach A + Q1–Q7 approved 2026-11-21 ([plan](D8_IMPLEMENTATION_PLAN.md)); pilot exit criteria, `unified` behaviour and the slice 5 choices approved 2026-11-25; slice 7 interpretations approved 2026-11-26; slices 1–7 built and verified (browser 95/95); rollout procedure rehearsed on a copy; none applied to the dev DB | — |
| D9 | Downtime reasons | 🟩 decided 2026-11-21 · ✅ implemented and verified | — |
| D10 | Maintenance jobs and machine maintenance dates | 🟩 decided 2026-11-21 · ✅ implemented and verified | — |
| D11 | Changeover detail (SMED) | 🟩 decided 2026-11-21 · ✅ implemented and verified | — |
| D12 | Mould master; leftover empty tables | 🟩 decided 2026-11-21; `neuraops_test` reset approved and done ([assessment](LEFTOVER_TABLES_IMPACT_ASSESSMENT.md)); any other DB needs separate approval | Dropping tables in any other DB |
| D13 | 5S audits | 🟩 decided 2026-11-21 · ✅ implemented and verified | — |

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

**Decision (owner, 2026-11-21):** adopt a **unified production record**: one run/shift record linked to machine, product, mould, shift and, where there is one, the production order. The same record drives machine performance (OEE), product output, production KPIs and stock. No duplicate machine and product entries. **Production orders** are the planning and execution layer and are linked to the actual production records. Traceability and historical data are preserved. **Before any existing workflow changes**, the current implementation is inspected and a migration approach proposed: see [D8_UNIFIED_PRODUCTION_PROPOSAL.md](D8_UNIFIED_PRODUCTION_PROPOSAL.md) (no workflow has changed yet).

**Approach A approved (owner, 2026-11-21), with these conditions:**
1. One production entry screen creates both the machine and the product production record in **one transaction**.
2. Quantities are entered **once** and shared by both records.
3. History: link **only exact one-to-one matches**; never merge, recalculate or modify historical quantities; list unmatched records for review.
4. **Quantity corrections** need authorisation, a mandatory reason and a complete audit trail; the original records are preserved and corrections are linked to them; production history is never silently overwritten.
5. **Roll out company by company**, starting with a pilot; the old workflow stays until the new one is verified for that company.
6. Producing **more than the production order quantity** needs an authorised override with a mandatory reason and an audit record; a clear over-production warning is shown.
Existing stock-movement and reporting behaviour is preserved; OEE and stock must use the same production quantities.

**Plan decisions approved (owner, 2026-11-21):** Q1 corrections = replace and preserve (original kept and marked replaced, new linked record, stock reversed and re-posted in the same transaction, correction record links both; never overwrite or delete history). Q2 `production.correct` (Company Admin, Production Manager), one authorised person, mandatory reason; actor, timestamp, reason, original and corrected quantities recorded; enforced server-side. Q3 Super Admin moves a company legacy → pilot → unified only after the documented verification passes, without gaining access to tenant ERP data. Q4 `production.override` (Company Admin, Production Manager), operators cannot override, mandatory reason, excess shown, audited. Q5 `production.plan` on the production module (no new module). Q6 time-only edits in place with mandatory reason and before/after, editor, timestamp. Q7 Shivneri pilot, Rajhans legacy until verified. Plus: atomic corrections; one shared filter for replaced records across all 13 production queries with regression tests; original production and stock history preserved; one lock order with concurrent-save and concurrent-correction tests; exact one-to-one history linking; no other company on the new workflow before Shivneri passes; legacy workflow kept working.

**Slice 1 (2026-11-21) — history link:** `product_productions.production_id` (nullable, unique) + triggers: a linked pair must be the same run (company, product, machine, shift, same day) with equal total/scrap/rework; a linked machine entry's quantities and identity cannot change except by a correction. Matcher `production/history-link.ts` links only exact one-to-one matches. Review `GET /production/history-links` and page *Run links*; data-quality check *Production runs that cannot be linked*. Tool `npm run production:link-history` (dry run by default; `--apply --backup <dump>`). Legacy workflow kept: on a linked pair the machine entry's quantities/date are refused on edit (400, "use a correction"), and the product entry is deleted first. **Dry-run verification on a copy of the dev DB:** 559 of 559 product entries are exact matches (Rajhans 305, Shivneri 254), 0 unmatched; `--apply` on the copy linked 559, with checksums of all production quantities, OEE, stock movements and stock identical before and after; idempotent. **Not applied to the dev DB** (awaiting go-ahead).

**Slice 2 (2026-11-21) — unified run save (API):** `POST /production/runs` saves a shift's runs in one transaction: for each run the machine entry (time, OEE) and the stock record (materials, finished goods) with the **same** total/scrap/rework, linked 1:1 (`production_id`). Lock order: idempotency key (advisory) → machine-day advisory locks (sorted) → product rows → raw-material rows (sorted, whole batch); components are made before the products that use them. Any failure (validation, overlap, shortage, duplicate) rolls back the whole batch. **Idempotent:** every submission carries an `idempotencyKey`; a retry with the same content returns the stored result (`replayed: true`) and writes nothing; the same key with other content is refused (409); stored in `production_run_submissions` (append-only, RLS, unique per company). **Rollout mode** `companies.production_recording_mode` (`legacy` default for every company, `pilot`, `unified`): runs are refused (409) in legacy. Only a Super Admin changes it (`POST /platform/companies/:id/production-recording-mode`, reason required, audited `company.production_recording_mode_changed` with from/to/reason; the response carries no ERP data); allowed legacy↔pilot and unified→pilot; **unified is refused until slice 6's verification checks exist**. **No double posting:** in pilot, the unified save refuses a run whose product entry already exists (same product, day, shift, and same machine or no machine), and the legacy product entry refuses a run already saved by the unified path; the machine-entry overlap check covers the machine side. **No company's mode was changed; nothing applied to the dev DB.**


**Slice 3 decisions (owner, 2026-11-22):** (A) the over-order warning and `production.override` go live with production orders in slice 5; no placeholder order fields. (B) `productions.recorded_via` records how a machine entry was saved (`machine_entry` for every existing entry, `run_entry` for unified runs); it can never change, and neither record of a unified run can be deleted through any backend path (API 409 and a database trigger); history-linked pairs keep the old delete-in-order behaviour. (C) The Q6 reason and before/after audit apply only to unified runs; legacy edits are unchanged. (D) Time-only edits = operator, available/planned/downtime/changeover minutes and the defect, stop-reason and changeover lines; the ideal cycle time is excluded (it sets OEE performance) and needs a correction. (E) Pending submissions are kept in browser storage per signed-in user with the exact key and body, and cleared for that user only on sign-out. (F) The Super Admin mode screen is part of slice 3. (G) Browser verification by a scripted Playwright check. (H) The machine-entry sub-forms are reused.

**Slice 4 decisions (owner, 2026-11-22; built as 4a backend, 4b frontend, separate commits):** (1) Every *linked* pair can be corrected — unified runs and history-linked pairs (slice 1). Unlinked legacy entries are unchanged. An uncorrected history-linked pair keeps its delete-in-order behaviour; once corrected, the original and the replacement pair are correction history and cannot be deleted through any application path. (2) No new `recorded_via` value: the replacement keeps the original's. (3) Correctable: product, machine, production date, shift, total, scrap and rework units, ideal cycle time; the replacement passes every existing validation, duplicate, overlap, stock, downtime, changeover and defect-line rule. (4) Stock is checked on the **net** effect: refused only if a finished product, component or raw material would end below zero; extra consumption must be available. (5) Reports use the replacement's date. A correction touching a previous reporting period (month) needs an explicit confirmation that names the original and replacement periods; saved month-end finance records and manual costs are never changed, and the figures to review are listed. (6) One shared, explicit active-record filter (no hidden global Prisma filter) on the 15 analytic reads and 6 write-path guards; explicit historical access for correction history, superseded-record inspection and delete protection; delete-guard counts keep superseded records; regression tests prove nothing double-counts. (7) Superseded records hidden by default; *Show corrected originals* on the Production records page; full correction history on each affected run. Mandatory: one transaction; lock order original rows → machine-day advisory locks (sorted) → product rows → raw-material rows (sorted); two simultaneous corrections of one original = one success + one 409; no partial writes; tenant isolation; `production.correct` enforced on the server; originals, movements and audit preserved; correction references block deletion.

**Slice 3 (2026-11-22) — run entry screen:** pilot/unified companies get *Production run entry*: one entry per machine × product × shift, quantities typed once and used for both OEE and stock; a read-only server preview shows materials and components consumed, finished goods added, stock after, shortages and the refusals the save would give, and must be current before saving; the save recalculates and validates everything in its own transaction. Retries reuse the same key and byte-identical body; an uncertain outcome locks the form until answered. Unified runs cannot be deleted; their times are edited only with a reason, audited (`production.run_times_edited`). **Until slice 4, a wrong quantity on a unified run cannot be corrected at all.** Legacy companies see no change. No company's mode changed on the dev DB; nothing applied to it.


**Slice 4 verification (2026-11-25):** every slice 4 requirement mapped to a passing test (plan §10.5); no defect found; two tests added (correction records append-only for the app role; every company table has forced RLS).

**Slice 5 (2026-11-25) — production orders:** built on Q4, Q5, approach A condition 6 and slice 3 decision A (plan §11). Orders `PO-<year>-0001` with product, optional customer and sales order, ordered and planned quantity, priority, planned dates, notes and history. Lifecycle draft → planned → released → in progress (first run, recorded) → completed / partially completed (closed short with a reason); cancel only without runs; every step validated on the server and audited; orders are never deleted. Runs saved with the unified run entry can carry an order; the link is set at insert only (DB trigger), so **history is never assigned to an order**, and a correction's replacement inherits it. Progress comes from the order's active runs only. A run (or a correction) that takes the order's good units above the ordered quantity needs `production.override` (Company Admin, Production Manager; operators are refused even with a reason) and a reason; it is recorded (`production_order_overruns`), shown on the order and audited (`production.order_overrun`). The order row is locked inside the save, so concurrent saves cannot both pass the limit.

**Slice 6 (2026-11-25) — final verification:**
- the 82-check browser walkthrough covers the whole lifecycle;
- the rollout procedure (`docs/D8_ROLLOUT_PROCEDURE.md`) was rehearsed on a copy of the dev DB: checksums identical, rollback tested.

**Owner decisions, 2026-11-25:**

**Decision 1, pilot exit:** Option A with extra safeguards. A company can move from pilot to unified after at least 10 working days of successful pilot operation, provided all of these pass:
1. zero unresolved unlinked production entries;
2. the stock ledger reconciles completely with inventory balances;
3. no unresolved production-to-stock discrepancies;
4. every production correction has a complete audit history;
5. production quantities, OEE and inventory reports reconcile;
6. no unresolved critical production workflow defects;
7. the verification report is reviewed and approved.

A Production Manager confirms operational readiness; the Super Admin keeps final authority over the mode. Unified mode is refused if any mandatory check fails.

**What unified mode means:**
- the run entry is the only production entry for machine-made products;
- the legacy machine and product entry screens become read-only for machine-made products, and the legacy APIs refuse new writes for them;
- no alternate path bypasses the unified workflow;
- history stays accessible, and corrections go through the authorised workflow;
- audit history and tenant isolation are preserved, and historical reporting is never disabled.

**Decision 2:** the three slice 5 choices are confirmed:
1. overproduction counts good units against the ordered quantity;
2. production orders are available only to pilot and unified companies;
3. a correction cannot move an order-linked run to another order or change its product.

They are enforced in the backend and, where appropriate, in the database.

**Slice 7 (2026-11-25), built on these decisions** (plan §13):
- **The checks** are computed by the server:
  - check 0 counts *working days* as distinct production days with active unified runs since the pilot started;
  - check 1 is all time; the excluded entries are product entries without a machine for products never made on a machine;
  - checks 3, 5 and 6 cover the pilot period;
  - check 6 combines high-severity production data-quality findings with the Production Manager's attestation.
- **The sign-off:** `production.signoff` (Company Admin and Production Manager; never operators). It is append-only, stores the report as signed, is audited, and is refused unless every other check passes.
- **The switch:** the Super Admin's move re-runs every check under an exclusive per-company lock that every mode-dependent production write takes in shared mode. The database also refuses unified without a sign-off from the current pilot, and refuses any move other than legacy ⇄ pilot ⇄ unified.
- **Unified mode, API and database:**
  - the machine daily entry is closed;
  - legacy machine entries cannot be edited or deleted;
  - machine-made product entries cannot be added or deleted outside a run;
  - product entries of products never made on a machine stay open.

  A product is *machine-made* when the entry names a machine, or the product has a machine routing or has ever been recorded on a machine.
- **Decision 2 in the database:** no production order for a legacy company; a correction keeps the run's order and, for an order-linked run, its product.
**Owner decision, 2026-11-26: the slice 7 interpretations are approved.**
1. **Working days** = distinct days with unified production runs since the company entered pilot mode.
2. **Machine-made product:** the entry names a machine, or the product has a machine routing, or it was ever recorded on a machine.
3. **Sign-off** by a **Company Admin or Production Manager** (`production.signoff`). Conditions:
   - the signer explicitly confirms operational readiness;
   - the signer gives a mandatory note;
   - the signer confirms that no critical defect remains open;
   - every other readiness check passes.

   The signer's identity, role, timestamp and confirmations are recorded in the immutable audit history.

   **Built 2026-11-26** (migration `20261126110000_d8_signoff_readiness`):
   - `operationalReadiness: true` is required (400 otherwise);
   - the sign-off row stores `operational_readiness` (DB check on new rows);
   - the mode-move trigger and the readiness check accept only sign-offs carrying both confirmations;
   - the append-only audit row `production.pilot_signed_off` records `signer {id, email, role}`, `signedAt`, `confirmations`, the note and the checks, besides the actor columns.

---

## D9 — Downtime reasons 🟩

**Decision (owner, 2026-11-21):** every company starts with seven standard reasons — Breakdown, Mould change, Material shortage, No operator, Power cut, Quality hold, Planned maintenance — and can add and manage its own. Reason lines on a machine entry are optional. Σ reason minutes ≤ downtime + changeover minutes of the entry; the rest stays **unclassified** (users are never forced to pick a reason). Existing downtime totals and OEE are unchanged.

**Implemented (2026-11-21):** migration `20261122100000_downtime_reasons` (`downtime_reasons`, `production_downtimes`, RLS, composite FKs, minutes > 0). The 7 standard reasons are created per company by the app on first use of the list (inside that company's RLS context; idempotent); standard reasons keep code and name, cannot be deleted, can be deactivated; `planned` defaults: Mould change and Planned maintenance planned, the rest unplanned (editable). Lines on machine entries via `downtimes: [{ reasonId, minutes, note }]`; Σ minutes ≤ downtime + changeover, else 400; omit on update keeps, `[]` clears. Reading needs `production.view`, changing the list `production.edit`. Analysis: Pareto *Stop time by reason* (by reason or planned/unplanned) with *Not classified*; downtime-rise detection lists recorded reasons as evidence. **Verified:** unit 8 (`downtime.spec.ts`), e2e 6 (`downtime-reasons.e2e-spec.ts`), full suites 203/203 unit and 228/228 e2e; demo regenerated with reasons from day −40/−30 and identical detection counts; browser check as Production Manager and Operator (no errors).

## D10 — Maintenance jobs 🟩

**Decision (owner, 2026-11-21):** a **Maintenance** role records and manages maintenance jobs; **Production Managers** oversee and approve; **Operators** report machine problems and maintenance requests. When a job is completed **and approved**: the machine's last-maintenance date is set automatically; the next-maintenance date is set only when a maintenance interval is configured for the machine; history is kept; the machine is **not** declared operational automatically — that needs a recorded inspection/release.

**Implemented (2026-11-21):** module `maintenance` (requestable like other ERP modules; dependency: machines) with permissions view, create (*Report*), manage (*Manage jobs*), approve (*Approve & release*). New system role **Maintenance** (view dashboard, machines, production, maintenance; create + manage); Production Manager gets all maintenance permissions; Production Operator gets view + report. The boot catalogue sync now also creates missing system roles in existing companies (once, never changing existing roles). Migration `20261122120000_maintenance_jobs` (`maintenance_jobs`, RLS, numbering `MJ-`, DB check that each status has its facts: completed/approved need the work done, approved needs the approver, cancelled needs a reason, a release needs approved work and an inspection note; no DELETE for the app role) and optional `machines.maintenance_interval_days` (> 0). Workflow: reported → planned (date) → in progress → completed (work done) → **approved** (Production Manager) or sent back (reason); cancel needs a reason. **Implementation choices within the decision:** approval of any completed job sets the machine's last-maintenance date to the completion date; the next date moves only for **preventive** jobs on machines with an interval (a breakdown repair does not reset the preventive schedule); the approval audit records old and new dates. **Release** (approver, inspection note required) is the only step that sets the machine to Running. Machine row is locked during approval/release, and machine-master edits now lock the row too, so neither can silently undo the other. Machines with maintenance history cannot be deleted. Measured MTBF/MTTR from breakdown jobs are shown next to the declared values, never replacing them. **Verified:** unit (`maintenance.spec.ts` 5), e2e 8 (`maintenance.e2e-spec.ts`, incl. role sync for existing companies), full suites 216/216 unit and 242/242 e2e (the onboarding test's system-role count updated 8 → 9 by design); demo regenerated (machine events from day −50/−40 run through jobs: operator reports, technician completes, Production Manager approves and releases; identical detection counts; ledgers 0 mismatches); browser walk-through as operator, technician and Production Manager (no errors).

## D11 — Changeovers 🟩

**Decision (owner, 2026-11-21):** changeover lines record from-product, to-product, total minutes, internal minutes (machine stopped) and external minutes (machine running), with activities. Times are validated so totals are consistent.

**Implemented (2026-11-21):** migration `20261122110000_changeovers` (`production_changeovers`, RLS, composite FKs to the entry and both products). Rules, enforced by the API (field-level errors) and, where a single row suffices, by database checks: total = internal + external (all ≥ 0, total > 0); from ≠ to product; Σ internal minutes of an entry's changeovers ≤ the entry's changeover minutes (internal = machine stopped = what OEE counts); activities, when given, add up exactly to the internal and external minutes. The entry's changeover minutes and OEE are unchanged. A product used in a changeover cannot be deleted (clear 400). SMED view: `GET /operations/smed` (needs `production.view` + `machines.view`) per machine and transition: count, average internal/external, internal share, best recorded internal time, gap to best. **Verified:** unit 5 (`changeovers.spec.ts`, which found and fixed wrong error paths for nested activities), e2e 6 (`changeovers.e2e-spec.ts`), full suites 208/208 unit and 234/234 e2e; demo regenerated (Shivneri 12 detailed changeovers from day −35; Rajhans runs one product per machine, so none) with identical detection counts; browser check of the entry block and the SMED page (no errors).

## D12 — Mould master and leftover tables 🟩

**Decision (owner, 2026-11-21):** the mould master (with machine/product relationships and mould history) is part of Phase 4. No existing empty or leftover table is dropped without an inspection of its dependencies, migration history and references, a documented impact assessment, a safe migration and approval.

## D13 — 5S audits 🟩

**Decision (owner, 2026-11-21):** a standard 5S checklist and scoring method is the default; companies may customise checklist items while the scoring structure stays consistent.

**Implemented (2026-11-21):** standard checklist of 20 items (4 per pillar: Sort, Set in order, Shine, Standardise, Sustain), created per company by the app on first use. **Scoring method v1:** each item 0–4 (not in place → fully in place and sustained) or N/A; pillar score = mean of scored items ÷ 4 × 100; overall = mean of the pillar scores (each pillar weighted equally, so added items never change the structure); a pillar with no scored item is left out and the audit says so. **Customisation:** companies add their own items to any pillar and can switch standard items off; standard items keep their wording (so audits stay comparable) and are never deleted. An audit must score every active item; it stores the item texts, the scores, the scoring version and the results at the time, and is **append-only** (DB triggers; a correction is a new audit). Permissions: view `operations.view`, record `operations.manage`, checklist `operations.configure`. Migration `20261122130000_five_s_audits`. **Verified:** unit 4 (`fives.spec.ts`), e2e 6 (`fives.e2e-spec.ts`), full suites 216/216 unit and 248/248 e2e; demo audits per area with improving scores; browser check recording a full audit (overall 68.8 = hand-calculated).

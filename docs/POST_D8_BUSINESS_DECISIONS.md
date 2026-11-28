# Decisions awaiting the owner (after D8)

**Status 2026-11-26: every item below is 🟥 awaiting a decision, except A8 (🟩 approved by the owner on 2026-11-26, option A, implemented in `7f7a35e`).**

**To decide, use [OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) (2026-11-28).** It is the single register with the sign-off sheet; this file keeps the analysis.

This register gathers the open decisions in one format:
1. question;
2. options;
3. recommendation;
4. financial and inventory impact;
5. security and audit impact;
6. modules blocked;
7. whether independent work can continue.

The decisions already taken (D6–D13, D8 rollout) stay in [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md), which also holds the full analysis of D1–D5. GST detail is in [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md).

| # | Decision | Recommendation | Blocks |
|---|---|---|---|
| G1 | Invoices already issued | (b) keep as issued + review list for inter-state ones | GST-5 |
| G2 | HSN requirement | (b) company setting 4/6 digits from turnover; required on B2B | GST-1 |
| G3–G10 | Other GST rules (snapshot, place of supply, freight, rounding, rate source, notes, B2C/SEZ, e-invoice) | see the GST register; sign-off sheet [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md) | GST-1…4 |
| A8 | Stock edits through master-data `PUT/PATCH` | 🟩 **(A) approved and implemented 2026-11-26** | — |
| A11-R | Correcting a confirmed stock-ledger difference (new) | (a), refined in [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md): a ledger-only correction + mandatory count, four-eyes approval; decisions R1–R9 | in-app correction of A11 findings |
| D1 | OEE quality and rework | (c) strict headline OEE, old one kept | quality phase |
| D2 | Cancelled order's financial status | (b) add `Cancelled` | multi-line orders, report accuracy |
| D3 | Sales returns | (b) quarantine → inspect → release/scrap | quality phase, returns |
| D4 | Costing basis | (b) weighted average + hour rate + packaging | costing upgrade |
| D5 | Money precision | migrate to `numeric` with a dry run | precision migration |
| D14 | GRN reversal and purchase returns (new) | (c) cancel unused GRNs + partial purchase returns with a debit note | purchasing |
| Q2 | Accounting scope | Tally export first | finance/integrations |
| Q3 | Multi-line orders and history | new orders multi-line; history stays one-line | multi-line orders |

---

## G1, G2 — GST

Summarised in the table above. The full seven points are in [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md). **Independent work:** GST-1 to GST-4 can be built with G1 (a) as the safe default; G1 only decides the extra correction workflow.

## A8 — Stock changes through master-data endpoints

1. **Question:** `PUT/PATCH /rawmaterial/:id`, `/packaging-materials/:id` and `/product/:id` accept a new stock level. It is recorded as an adjustment ("Changed on the master record") and audited. Should the API keep allowing it?
2. **Options:**
   - **(A) Refuse** a changed stock level on master `PUT/PATCH` (400 naming the stock card). Opening stock on create stays.
   - **(B) Keep, but require** `inventory.edit` and a reason for all three.
   - **(C) Keep as is.**
3. **Recommendation:** **(A)**. The web app already never sends it; the stock card's counted adjustment (`POST /inventory/adjustments`, reason required, `inventory.edit`) is the controlled path. The full plan is in [POST_D8_STABILISATION_REPORT.md](POST_D8_STABILISATION_REPORT.md) §5.
4. **Financial/inventory impact:** none on balances. Corrections still post an ADJUSTMENT movement, now always with a real reason.
5. **Security/audit:** closes a permission gap. Today **`products.edit` alone can change finished-goods stock** through `PUT /product/:id`, without `inventory.edit`.
6. **Blocks:** the A8 change only.
7. **Independent work:** yes. Nothing else depends on it.

## A11-R — Correcting a confirmed stock-ledger difference (new, 2026-11-26)

1. **Question:** the A11 data-quality check now reports items whose stored balance differs from the sum of their stock movements, and documents whose movement was recorded twice. Nothing is repaired automatically. How should a confirmed difference be corrected?
2. **Options:**
   - **(a)** a new movement type `RECONCILIATION`, posted by the Company Admin with a mandatory reason after a physical count. It brings the ledger sum to the balance without changing the balance. Audited; one per finding.
   - **(b)** set the balance to the ledger sum (the ledger is trusted), then count and adjust as usual.
   - **(c)** no in-app correction: the administrator fixes the data in the database after a backup, with an audit note.
3. **Recommendation:** **(a)**. It keeps the ledger append-only and leaves a trail. A counted adjustment cannot fix it, because it moves the balance and the ledger by the same amount.
4. **Financial/inventory impact:** no balance changes under (a); stock value history gains a correcting entry. Under (b) the balance changes.
5. **Security/audit:** Company Admin only; audited with the finding it closes.
6. **Blocks:** an in-app correction of A11 findings only, including a remedy for pilot-readiness check 3. On a restored copy of `neuraops` (2026-11-26 evening) the new checks found 0 discrepancies for both companies; with defects seeded into that copy, they reported each with its cause. The A11 e2e builds its discrepancies directly in the test database.
7. **Independent work:** yes.
8. **Design (2026-11-26):** [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md). It covers:
   - a two-step correction: a ledger-only `LEDGER_CORRECTION` movement, then the counted adjustment;
   - four-eyes approval, reversal, concurrency, accounting and GST effects, schema, API, screens and tests.

   It needs answers to R1–R9 (§11). Not implemented.

## A8 — outcome

Approved by the owner on 2026-11-26 (option A) and implemented in `7f7a35e`: `PUT/PATCH` refuse a changed stock level (400 `STOCK_EDIT_REFUSED`), the stock card's counted adjustment is the controlled path, and opening stock on create is unchanged. Evidence: `stock-edit-control.e2e` 21/21, 9 of them fail on the previous code.

## D1 — OEE quality and reworked parts

1. **Question:** should reworked parts count as good in OEE quality?
2. **Options:**
   - (a) keep (rework = good);
   - (b) strict (first-pass good ÷ total);
   - (c) both, strict as the headline.
3. **Recommendation:** **(c)**.
4. **Financial/inventory impact:** none on stock or money. Every historical OEE figure changes (headline drops by the rework rate); the old one is kept as "OEE (rework accepted)".
5. **Security/audit:** a recalculation migration of stored `quality`/`oee`, audited with a backup.
6. **Blocks:** the quality phase's OEE metric; Operations Intelligence OEE detection thresholds.
7. **Independent work:** yes.

## D2 — Financial status of a cancelled order

1. **Question:** a fully cancelled order with nothing paid reads "Fully Paid". Add a `Cancelled` status?
2. **Options:**
   - (a) keep;
   - (b) a new status plus a relabel migration;
   - (c) a UI label only.
3. **Recommendation:** **(b)**.
4. **Financial/inventory impact:** no amount changes. Report counts of "Fully Paid" orders fall.
5. **Security/audit:** the relabel migration is audited and backed up.
6. **Blocks:** report accuracy; multi-line orders (Q3) should include it.
7. **Independent work:** yes.

## D3 — Sales returns

1. **Question:** where do returned goods go?
2. **Options:**
   - (a) saleable stock;
   - (b) quarantine → inspect → release or scrap;
   - (c) scrap.
3. **Recommendation:** **(b)**. It also provides the quarantine stock that receipt inspection needs.
4. **Financial/inventory impact:**
   - new quarantine stock (value held until release);
   - finished-goods stock rises only on release;
   - scrap is written off;
   - a GST credit note per G8.
5. **Security/audit:** release and scrap are audited and need a permission (inspection).
6. **Blocks:** returns, receipt inspection (#12), quality hold (#19).
7. **Independent work:** yes.

## D4 — Costing basis

1. **Question:** standard cost (today) or actual cost?
2. **Options:**
   - (a) standard + reported variances;
   - (b) weighted-average material cost;
   - (c) FIFO by batch.

   Independently: a machine-hour rate and packaging in standard cost.
3. **Recommendation:** **(b)**, plus the hour rate and packaging.
4. **Financial/inventory impact:** inventory value and COGS change from the switch-over date. Product costs rise when packaging is included; margins fall to their true level.
5. **Security/audit:** price and BOM edits are now audited (A5), so cost changes are traceable.
6. **Blocks:** the costing upgrade; profitability by order; machine-hour valuation in OI reports.
7. **Independent work:** yes.

## D5 — Money precision

1. **Question:** migrate money from `double precision` to `numeric(14,2)` (quantities `numeric(14,4)`)?
2. **Options:**
   - (a) keep (rounded in code, ₹0.50 settle tolerance);
   - (b) migrate.
3. **Recommendation:** **(b)**, with a dry run on a copy, a backup and a downtime window.
4. **Financial/inventory impact:** no visible change if done carefully. Sums become exact; the tolerance could later drop to ₹0.01.
5. **Security/audit:** a one-off migration over every financial column; checksums compared before and after (as in the D8 rehearsal).
6. **Blocks:** the precision migration only. GST does not depend on it (it calculates in integer paise).
7. **Independent work:** yes.

## D14 — GRN reversal and purchase returns (new)

1. **Question:** how are wrong receipts reversed, and how are goods returned to a supplier?
2. **Options:**
   - **(a) GRN cancel only:** allowed while the received quantity is still in stock and the payable is unpaid. It reverses the stock (REVERSAL movement), deletes the payable effect and restores the previous last purchase price.
   - **(b) Purchase return only:** a partial return with a debit note to the supplier (number series). Stock out, payable reduced (with GST), supplier credit if already paid.
   - **(c) Both:** cancel for mistakes, return for rejects.
3. **Recommendation:** **(c)**. A return is limited to the stock on hand of that material (batch-level once #21 exists). Input tax credit reversal on returns is shown for the CA.
4. **Financial/inventory impact:**
   - stock and payable are reduced;
   - the supplier balance can go negative (credit);
   - the last purchase price is restored on cancel, not on return;
   - purchase price variance reports change for cancelled GRNs (removed).
5. **Security/audit:**
   - new permissions (e.g. `grn.cancel`, `grn.return`);
   - both audited (the GRN creation audit added for A5 gives the before/after reference);
   - same-transaction locks on stock and the payable.
6. **Blocks:** purchasing (#10, #11 gaps), supplier quality rating.
7. **Independent work:** yes. Purchase orders can be designed without it, but receipt against a PO needs it.

## Q2 — Accounting scope

1. **Question:** build a general ledger with GST returns inside NeuraOps, or export to the plant's accounting software (usually Tally)?
2. **Options:**
   - (a) a full GL (journals, trial balance, GST returns);
   - (b) a Tally export (vouchers for sales, purchases, receipts, payments, credit/debit notes);
   - (c) both, export first.
3. **Recommendation:** **(c)**, starting with an export. Plants already file through their accountant; a GL is a large module (L+).
4. **Financial/inventory impact:** none in NeuraOps. The export must reconcile to invoices, notes and ledgers.
5. **Security/audit:** exports are audited and need a finance permission.
6. **Blocks:** #26 financial management, #35 integrations, G10 e-invoice routing.
7. **Independent work:** yes. GST-2's snapshot is the export's source.

## Q3 — Multi-line sales orders and history

1. **Question:** orders hold one product. How should multi-line orders be introduced, and what happens to existing orders?
2. **Options:**
   - (a) new orders can have lines; every existing order becomes a one-line order (no figure changes);
   - (b) also merge historical orders that share a customer PO (changes history).
3. **Recommendation:** **(a)**.
4. **Financial/inventory impact:**
   - (a) none: ledgers, invoices and stock unchanged;
   - one invoice per delivery can carry several lines (with G7 rates);
   - (b) would renumber and merge receivables.
5. **Security/audit:** the migration is additive and audited.
6. **Blocks:** #23 sales; it pairs well after GST-2 (multi-line invoices).
7. **Independent work:** yes.

# A11-R — Correcting stock-ledger discrepancies: business and technical design

**Status: proposed, 2026-11-26. Not approved, not implemented.** No code, schema or data has changed for A11-R. Implementation starts only after the owner answers the decisions in §11.

**Context:**
- **A11** (`0f85ec6`) reports, and never repairs:
  - items whose stored balance differs from the sum of their stock movements;
  - documents whose stock effect was recorded more than once.
- **A8** (`7f7a35e`) removed the main way balances drifted: master-data edits.
- This design covers what happens **after** a finding is confirmed. It refines option (a) of the register entry ([POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md) › A11-R).

**Today's exposure** (read-only, 2026-11-26): 0 discrepancies on `neuraops`:
- Shivneri 14 items, Rajhans 15;
- also on its Stage A rehearsal copy after the D8 migrations ([D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md) §5).

A11-R is therefore not urgent for the dev data. It is needed:
- before real plants go live, because legacy data imported from spreadsheets will drift;
- before Stage B, because pilot-readiness check 3 ("the stock ledger reconciles") has no in-app remedy today.

---

## 1. The problem in one paragraph

The ledger invariant is *balance = Σ movements* for every item (D6). A11 finds three kinds of break. A **counted adjustment cannot repair any of them**: it moves the balance and the ledger by the same amount, so the difference stays. A database edit would break the append-only ledger and the audit trail. A11-R adds a controlled, approved, audited correction that restores the invariant **without editing or deleting any movement**. A physical count then decides the true stock.

| A11 finding | What is wrong | Typical origin |
|---|---|---|
| `no_movements`: stock without any movement | the **balance** has no ledger support | stock typed before the ledger, or set in the database |
| `changed_after_last_movement` | the **balance** changed after the last movement without one | legacy master edit (pre-A8), direct SQL |
| `movements_do_not_add_up` | the **ledger** is missing a movement, has an extra one, or one with a wrong quantity | a failed or partial write, a duplicated insert, a manual insert |
| `unexplained` | neither rule fits | several causes at once |
| duplicate effect (`same_reference`) | one document moved the item twice: in the ledger only, or in the ledger **and** the balance | a retried request, legacy import |
| `several_openings` | more than one opening balance | an import run twice |

---

## 2. Principles

1. **Append-only stays absolute.** No `UPDATE` or `DELETE` on `stock_movements`. Every correction is a new movement, and a reversal is another one.
2. **The server computes, people decide.**
   - Quantities are never typed. The server derives them from the balance, the ledger and the chosen explanation.
   - People choose the explanation, record a physical count, and approve.
3. **Two steps, always in this order:**
   1. restore the invariant (the ledger agrees with the balance), with a `LEDGER_CORRECTION` movement;
   2. match physical reality with the existing counted adjustment.

   The stock card then tells the whole story, and the count is never skipped.
4. **Four eyes.** The person who proposes is not the person who approves. The exception is §11 R2.
5. **No backdating.** Corrections are dated when they are approved. The date the investigation believes the divergence happened is recorded for information only. Earlier months, and anything already reported from them, stay as they were.
6. **One open case per item.** Concurrent stock activity makes a proposal stale. It is never applied over a moved balance.
7. **Everything is audited in the same transaction.** That covers opening, count, proposal, decision, application and reversal.

---

## 3. Investigation workflow

```
A11 finding ──▶ Open case ──▶ Investigate ──▶ Count ──▶ Propose ──▶ Approve ──▶ Applied
   (live)        (snapshot)    (aids, notes)   (who/when)  (computed     (2nd person,   (movements,
                                                            lines)        re-checked)    audit)
                     │                                          │             │
                     └──────────── Cancel ◀─────────────────────┘          Reject ──▶ closed
Applied ──▶ Reverse (new case, same approval rules)
```

| Step | Who | What the system does |
|---|---|---|
| **1. Detect** | — | The A11 checks (`/intelligence/data-quality`) and a new *Ledger discrepancies* tab on Inventory › Reconciliation list the live findings, with their cause and figures |
| **2. Open a case** | `inventory.reconcile` | The server re-detects the finding for that item and refuses if there is none (`NOTHING_TO_CORRECT`). It stores a **snapshot**: balance, ledger sum, difference, cause, last movement, the duplicate group's movement ids and the A11 text. Number `SLC-0001` via `nextNumber`. One open case per item (DB unique index) |
| **3. Investigate** | same | Read-only aids, computed by the server:<br>• **divergence point**: the item's movements in recording order with a running sum; the first row whose `balance_after` differs from the running sum shows when the ledger and the balance parted;<br>• **audit entries for the item** (`entity_id` = item), e.g. pre-A8 master edits;<br>• **the documents involved** (GRN with its payable, product entry, delivery with its invoice) for duplicates;<br>• for a duplicate GRN receipt: whether the **payable** was also doubled (it is a separate defect for the purchase ledger, flagged, not corrected here).<br>The investigator writes a note (at least 20 characters) and an optional evidence reference (count sheet number, photo id) |
| **4. Count** | same | A physical count is recorded on the case: quantity, location, counted by, counted at. **Required before proposing** (R4) |
| **5. Propose** | same | The investigator chooses the **explanation** (§4). The server computes the correction lines and a preview: balance and ledger before and after, quantity and value per line. The preview is stored with a **concurrency snapshot**: balance, ledger sum, last movement id and movement count. The proposal expires after 7 days |
| **6. Decide** | `inventory.reconcile_approve`, a different person | The approver sees the preview **recomputed live**, with a warning if it is stale. **Approve:** applied in one transaction (§6). **Reject:** a note is required; the case closes and a new one can be opened |
| **7. Applied** | — | The movements are posted, the balance updated where a line moves it, and the case frozen. A11 then shows no finding for the item. The stock card shows the correction lines with the case number |
| **8. Reverse** (if the correction was wrong) | as 5–6 | A reversal case pre-filled with the opposite lines, which reference the lines they reverse. Same approval rules. Refused if it would make the stock negative |

---

## 4. Correction and reversal model

### Explanations and the lines the server derives

Notation:
- **B** = stored balance;
- **L** = ledger sum;
- **D** = B − L;
- **C** = counted quantity;
- **q** = the signed quantity of one duplicated movement.

| Explanation (chosen) | Allowed when | Line 1: `LEDGER_CORRECTION` | Line 2: counted `ADJUSTMENT` |
|---|---|---|---|
| `balance_changed_outside_ledger` | D ≠ 0 | quantity **D**; **balance unchanged** (`balance_after` = B). It records the change that happened without a movement | C − B (skipped if 0) |
| `movement_missing` | D ≠ 0 | quantity **D**, balance unchanged | C − B |
| `movement_wrong_quantity` | D ≠ 0; one movement chosen as the wrong one | quantity **D**, balance unchanged; `corrects_movement_id` = the chosen movement | C − B |
| `movement_duplicated_in_ledger` (the balance moved once) | the item is in a duplicate group, and D = q × (times − 1), up to tolerance | **−q per extra copy**, balance unchanged; each line `corrects_movement_id` = one extra copy and carries **the document's reference** | C − B |
| `movement_duplicated_in_both` (the balance also moved twice) | the item is in a duplicate group, and D = 0 | **−q per extra copy, the balance moves too** (`balance_after` = B − q·k); `corrects_movement_id` and the document's reference as above | C − (B − q·k) |
| `opening_duplicated` | several openings | as either duplicate row, depending on D | as above |
| `unexplained` | D ≠ 0 | quantity **D**, balance unchanged; the note must say what was checked | C − B |

**Rules:**
- **Ledger-only lines** (balance unchanged) restore the invariant. They do **not** change the stock quantity, so no stock value, cover, reorder alert or report changes. Only the ledger, the stock card and the reconciliation change.
- **Balance-moving lines** (`movement_duplicated_in_both`, and every counted adjustment) change the stock quantity and its value, as any stock change does.
- **References on void lines:** a line that voids a duplicate carries the duplicated document's `reference_type`/`reference_id`/`reference_number`. Per-document sums then net out, including D8 pilot-readiness check 4, which sums PRODUCT movements per product entry.
- **The count adjustment** is the existing `ADJUSTMENT` movement, with `reference_type = 'StockLedgerCorrection'` and the case id. A count equal to the stock posts nothing; the count stays on the case.
- **Unit value:** each line takes the item's current unit value (material price, product standard cost), as counted adjustments do.
- **Refusals:**
  - stock below zero after any line (`NEGATIVE_STOCK`);
  - an explanation whose arithmetic does not fit the snapshot (`EXPLANATION_DOES_NOT_FIT`, naming the expected D);
  - an explanation that needs a duplicate group the item does not have.

### Reversal

- **When:** an applied correction later proves wrong.
- **How:** a reversal case pre-filled with one opposite line per applied line:
  - `LEDGER_CORRECTION` with the opposite quantity;
  - `corrects_movement_id` = the line it reverses;
  - the same balance effect, reversed.
- **What it never does:** touch the original lines.
- **Rules:**
  - same approval rules;
  - at most one reversal per applied case (DB unique);
  - a reversal cannot itself be reversed: open a new correction case instead;
  - a reversed case shows "Reversed by SLC-…", and the reversal "Reverses SLC-…".

### What A11 sees afterwards

- **Balance check:** unchanged. The corrections are part of the sum, so a corrected item reconciles.
- **Duplicate check:** it excludes movements voided by a `LEDGER_CORRECTION` (`corrects_movement_id`) and the voiding lines themselves. A corrected duplicate therefore disappears, and an uncorrected one is still reported.
- **Open cases:** findings with an open case show its number and status. They stay counted until the case is applied: a finding is closed by the data, not by a status.

---

## 5. Permissions and approval

| Action | Permission | Default roles | Notes |
|---|---|---|---|
| See findings, cases and the register | `inventory.view` | every role that can view inventory today | the investigation aids show audit entries for the item only |
| Open a case, count, propose, cancel own | **`inventory.reconcile`** (new) | Company Admin, Inventory Manager | grantable to custom roles in the role editor |
| Approve, reject | **`inventory.reconcile_approve`** (new) | **Company Admin only** | deliberately separate from `inventory.edit` |
| Reverse (propose) | `inventory.reconcile` | as above | approval as for any case |
| Counted adjustment outside a case | `inventory.edit` (unchanged) | as today | still allowed while a case is open. The stock card warns that the ledger differs and links to the case. A movement on the item makes a pending proposal stale |

**Approval rules:**
- **Every correction needs approval.** There is no value threshold in v1 (R6).
- **Four eyes:**
  - the approver must differ from the proposer;
  - enforced in the service (403 `SELF_APPROVAL_REFUSED`) **and** by a DB trigger on the case table.
- **Exception:** the company setting `ledgerCorrectionSelfApproval` (off by default, Company Admin, audited) allows a sole administrator to approve their own proposal. The case then records `self_approved = true`, and the register shows it (R2).
- **Super Admin:** never sees or approves corrections (they never see operational data).
- **Expiry:** a proposal expires after 7 days. An expired or stale proposal must be re-proposed (a new preview); the history is kept.

---

## 6. Concurrency

The correction runs inside `prisma.transaction()`, following the rules for stock writes in `CLAUDE.md`.

1. **Lock order:**
   1. the case row (`SELECT … FOR UPDATE`);
   2. the item row with the existing helper (`lockProducts`, `lockRawMaterials` or `lockPackagingMaterials`).

   It is a single item, so there is no ordering conflict with multi-item writers, which lock the same rows in id order.
2. **Re-read under the lock:** the balance, the ledger sum (aggregate), the last movement id and the movement count. **If any differs from the proposal's snapshot**, refuse with 409 `STALE_PROPOSAL`. Nothing is written; the approver asks for a new preview. This covers a GRN, a production entry, a delivery or a counted adjustment that landed between the proposal and the approval.
3. **Double approval:**
   - `UPDATE … WHERE status = 'proposed'` returns one row or the request fails;
   - a unique index on `corrects_movement_id` stops a duplicate being voided twice, even across cases;
   - one open case per item (partial unique index).
4. **Writes:**
   - the lines through `recordMovements` (same transaction);
   - balance updates for balance-moving lines only;
   - the case moves to `applied`;
   - the audit `inventory.ledger_corrected` is recorded with the case, the lines and the movement ids.
5. **No other lock is needed:**
   - no production recording-mode lock, because corrections are not production writes;
   - no advisory lock, except `nextNumber`'s own when a case is opened.
6. **Readers:** A11 and the reconciliation are read-only, and see either the state before or the state after (one transaction).

---

## 7. Accounting and inventory implications

| Area | Ledger-only line | Balance-moving line (duplicate in both, count) |
|---|---|---|
| Stock quantity, stock value, cover, reorder alerts, MRP report, dashboard | unchanged | changes, like any adjustment |
| Stock card, `/inventory/reconciliation`, A11, pilot-readiness check 3 | the item reconciles again | — |
| Pilot-readiness check 4 (production ↔ stock per product entry) | a void line carries the entry's reference, so the entry nets to its good units | same |
| Production quantities, OEE, run history (D8) | unchanged: corrections never touch production tables | unchanged |
| Invoices, receivables, sales ledger | unchanged | unchanged |
| Purchase ledger / payables | unchanged. A duplicate GRN receipt **flags** whether the payable was also doubled; that is a purchase-ledger correction (D14 territory), not done here | unchanged |
| Product costing (standard cost) | unchanged | unchanged |
| Monthly P&L (manual finance module) | none | none automatically |

**For the accountant:**
- **Correction register:** cases applied in a period, exportable as CSV with `reports.export`. It lists, for each case, the item, explanation, quantity and value per line (at the unit value used), the proposer, the approver and the dates.
- **Book-keeping:**
  - Balance-moving lines are inventory gains or losses, to be booked by the CA in the books of account. NeuraOps has no GL (Q2).
  - Ledger-only lines are record corrections with no stock or value effect. They are listed separately, so they are not booked as losses.
- **GST:**
  - A loss of inputs or finished goods may require **ITC reversal** (CGST s.17(5)(h): goods lost, stolen, destroyed, written off). **[CA]** The register flags balance-moving negative lines as "possible ITC reversal — confirm with the CA".
  - NeuraOps does not compute this.
- **Valuation basis:** current unit value (material price, product standard cost), as for counted adjustments. It changes if D4 (weighted average, FIFO) is decided.
- **Periods:**
  - Corrections are dated on approval.
  - Reports for earlier months are not restated. The case records the believed divergence date, so the CA can decide whether an earlier period needs a manual adjustment.

---

## 8. Database design (one additive migration, after the 7 D8 migrations)

```sql
-- 1. Movement type
ALTER TYPE "StockMovementType" ADD VALUE 'ledger_correction';            -- Prisma: LEDGER_CORRECTION @map("ledger_correction")

-- 2. Case table (tenant model: tenant-models.ts, RLS forced, composite FKs)
CREATE TYPE "LedgerCaseStatus"      AS ENUM ('open', 'proposed', 'applied', 'rejected', 'cancelled');
CREATE TYPE "LedgerCaseExplanation" AS ENUM ('balance_changed_outside_ledger', 'movement_missing', 'movement_wrong_quantity',
  'movement_duplicated_in_ledger', 'movement_duplicated_in_both', 'opening_duplicated', 'unexplained');

CREATE TABLE stock_ledger_corrections (
  id                     CHAR(24) PRIMARY KEY DEFAULT generate_object_id(),
  company_id             CHAR(24) NOT NULL DEFAULT current_company_id() REFERENCES companies(id) ON DELETE RESTRICT,
  number                 TEXT NOT NULL,                       -- SLC-0001 via nextNumber
  status                 "LedgerCaseStatus" NOT NULL DEFAULT 'open',
  item_type              "StockItemType" NOT NULL,
  item_id                CHAR(24) NOT NULL,
  item_code              TEXT NOT NULL,
  item_name              TEXT NOT NULL,
  uom                    TEXT NOT NULL,
  -- finding snapshot (when opened)
  finding_kind           TEXT NOT NULL CHECK (finding_kind IN ('balance','duplicate','several_openings')),
  finding_cause          TEXT NULL,                           -- A11 BalanceCause
  detected_balance       DOUBLE PRECISION NOT NULL,
  detected_ledger_sum    DOUBLE PRECISION NOT NULL,
  detected_text          TEXT NOT NULL,                       -- the A11 sample line
  duplicate_movement_ids CHAR(24)[] NULL,
  -- investigation and count
  explanation            "LedgerCaseExplanation" NULL,
  investigation_note     TEXT NULL,
  evidence_reference     TEXT NULL,
  divergence_at          TIMESTAMPTZ(3) NULL,                 -- informational only, never used to date movements
  counted_quantity       DOUBLE PRECISION NULL CHECK (counted_quantity >= 0),
  count_location         TEXT NULL,
  counted_at             TIMESTAMPTZ(3) NULL,
  counted_by_id          CHAR(24) NULL,
  -- proposal (concurrency snapshot + computed lines)
  proposed_lines         JSONB NULL,
  snapshot_balance       DOUBLE PRECISION NULL,
  snapshot_ledger_sum    DOUBLE PRECISION NULL,
  snapshot_last_movement CHAR(24) NULL,
  snapshot_movements     INTEGER NULL,
  proposed_by_id         CHAR(24) NULL,
  proposed_at            TIMESTAMPTZ(3) NULL,
  expires_at             TIMESTAMPTZ(3) NULL,
  -- decision
  decided_by_id          CHAR(24) NULL,
  decided_at             TIMESTAMPTZ(3) NULL,
  decision_note          TEXT NULL,
  self_approved          BOOLEAN NOT NULL DEFAULT false,
  reverses_case_id       CHAR(24) NULL,
  created_by_id          CHAR(24) NOT NULL,
  created_at             TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ(3) NOT NULL,
  UNIQUE (company_id, id),
  UNIQUE (company_id, number),
  FOREIGN KEY (company_id, reverses_case_id) REFERENCES stock_ledger_corrections (company_id, id),
  CHECK (status <> 'proposed' OR (explanation IS NOT NULL AND counted_quantity IS NOT NULL
                                   AND length(investigation_note) >= 20 AND proposed_lines IS NOT NULL))
);
CREATE UNIQUE INDEX stock_ledger_corrections_one_open ON stock_ledger_corrections (company_id, item_type, item_id)
  WHERE status IN ('open', 'proposed');
CREATE UNIQUE INDEX stock_ledger_corrections_one_reversal ON stock_ledger_corrections (company_id, reverses_case_id)
  WHERE reverses_case_id IS NOT NULL AND status NOT IN ('rejected', 'cancelled');
-- RLS: ENABLE + FORCE + tenant_isolation policy; GRANT SELECT, INSERT, UPDATE to neuraops_app (no DELETE)
-- Triggers:
--   * the user FKs (counted_by, proposed_by, decided_by, created_by) are checked by assert_same_company() on the memberships
--   * four eyes: decided_by_id <> proposed_by_id unless companies.ledger_correction_self_approval (then self_approved = true)
--   * frozen once applied/rejected/cancelled: only updated_at may change (as the invoice immutability design)
--   * no DELETE

-- 3. Movement links (additive, nullable; the append-only trigger is unchanged)
CREATE UNIQUE INDEX stock_movements_company_id_id_key ON stock_movements (company_id, id);   -- for the composite FKs
ALTER TABLE stock_movements
  ADD COLUMN correction_id        CHAR(24) NULL,
  ADD COLUMN corrects_movement_id CHAR(24) NULL,
  ADD FOREIGN KEY (company_id, correction_id)        REFERENCES stock_ledger_corrections (company_id, id),
  ADD FOREIGN KEY (company_id, corrects_movement_id) REFERENCES stock_movements (company_id, id),
  ADD CHECK (corrects_movement_id IS NULL OR movement_type = 'ledger_correction'),
  ADD CHECK (movement_type <> 'ledger_correction' OR correction_id IS NOT NULL);
CREATE UNIQUE INDEX stock_movements_corrects_once ON stock_movements (company_id, corrects_movement_id)
  WHERE corrects_movement_id IS NOT NULL;

-- 4. Company setting
ALTER TABLE companies ADD COLUMN ledger_correction_self_approval BOOLEAN NOT NULL DEFAULT false;
```

**Notes:**
- `ALTER TYPE … ADD VALUE` cannot be used in the same transaction that inserts the value. The migration adds only the type; nothing uses it until the application does.
- **No existing row is updated.**
  - The new columns are NULL or default for every existing movement and company.
  - The new unique index on `(company_id, id)` cannot fail, because `id` is already the primary key.
- **Rehearsal:** on a scratch copy, as for D8. Hash every pre-existing table on its original columns before and after, then run `migrate diff`.
- **Rollback:**
  - before any case exists: the previous application version ignores the new objects;
  - afterwards: roll forward only. Correction movements are part of the ledger.

---

## 9. API and frontend changes

### API (module `inventory`, all routes declared with an access decorator; route coverage picks them up automatically)

| Route | Permission | Purpose |
|---|---|---|
| `GET /inventory/ledger-findings` | `inventory.view` | Live A11 findings, through the same pure functions (`ledger-reconciliation.ts`), with any open case |
| `GET /inventory/ledger-corrections?status=&from=&to=` | `inventory.view` | Case list |
| `GET /inventory/ledger-corrections/:id` | `inventory.view` | Case detail + investigation aids (divergence point, the item's audit entries, the documents involved, a payable flag for duplicate GRNs) |
| `POST /inventory/ledger-corrections` `{itemType, itemId}` | `inventory.reconcile` | Open a case (400 `NOTHING_TO_CORRECT`, 409 `CASE_ALREADY_OPEN`) |
| `POST /inventory/ledger-corrections/:id/count` `{countedQuantity, location}` | `inventory.reconcile` | Record the count |
| `POST /inventory/ledger-corrections/:id/preview` `{explanation, movementId?}` | `inventory.reconcile` | Computed lines and before/after. Writes nothing |
| `POST /inventory/ledger-corrections/:id/propose` `{explanation, movementId?, note, evidenceReference?}` | `inventory.reconcile` | Store the proposal and snapshot (400 `EXPLANATION_DOES_NOT_FIT`, `COUNT_REQUIRED`) |
| `POST /inventory/ledger-corrections/:id/approve` `{note?}` | `inventory.reconcile_approve` | Apply (403 `SELF_APPROVAL_REFUSED`, 409 `STALE_PROPOSAL`, 409 `PROPOSAL_EXPIRED`, 400 `NEGATIVE_STOCK`) |
| `POST /inventory/ledger-corrections/:id/reject` `{note}` | `inventory.reconcile_approve` | Close as rejected |
| `POST /inventory/ledger-corrections/:id/cancel` | the proposer, or `inventory.reconcile_approve` | Before a decision |
| `POST /inventory/ledger-corrections/:id/reverse` | `inventory.reconcile` | Open a reversal case with pre-filled lines |
| `GET /inventory/ledger-corrections/register.csv?from=&to=` | `inventory.view` + `reports.export` | The accountant's register (§7) |

**Existing endpoints:**
- `GET /inventory/movements` serializes `ledger_correction` as "Ledger correction (SLC-…)" and returns `correctionId` and `correctsMovementId`;
- the A11 duplicate check excludes voided movements;
- the data-quality fix text links to the findings tab;
- `PUT /company` accepts `ledgerCorrectionSelfApproval` (`settings.edit`, audited).

**Audit actions:**
- `inventory.ledger_case_opened`;
- `inventory.ledger_count_recorded`;
- `inventory.ledger_correction_proposed`;
- `inventory.ledger_corrected` (the lines and movement ids);
- `inventory.ledger_correction_rejected`;
- `inventory.ledger_correction_cancelled`;
- `inventory.ledger_correction_reversed`;
- `company.ledger_correction_self_approval_changed`.

### Frontend

- **Inventory › Reconciliation › *Ledger discrepancies* tab:** the findings with their cause, figures and case status, and *Open a case*.
- **Case page:**
  - header and status timeline;
  - **investigation panel:** the stock card with the divergence row highlighted, the item's audit entries and the linked documents;
  - count form;
  - explanation picker, with guidance per cause and only the explanations that fit the arithmetic enabled;
  - preview table (lines, balance and ledger before and after, value);
  - *Propose*;
  - for approvers: *Approve* or *Reject* with the live preview and a stale warning;
  - *Reverse* on applied cases.
- **Stock card:**
  - correction lines labelled, with a link to the case;
  - voided movements marked "voided by SLC-…";
  - a banner when the item has an open finding.
- **Other screens:**
  - Company settings: the self-approval switch, with an explanation;
  - Role editor: the two new permissions (from the catalogue);
  - Pilot readiness: check 3's fix links to the findings tab.
- **Calculations live on the server:** the preview comes from `/preview`, never recomputed in the browser.

---

## 10. Test scenarios

**Unit (pure rules, `ledger-correction.ts` + spec, table-driven):**
1. Each explanation's lines for typical figures, including fractional kg (4 decimals) and whole product units.
2. Refusals:
   - an explanation that does not fit D;
   - a duplicate explanation without a duplicate group;
   - a negative result;
   - a fractional product count.
3. Divergence point: the first row where the running sum ≠ `balance_after`, with no divergence, with a divergence after the last movement, and with several divergences.
4. The duplicate check excludes voided movements and voiding lines; an uncorrected duplicate is still reported.
5. Reversal lines are exact opposites.

**E2E (`stock-ledger-correction.e2e`, PostgreSQL with RLS; discrepancies built as the DB owner, as `stock-ledger-data-quality` does):**
1. **Each A11 cause, end to end:** open → count → propose → approve.
   - the item then reconciles;
   - A11 has no finding;
   - the stock card shows the lines;
   - the balance equals the count;
   - the audit holds every step.
2. **Ledger-only correction:** stock value, the inventory report and the dashboard figures are unchanged (a ledger-only line).
3. **Duplicates:**
   - a duplicate GRN receipt in the ledger only: voided, A11 clears, the balance is unchanged;
   - a duplicate in both: the balance and the ledger drop by q, then the count;
   - a duplicate production output of a pilot-period product entry: pilot-readiness check 4 passes after the correction (the void carries the reference).
4. **Four eyes:**
   - a proposer approving their own case → 403;
   - with the self-approval setting on → allowed and flagged;
   - the trigger refuses it even when the service is bypassed (owner SQL).
5. **Permissions:**
   - without `inventory.reconcile` → 403 on open, count and propose;
   - an Inventory Manager can propose, cannot approve;
   - only the Company Admin approves.
6. **Concurrency:**
   - a GRN posted between propose and approve → 409 `STALE_PROPOSAL`, nothing written;
   - two approvals at once → exactly one applies;
   - two cases for one item → the second is refused;
   - the same duplicate voided by two cases → the DB unique index refuses the second;
   - concurrent receipts during an approval → every receipt counts, the ledger reconciles.
7. **Expiry:** a proposal older than 7 days → 409 `PROPOSAL_EXPIRED`.
8. **Reversal:**
   - restores the previous balance and ledger;
   - a second reversal → refused;
   - a reversal that would make the stock negative → refused.
9. **Immutability:**
   - `UPDATE`/`DELETE` on correction movements → refused (the existing trigger);
   - an applied case cannot be edited, even as the owner.
10. **Tenant isolation:**
    - another company cannot see, open, approve or reverse a case;
    - it cannot void a movement of another company (composite FK);
    - its findings stay its own.
11. **No backdating:** the movements' `occurred_at` is the approval time whatever `divergence_at` says.
12. **Unchanged suites:** `stock-ledger`, `stock-edit-control`, `stock-ledger-data-quality`, `report-values`, `intelligence-reconciliation`, the D8 suites, `route-access` (new routes covered automatically), `tenancy-isolation`.

**Rehearsal:** the migration on a restored copy of `neuraops` (hashes before and after), as in the Stage A rehearsal.

---

## 11. Decisions for the owner

| # | Question | Recommendation | Alternatives |
|---|---|---|---|
| **R1** | Correction model | The two-step model above: a ledger-only `LEDGER_CORRECTION` to restore the invariant, then the counted adjustment. It refines register option (a) | (b) set the balance to the ledger, then count (changes the balance without a movement: breaks D6); (c) DBA fix outside the app (no trail in the app) |
| **R2** | Four eyes when the company has one administrator | A company setting, off by default, that allows self-approval, flagged in the register | always four eyes (a sole admin must first grant `inventory.reconcile_approve` to a second person); never four eyes |
| **R3** | Who proposes / approves | Propose: Company Admin + Inventory Manager (`inventory.reconcile`); approve: Company Admin (`inventory.reconcile_approve`) | approve also by the Inventory Manager (no separation of duties) |
| **R4** | Is a physical count mandatory? | Yes, before proposing (it may equal the balance: no adjustment) | optional for ledger-only explanations |
| **R5** | Date of the correction | Approval date, never backdated; divergence date informational | backdate to the divergence date (restates earlier months) |
| **R6** | Value threshold for extra approval | None in v1: every case needs approval | a second approver above ₹X |
| **R7** | Accounting hand-off | A correction register CSV for the CA; no GL posting (Q2); possible ITC reversals flagged | post to a GL once Q2 is decided |
| **R8** | Reversal | Allowed, with the same approval, once per case | none (a new correction case instead) |
| **R9** | Duplicate GRN whose payable was also doubled | Flag in the case; the purchase-ledger fix belongs to D14 | correct the payable in the same case (crosses into purchasing) |

**Size:** M, about a week, in three commits:
1. migration + pure rules + unit tests;
2. service, API, audit + e2e;
3. UI + docs.

**Not blocked by:** GST, Stage A or B, D14 (R9 only flags).

**Migration order:** after the D8 migrations. If GST milestone 1 is approved first, either order works (they touch different tables). The second written must be rehearsed on top of the first.

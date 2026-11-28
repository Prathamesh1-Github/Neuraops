# A11-R: implementation readiness review

**Prepared:** 2026-11-28, on `feature/operations-intelligence` at `8343f1c`.

**Status:** review only. Nothing is implemented, and no migration is written. Implementation needs the owner's answers to R1–R9 ([OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) §3).

**What this file adds to the design:** [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md) stays the specification. This file:
- turns it into a buildable contract (API shapes, state machine, locks, migration, tests);
- checks it against the code on 2026-11-28;
- states what changes if the owner picks an alternative for an R-decision.

Everything assumes the **recommended** answers to R1–R9 unless §9 says otherwise.

---

## 1. Code facts the design relies on (verified 2026-11-28)

| Design assumption | Verified in code | Consequence |
|---|---|---|
| Movements are written by `recordMovements(tx, rows)` with a caller-supplied `balanceAfter` | `inventory/stock-ledger.ts:32`; zero quantities skipped | A ledger-only line (`balance_after` = B) needs no change to the helper |
| `stock_movements` is append-only for everyone | trigger `stock_movements_append_only` (`20261118120000_stock_movements`), `GRANT SELECT, INSERT` to `neuraops_app` | Corrections must be new rows; this is already guaranteed |
| Row locks exist per item type | `database/locks.ts`: `lockProducts`, `lockRawMaterials`, `lockPackagingMaterials`, `advisoryLock` | Reused; one new `lockLedgerCase(tx, id)` |
| Document numbers | `database/numbering.ts:54` `nextNumber(tx, kind, prefix, pad)`; `NumberedDocument` is a closed union with a column map | Add the kind `ledgerCorrection` → `stock_ledger_corrections.number` |
| Movement labels | `MOVEMENT_LABEL: Record<StockMovementType, string>` | The new enum value fails typecheck until labelled ("Ledger correction"); this is a safety net |
| `(company_id, id)` unique on `stock_movements` | **Absent** (only 3 plain indexes) | The design's `stock_movements_company_id_id_key` is needed for the composite FKs; it cannot fail (`id` is the primary key) |
| DB helpers | `generate_object_id()`, `current_company_id()`, `assert_same_company()` exist | Used as in other tenant tables |
| `reports.export` | exists (`access/catalog.ts:70`) | The register CSV uses it |
| Inventory permissions | module actions `view`, `create`, `edit`, `delete` (`catalog.ts:145-158`) | Two new actions: `reconcile`, `reconcile_approve` |
| **Inventory Manager role = `...all('inventory')`** (`catalog.ts:420`) | `all(m)` returns every permission of the module; at startup, permissions new to the catalogue are granted to existing system roles whose definition contains them (`access.service.ts:107-122`) | **Under R3 the role definition must exclude `inventory.reconcile_approve` explicitly**, or every existing Inventory Manager is granted approval at the next start. A unit test pins it |
| Company Admin = every permission | `catalog.ts:371-375` | Receives both new permissions automatically |
| No background scheduler | no `@nestjs/schedule`, `@Cron` or `setInterval` in `src/` | Proposal expiry is checked on read and on approve, not by a job (§3) |
| A11 rules are pure | `inventory/ledger-reconciliation.ts` (`balanceDiscrepancies`, `duplicateEffects`, `describe*`) | The findings route and the case "re-detect" reuse them; the duplicate check gains the voided-movement exclusion |

---

## 2. Final API contract

**Common to every route:**
- module `inventory` (`@ModuleAccess('inventory')`), each route with its permission decorator. `route-coverage.spec.ts` and `route-access.e2e` pick them up automatically;
- responses use the existing JSON conventions (camelCase, ISO dates);
- errors use `CodedError(status, CODE)`.

Field names below are final unless an R-decision changes them (§9).

| Route | Permission | Request | Response | Errors |
|---|---|---|---|---|
| `GET /inventory/ledger-findings` | `inventory.view` | — | `{ findings: [{ itemType, itemId, itemCode, itemName, uom, kind: 'balance'\|'duplicate'\|'several_openings', cause, balance, ledgerSum, difference, text, duplicateMovementIds?, openCase?: { id, number, status } }] }` | — |
| `GET /inventory/ledger-corrections` | `inventory.view` | `?status=&from=&to=&itemType=&itemId=` | `{ cases: [CaseSummary] }` (newest first, limit 200) | 400 bad filter |
| `GET /inventory/ledger-corrections/:id` | `inventory.view` | — | `{ case: CaseDetail, aids: { divergence: { movementId, at, runningSum, balanceAfter } \| null, movements: [...running sum], auditEntries: [...], documents: [...], payableDoubled?: boolean }, preview?: Preview }` | 404 |
| `POST /inventory/ledger-corrections` | `inventory.reconcile` | `{ itemType, itemId }` | 201 `{ case }` | 400 `NOTHING_TO_CORRECT`; 409 `CASE_ALREADY_OPEN` |
| `POST …/:id/count` | `inventory.reconcile` | `{ countedQuantity ≥ 0, location, countedAt? (≤ now) }` | `{ case }` | 409 `CASE_NOT_OPEN`; 400 fractional product count |
| `POST …/:id/preview` | `inventory.reconcile` | `{ explanation, movementId? }` | `{ preview: { lines: [{ kind: 'ledger_correction'\|'adjustment', quantity, balanceAfter, movesBalance, unitValue, value, correctsMovementId?, reference? }], before: { balance, ledgerSum }, after: { balance, ledgerSum } } }`; writes nothing | 400 `EXPLANATION_DOES_NOT_FIT` (with `expectedDifference`), `DUPLICATE_GROUP_REQUIRED`, `NEGATIVE_STOCK`, `COUNT_REQUIRED` |
| `POST …/:id/propose` | `inventory.reconcile` | `{ explanation, movementId?, note (≥ 20 chars), evidenceReference?, divergenceAt? }` | `{ case }`, status `proposed`, `expiresAt` = +7 days | as preview; 409 `CASE_NOT_OPEN` |
| `POST …/:id/approve` | `inventory.reconcile_approve` | `{ note? }` | `{ case, movements: [ids] }`, status `applied` | 403 `SELF_APPROVAL_REFUSED`; 409 `STALE_PROPOSAL`, `PROPOSAL_EXPIRED`, `CASE_NOT_PROPOSED`; 400 `NEGATIVE_STOCK` |
| `POST …/:id/reject` | `inventory.reconcile_approve` | `{ note }` (required) | `{ case }`, status `rejected` | 409 `CASE_NOT_PROPOSED` |
| `POST …/:id/cancel` | `inventory.reconcile` **and** (proposer, or holder of `inventory.reconcile_approve`) | — | `{ case }`, status `cancelled` | 403 `NOT_PROPOSER`; 409 already decided |
| `POST …/:id/reverse` | `inventory.reconcile` | `{ note }` | 201 `{ case }`: a new case, `reversesCaseId` set, lines pre-filled, status `proposed` after the count step is skipped (R4 does not apply to a pure reversal: §9) | 409 `ALREADY_REVERSED`, `CASE_NOT_APPLIED`, `REVERSAL_OF_REVERSAL` |
| `GET /inventory/ledger-corrections/register.csv` | `inventory.view` + `reports.export` | `?from=&to=` | CSV: number, item, explanation, line kind, quantity, unit value, value, movesBalance, proposer, approver, selfApproved, dates, ITC flag | 400 range |
| `PUT /company` (existing) | `settings.edit` | `+ ledgerCorrectionSelfApproval: boolean` | as today | — |

**Existing routes that change:**
- `GET /inventory/movements` returns `correctionId`, `correctsMovementId`, `voidedBy` and the label "Ledger correction (SLC-…)";
- the data-quality duplicate check excludes voided movements and voiding lines;
- the fix text links to the findings tab.

---

## 3. Approval workflow (state machine)

**Statuses:** `open`, `proposed`, `applied`, `rejected`, `cancelled`.

**Expiry and staleness:** "expired" and "stale" are **derived**, not stored:
- **expired:** `expires_at < now()`;
- **stale:** the live balance, ledger sum, last movement id or movement count differs from the snapshot.

So no background job is needed, and none exists.

| From | Action | To | Guard (service + DB) | Audit |
|---|---|---|---|---|
| — | open | `open` | live finding exists (re-detected); no other `open`/`proposed` case for the item (partial unique index) | `inventory.ledger_case_opened` |
| `open` | count | `open` | quantity ≥ 0; whole units for products | `inventory.ledger_count_recorded` |
| `open` | propose | `proposed` | count present (R4); explanation fits the arithmetic; DB CHECK (note ≥ 20, lines present) | `inventory.ledger_correction_proposed` |
| `proposed` (expired or stale) | propose again | `proposed` | same; replaces the proposal and snapshot; the previous proposal is kept in the audit metadata | `inventory.ledger_correction_proposed` |
| `proposed` | approve | `applied` | not expired; not stale (under lock); approver ≠ proposer unless the company setting is on (service + trigger, R2); `UPDATE … WHERE status = 'proposed'` returns one row | `inventory.ledger_corrected` |
| `proposed` | reject | `rejected` | note required | `inventory.ledger_correction_rejected` |
| `open`/`proposed` | cancel | `cancelled` | proposer or approver permission | `inventory.ledger_correction_cancelled` |
| `applied` | reverse | (new case) `proposed` | no live reversal (unique index); the case is not itself a reversal | `inventory.ledger_correction_reversed` on approval of the reversal |

**Frozen states:** after `applied`, `rejected` or `cancelled`, a trigger allows only `updated_at` to change. Rows are never deleted (no `DELETE` grant, plus a trigger).

---

## 4. Reversal and correction model

As in the design §4, with these fixed choices:

**Line derivation** lives in a pure module, `inventory/ledger-correction.ts`, with no Prisma import:

```
deriveLines({ explanation, B, L, q?, copies?, counted, movementId?, unitValue, itemType })
  → { lines, after: { balance, ledgerSum } } | refusal
```

- `D = round4(B − L)`.
- An explanation "fits" when its condition holds within the A11 tolerance (`0.0001`).
- **Reversal:** `reverseLines(appliedLines)` returns, for each applied line:
  - the opposite quantity;
  - `correctsMovementId` = the movement it reverses;
  - the same `movesBalance` flag.

  The count adjustment of the original case is reversed as an `ADJUSTMENT` line with `referenceType = 'StockLedgerCorrection'`, so the stock returns to where it was.

**Rules applied to every line:**
- **Unit value:** the item's current unit value at approval (material `pricePerUnit`, product standard cost), the same as counted adjustments. It is recorded on the line, so the register value never changes later. D4 may change the source.
- **Dates:** every line carries `occurred_at = now()` at approval (R5). `divergence_at` is informational only.

---

## 5. Transaction and locking strategy

**Every write route runs in one `prisma.transaction()`.** Lock order is always: the case row (when it exists), then the one item row. Multi-item writers lock items in id order, and a case holds a single item, so no lock cycle is possible.

| Route | Locks | Reads under lock | Writes |
|---|---|---|---|
| open | `advisoryLock('ledger-case:<company>:<itemType>:<itemId>')`; item row (`lock{Products\|RawMaterials\|PackagingMaterials}`) | balance, ledger aggregate, last movement, duplicate group | `nextNumber` (its own advisory lock); case insert; audit |
| count | case row (`SELECT … FOR UPDATE`) | status | case update; audit |
| preview | none (read-only) | balance, ledger | nothing |
| propose | case row, item row | balance, ledger sum, last movement id, movement count → the snapshot | case update; audit |
| approve | case row, item row | the same four values; compared with the snapshot (409 `STALE_PROPOSAL` on any difference); expiry | `recordMovements` for the lines (with `correctionId`); item balance update only for balance-moving lines; case → `applied`; audit with movement ids |
| reject / cancel | case row | status | case update; audit |
| reverse | original case row, item row | the original lines, the live stock (negative check) | new case insert + `nextNumber`; audit |

**No recording-mode lock:** corrections are not production writes. Concurrent GRNs, deliveries and production entries lock the same item row, so they serialise with the approval. Whichever commits second sees the other's effect: a GRN that lands between propose and approve makes the proposal stale, and the approval refuses.

---

## 6. Database migration design

**One additive migration**, `<date>_a11r_ledger_corrections`, after the 7 D8 migrations. The SQL is in the design §8, with these refinements found on 2026-11-28:

1. **Enum value:** `ALTER TYPE "StockMovementType" ADD VALUE 'ledger_correction'`. It is not used in the same migration.
2. **New table** `stock_ledger_corrections`:
   - listed in `tenant-models.ts`;
   - RLS enabled and forced, with the `tenant_isolation` policy as on other tables;
   - `GRANT SELECT, INSERT, UPDATE` to `neuraops_app` (no `DELETE`).
3. **Triggers:**
   - `assert_same_company()` on the four user FKs;
   - **four eyes:** `decided_by_id <> proposed_by_id` unless `companies.ledger_correction_self_approval`, in which case it sets `self_approved = true`;
   - **frozen terminal states;**
   - **no delete.**
4. **`stock_movements`:**
   - the unique `(company_id, id)` index;
   - two nullable columns with composite FKs;
   - the two CHECKs;
   - `stock_movements_corrects_once`.

   The append-only trigger is unchanged. A new row with these columns is an insert, so the trigger allows it.
5. **`companies.ledger_correction_self_approval BOOLEAN NOT NULL DEFAULT false`.**
6. **No existing row is updated.** Every new column is NULL or defaulted.
7. **Code alongside:**
   - `NumberedDocument` gains `ledgerCorrection`;
   - `MOVEMENT_LABEL` gains `LEDGER_CORRECTION`;
   - the catalogue gains the two actions;
   - the Inventory Manager definition excludes `reconcile_approve` (R3).
8. **Rehearsal:**
   - on `neuraops_test` through the e2e suite;
   - on a scratch copy restored from a `neuraops` backup **after Stage A**, hashing every pre-existing table on its original columns before and after (the D8 rehearsal method), plus `migrate diff`.

   If GST is written first, rehearse on top of it.
9. **Rollback:**
   - before the first case: deploy the previous version, which ignores the new objects;
   - afterwards: roll forward only, because correction movements are part of the ledger.

---

## 7. UI workflow

| Screen | Who sees what |
|---|---|
| **Inventory › Reconciliation › Ledger discrepancies** (new tab) | `inventory.view`: findings with cause, figures and case status. *Open a case* only with `inventory.reconcile` |
| **Case page** `/inventory/ledger-corrections/:id` | Header (number, item, status timeline). **Investigation panel:** stock card with running sum and the divergence row highlighted; the item's audit entries; linked documents; payable flag. **Count form** (open). **Explanation picker** showing only explanations that fit, each with guidance; **preview** from `/preview` (never computed in the browser). **Propose** (note ≥ 20 characters). **Approvers:** live preview, "stale" or "expired" banner, Approve / Reject (note). **Applied:** lines with movement links, *Reverse* |
| **Case list** | Filters by status and date; register CSV button (`reports.export`) |
| **Stock card** | Correction lines labelled with the case link; voided movements marked "voided by SLC-…"; banner when the item has an open finding |
| **Company settings** | Self-approval switch with an explanation (R2), `settings.edit` |
| **Role editor** | The two new permissions, from the catalogue (no frontend list to maintain) |
| **Pilot readiness** | Check 3's fix links to the findings tab |

Buttons are hidden without permission, but the server decides: `route-access.e2e` covers every route.

---

## 8. Audit requirements

- **Same transaction:** every action is recorded with `AuditService.record(…, tx)` in the transaction that changes the case, with `entityType = 'StockLedgerCorrection'` and `entityId` = the case id.
- **Key names:** metadata keys must not match the redaction pattern (`pass|token|secret|hash|authorization|cookie`). So `snapshotLastMovement`, not anything with "hash".

| Action | Metadata |
|---|---|
| `inventory.ledger_case_opened` | number, item, finding kind and cause, B, L, D, duplicate ids |
| `inventory.ledger_count_recorded` | counted, location, countedAt, countedBy |
| `inventory.ledger_correction_proposed` | explanation, lines, snapshot (balance, ledgerSum, lastMovementId, movementCount), expiresAt, previous proposal if replaced |
| `inventory.ledger_corrected` | lines with movement ids, values, before/after, approver, `selfApproved` |
| `inventory.ledger_correction_rejected` / `_cancelled` | note, by |
| `inventory.ledger_correction_reversed` | original case number, lines, movement ids |
| `company.ledger_correction_self_approval_changed` | from, to |

---

## 9. What changes if the owner picks an alternative

| Decision | Recommended (built as above) | If the alternative is chosen |
|---|---|---|
| R1 | Ledger-only line + counted adjustment | (b) set the balance to the ledger: no `LEDGER_CORRECTION` type, but it breaks D6 (balance moved without a movement), so the design would need to be redone. (c) no feature: only a DBA runbook |
| R2 | Self-approval setting | Always four eyes: drop the setting and the trigger branch. Never: drop the four-eyes trigger (not advised) |
| R3 | Approve = Company Admin | Inventory Manager may approve: keep `all('inventory')` unchanged; four eyes still applies |
| R4 | Count mandatory | Optional for ledger-only explanations: the CHECK and the guard drop `counted_quantity` for them. **Reversals:** counting is not required in either case, because a reversal restores a previous state rather than asserting a new one. This interpretation needs the owner's confirmation with R4 |
| R5 | Approval date | Backdating would set `occurred_at = divergence_at` and restate past months; the reports would need period locks first (not designed) |
| R6 | One approval | Second approver above ₹X: a `second_decided_by_id` column, a threshold setting and one more state |
| R7 | CSV register | GL posting: blocked by Q2 |
| R8 | Reversal allowed once | No reversal: drop the route, the unique index and `reverses_case_id` |
| R9 | Flag a doubled payable | Fix it in the case: purchase-ledger lock and write in the approval transaction (crosses into D14; not designed) |

---

## 10. Test plan

**Unit** (`ledger-correction.spec.ts`, table-driven; `catalog.spec`; existing specs):
1. Every explanation's lines for fractional kg (4 decimals) and whole units; each refusal (does not fit, no duplicate group, negative, fractional product count).
2. Divergence point: none, after the last movement, several.
3. Duplicate exclusion of voided movements and voiding lines; an uncorrected duplicate is still reported.
4. `reverseLines` gives exact opposites.
5. **Catalogue:** Company Admin has both permissions; the Inventory Manager has `inventory.reconcile` but **not** `inventory.reconcile_approve` (R3; fails if `all('inventory')` is reintroduced).
6. `MOVEMENT_LABEL` and `NumberedDocument` cover the new values (typecheck).

**E2E** (`stock-ledger-correction.e2e`, PostgreSQL with RLS; discrepancies built as the owner, as `stock-ledger-data-quality.e2e` does): the design §10 items 1–12, plus:
- **Startup permission sync:** an existing Inventory Manager role is not granted `reconcile_approve` when the catalogue gains it.
- **Expiry and staleness** are derived: a stale proposal can be proposed again; the history shows both.
- **Register CSV:** values at the unit value recorded on the line, not the current one (change the material price after approval).
- **Audit:** every row is present in the same transaction. A forced failure in approve leaves no audit row and no movement.

**Regression suites, unchanged:**
- `stock-ledger`, `stock-edit-control`, `stock-ledger-data-quality`;
- `report-values`, `intelligence-reconciliation`;
- the D8 suites;
- `route-access`, `tenancy-isolation`, `audit-trail`.

**Proof the tests bite:** every new e2e assertion on a guard (four eyes, stale, double approval, immutability) is shown failing on code without that guard (temporary worktree), as for A8 and A11.

---

## 11. Size, commits and readiness

**Size:** M, about a week, in three commits:
1. migration + pure rules + catalogue + unit tests;
2. service, API, audit + e2e;
3. UI + docs (`Memory.md`, the handoff, API docs).

| Area | Ready? | Missing |
|---|---|---|
| Specification | Yes | R1–R9 answers (and the R4 reversal interpretation) |
| Code baseline | Yes | — (helpers verified, §1) |
| Migration path | Yes | Applying it to `neuraops` needs Stage A first and a separate approval |
| Dependencies | None blocking | Not blocked by GST, Stage A/B or D14 (R9 only flags) |

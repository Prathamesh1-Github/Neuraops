# GST — final approval checklist (milestone 1 and what follows)

**Prepared:** 2026-11-26. **Nothing here is approved.** No GST code, schema or invoice has changed. The GST migration is not written and not applied.

**Purpose:** one place for the owner to record a decision on every GST item, and for the chartered accountant (CA) to confirm the legal points.

**Sources of the detail:**
- the rules, with database, API, UI and test impact: [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md);
- the options and recommendations: [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md);
- the design: [GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md).

**How to use it:**
- **The owner** ticks a box per row, or writes a change, and signs §8.
- **The CA** answers §4 in writing.
- **Implementation of milestone 1 (GST-1 to GST-3) starts only when:**
  - §1 is approved;
  - §2 is answered.
- **Go-live needs §4** as well.

---

## 1. Milestone-1 decisions (owner approves; CA confirms the legal part)

| # | Decision | Proposed rule (summary) | Owner | CA to confirm |
|---|---|---|---|---|
| **G2** | HSN | Company setting `hsnDigitsRequired` = 4 (turnover ≤ ₹5 cr) or 6 (> ₹5 cr); 8 allowed. Products carry a 4/6/8-digit numeric HSN. Issue refused if shorter than the setting; on B2C lines HSN may be omitted only when the setting is 4 | ☐ approve ☐ change: ____ | the thresholds; which turnover figure (PAN-level aggregate, preceding FY) |
| **G3** | Invoice snapshot and immutability | Freeze parties, addresses, GSTINs, state codes, place of supply, supply type, HSN, description, unit, rate and per-head tax, per line and in total, plus `taxCalcVersion`. A DB trigger refuses any change except `status`, and refuses deletion, for **every** invoice, legacy ones included | ☐ approve ☐ change: ____ | the particulars list against the current Rule 46 |
| **G4** | Place of supply | SEZ buyer → always inter-state. Bill-to-ship-to on the buyer's instruction → billing state. A ship-to address → ship-to state. Otherwise → billing state. INTRA if it equals the company's state | ☐ approve ☐ change: ____ | s.10(1)(a)/(b), s.7(5)(b); ex-works (Q-G4b) |
| **G5** | Freight | Per order: `COMPOSITE` (default; a freight line taxed at the goods' rate, inside the taxable value) or `PURE_AGENT` (outside the taxable value; enabled only after the CA confirms Rule 33). Freight stays tax-exclusive and on the final delivery's invoice | ☐ approve ☐ change: ____ | composite vs pure agent; Rule 33 conditions |
| **G6** | Rounding | Integer paise. Line taxable value rounded half-up; CGST = SGST = round(taxable × rate/2); IGST = round(taxable × rate). Totals are sums of lines (a 1-paisa difference against total × rate is accepted). Optional round-off to the rupee (Q-G6a) | ☐ approve ☐ change: ____ | per-line, per-head rounding; s.170 |
| **G7** | Tax rate source | A company **rate schedule** keyed by HSN prefix, with effective-from dates. Append-only. Resolved at **invoice date** (the longest prefix, then the latest date ≤ the invoice date), copied onto the line and frozen. No built-in rate table | ☐ approve ☐ change: ____ | the date rule (s.12, s.14); the current rate per HSN after the Sept 2025 rationalisation |
| **G9** | Customer and product types | Customers: `REGISTERED` / `UNREGISTERED` (B2C) / `SEZ_UNIT`, `SEZ_DEVELOPER` (with or without payment under an LUT) / `OVERSEAS` (stored, invoicing refused in M1). Products: taxable / exempt / nil / non-GST. `gstRegistered = false` → no tax heads. Existing customers become `REGISTERED` | ☐ approve ☐ change: ____ | SEZ endorsement text; document titles for exempt supplies and for an unregistered company; reverse charge "No" |

**Approving §1 also approves, by reference:**
- **the invariants of the contract §4:**
  - one server calculation;
  - totals exact in paise;
  - no silent changes;
  - unchanged history and report values;
  - the invoice number ≤ 16 characters;
  - refuse rather than print wrong;
- **the migration and rollback plan of the contract §6:**
  - one additive migration after the 7 D8 migrations, rehearsed on a scratch copy first;
  - no existing amount rewritten;
  - roll forward once any GST_V1 invoice exists.

## 2. Open questions (owner answers; the implementation will not guess)

| # | Question | Proposed default | Owner's answer |
|---|---|---|---|
| **Q-G4a** | Do you ever deliver to an address other than the buyer's billing address (another plant of the buyer, a third party)? | Build ship-to addresses anyway (cheap, avoids a second migration) | ____ |
| **Q-G4b** | Do buyers collect at the plant (ex-works)? Which state is then the place of supply? | Billing state until the CA rules | ____ |
| **Q-G5a** | Open orders with freight at go-live: tax the freight on their final invoice, or honour the untaxed price agreed? | Tax at invoice date (tax follows the supply). The owner gets a dry-run list of affected orders first. **Demo data today:** Shivneri 6 and Rajhans 2 open orders, all with freight, ₹55,500 in total | ____ |
| **Q-G6a** | Round the total to the rupee? | Off (paise-exact); a company setting | ☐ off ☐ on |
| **Q-G7a** | Rate schedule by HSN prefix, or a rate per product with history? | HSN prefix | ☐ HSN ☐ product |
| **Q-G7b** | Who may add tax rates? | Company Admin only (`settings.edit`), every row audited | ____ |
| **Q-G9a** | Any SEZ customers today? Does the company hold an LUT? | Build SEZ (small once registration types exist) | ____ |
| **Q-G9b** | Any export (overseas) customers? | Refuse in M1; a separate slice later | ____ |
| **Q-CUT** | Go-live date, and treatment of orders created before it | All invoices issued after go-live are GST_V1; earlier invoices stay legacy | date: ____ |

## 3. Decisions outside milestone 1 (owner decides; not needed to start M1)

### G1 — Invoices already issued (owner to decide personally)

- **The facts** (demo data on `neuraops`, read-only 2026-11-26):
  - all 233 invoices store one tax figure and print CGST + SGST;
  - **56 of them** are to customers whose GSTIN state differs from the company's: Shivneri 33 (₹18,51,390 tax) and Rajhans 23 (₹5,60,448 tax).

  Those would normally have been IGST if the goods went to that state. On real data the count must be redone once billing and ship-to states are entered.
- **Options:**
  - (a) keep as issued, flagged `LEGACY_UNSPLIT`;
  - **(b) (a) + a review list** of legacy inter-state invoices, corrected by the CA outside NeuraOps;
  - (c) a credit note plus a new IGST invoice per wrong invoice, inside NeuraOps;
  - (d) rewrite stored invoices (**not recommended**: it alters issued documents).
- **Recommendation:** (b), keeping (c) available per invoice if the CA asks.
- **What M1 does regardless:** (a), the safe default. Legacy invoices are flagged, printed as issued with a note, and never recalculated.
- **Owner:** ☐ (a) ☐ (b) ☐ (c) — CA input on item 14 of §4.

### G8 — Credit and debit notes as GST documents (GST-4, after M1)

**Proposed design:**
- **One `tax_notes` table** with a type (`CREDIT`, `DEBIT`):
  - its own number series per type (`nextNumber`), e.g. `CN-2026-27-0001` / `DN-…`, each ≤ 16 characters;
  - the original invoice(s);
  - the reason;
  - lines with taxable value and tax per head, **using the original invoice's supply type and rates**;
  - totals and an issue date;
  - immutable after issue, like invoices.
- **Reason → document:**

  | Reason | Document |
  |---|---|
  | Return | tax credit note |
  | Quality issue | tax credit note |
  | Rate difference (price reduced) | tax credit note |
  | Cancellation of an undelivered quantity | **no** tax credit note (no supply), receivable effect only, as today |
  | Price increase | **debit note** |

- **Limits:**
  - a credit note never exceeds the invoice it reverses (per head);
  - the s.34 time limit is a **warning**, not a refusal, until the CA confirms the text in force (s.34 was substituted from 1 October 2025).
- **Links:** the existing `OrderCreditNote` (receivable effect) links to the tax note, so the receivable logic is unchanged.
- **Stock:** returns into stock stay D3 (quarantine first); a credit note moves no stock by itself.
- **Permission:** `sales.edit`, or a separate `invoicing.credit` if the owner wants separation.
- **Audit:** `credit_note.issued` / `debit_note.issued`.
- **Owner:**
  - ☐ approve the design;
  - permission: ☐ `sales.edit` ☐ `invoicing.credit`;
  - time limit: ☐ warn ☐ refuse after CA confirmation.

### G10 — E-invoicing (IRN/QR) and e-way bills

- **Proposed:** out of scope for M1, and later an integration through a GSP/IRP (Q2, #35). GST-2's snapshot already holds what the IRN payload needs.
- **Applicability:** it depends on the company's aggregate turnover (> ₹5 crore in any year since 2017-18 → e-invoice mandatory for B2B). **If it applies, M1 invoices alone are not compliant for B2B.** This must be known before go-live (CA item 15).
- **Owner:**
  - ☐ later (recommended);
  - ☐ now: it adds credentials management and an external dependency;
  - turnover above ₹5 crore in any year since 2017-18: ☐ yes ☐ no.

## 4. CA validation requirements (written answers before go-live)

The full table is in the contract §7. Each item must be answered in writing and recorded in `GST_BUSINESS_DECISIONS.md`.

| # | Item | Blocks |
|---|---|---|
| 1 | HSN digits by turnover; B2C omission up to ₹5 cr; which turnover (Notification 78/2020-CT) | go-live (G2) |
| 2 | Tax invoice particulars, including unregistered recipients ≥ ₹50,000 (Rule 46, current text) | go-live (G3) |
| 3 | Invoice number ≤ 16 characters, unique per financial year | go-live |
| 4 | Place of supply: delivered goods, bill-to-ship-to, SEZ (IGST s.10(1)(a)/(b), s.7(5)(b)) | go-live (G4) |
| 5 | Place of supply for ex-works sales to out-of-state buyers | go-live if Q-G4b = yes |
| 6 | Freight: composite at the goods' rate vs pure agent; Rule 33 conditions | go-live (G5); pure agent stays disabled until answered |
| 7 | Rounding per line and head; CGST = SGST; rupee round-off; 1-paisa difference (s.170) | go-live (G6) |
| 8 | Rate when it changes between order, invoice and payment (s.12, s.14) | go-live (G7) |
| 9 | Current rate for each HSN the company uses (after the Sept 2025 rationalisation) | **data entry** before go-live |
| 10 | SEZ with and without payment; LUT validity; exact endorsement text (IGST s.16; Rule 46; Rule 96A) | go-live if Q-G9a = yes |
| 11 | Document title and content for exempt/nil supplies, mixed invoices, an unregistered company (Rules 46A, 49) | go-live if used |
| 12 | Reverse charge never applies to the company's outward plastics supplies | go-live |
| 13 | The state code list (incl. 26 DNH&DD and 97). Rajhans has a customer with state code 26 | go-live |
| 14 | Legacy invoices: keep as issued; what the CA does for past inter-state invoices printed CGST + SGST (CGST s.77 / IGST s.19) | G1 only |
| 15 | Is e-invoicing mandatory for this company? | go-live for B2B if yes (G10) |
| 16 | **New, from A11-R:** ITC reversal on stock losses recorded by ledger corrections (s.17(5)(h)) | A11-R register only |

## 5. Cut-over implications

1. **Order of migrations on `neuraops`:**
   1. the 7 D8 migrations (Stage A, separate approval);
   2. then the GST migration (separate approval, own backup, rehearsed on a scratch copy).

   The GST migration must not be applied before Stage A.
2. **Data entry before go-live** (through the screens; nothing is filled silently):
   - company state code, HSN digits, round-off, LUT;
   - every customer's registration type and billing state (pre-filled from the GSTIN for confirmation);
   - ship-to addresses (if Q-G4a = yes);
   - every product's HSN and taxability;
   - the rate schedule, as the CA confirms per HSN.

   The completeness page lists what is missing. Until it is complete, deliveries for incomplete customers or products are **refused with a message**, not printed wrong.
3. **The cut-over moment** (Q-CUT): every invoice issued after it is GST_V1, and every invoice before it stays legacy.
   - **Not based on the order date:** an order created before go-live but delivered after gets a GST_V1 invoice at the rate in force on the invoice date (G7). It also gets taxed freight, if G5 is composite and Q-G5a is "tax at invoice date".
   - **Before go-live:** a dry-run list of open orders whose total would change (freight tax, a different rate) is produced, so customers can be told.
4. **Receivables and reports:**
   - Unchanged for legacy invoices.
   - For GST_V1 invoices, `subtotal`, `tax` and `totalAmount` keep their meaning, so the ageing, the ledgers and the 25 value-checked reports keep working.
   - With composite freight, the receivable includes the freight tax.
5. **Partial deliveries across the cut-over:** each delivery has its own invoice. Earlier deliveries stay legacy, and later ones are GST_V1. The order's sales-ledger value is computed by the same tax module as the invoices.
6. **Credit notes across the cut-over** (GST-4):
   - a note against a legacy invoice reverses the stored single tax figure, split as printed (CA to confirm, item 14);
   - a note against a GST_V1 invoice reverses its heads.
   - Until GST-4 exists, credit notes keep today's receivable-only behaviour.
7. **Rollback:**
   - before the first GST_V1 invoice: redeploy the previous version (the additive migration is ignored). The one exception is B2C customers created meanwhile, which the old code cannot edit;
   - after it: roll forward only. Issued GST documents are legal records.
8. **Training and printing:**
   - the printed invoice changes for new invoices only (IGST or CGST + SGST, HSN, place of supply);
   - old invoices reprint exactly as issued, with a note.

## 6. Gates

```
§1 approved + §2 answered ──▶ GST-1 → GST-2 → GST-3 built and tested (neuraops_test, scratch copy)
Stage A approved and done ──▶ GST migration may be rehearsed on a copy of the post-Stage-A neuraops
§4 answered + §5.2 data complete ──▶ go-live approval (separate)
G1 ──▶ GST-5 (review list) · G8 ──▶ GST-4 · G10 ──▶ integration (later)
```

## 7. What is not assumed

- That any rule above is approved.
- That the company's turnover is above or below ₹5 crore.
- That freight is a composite supply.
- That there are no SEZ or export customers.
- Any tax rate for any HSN.

## 8. Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Owner | | §1 ☐ approved as proposed ☐ approved with the changes noted · §2 answered ☐ · §3 G1 ☐ G8 ☐ G10 ☐ | |
| Chartered accountant | | §4 answered in writing ☐ (attach) | |

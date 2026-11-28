# GST milestone 1: implementation readiness review

**Prepared:** 2026-11-28, on `feature/operations-intelligence` at `8343f1c`.

**Status:** review only. No tax calculation, invoice schema, invoice print or migration has changed. The GST migration is not written. Building starts only after the owner approves G2–G7 + G9 and answers Q-G4a…Q-CUT and T1 ([OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) §2).

**Purpose:** check that [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md) can be built as written against today's code, break it into technical work for the 12 items, and separate:
- what the owner decides;
- what the chartered accountant (CA) must confirm;
- what is purely technical.

The contract stays the specification. This file does not repeat its rules; it adds what a re-read of the code on 2026-11-28 found.

---

## 1. Code baseline (re-read 2026-11-28)

**Unchanged since the contract:** no file under `Backend/` or `Frontend/` changed after `0f85ec6`, the commit the contract was written against. The contract's §1 facts still hold:

| Fact | Where (verified) |
|---|---|
| Invoices change only their `status` | `ledgers/invoices.service.ts:139`, `orders/order-finance.service.ts:197` |
| Legacy invoice arithmetic | `orders/order.model.ts:552-560` `invoiceTotals`: line `round2(qty × price)`, tax `round2(subtotal × rate%)`, total + freight (untaxed) |
| Freight only on the final delivery's invoice | `orders/order-finance.service.ts:521-524` |
| Printed invoice always CGST + SGST at rate ÷ 2, "Intra-state supply" footer | `Frontend/src/pages/FinancePages.tsx:368-369, 374` |
| Company fields | `gstin`, `state` (free text), `gstRegistered`, `defaultGstRate` (unused), `invoiceNumberPadding` (`schema.prisma:2317-2334`) |
| No HSN or rate on `Product`; customer GSTIN required, no state | as stated in the contract |

**New finding (T1): the tax-inclusive order value is computed in six places, not one.**

The contract names only `order-finance.service.ts:593`. Every place multiplies by `(1 + gstRate%)` and adds freight untaxed:

| # | Where | What it computes | Used for |
|---|---|---|---|
| 1 | `orders/order.model.ts:196-199` `orderVirtuals` | `taxAmount = round2(subtotal × rate%)` on the **whole order**; `totalOrderValue = subtotal + tax + freight` | `pendingAmount`, payment status, sales-ledger `totalAmount` (`order-finance.service.ts:190, 275`), `invoices.service.ts:236` |
| 2 | `ledgers/receivables.ts:57` | Undelivered value `remaining × price × (1 + rate%) + freight` | the order book (not receivables) |
| 3 | `orders/order-finance.service.ts:593` | The credit on cancelling the undelivered part | sales ledger on cancel |
| 4 | `dashboard/dashboard.service.ts:352` | Open-order value | dashboard tile |
| 5 | `ledgers/invoices.service.ts:234-236` | `totalOrderValue` via `orderVirtuals` | invoice list |
| 6 | `Frontend/.../OrderManagementPage.tsx:67` | Form preview `subtotal × rate%` | display only |

**Why it matters:** under GST_V1, tax is computed per invoice (per delivery) and per line, in paise, at the rate on the invoice date, with freight taxed (G5). After full delivery the order's `totalOrderValue`, and therefore `pendingAmount` and the payment status, would differ from the sum of its invoices:
- by the freight tax;
- by any rate change;
- by paise of rounding.

**The contract's invariant 1** ("one calculation") and its test "the sales-ledger order value equals the sum of the invoices once fully delivered" cover this, but only if all six sites move to the GST module.

**Proposed technical rule (needs the owner's confirmation, because it changes how order balances are computed):** for an order with any GST_V1 invoice, or created after go-live,

```
order value = Σ totals of its issued invoices + estimate(undelivered quantity, final freight if not yet invoiced)
```

The estimate comes from the same GST module, at today's resolved rate, as an INTRA/INTER preview for the customer. Legacy orders fully invoiced before go-live keep `orderVirtuals` unchanged, so their history and the 25 report values do not move.

**Owner question T1** (added to [OWNER_DECISIONS_REQUIRED.md](OWNER_DECISIONS_REQUIRED.md) §2.2):
- (a) the rule above;
- (b) freeze the order value at order time and post differences as adjustments.

The recommendation is (a): the receivable follows the documents actually issued.

**Out of scope, noted:** purchase-side GST (`stock-intake.service.ts:42` accepts a GRN `gstRate` of 0–28 only). Since the September 2025 rationalisation a 40% rate exists. Inbound GST is not part of M1 (no input-tax module). If GRNs at 40% occur, that validation needs its own small fix and decision.

---

## 2. Technical breakdown of the 12 items

Each item gives:
- **Today**: the current state;
- **Build**: schema, rules and API, UI;
- **Tests**: the proof;
- **Owner**: decisions needed from the owner;
- **CA**: what the CA must confirm before go-live.

The slices are GST-1 (masters), GST-2 (calculation, snapshot) and GST-3 (print). The order of work is in §4.

### 2.1 GST company and customer masters (GST-1)

- **Today:**
  - `Company.state` is free text, there is no state code, and `gstin` is pattern-checked only;
  - `BusinessCustomer.gstNumber` is required and unique, with no state;
  - B2C customers are impossible.
- **Build:**
  - **Company:** `companies.state_code CHAR(2)`, `hsn_digits_required`, `invoice_round_off`, `lut_number`, `lut_financial_year`. All behind `settings.edit`, audited by the existing company-settings audit.
  - **Customers:**
    - `business_customers.registration_type` (enum, default `registered`);
    - `billing_state_code CHAR(2)`;
    - `gst_number` nullable, with the registration-type CHECK.
  - **Ship-to:** `customer_addresses` (a tenant model with RLS and composite FKs, listed in `tenant-models.ts`), unless Q-G4a = no.
  - **Checks:**
    - GSTIN check digit (mod-36) and state agreement (first 2 digits = state code), as a pure function in `ledgers/gst-states.ts`;
    - the state-code list is static and unit-tested.
  - **GST data completeness:** a page and `GET /gst/completeness` (`settings.view`) listing the company, customers and products missing data.
- **Tests:**
  - GSTIN check digit (valid and invalid samples);
  - state mismatch refused;
  - B2C saved without GSTIN;
  - registered customer refused without GSTIN;
  - registration-type change audited;
  - tenant isolation of `customer_addresses`.
- **Owner:** G9, Q-G4a, Q-G9a.
- **CA:** item 13 (the state list), item 10 (LUT).

### 2.2 Place-of-supply calculation (GST-2)

- **Today:** none. Every invoice is treated as intra-state.
- **Build:**
  - pure `placeOfSupply({ company, buyer, shipTo, thirdParty, sez })` in `ledgers/gst.ts`, per contract G4;
  - `orders.ship_to_address_id`, `orders.ship_to_third_party`;
  - the delivery path refuses with 400 `GST_PROFILE_INCOMPLETE` when a state is missing;
  - a read-only delivery preview shows the supply type.
- **Tests:** a table-driven unit spec (same state, other state, ship-to elsewhere, bill-to-ship-to, SEZ in the same state, missing state); e2e through delivery.
- **Owner:** G4, Q-G4a, Q-G4b.
- **CA:** items 4, 5.

### 2.3 Intra-state and inter-state classification (GST-2)

- **Today:** none.
- **Build:**
  - `supplyType()` returns INTRA when the place of supply equals the supplier's state and the buyer is not SEZ; otherwise INTER;
  - frozen in the invoice snapshot (`supply_type`);
  - shown in the delivery dialog before confirming.
- **Tests:** the same table as 2.2; INTRA never carries IGST and INTER never carries CGST/SGST (invariant 2).
- **Owner:** G4.
- **CA:** item 4.

### 2.4 CGST, SGST and IGST (GST-2)

- **Today:** one `tax` figure per invoice, printed halved.
- **Build:**
  - **per-line heads** (`invoice_items.cgst`, `sgst`, `igst`, `cess` = 0) and **per-invoice totals** (`invoices.cgst_total`, …);
  - **INTRA:** CGST = SGST = round-half-up(taxable × rate_bp ÷ 20000);
  - **INTER:** IGST = round-half-up(taxable × rate_bp ÷ 10000);
  - **existing fields keep their meaning:** `subtotal` = goods taxable value, `tax` = the sum of the heads, `totalAmount` = the total.

  Reports, ageing and ledgers then keep working.
- **Tests:**
  - CGST = SGST on every INTRA line;
  - taxable + heads + round-off = total, exactly in paise;
  - `report-values.e2e` and `intelligence-reconciliation.e2e` unchanged.
- **Owner:** G6.
- **CA:** item 7.

### 2.5 HSN validation (GST-1 field, GST-2 enforcement)

- **Today:** no HSN anywhere.
- **Build:**
  - `products.hsn_code` with the CHECK `^[0-9]{4}([0-9]{2}){0,2}$`, edited with `products.edit` and audited by the master-data hook;
  - `products.taxability` enum;
  - at issue, the product's HSN length must be ≥ `hsn_digits_required` for registered and SEZ buyers, and for B2C buyers when the setting is 6 or more. Otherwise 400 `HSN_REQUIRED`, naming the product;
  - `invoice_items.hsn_code` snapshot.
- **Tests:**
  - each pattern accepted or refused;
  - 4 digits refused at setting 6;
  - B2C without HSN allowed at 4, refused at 6;
  - a later product edit leaves the invoice unchanged.
- **Owner:** G2.
- **CA:** item 1.

### 2.6 Effective-dated tax rates (GST-1 table, GST-2 resolution)

- **Today:**
  - the rate is typed per order (`order-finance.service.ts:237`, default 18);
  - `Company.defaultGstRate` is unused.
- **Build:**
  - a tenant table `gst_rates` (`hsn_prefix`, `rate` in basis points or `numeric(5,2)`, `effective_from DATE`, `note`, `created_by_id`):
    - RLS;
    - `UNIQUE (company_id, hsn_prefix, effective_from)`;
    - an append-only trigger (`BEFORE UPDATE OR DELETE` → raise, as `stock_movements_append_only` does);
    - `GRANT SELECT, INSERT` to `neuraops_app`;
  - resolution picks the longest prefix, then the latest `effective_from` ≤ the invoice date. No row → 400 `GST_RATE_MISSING`. `exempt`/`nil`/`non_gst` → 0;
  - routes: `GET /gst/rates`, `POST /gst/rates` (`settings.edit`, audited `gst_rate.created`), `GET /gst/rates/resolve`;
  - `Order.gstRate` is kept for legacy orders and becomes informational for new ones.
- **Tests:**
  - longest prefix wins;
  - the change-of-rate day boundary (D−1 old, D new) in the company's day, not UTC: the rule must use `dayKey` semantics, as the linker does;
  - missing rate refused;
  - the database owner cannot update or delete a rate;
  - tenant isolation.
- **Owner:** G7, Q-G7a, Q-G7b.
- **CA:** items 8, 9 (rates per HSN are data entry, never hard-coded).

### 2.7 Freight taxation (GST-2)

- **Today:** freight is added after tax, untaxed, on the final delivery's invoice.
- **Build:**
  - `orders.freight_treatment` (`composite` default, `pure_agent`);
  - `invoice_items.line_kind` (`goods`, `freight`);
  - **composite:** a freight line at the goods line's rate, inside the taxable value;
  - **pure agent:** a line outside the taxable value, with no tax. It is hidden until the company enables it, after the CA answers;
  - **T1:** the order value and the cancellation credit use the same module (§1).
- **Tests:**
  - ₹1,000 freight at 18% INTRA → CGST 90 + SGST 90;
  - pure agent → no tax;
  - a partial delivery carries no freight;
  - order value = Σ invoices after full delivery.
- **Owner:** G5, Q-G5a, T1.
- **CA:** item 6.

### 2.8 Decimal calculations and rounding (GST-2)

- **Today:**
  - `double precision` and `round2`;
  - tax on the invoice subtotal.
- **Build:**
  - `ledgers/gst.ts` works in integer paise:
    - quantity and unit price to 4 decimals as scaled integers. Their product is at scale 10⁸ and can exceed 2^53 for large lines, so it is computed with **BigInt**, then rounded half-up to paise;
    - rates in basis points;
    - half-up rounding;
  - stored as `double precision` from paise ÷ 100 (D5 is independent);
  - `taxCalcVersion = 1`;
  - optional rupee round-off (Q-G6a).
- **Tests** (table-driven, from the contract):
  - 100.01 at 18%;
  - 0.25 at 5%;
  - rates 0 / 0.25 / 3 / 5 / 18 / 40;
  - 0.5525 × 1,000;
  - round-off +0.49 / −0.50 / 0;
  - settlement within ₹0.50 still pays.
- **Owner:** G6, Q-G6a.
- **CA:** item 7.

### 2.9 Frozen invoice snapshots (GST-2)

- **Today:** the invoice stores amounts only; parties are read live when printing.
- **Build:**
  - nullable snapshot columns on `invoices` and `invoice_items` (the full list is in contract G3);
  - `invoices.tax_scheme`: `NOT NULL DEFAULT 'legacy_unsplit'`, then `DROP DEFAULT`;
  - triggers:
    - `invoices_issued_immutable` refuses any change except `status`/`updated_at`, and any delete;
    - `invoice_items_immutable` refuses update and delete;

    both are created **after** the column fill and bind the database owner;
  - `invoice.issued` is audited with the snapshot (in the same transaction as `nextInvoiceNumber`).
- **Tests:**
  - edit the company, customer and product after issue → the invoice API and print data are unchanged;
  - `UPDATE invoices SET tax` and `DELETE` as the owner fail; a status change succeeds;
  - legacy invoices are byte-identical before and after the migration (per-row hash, as in the D8 rehearsal);
  - two concurrent deliveries get distinct numbers.
- **Owner:** G3.
- **CA:** items 2, 3.

### 2.10 Correct invoice PDF rendering (GST-3)

- **Today:**
  - the "PDF" is the browser's print of `FinancePages.tsx:325-374`;
  - always CGST + SGST;
  - seller and buyer read live.
- **Build:**
  - split the print view into `InvoicePrint.tsx`, reading **only** the snapshot;
  - INTRA columns (CGST, SGST) or INTER (IGST);
  - an HSN column;
  - place of supply with the state name and code;
  - ship-to block;
  - reverse charge "No";
  - SEZ/LUT endorsement;
  - document title per taxability and registration (tax invoice, bill of supply: CA wording);
  - round-off line;
  - amount in words;
  - for legacy invoices: the current layout plus the note "issued before GST place-of-supply support".
- **Tests:**
  - the browser walkthrough extended with an INTRA and an INTER print;
  - a frontend unit for the head columns, if a test runner is added (none exists today: a known go-live gap).
- **Owner:** none beyond G3/G9.
- **CA:** items 2, 10, 11, 12.

### 2.11 B2C and SEZ support (GST-1, GST-2)

- **Today:** impossible (GSTIN required).
- **Build:**
  - registration types (2.1);
  - `orders.sez_supply` (`with_payment`, `without_payment`), required for SEZ buyers;
  - without payment: IGST 0, LUT reference and endorsement printed, refused when the invoice date is outside the LUT's financial year;
  - overseas: stored, delivery refused with 400 `EXPORT_NOT_SUPPORTED`;
  - B2C: recipient name, address and state always printed.
- **Tests:**
  - B2C intra and inter;
  - SEZ with payment → IGST;
  - SEZ without payment → 0 tax and the endorsement;
  - expired LUT refused;
  - overseas refused;
  - `gstRegistered = false` → no heads.
- **Owner:** G9, Q-G9a, Q-G9b.
- **CA:** items 10, 11.

### 2.12 Historical invoice compatibility (GST-2, GST-3)

- **Today:** 233 invoices on `neuraops`, all single-figure tax.
- **Build:**
  - flag every existing row `legacy_unsplit` (a new column, no amount touched);
  - never recalculate;
  - legacy arithmetic (`invoiceTotals`, `orderVirtuals`) kept for legacy orders;
  - print as issued, with a note;
  - receivables and ageing unchanged.
- **Tests:**
  - per-invoice hashes before and after the migration;
  - receivables, ageing, the 25 report values and stock reconciliation unchanged on a restored copy;
  - an order with legacy deliveries and a later GST_V1 delivery (cut-over across one order, contract §5.5).
- **Owner:** G1 (the default (a) is built in), Q-CUT, T1.
- **CA:** item 14.

---

## 3. CA-dependent decisions

**How M1 stays buildable before the CA answers:** a CA-dependent rule is either a company setting, data, disabled until confirmed, or a fixed rule that the CA confirms before go-live. If the CA disagrees, the change is limited to the place named in the last column.

| CA item | Code element | Handling before the answer | If the CA says otherwise |
|---|---|---|---|
| 1 HSN digits | `hsn_digits_required` | setting (4/6/8), chosen by the Company Admin | change the setting; no code |
| 2 Rule 46 particulars | snapshot columns, print | full list frozen | add a column and print field (additive migration) before go-live |
| 3 Number ≤ 16 characters | prefix check at GST-1 | refuse long prefixes | adjust the check |
| 4 Place of supply | `placeOfSupply()` | contract G4 | change the pure function and its table test |
| 5 Ex-works | `placeOfSupply()` | billing state (Q-G4b) | add a branch and an order flag |
| 6 Freight | `freight_treatment` | composite; pure agent disabled | enable pure agent, or change the freight line's rate |
| 7 Rounding | `ledgers/gst.ts`, `taxCalcVersion` | per line and head, half-up | new `taxCalcVersion = 2`; issued invoices keep version 1 |
| 8 Rate date | rate resolution | invoice date | change the resolution date (pure function) |
| 9 Rates per HSN | `gst_rates` rows | none entered: issue refused (`GST_RATE_MISSING`) | data entry only |
| 10 SEZ, LUT, endorsement | `sez_supply`, print text | endorsement text in one constant | edit the constant |
| 11 Document titles | print | titles in one constant per case | edit the constants |
| 12 Reverse charge | snapshot `reverse_charge = false` | always "No" | add a per-line flag (new slice) |
| 13 State list | `gst-states.ts` | GST portal list incl. 26 and 97 | edit the list and its unit test |
| 14 Legacy invoices | `tax_scheme = legacy_unsplit` | kept as issued | G1 (b)/(c) in GST-5 |
| 15 E-invoicing | none in M1 | out of scope | **go-live blocked for B2B** until G10 is built |
| 16 ITC on stock losses | A11-R register | flag text | text only |

---

## 4. Order of work once approved

| Step | Content | Gate to pass |
|---|---|---|
| GST-1a | Migration part 1 (masters, `gst_rates`, `customer_addresses`), state list, GSTIN check, company/customer/product DTOs and screens, completeness page | unit + e2e on `neuraops_test`; route-access picks up new routes automatically |
| GST-1b | Rate schedule screens and resolution preview | as above |
| GST-2a | `ledgers/gst.ts` pure module + table-driven spec (no wiring) | unit |
| GST-2b | Snapshot columns, `tax_scheme`, triggers, delivery path, the **six T1 sites** moved to the module | e2e: immutability as the owner, legacy hashes, report values unchanged |
| GST-3 | `InvoicePrint.tsx` from the snapshot | browser walkthrough with INTRA and INTER prints |
| Rehearsal | Migration on a restored copy (`neuraops_demo_oi` or a post-Stage-A copy of `neuraops`): invoices hashed, receivables, ageing, 25 reports, reconciliation identical; forced-failure test; down-script tested on the scratch copy only | before asking to apply to `neuraops` |

**Migrations:**
- **one migration** in the contract, which may be written as one file per slice if the owner prefers smaller rollbacks;
- **always after the 7 D8 migrations**;
- if A11-R is built first, rehearsed on top of it.

**Not touched before approval:** `invoiceTotals`, `orderVirtuals`, `receivables.ts`, `FinancePages.tsx`, `schema.prisma` invoice models, any migration.

---

## 5. Readiness verdict

| Area | Ready? | What is missing |
|---|---|---|
| Specification | Yes, with T1 added | Owner approval of G2–G7, G9; answers to Q-G4a…Q-CUT and T1 |
| Code baseline | Yes | — (verified unchanged since `0f85ec6`) |
| Test baseline | Yes | unit 272/272, e2e 379/379 on 2026-11-28; `report-values.e2e` holds 15 hand-checked reports for regression |
| Migration path | Yes, after Stage A | D8-A for applying to `neuraops`; building and testing do not need it |
| Go-live | No | CA items 1–15 in writing; G10 answer (turnover); master data complete; Q-CUT date |

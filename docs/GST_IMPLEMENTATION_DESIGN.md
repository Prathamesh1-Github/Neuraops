# GST invoice correctness — implementation design

**Status (2026-11-26): design only. No tax behaviour has been changed.** Implementation waits for the owner's approval of the decisions in [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md) (G1–G10) and of the scope in §7.

**Inputs:**
- the code on `feature/operations-intelligence` (commit `7d0054f`);
- the capability audit finding **A1** (`docs/CAPABILITY_AUDIT_2026-11-26.md` #25);
- public GST sources, checked on 2026-11-26 (§3).

**The company's chartered accountant must confirm the legal points before go-live.** This document is an engineering design, not tax advice.

## 1. How invoicing works today (inspected in code)

| Part | Where | What it does |
|---|---|---|
| Company GST details | `Company.gstin` (optional; validated against `GSTIN_PATTERN` in `company-admin.dto.ts`), `state` (free text), `gstRegistered`, `defaultGstRate` | `gstRegistered` and `defaultGstRate` are stored and shown in settings, but **no invoicing code reads them** |
| Customer GST details | `BusinessCustomer.gstNumber` (**required**, unique per company), `companyAddress` (free text) | **No state or state code.** An unregistered customer (B2C) cannot be created, because GSTIN is required |
| Product tax | — | **No HSN code and no tax rate on the product** |
| Tax rate | `Order.gstRate` (default 18, one rate per order) | Applies to the whole order |
| Invoice creation | `OrderFinanceService.deliver()` (`orders/order-finance.service.ts`) | One invoice per delivery, numbered by `nextInvoiceNumber`, with `invoiceTotals()` (`orders/order.model.ts:552`): `subtotal = Σ round2(qty × price)`; `tax = round2(subtotal × rate%)`; `total = subtotal + tax + deliveryCost` |
| Invoice storage | `Invoice`: `subtotal`, `taxRate`, `tax` (one figure), `deliveryCost`, `totalAmount`, status, dates. `InvoiceItem`: product, qty, unit price, line total | **No CGST/SGST/IGST split, no place of supply, no HSN, no taxable value per line, no copy of the seller or buyer details** |
| Printed invoice | `Frontend/src/pages/FinancePages.tsx:330-374` | Always prints `CGST rate/2` and `SGST rate/2` (each `tax ÷ 2`) and "Intra-state supply — GST split equally between CGST and SGST". **The seller block comes from the current company profile and the buyer block from the current customer record** |
| Freight | `Order.deliveryCost` | Added to the final invoice **after** tax (untaxed) |
| Credit notes | `OrderCreditNote`: amount, reason (Cancellation, Return, Rate Difference, Quality Issue), status | Reduce the receivable. **No credit-note number, no link to an invoice, no tax split.** No debit notes |
| Invoice status | `InvoicesService.updateStatus()` | Paid only when settled; Cancelled/Draft refused (D7); audited |
| Invoice numbering | `invoicePrefixFor()` (`database/numbering.ts:73`) | `PREFIX-2026-0001` (calendar) or `PREFIX-2026-27-0001` (financial year). With the default prefix `INV`, the financial-year form is exactly 16 characters |
| Ledger | `SalesLedger` total = order value including GST; receivable = invoiced − received − credits (`ledgers/receivables.ts`) | Tax is not separated in the ledger |
| Reports | sales performance and profitability use invoice values **excluding GST** | No report by tax head or by HSN |
| Tests | `integrity.e2e` (numbering, status rules); `numbering.spec`; `order.model.spec` | Nothing tests tax type, place of supply or HSN, because none exists |
| Existing invoices | demo DB: about 233 invoices across 2 companies [DOC, `Memory.md` §11]; production data unknown | All are stored as one tax figure and printed as intra-state |

## 2. Defects and gaps found

1. **Wrong tax type for inter-state supply.** Every invoice prints CGST + SGST. An inter-state supply needs IGST (A1).
2. **No place of supply.** Inter-state invoices must state it with the State name (Rule 46). There is no customer state to derive it from.
3. **No HSN** on products or invoice lines.
4. **The tax split is not stored.** It is calculated when printing (`tax ÷ 2`). An odd paise of tax splits into half-paise.
5. **No snapshot.** Editing the company profile or a customer later changes how old invoices print, including the GSTIN and address.
6. **Freight is untaxed.** Freight charged by the supplier as part of the supply is normally part of the taxable value (decision G5).
7. **Credit notes are not GST documents.** They have no number, no invoice reference and no tax reversal.
8. **B2C is impossible** (the customer GSTIN is required), and the company's `gstRegistered = false` (a bill of supply) is ignored.
9. **Settings are ignored:** `defaultGstRate` is unused (orders default to 18), and an invoice prefix longer than 3 characters breaks the 16-character limit with the financial-year format.

## 3. Rules the design relies on (checked 2026-11-26; CA to confirm)

| Rule | Source | Note |
|---|---|---|
| Tax invoice particulars: supplier and recipient GSTIN, name and address; number (≤ 16 characters, unique per financial year); date; HSN; description; quantity and unit; taxable value; rate and amount of CGST/SGST/IGST/cess shown separately; place of supply with State name for inter-state supply; reverse charge | [CGST Rule 46 (CBIC)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html); [Circular 90/09/2019-GST](https://gstcouncil.gov.in/sites/default/files/2024-06/circular-cgst-90.pdf) | The rule has been amended several times. Check the current text |
| Intra-state supply → CGST + SGST; inter-state → IGST; the place of supply of goods is where their movement ends (IGST Act s.10) | Circular 90/09/2019; IGST Act s.10 | Bill-to-ship-to has its own rule (s.10(1)(b)), so it is a decision (G4) |
| HSN digits on invoices from 1 April 2021: **4 digits** if aggregate turnover in the preceding year is up to ₹5 crore; **6 digits** above ₹5 crore. Up to ₹5 crore, HSN may be omitted on B2C supplies | [Notification 78/2020-Central Tax](https://www.gstcouncil.gov.in/sites/default/files/2024-05/notfctn-78-central-tax-english-2020.pdf); [CBIC press release](https://pib.gov.in/PressReleasePage.aspx?PRID=1708713) | It depends on the company's turnover, so it **must not be hard-coded** (G2) |
| Credit notes (s.34): issued against the original invoice(s), declared by 30 November after the financial year or the annual return, whichever is earlier (Finance Act 2022) | [CGST s.34 (CBIC)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html); [PIB on the 2022 changes](https://gstcouncil.gov.in/sites/default/files/2024-02/pib1865179.pdf) | **s.34 was substituted from 1 October 2025.** Re-read the current text before fixing any time limit in code |
| E-invoicing (IRN) for B2B when aggregate turnover exceeds ₹5 crore in any year since 2017-18 (from 1 August 2023) | Notification 10/2023-Central Tax (secondary summaries) | Out of scope for the first milestone (G10) |

Plastics packaging is generally classified under HSN 3923 (articles for the conveyance or packing of goods, of plastics, e.g. preforms, caps and closures). The rate and exact sub-heading are the company's classification, entered per product. They are not built into the code.

## 4. Target design

### 4.1 Master data (additive)

**Company:**
- `stateCode`: two digits, derived from the GSTIN's first two digits when a GSTIN exists, otherwise chosen from the state list. The GSTIN and the state must agree.
- `hsnDigitsRequired`: 4, 6 or 8, set by the Company Admin from the company's turnover (G2).
- Use the existing `gstRegistered`: false → bill of supply, no tax (G9).

**Customer:**
- `registrationType`: registered, unregistered, SEZ, overseas;
- `gstNumber` optional unless registered (the GSTIN's state code must match the billing state);
- `billingStateCode`;
- optional ship-to addresses, each with a state code.

**Product:**
- `hsnCode` (4/6/8 digits, numeric);
- `gstRate` (0, 0.25, 3, 5, 12, 18, 28, …, from an allowed list);
- `taxability`: taxable, exempt, nil-rated or non-GST.

**Reference data:** a static list of GST state codes, in code with a unit test.

### 4.2 Classification and calculation (server only, pure functions in `ledgers/gst.ts`)

1. **Supplier state:** the company's `stateCode`.
2. **Place of supply:** the order's ship-to state, or the billing state when no ship-to is given. G4 decides bill-to-ship-to.
3. **Supply type:** INTRA if the place of supply equals the supplier state, otherwise INTER. SEZ is always INTER (with or without payment, G9).
4. **Per line:**
   - taxable value = round2(qty × unit price) (± line discount later);
   - rate = the line's rate (snapshot);
   - INTRA: CGST = SGST = round2(taxable × rate ÷ 2 ÷ 100);
   - INTER: IGST = round2(taxable × rate ÷ 100).
5. **Freight**, per G5: by default a taxable line at the rate of the principal supply.
6. **Invoice totals** are the sums of the lines per tax head. An optional round-off line to the rupee follows G6.
7. **Arithmetic** is done in integer paise inside the function, so the result does not depend on D5 (`double precision` storage).

The function is versioned (`taxCalcVersion`, starting at 1) and stored on the invoice, as FMEA and 5S store their method version.

### 4.3 Invoice snapshot (additive schema; RLS and composite FKs as usual)

**`invoices` gets:**
- seller name, address, GSTIN and state code;
- buyer name, billing address, GSTIN, state code and registration type;
- ship-to address and state;
- `placeOfSupplyStateCode`, `supplyType` (INTRA / INTER);
- `reverseCharge` (default false);
- `taxableValue`, `cgstAmount`, `sgstAmount`, `igstAmount`, `cessAmount`, `roundOff`;
- `taxCalcVersion`;
- `taxScheme` (`LEGACY_UNSPLIT` for invoices issued before the change, `GST_V1` after).

**`invoice_items` gets:**
- HSN, description, unit;
- taxable value, rate;
- CGST, SGST, IGST and cess amounts.

**A database trigger keeps an issued invoice's tax and party fields immutable.** Only status and payment-related fields can change. Corrections are made with credit or debit notes.

### 4.4 Credit and debit notes as documents

- A new `tax_credit_notes` table (and `tax_debit_notes`, or one table with a type):
  - its own number series (`nextNumber`, prefix per G8);
  - original invoice(s);
  - reason;
  - per-line taxable value and tax heads, using the **original invoice's** supply type and rates;
  - totals;
  - issue date;
  - status.
- The existing `OrderCreditNote` (receivable effect) links to it.
- Which reasons create a GST credit note is G8. For example, a **Cancellation** of an undelivered quantity is not a supply and gives no tax credit note.
- Debit notes (upward price revision) are new.
- Each note is audited (`credit_note.issued`, `debit_note.issued`).

### 4.5 Printing

- The invoice prints **only from its snapshot**.
- Layout:
  - INTRA shows CGST and SGST;
  - INTER shows IGST;
  - an HSN column, place of supply with the State name, reverse charge, taxable value and tax per head, round-off, amount in words.
- A bill of supply is printed when the company is not registered.
- Legacy invoices print as they were issued, with a note "issued before GST place-of-supply support". The print path must never re-derive their tax type (G1).

### 4.6 Ledger, receivables and reports

- The receivable stays on invoice totals including GST, so there is **no change to receivables or ageing**.
- New reports:
  - sales by tax head and place of supply;
  - an HSN-wise summary (input to GSTR-1 Table 12).
- Existing reports keep using the ex-GST value (`taxableValue`; for legacy invoices `subtotal`). Their figures do not change.

### 4.7 Audit, tenancy, permissions

- `invoice.issued` is audited with the tax snapshot. Changes to the company GST profile, customer GST details and product HSN/rate are already audited by the master-data hook added for A5 (`customer.updated`, `product.updated` with old and new values).
- New tables are tenant models (RLS, composite FKs, `tenant-models.ts`).
- No new permissions are needed for issuing invoices (deliveries already need `sales.edit`). Credit/debit notes use `sales.edit`; G8 may decide on a separate permission.

## 5. Database and migration impact

- **One additive migration**: nullable columns on `invoices`, `invoice_items`, `companies`, `business_customers`, `products`; new note tables; triggers.
  - Existing invoices get `taxScheme = LEGACY_UNSPLIT`.
  - **No existing amount is rewritten.**
- `BusinessCustomer.gstNumber` becomes nullable (a relaxation; the unique index stays, and PostgreSQL allows multiple NULLs).
- **Order on the dev DB:** after the 7 pending D8 migrations (Stage A). It needs its own backup and approval. Nothing is applied to `neuraops` without the owner's approval.
- **Data the owner must supply before go-live:**
  - the company state code;
  - the customer billing states (a one-off form or import);
  - product HSN codes and rates.

  Until these are filled in, new invoices are refused with a clear message, rather than printed wrong.

## 6. Tests (each slice; e2e on PostgreSQL)

- Intra-state → CGST = SGST = half the tax, paise-exact (e.g. odd paise).
- Inter-state → IGST only. SEZ → INTER.
- Rates 0/5/12/18/28 mixed on one invoice.
- Freight per G5. Round-off per G6.
- Snapshot: editing the customer, company or product after issue changes nothing on the invoice (API and print data).
- An issued invoice's tax fields cannot be updated (DB trigger, also for the owner).
- Legacy invoices are unchanged byte for byte. Receivables, ageing and every report figure are unchanged for existing data (checksums as in the D8 rehearsal).
- Credit note: references the invoice, reverses tax under the original heads, cannot exceed the invoice; time-limit warning per G8.
- HSN required per the company's digits setting; B2C rule per G2.
- Tenant isolation of the new tables; concurrency of numbering (existing advisory lock).

## 7. Proposed slices (each a vertical slice)

| # | Slice | Size | Needs |
|---|---|---|---|
| GST-1 | State codes, company and customer GST profile (registration type, billing state, ship-to), product HSN/rate/taxability; validation; screens; data-completeness check | M | G2, G4, G7, G9 |
| GST-2 | Calculation module + invoice snapshot + immutability trigger; `deliver()` issues GST invoices; legacy flag | M | G1, G3, G5, G6 |
| GST-3 | Printed invoice and bill of supply from the snapshot | S | GST-2 |
| GST-4 | Credit and debit notes as GST documents | M | G8 |
| GST-5 | History per G1 (review list for inter-state legacy invoices; any correction workflow the owner approves) | S–M | G1 |
| GST-6 | Tax reports (by head, place of supply, HSN summary) | S | GST-2 |
| later | E-invoice (IRN/QR), e-way bill, GSTR-1 export | L | G10, Q2 |

**Recommended first milestone:** GST-1 + GST-2 + GST-3 (new invoices correct and immutable). GST-4 follows directly.

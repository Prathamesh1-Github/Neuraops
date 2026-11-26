# GST milestone 1 — decision closure and implementation contract

**Status (2026-11-26): proposed. Nothing here is approved or implemented.** No tax behaviour, schema or invoice has changed. Implementation starts only after the owner approves:
- the decisions in §2 (G2, G3, G4, G5, G6, G7, G9) and the new questions in §3;
- the migration plan in §6.

**Legal points are not settled here.** Every rule that depends on GST law is marked **[CA]**. The company's chartered accountant must confirm it before go-live (checklist in §7). This is an engineering contract, not tax advice.

**Inputs:**
- [GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md): how invoicing works today, the nine defects, the target design;
- [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md): options and recommendations for G1–G10;
- the code at `0f85ec6`, re-read for this contract (§1).

**Scope of milestone 1:** GST-1 (masters), GST-2 (calculation, snapshot, immutability, legacy flag) and GST-3 (printing). **Not in scope:**
- credit and debit notes as GST documents (GST-4, G8);
- correcting historical invoices (GST-5, G1; the safe default "keep as issued" applies);
- tax reports and the HSN summary (GST-6);
- e-invoice/IRN, e-way bill, GSTR-1 export (G10).

---

## 1. Facts re-checked in the code (2026-11-26)

| Fact | Where | Consequence for M1 |
|---|---|---|
| Invoices are only ever **updated for `status`** (`invoices.service.ts:139`, `order-finance.service.ts:197`). No route deletes an invoice; the foreign keys from invoices are `Restrict` | `ledgers/`, `orders/` | An immutability trigger on every invoice (legacy included) breaks no existing path. A test must prove it |
| `invoiceTotals()`: line = `round2(qty × price)`; tax = `round2(subtotal × rate%)`; total = subtotal + tax + freight | `orders/order.model.ts:552` | Kept unchanged for legacy invoices. New invoices use a new module |
| Freight (`Order.deliveryCost`) is charged on the **final** delivery's invoice only, untaxed | `order-finance.service.ts:521-524` | G5 changes its tax, not when it is charged |
| The sales-ledger order value is `undelivered × price × (1 + rate%) + freight` | `order-finance.service.ts:593` | It must use the same tax module, or the order book and the invoices disagree |
| One product per order (`Order.productId`, `gstRate`, `sellingPrice`) | `Order` | Each M1 invoice has one goods line (+ a freight line). Multi-line orders are Q3 |
| `Company`: `gstin` (pattern-checked), `state` (free text), `gstRegistered`, `defaultGstRate` (unused), `invoiceNumberPadding`. Edited with `settings.edit` | `company-admin/` | New fields go on `Company`, behind `settings.edit` |
| `BusinessCustomer.gstNumber` is **required** and unique per company; there is **no state** | `customers/` | B2C is impossible today. A billing state is needed for every customer |
| `Product` has **no HSN and no rate** | `products/` | New fields |
| The printed invoice is the browser's print of `FinancePages.tsx:325-374`: always "CGST rate/2" and "SGST rate/2", seller from today's company profile, buyer from today's customer record | `Frontend/src/pages/FinancePages.tsx` | "PDF" = print to PDF. GST-3 rewrites this view to print from the snapshot |
| Money is `double precision`; `round2` and the ₹0.50 settle tolerance | `CLAUDE.md`, D5 | New amounts stay `double precision` (legacy parity). The calculation is done in integer paise, so each stored amount is an exact 2-decimal value |

---

## 2. Final GST decision table

**What "final proposed rule" means here:** the rule the implementation will follow **if the owner approves it**. Where a rule needs a business fact only the owner has, it is listed as an open question in §3 rather than assumed.

### Summary

| # | Decision | Final proposed rule | Owner | CA |
|---|---|---|---|---|
| G2 | HSN digits | Company setting `hsnDigitsRequired` (4, 6 or 8), set by the Company Admin from the previous year's turnover. Products carry a numeric HSN of 4, 6 or 8 digits. An invoice is refused if its product's HSN is shorter than the setting. B2C lines may omit HSN only when the setting is 4 | approve | confirm the thresholds |
| G3 | Snapshot | Every new invoice freezes parties, addresses, GSTINs, state codes, place of supply, supply type, HSN, description, unit, rate, taxable value and tax per head, per line and in total, plus the calculation version. A database trigger refuses any change to an issued invoice except its status | approve | confirm the particulars (Rule 46) |
| G4 | Place of supply | Bill-to-ship-to per s.10(1)(b) when the buyer instructs delivery to a third party; otherwise the ship-to state; otherwise the billing state. SEZ is always inter-state. INTRA if the place of supply equals the company's state, else INTER | approve; answer Q-G4a, Q-G4b | confirm, including ex-works |
| G5 | Freight | Default: freight on the invoice is part of the taxable value of a composite supply, taxed at the goods' rate, on its own line. "Pure agent" (outside the taxable value) is selectable per order only after the CA confirms the conditions | approve; answer Q-G5a | confirm composite vs pure agent |
| G6 | Rounding | Integer paise. Line taxable value rounded half-up to the paise. Each tax head per line rounded half-up to the paise: CGST and SGST are each computed at rate ÷ 2 (so they are equal), IGST at the full rate. Invoice totals are sums of lines. An optional round-off line to the nearest rupee, off by default, set per company | approve; choose round-off | confirm |
| G7 | Tax rate | The rate is not typed per order any more. It is resolved at invoice issue from a company **rate schedule** keyed by HSN, with an effective-from date, for the invoice date. It is copied onto the invoice line and frozen | approve; answer Q-G7a, Q-G7b | confirm the date rule (s.12/s.14) and current rates |
| G9 | B2C, SEZ, exempt, unregistered company | Customers are registered, unregistered (B2C), SEZ unit/developer, or overseas. M1 invoices registered, unregistered and SEZ (with IGST, or without payment under an LUT). Overseas is modelled but refused in M1. Products are taxable, exempt, nil-rated or non-GST. A company that is not GST-registered issues invoices without tax | approve; answer Q-G9a, Q-G9b | confirm endorsements and document titles |

### G2 — Configurable HSN digit requirements

- **Final proposed rule:**
  - The Company Admin sets `hsnDigitsRequired` to **4** (aggregate turnover in the preceding financial year up to ₹5 crore) or **6** (above ₹5 crore). **8** is allowed if the company chooses to print full tariff codes. NeuraOps does not know the turnover, so it does not decide this itself. **[CA]** Notification 78/2020-Central Tax.
  - `Product.hsnCode`: digits only, length 4, 6 or 8. Two-digit chapters are refused.
  - When an invoice is issued, the product's HSN must have at least `hsnDigitsRequired` digits:
    - for registered and SEZ buyers;
    - for unregistered (B2C) buyers only when the setting is 6 or more. **[CA]** Up to ₹5 crore, HSN may be omitted on B2C invoices.
  - If the product has no HSN, or a shorter one than required, the invoice is refused with a message naming the product. It is never printed incomplete.
  - The freight line has no HSN of its own: it follows the goods (composite supply). **[CA]**
- **Database impact:**
  - `companies.hsn_digits_required SMALLINT NULL CHECK (IN (4,6,8))`;
  - `products.hsn_code TEXT NULL CHECK (~ '^[0-9]{4}([0-9]{2}){0,2}$')`;
  - `invoice_items.hsn_code TEXT NULL` (snapshot).
- **API impact:**
  - `PUT /company` accepts `hsnDigitsRequired` (`settings.edit`);
  - `/product` create and update accept `hsnCode` (`products.edit`, audited by the master-data hook as `product.updated`);
  - delivery (`PUT /orders/deliver/:id`) returns 400 `HSN_REQUIRED` with the product.
- **UI impact:**
  - a company settings field with help text on the turnover rule;
  - a product form field;
  - a "GST data completeness" list of products without HSN (GST-1).
- **Test scenarios:**
  - each HSN pattern accepted or refused;
  - a 4-digit HSN refused for a registered buyer when the setting is 6;
  - a B2C line with no HSN allowed at 4 and refused at 6;
  - the HSN is snapshotted, so editing the product later leaves the invoice unchanged;
  - an HSN edit is audited.
- **Dependencies:** none. It is a prerequisite of G7 (the rate schedule is keyed by HSN).

### G3 — Immutable invoice snapshots

- **Final proposed rule:**
  - **What is frozen at issue (invoice):**
    - the seller's legal name, address, GSTIN and state code;
    - the buyer's name, billing address, GSTIN (or none), state code and registration type;
    - the ship-to name, address and state code (if any);
    - place of supply (state code and name), supply type (INTRA/INTER), reverse charge (always "No" in M1), SEZ mode and LUT reference;
    - per head: taxable value, CGST, SGST, IGST, cess (0 in M1);
    - round-off, total;
    - `taxScheme = GST_V1`, `taxCalcVersion = 1`.
  - **Per line:** kind (goods or freight), description, HSN, unit, quantity, unit price, taxable value, rate, and CGST/SGST/IGST/cess amounts.
  - **After issue,** only `status` (and `updatedAt`) may change. This applies to every invoice, legacy invoices included: no code path changes anything else today (§1). Deletion is refused.
  - **Corrections** are made only with credit or debit notes (GST-4).
  - Legacy invoices keep their stored figures. They are flagged `LEGACY_UNSPLIT` and printed as issued (G1 default).
- **Database impact (additive):**
  - nullable snapshot columns on `invoices` and `invoice_items`;
  - `invoices.tax_scheme` enum (`legacy_unsplit`, `gst_v1`) `NOT NULL`. Existing rows are set to `legacy_unsplit` by the migration (a new column, not a rewrite of any amount). The default is then dropped, so new code must set it explicitly;
  - triggers `invoices_issued_immutable` (`BEFORE UPDATE`: refuse any change except `status` and `updated_at`; `BEFORE DELETE`: refuse) and `invoice_items_immutable` (`BEFORE UPDATE OR DELETE`: refuse). The triggers apply to the database owner too, as the stock-movement and audit-log triggers do.
- **API impact:**
  - invoice responses gain a `gst` block (snapshot) and `taxScheme`;
  - existing fields (`subtotal`, `tax`, `taxRate`, `totalAmount`) keep their meaning for every invoice: `subtotal` = goods taxable value; `tax` = sum of heads; `taxRate` = the goods line's rate;
  - no new route.
- **UI impact:** the printed invoice reads only the snapshot (GST-3). Nothing on screen edits an issued invoice.
- **Test scenarios:**
  - after issue, edit the company profile, the customer (name, GSTIN, state, address) and the product (name, HSN): the invoice API and the print data are unchanged;
  - `UPDATE invoices SET tax = …` and `DELETE` as the database owner both fail; a status change succeeds;
  - legacy invoices are byte-identical before and after the migration (checksum per row, as in the D8 rehearsal).
- **Dependencies:** G6 (amounts), G4 (place of supply), G9 (registration type). It blocks GST-3.

### G4 — Place-of-supply logic

- **Final proposed rule** (pure function, `ledgers/gst.ts`):
  1. **Supplier state** = `Company.stateCode`. It is required for issuing invoices. It must equal the first two digits of the company's GSTIN when one exists.
  2. **Place of supply:**
     - **SEZ buyer** → the supply is inter-state whatever the states (IGST Act s.7(5)(b)). **[CA]**
     - **Delivered to a third party on the buyer's instruction** (bill-to-ship-to, s.10(1)(b)) → the buyer's billing state. **[CA]**
     - **A ship-to address** (goods delivered elsewhere for the buyer) → the ship-to state (s.10(1)(a), where the movement ends). **[CA]**
     - **Otherwise** → the buyer's billing state.
  3. **Supply type:** INTRA when the place of supply equals the supplier state and the buyer is not SEZ; otherwise INTER.
  4. **State codes** come from a static list in code: GST state codes as published on the GST portal, with a unit test. It includes 97 (Other Territory) and the current code for Dadra and Nagar Haveli and Daman and Diu (26). **[CA]** to confirm the list.
  5. **Ex-works** (the buyer collects at the plant) is **not decided**: see Q-G4b. Until it is answered, M1 treats a collection like a delivery to the billing state.
- **Database impact:**
  - `companies.state_code CHAR(2) NULL`;
  - `business_customers.billing_state_code CHAR(2) NULL`;
  - optional `customer_addresses` table (tenant model, RLS, composite FKs): name, address, state code;
  - `orders.ship_to_address_id` (nullable), `orders.ship_to_third_party BOOLEAN NOT NULL DEFAULT false`;
  - invoice snapshot columns (G3).
- **API impact:**
  - the company, customer and order DTOs gain the fields;
  - delivery refuses issue (400 `GST_PROFILE_INCOMPLETE`) when the company state or the customer's billing state is missing;
  - `POST /orders/deliver/:id/preview` (new, read-only) or the existing order view shows the supply type before issue.
- **UI impact:**
  - a state picker on the company settings, customer form and ship-to addresses;
  - the order form gains a ship-to address and a "deliver to a third party on the buyer's instruction" checkbox;
  - the delivery dialog shows "Intra-state (CGST + SGST)" or "Inter-state (IGST)" before confirming.
- **Test scenarios:**
  - same state → INTRA; different state → INTER;
  - ship-to in another state → INTER;
  - bill-to-ship-to with ship-to elsewhere → the billing state decides;
  - SEZ in the same state → INTER;
  - a company GSTIN whose code differs from its state → refused;
  - a missing state → refused with a message;
  - state-list unit test.
- **Dependencies:** G9 (registration types); Q-G4a, Q-G4b. It blocks GST-2.

### G5 — Freight taxation

- **Final proposed rule:**
  - **`freightTreatment` per order: `COMPOSITE` (default) or `PURE_AGENT`.**
    - `COMPOSITE`: freight is a separate invoice line of kind `freight`. Its taxable value is the freight amount and its rate is the goods line's rate (principal supply, CGST s.8(a)). It is in the invoice's taxable value. **[CA]**
    - `PURE_AGENT`: a line outside the taxable value, with no tax, shown below the tax summary as "Reimbursement (pure agent)". It is selectable only after the CA confirms the Rule 33 conditions for the company. **[CA]**
  - **Freight stays tax-exclusive** (the amount entered is before GST, as today). It is still charged on the final delivery's invoice, as today.
  - **Open orders at go-live:** see Q-G5a.
- **Database impact:** `orders.freight_treatment` enum (`composite`, `pure_agent`), `NULL` on existing orders; `invoice_items.line_kind` (`goods`, `freight`).
- **API impact:**
  - order create and update accept `freightTreatment`;
  - the order value in the sales ledger (`order-finance.service.ts:593`) uses the same tax module, so the order book includes tax on freight;
  - responses show the freight line and its tax.
- **UI impact:** an order form selector (pure agent hidden until the company enables it); a freight line on the invoice print.
- **Test scenarios:**
  - an intra-state invoice with ₹1,000 freight at 18% → CGST 90 + SGST 90 on the freight line;
  - the same as pure agent → no tax, total +1,000;
  - a partial delivery carries no freight, the final one does;
  - the sales-ledger order value equals the sum of the invoices once fully delivered.
- **Dependencies:** G6, G7 (freight takes the goods' rate); Q-G5a. It blocks GST-2.

### G6 — Decimal precision and rounding

- **Final proposed rule** (pure functions; integer paise; `taxCalcVersion = 1`):
  - **Unit price** is read to 4 decimals and **quantity** to 4 decimals, both as scaled integers. This avoids `1.005 × 100 = 100.4999…`.
  - **Line taxable value (paise)** = qty × price, rounded **half-up** to the paise.
  - **Rates** are held in basis points (18% = 1800, 0.25% = 25).
  - **INTRA:**
    - CGST = round-half-up(taxable × rate_bp ÷ 20000);
    - SGST = the same figure, so the two are always equal.
  - **INTER:** IGST = round-half-up(taxable × rate_bp ÷ 10000).
  - **Totals:**
    - taxable value = Σ lines;
    - each head = Σ lines;
    - total = taxable + heads (+ round-off).
    - Tax is **not** recomputed on the invoice total. An INTRA invoice may therefore differ by one paisa from "total × rate": this is accepted and documented. **[CA]**
  - **Round-off** (company setting, `none` by default, or `nearest_rupee`): the total is rounded half-up to the rupee; the difference (−0.50 to +0.49) is a separate printed line and is part of the receivable. **[CA]** s.170 on rounding.
  - **Storage:** amounts are `double precision`, written from paise ÷ 100 (legacy parity, D5). Comparisons keep the ₹0.50 settle tolerance.
  - **Legacy invoices** keep the old `invoiceTotals` arithmetic and are never recalculated.
- **Database impact:** `companies.invoice_round_off` enum (`none`, `nearest_rupee`) `DEFAULT 'none'`; `invoices.round_off`, `invoices.tax_calc_version`; per-head amount columns (G3).
- **API impact:** none beyond the snapshot fields. The form preview calls the server calculation; there is no second implementation in the browser (`CLAUDE.md`: calculations live on the server).
- **UI impact:** the round-off line on the print; the setting in company settings.
- **Test scenarios** (unit, table-driven, plus one e2e per case):
  - odd paise: taxable 100.01 at 18% INTRA → CGST 9.00 (9.0009), SGST 9.00, total 118.01;
  - half-paise rounding: taxable 0.25 at 5% INTRA → 0.00625 → 0.01 each;
  - rates 0, 0.25, 3, 5, 18 and 40 on one company;
  - price 0.5525 × 1,000 = 552.50 exactly;
  - round-off at +0.49, −0.50 and 0;
  - the receivable equals the rounded total; settlement within ₹0.50 still marks the invoice paid.
- **Dependencies:** none. D5 (`numeric` money) stays independent. It blocks GST-2.

### G7 — Effective-dated tax rates

- **Final proposed rule:**
  - **Rate schedule:** a new company-level table `gst_rates` with HSN prefix, rate, effective-from date, an optional note, and who created it. Rows are **append-only**: a rate change is a new row with a later date, never an edit.
  - **Resolution,** when the invoice is issued:
    1. take the product's HSN;
    2. among rows whose HSN is a prefix of it (e.g. `3923` matches `39233090`), use the **longest** prefix;
    3. within that prefix, use the row with the latest effective-from on or before the **invoice date**.
    - No row → issue refused (`GST_RATE_MISSING`).
    - Taxability `exempt`, `nil` or `non_gst` → rate 0 without a schedule lookup.
  - **Why the invoice date:** for goods, the time of supply is generally the date of invoice (CGST s.12). Rate changes between order and supply follow s.14, with cases that depend on payment dates. **[CA]**
  - **Orders:**
    - `Order.gstRate` stops being typed for new orders. The order form shows the rate that would apply today, for the quote only.
    - The rate actually used is the one at invoice issue.
    - If it differs from the order's displayed rate, the delivery dialog warns before issuing.
  - **Allowed rates are not hard-coded:** the schedule accepts any rate between 0 and 100 with at most 2 decimals. **[CA]** The GST rate structure was rationalised from 22 September 2025 (56th GST Council). The CA confirms the current rate for each HSN the company uses; NeuraOps carries no built-in rate table.
  - `Company.defaultGstRate` is not used for invoicing; it only pre-fills a new schedule row. (Today it is unused.)
- **Database impact:**
  - new tenant table `gst_rates`: `company_id`, `hsn_prefix`, `rate`, `effective_from DATE`, `note`, `created_at`, `created_by_id`. RLS, composite FK, `UNIQUE (company_id, hsn_prefix, effective_from)`, append-only trigger, listed in `tenant-models.ts`;
  - `products.taxability` enum `DEFAULT 'taxable'`.
- **API impact:**
  - `GET /gst/rates` (`settings.view`);
  - `POST /gst/rates` (`settings.edit`, audited as `gst_rate.created`);
  - `GET /gst/rates/resolve?productId&date` (read-only preview).
  - No update or delete route.
- **UI impact:**
  - a "GST rates" page in company settings: the list by HSN with history, and "add a rate from a date";
  - the product form shows the resolved rate;
  - the order form shows it as information.
- **Test scenarios:**
  - longest prefix wins (`3923` 18% vs `392330` 5%);
  - a rate change on day D: an invoice on D−1 uses the old rate, on D the new one;
  - a missing rate → refused;
  - exempt → 0;
  - schedule rows cannot be updated or deleted, even by the owner;
  - tenant isolation of `gst_rates`;
  - creating a rate is audited.
- **Dependencies:** G2 (HSN on products); Q-G7a, Q-G7b. It blocks GST-2.

### G9 — B2C and SEZ support

- **Final proposed rule:**
  - **`BusinessCustomer.registrationType`:**

    | Type | GSTIN | Billing state | Supply |
    |---|---|---|---|
    | `REGISTERED` | required; its first two digits must equal the billing state | required | INTRA/INTER per G4 |
    | `UNREGISTERED` (B2C) | must be empty | required | per G4. **[CA]** The name, address and state of the recipient are printed when the taxable value is ₹50,000 or more (Rule 46); NeuraOps always prints them |
    | `SEZ_UNIT` / `SEZ_DEVELOPER` | required | required | always INTER. The order chooses `sezSupply`:<br>• `WITH_PAYMENT`: IGST charged;<br>• `WITHOUT_PAYMENT`: IGST 0, LUT reference printed, endorsement "Supply meant for SEZ unit or SEZ developer for authorised operations under bond or letter of undertaking without payment of integrated tax" **[CA]** (exact wording) |
    | `OVERSEAS` | empty | not applicable | stored; **invoicing refused in M1** (Q-G9b) |

  - **Existing customers become `REGISTERED`** (they all have a GSTIN today). The migration does not fill the billing state: see §6 step 4.
  - **LUT:** the company stores the LUT reference number and its financial year. `WITHOUT_PAYMENT` is refused if the invoice date falls outside it. **[CA]**
  - **Product taxability:**
    - `exempt`, `nil` and `non_gst` → no tax, printed as such;
    - an invoice for exempt goods is titled per the CA (bill of supply / invoice-cum-bill of supply, Rules 46A, 49). **[CA]**
  - **Company `gstRegistered = false`:** invoices carry no GSTIN and no tax heads; the title and wording are as the CA confirms. **[CA]** A bill of supply under Rule 49 is for registered persons (exempt supplies, composition); it may not be the right document for an unregistered company.
  - **Reverse charge** is "No" on every M1 invoice. **[CA]** Plastics goods supplied by the company are not expected to fall under reverse charge.
- **Database impact:**
  - `business_customers.registration_type` enum `NOT NULL DEFAULT 'registered'`;
  - `gst_number` becomes nullable (a relaxation; the unique index stays, and NULLs do not collide) with `CHECK (registration_type IN ('unregistered','overseas') OR gst_number IS NOT NULL)`;
  - `orders.sez_supply` enum `NULL`;
  - `companies.lut_number TEXT NULL`, `companies.lut_financial_year TEXT NULL`.
- **API impact:**
  - the customer DTO accepts `registrationType` and an optional `gstNumber`, with validation per the table;
  - the order DTO accepts `sezSupply` (required for SEZ buyers);
  - delivery refuses overseas buyers (400 `EXPORT_NOT_SUPPORTED`) and SEZ without payment without a valid LUT.
- **UI impact:**
  - the customer form gains a registration type that shows or hides the GSTIN;
  - the order form shows SEZ options for SEZ buyers;
  - company settings gain the LUT fields;
  - the print shows endorsements and document titles.
- **Test scenarios:**
  - a B2C customer saved without a GSTIN; a registered one refused without it;
  - a GSTIN state mismatch is refused;
  - B2C intra and inter;
  - SEZ with payment → IGST; SEZ without payment → 0 tax with the endorsement and LUT; SEZ without payment and an expired LUT → refused;
  - overseas → refused;
  - exempt product → no tax;
  - `gstRegistered = false` → no tax heads;
  - a registration-type change is audited (`customer.updated`).
- **Dependencies:** G4; Q-G9a, Q-G9b. It blocks GST-1 and GST-2.

---

## 3. Open questions for the owner (not decided here)

These are business facts or choices the brief did not settle. **The implementation will not guess them.**

| # | Question | Why it matters | Proposed default if the owner agrees |
|---|---|---|---|
| Q-G4a | Does the company ever deliver to an address other than the buyer's billing address (another plant of the buyer, a third party)? | If never, M1 can drop ship-to addresses and the bill-to-ship-to flag (smaller GST-1) | Build ship-to; it is cheap and avoids a second migration |
| Q-G4b | Do buyers collect goods at the plant (ex-works)? If so, which state is the place of supply? | Rulings differ on ex-works sales to out-of-state buyers. **[CA]** | Treat as delivered to the billing state until the CA rules |
| Q-G5a | Open orders at go-live that have freight: tax the freight on their final invoice (new law-driven rule), or honour the old untaxed price? | Changes what the customer pays on orders already agreed | Apply the rule in force at invoice date (tax follows the supply, not the order) and give the owner a dry-run list of affected open orders before go-live |
| Q-G6a | Round-off to the rupee: on or off? | Printed totals and receivables | Off (paise-exact), the company can switch it on |
| Q-G7a | Rate schedule by **HSN prefix** (recommended) or a rate **per product** with history? | HSN keeps all products of one classification in step; per product is simpler to explain | HSN prefix |
| Q-G7b | Who may add tax rates: Company Admin only (`settings.edit`), or also the accountant role? | A wrong rate taxes every invoice of that HSN | `settings.edit` only; every row audited |
| Q-G9a | Are there SEZ customers today? Does the company hold an LUT? | If not, SEZ can ship later in GST-1b | Build it; it is small once registration types exist |
| Q-G9b | Are there export (overseas) customers? | Exports need currency, shipping bill and LUT handling | Refuse in M1; separate slice later |
| Q-CUT | Go-live date, and what happens to orders created before it | The rate and freight rules apply from the first invoice after go-live | All invoices issued after go-live use GST_V1; earlier invoices stay legacy (G1 default) |

---

## 4. GST milestone 1 — implementation plan

**Order of work:** three vertical slices, each a separate commit series with its own tests. The 12 items of the brief map onto them.

| # | Brief item | Slice | What is built | Key files |
|---|---|---|---|---|
| 1 | Correct company and customer GST masters | GST-1 | Company `stateCode`, `hsnDigitsRequired`, round-off, LUT. Customer `registrationType`, optional GSTIN, `billingStateCode`, ship-to addresses. GSTIN checksum and state agreement. A data-completeness page listing what blocks invoicing | `company-admin/`, `customers/`, `ledgers/gst-states.ts` (new), Frontend settings and customer form |
| 2 | GST registration and state information | GST-1 | The state-code list (static, unit-tested); the GSTIN pattern plus check digit; `gstRegistered` honoured | as above |
| 3 | Place of supply | GST-2 | `placeOfSupply()` pure function (G4) | `ledgers/gst.ts` (new) |
| 4 | CGST, SGST and IGST classification | GST-2 | `supplyType()` and per-head amounts (G4, G6) | `ledgers/gst.ts` |
| 5 | Configurable HSN | GST-1 | Product `hsnCode`, `taxability`; the digit rule at issue (G2) | `products/`, `ledgers/gst.ts` |
| 6 | Effective-dated tax rates | GST-1 (table, screens), GST-2 (resolution) | `gst_rates`, resolve by HSN prefix and invoice date (G7) | `gst/` module (new), `tenant-models.ts` |
| 7 | Freight tax treatment | GST-2 | The freight line per G5; the sales-ledger order value via the same module | `orders/order-finance.service.ts` |
| 8 | Decimal calculations and rounding | GST-2 | Integer-paise calculation, `taxCalcVersion = 1` (G6) | `ledgers/gst.ts` + table-driven spec |
| 9 | Immutable invoice snapshots | GST-2 | Snapshot columns, `taxScheme`, triggers (G3) | migration, `orders/order-finance.service.ts` |
| 10 | Correct invoice PDF rendering | GST-3 | The print view reads only the snapshot: INTRA (CGST + SGST) or INTER (IGST); HSN column; place of supply with state name; endorsements; round-off; amount in words; legacy note | `Frontend/src/pages/FinancePages.tsx` (split into `InvoicePrint.tsx`) |
| 11 | Existing invoice compatibility | GST-2/3 | Legacy rows flagged and printed exactly as today, with the note "issued before GST place-of-supply support". No recalculation. Reports keep using `subtotal` (= taxable value of goods) | migration, print view, reports unchanged |
| 12 | Tenant isolation and auditability | all | New tables in `tenant-models.ts` with RLS and composite FKs; `invoice.issued` audited with the snapshot; master changes already audited (A5); `gst_rate.created` audited | `tenant-models.ts`, `audit/` |

### Invariants the code must keep (each has an e2e test)

1. **One calculation:** server only, one module. The order form, the delivery preview, the invoice and the sales-ledger order value all call it.
2. **Totals:** taxable + CGST + SGST + IGST + round-off = total, exactly in paise, for every GST_V1 invoice. CGST = SGST on INTRA lines; IGST = 0 on INTRA; CGST = SGST = 0 on INTER.
3. **No silent changes:** no GST_V1 invoice changes after issue except its status; no legacy invoice changes at all.
4. **Unchanged history:** receivables and ageing for existing data are unchanged by the migration, and so are all 25 report values (`report-values.e2e` and `intelligence-reconciliation.e2e` pass unchanged).
5. **Numbering:** invoice numbers still come from `nextInvoiceNumber`. **New in GST-1:** the company invoice prefix is refused when the financial-year format would exceed 16 characters (Rule 46). **[CA]**
6. **Refuse rather than print wrong:** an invoice is refused, with a message naming what is missing, when the company state, the customer state, the HSN or the rate is missing.

### Size and order

- **GST-1:** M (masters, rates table, screens, completeness page).
- **GST-2:** M (calculation, snapshot, triggers, delivery path, ledger value).
- **GST-3:** S (print).

Each slice ends with:
- unit and e2e on `neuraops_test`;
- the browser walkthrough;
- `Memory.md`.

---

## 5. Tests that close milestone 1 (summary)

- **Unit:**
  - `gst.ts`: place of supply, supply type, rounding table, rate resolution;
  - state list;
  - GSTIN check digit.
- **E2E (new suite `gst-invoicing.e2e`):**
  - every scenario in §2;
  - immutability as the database owner;
  - legacy invoice checksums before and after the migration;
  - tenant isolation of `gst_rates` and `customer_addresses`;
  - concurrency: two deliveries at once still get distinct numbers and correct totals.
- **Existing suites unchanged:** `integrity`, `report-values`, `intelligence-reconciliation`, `tenancy-isolation`, `route-access` (new routes covered automatically).
- **Browser:** the walkthrough extended with an INTRA and an INTER invoice print.

---

## 6. Migration and rollback plan

**One additive migration**, `2026MMDD_gst_milestone_1`, written after the 7 D8 migrations.

### Content

- new nullable columns, enums with defaults, `gst_rates`, `customer_addresses`, triggers;
- `ALTER business_customers ALTER gst_number DROP NOT NULL` plus the CHECK;
- `invoices.tax_scheme` added `NOT NULL DEFAULT 'legacy_unsplit'` (fills existing rows without touching any amount), then `DROP DEFAULT`;
- immutability triggers created **after** the `tax_scheme` fill.

**No `UPDATE` of any existing amount, status or document.**

### Steps

1. **Rehearsal on a scratch database:** restore a copy of a demo DB (e.g. `neuraops_demo_oi` → `neuraops_gst_rehearsal`). Before and after the migration, record:
   - per-invoice checksums (all columns);
   - receivables, ageing;
   - the 25 report values;
   - stock reconciliation.

   They must be identical. Then drop the scratch DB.
2. **E2E** on `neuraops_test` (the suite applies migrations itself).
3. **Dev DB `neuraops`:** only after the owner approves, and **after D8 Stage A** (the migration order requires the D8 migrations first). Sequence:
   - `pg_dump` backup;
   - `prisma migrate deploy` (never `migrate dev` on this DB: the orphan-migration rule in `CLAUDE.md`);
   - the same checksums.
4. **Data entry before go-live**, by the owner, through the screens:
   - company state code, HSN digits, LUT;
   - customer registration types and billing states. For registered customers, the screen pre-fills the state from the GSTIN for the user to confirm. It is not written silently;
   - product HSN codes and taxability;
   - the rate schedule.

   The completeness page shows what is missing. Until it is complete, deliveries for incomplete customers or products are refused with a clear message, not printed wrong.
5. **Go-live:** the first delivery after the date issues a GST_V1 invoice. Earlier invoices stay legacy.

### Rollback

| When | How | Data loss |
|---|---|---|
| Before any GST_V1 invoice is issued | Deploy the previous application version. The migration is additive; the old code ignores the new columns. **One exception:** `gst_number` nullable. The old code requires it on save, so a B2C customer created meanwhile cannot be edited by the old code. List such customers first; there are none if no B2C customer was created | none |
| After GST_V1 invoices exist | **Do not drop columns.** Issued GST documents are legal records. Roll forward with a fix. If the application must be rolled back, the old print path would print GST_V1 invoices wrongly (CGST/SGST split), so the rollback build must keep the snapshot print (GST-3) | none if rolled forward |
| Migration fails midway | Not assumed to be atomic: the rehearsal (step 1) includes a forced failure to see what Prisma leaves behind. On the dev DB, recover with `prisma migrate resolve` after checking the schema, or restore the step-3 backup | none (backup) |
| Last resort | Restore the `pg_dump` taken in step 3 | everything after the backup |

- **The down-migration script is written but not run** (`DROP TRIGGER`, `DROP TABLE gst_rates, customer_addresses`, `DROP COLUMN …`). It is for the scratch rehearsal only. It **refuses to run** if any `gst_v1` invoice exists.

---

## 7. CA validation checklist

The chartered accountant answers each item in writing before go-live. The owner records the answers in `GST_BUSINESS_DECISIONS.md`.

| # | Item | Proposed rule (to confirm or correct) | Source to check |
|---|---|---|---|
| 1 | HSN digits by turnover; B2C omission up to ₹5 crore; which turnover figure (PAN-level aggregate, preceding FY) | 4 digits ≤ ₹5 cr, 6 above; B2C optional ≤ ₹5 cr | Notification 78/2020-CT |
| 2 | Invoice particulars for a tax invoice, including for unregistered recipients above ₹50,000 | Snapshot list in G3 | CGST Rule 46 (current text) |
| 3 | Invoice number ≤ 16 characters, unique per financial year | Prefix check | Rule 46(b) |
| 4 | Place of supply for delivered goods, bill-to-ship-to, SEZ | G4 rules | IGST Act s.10(1)(a), (b); s.7(5)(b) |
| 5 | Place of supply for ex-works / buyer collection to an out-of-state buyer | Open (Q-G4b) | IGST s.10; rulings |
| 6 | Freight charged on the invoice: composite supply at the goods' rate, or pure agent; conditions for pure agent | G5 default composite | CGST s.8, s.15(2)(c); Rule 33 |
| 7 | Rounding per line and head to the paise; CGST = SGST each at half rate; optional rupee round-off; acceptance of a one-paisa difference against total × rate | G6 | CGST s.170 |
| 8 | Rate applicable when the rate changes between order, invoice and payment | Invoice date, warn on change | CGST s.12, s.14 |
| 9 | Current GST rate for each HSN the company uses after the September 2025 rationalisation | Entered in the rate schedule, not hard-coded | Rate notifications in force |
| 10 | SEZ supplies with and without payment; LUT validity; exact endorsement text | G9 | IGST s.16; Rule 46; Rule 96A |
| 11 | Document title and content for exempt/nil supplies, mixed invoices, and for a company that is not GST-registered | G9 | Rules 46A, 49 |
| 12 | Reverse charge never applies to the company's outward supplies of plastic goods | "No" on every invoice | Notification 4/2017-CT(R) and amendments |
| 13 | State code list (including 26 and 97) | Static list from the GST portal | GST portal |
| 14 | Legacy invoices: keep as issued (G1 a/b); what the CA will do for past inter-state invoices printed as CGST + SGST | No change in NeuraOps | CGST s.77 / IGST s.19 (tax paid under the wrong head) |
| 15 | Whether e-invoicing applies (aggregate turnover above ₹5 crore in any year since 2017-18). If it does, M1 invoices alone are not compliant for B2B | Out of scope (G10) | Notification 10/2023-CT |

---

## 8. Dependencies and gates

```
G2 ─┐
G9 ─┼─▶ GST-1 (masters, rates table) ─▶ owner data entry ─┐
G7 ─┘                                                      │
G3, G4, G5, G6, G7 ───────▶ GST-2 (calculation, snapshot) ─┼─▶ GST-3 (print) ─▶ go-live
D8 Stage A (migration order on the dev DB) ────────────────┘
CA checklist §7 ───────────────────────────────────────────────────────────────▶ go-live
```

- **Not blocked by:** G1 (its safe default is built in), G8 (GST-4), G10, D5.
- **Blocks:** GST-4 (credit notes reverse the snapshot's heads), GST-6 (reports read the snapshot).

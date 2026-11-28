# GST business decisions (G1–G10)

**Status: all 🟥 awaiting the owner's decision, 2026-11-26.** **To decide, use the one-page sign-off sheet [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md)**: §1 G2–G7 and G9, §2 the open questions, §3 G1, G8 and G10, §4 the CA items, §5 the cut-over. The final proposed rules for G2–G7 and G9, their database/API/UI impact, tests, the new open questions (Q-G4a, Q-G4b, Q-G5a, Q-G6a, Q-G7a, Q-G7b, Q-G9a, Q-G9b, Q-CUT), the milestone-1 plan, the migration and rollback plan and the CA checklist are in [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md). **G7 is extended there:** rates become effective-dated (a company rate schedule by HSN and date), as the owner's brief of 2026-11-26 asks. Nothing here is approved. The design they feed is [GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md); the cross-module register is [POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md). Legal points must be confirmed by the company's chartered accountant; the sources checked are listed in the design §3.

Each decision gives:
1. the question;
2. the options;
3. a recommendation;
4. the financial and inventory impact;
5. the security and audit impact;
6. what it blocks;
7. whether other work can continue.

---

## G1 — Invoices already issued (historical treatment) — the owner asked to decide this personally

1. **Question:** every invoice issued so far stores one tax figure and prints as intra-state (CGST + SGST). What happens to them when GST support arrives?
2. **Options:**
   - **(a) Keep as issued:** flag them `LEGACY_UNSPLIT`, store nothing new on them, print them as they were issued, with a note.
   - **(b) Keep as issued + a review list:** as (a), plus a report of legacy invoices whose customer is in another state (once billing states are entered). The company's CA corrects those outside NeuraOps (GST return amendment; paying IGST and claiming a refund of the CGST/SGST paid under the wrong head). NeuraOps records a note against each invoice reviewed.
   - **(c) Correct inside NeuraOps:** for each wrong inter-state invoice, issue a credit note cancelling it in full and a new IGST invoice for the same supply. The receivable nets to the same amount. New documents and numbers are added to the books, so this must match what the CA files.
   - **(d) Rewrite the stored invoices:** change their tax heads in place. **Not recommended:** it alters issued documents and their audit trail. The owner's brief forbids silent rewriting.
3. **Recommendation:** **(b)**, keeping (c) available per invoice later if the CA asks for it. Issued documents stay untouched, and the legal correction happens where it is filed.
4. **Financial/inventory impact:**
   - (a)/(b) change no figure; receivables, reports and stock are unchanged.
   - (c) adds credit notes and invoices; the receivable is unchanged net, but sales and tax registers show both documents.
   - No stock effect in any option.
5. **Security/audit:** (b) and (c) are audited (review note, documents issued). (d) would break the rule that issued documents are immutable.
6. **Blocks:** GST-5. GST-2 needs to know legacy invoices are flagged, which every option does.
7. **Independent work:** yes. GST-1 to GST-4 can proceed with (a) as the default.

## G2 — HSN requirement

1. **Question:** is HSN mandatory, and with how many digits?
2. **Options:**
   - (a) always require 8 digits;
   - (b) a company setting of 4 or 6 digits from its turnover (Notification 78/2020: up to ₹5 crore → 4, above → 6), required on B2B lines; optional on B2C lines for companies up to ₹5 crore;
   - (c) optional everywhere.
3. **Recommendation:** **(b)**. The Company Admin sets the digits; 8 digits are always accepted; the product must have a valid numeric HSN before it can be invoiced to a registered buyer. Not hard-coded to one universal rule.
4. **Financial/inventory impact:** none on amounts. Products without HSN cannot be invoiced to registered buyers until filled in (data entry before go-live).
5. **Security/audit:** HSN and rate edits are audited by the master-data hook (`product.updated`).
6. **Blocks:** GST-1, GST-6 (HSN summary).
7. **Independent work:** yes.

## G3 — What the invoice snapshots

1. **Question:** which details are frozen on the invoice at issue?
2. **Options:**
   - (a) parties, addresses, GSTINs, state codes, place of supply, HSN, description, unit, rates and tax per line and head;
   - (b) amounts only, parties read live (today's behaviour).
3. **Recommendation:** **(a)**. An issued invoice must not change when masters are edited.
4. **Financial/inventory impact:** none on figures. Prints become stable.
5. **Security/audit:** an immutability trigger on the snapshot fields; corrections only by notes.
6. **Blocks:** GST-2, GST-3.
7. **Independent work:** yes.

## G4 — Place of supply (bill-to vs ship-to)

1. **Question:** which state decides the tax type when the goods go to a different address from the buyer's?
2. **Options:**
   - (a) always the billing state;
   - (b) the ship-to state when goods are delivered elsewhere;
   - (c) (b), except the billing state when the supplier delivers to a third party on the buyer's instructions (bill-to-ship-to, IGST Act s.10(1)(b)).
3. **Recommendation:** **(c)**, with ship-to captured per order and a "deliver on the buyer's instruction to a third party" flag. CA to confirm.
4. **Financial/inventory impact:** decides IGST vs CGST + SGST; the total is the same.
5. **Security/audit:** the place of supply is snapshotted and audited with the invoice.
6. **Blocks:** GST-1, GST-2.
7. **Independent work:** GST-1 can add billing states first.

## G5 — Freight on invoices

1. **Question:** freight (`Order.deliveryCost`) is added after tax today. How should it be taxed?
2. **Options:**
   - (a) part of the taxable value at the principal supply's rate (supplier arranges delivery, composite supply);
   - (b) a separate line with its own rate;
   - (c) outside the taxable value (only when it is a pure-agent reimbursement).
3. **Recommendation:** **(a)** as the default, with (c) selectable per order when the CA confirms pure-agent conditions. Today's behaviour (untaxed) is likely understating tax.
4. **Financial/inventory impact:** future invoices with freight carry more tax; totals rise by freight × rate. History per G1.
5. **Security/audit:** the per-order choice is audited.
6. **Blocks:** GST-2.
7. **Independent work:** yes.

## G6 — Rounding

1. **Question:** how are tax amounts rounded?
2. **Options:**
   - (a) per line and per head to the paise, invoice total exact;
   - (b) as (a), plus a round-off line to the nearest rupee;
   - (c) tax on the invoice total only.
3. **Recommendation:** **(a)**, with (b) as a company setting (many plants print rounded totals). CGST and SGST are each computed as rate ÷ 2, so they are equal.
4. **Financial/inventory impact:** paise-level differences only; the receivable follows the invoice total.
5. **Security/audit:** the calculation version is stored on each invoice.
6. **Blocks:** GST-2. D5 (money precision) is independent: the calculation runs in integer paise.
7. **Independent work:** yes.

## G7 — Where the tax rate comes from

1. **Question:** the rate is per order today (default 18, the company default is ignored). Where should it come from?
2. **Options:**
   - (a) the product's rate, copied to the order line and frozen on the invoice;
   - (b) keep it per order.
3. **Recommendation:** **(a)**. The rate follows the HSN classification, and products on one invoice can differ.
4. **Financial/inventory impact:** none for existing orders; new orders use product rates.
5. **Security/audit:** product rate edits are audited.
6. **Blocks:** GST-1, GST-2; multi-line orders (Q3) benefit from it.
7. **Independent work:** yes.

## G8 — Credit and debit notes

1. **Question:** which events produce a GST credit note, and how are notes numbered?
2. **Options:**
   - **Reasons:**
     - Return, Quality Issue and Rate Difference → a tax credit note against the invoice(s), reversing tax under the original heads;
     - Cancellation of an undelivered quantity → no tax credit note (no supply), only the receivable effect;
     - a price increase → a debit note.
   - **Numbering:** a separate series per document type (e.g. `CN-2026-27-0001`, `DN-…`), each within 16 characters.
   - **Time limit:** warn, or refuse after the statutory date (s.34, substituted from 1 October 2025; current text to be confirmed).
3. **Recommendation:**
   - the reason mapping above;
   - separate series;
   - **warn**, not refuse, on the time limit until the CA confirms the current rule;
   - a credit note never exceeds the invoice it reverses.
4. **Financial/inventory impact:**
   - the receivable effect is unchanged from today;
   - output tax is now reduced correctly;
   - returns into stock remain D3.
5. **Security/audit:** notes are immutable and audited. Permission `sales.edit` (or a new `invoicing.credit` if the owner wants it separate).
6. **Blocks:** GST-4.
7. **Independent work:** yes, after GST-2.

## G9 — Unregistered buyers, SEZ, exempt items, unregistered seller

1. **Question:** how are buyers without GSTIN, SEZ buyers, exempt products and companies that are not GST-registered handled?
2. **Options:**
   - **Customers:** registered / unregistered / SEZ (with or without payment) / overseas.
   - **Products:** taxable / exempt / nil / non-GST.
   - **Company:** `gstRegistered = false` → bill of supply.
3. **Recommendation:** support all four registration types in the data model; build registered and unregistered first; SEZ and overseas as INTER with an endorsement; bill of supply in GST-3.
4. **Financial/inventory impact:** none on existing data.
5. **Security/audit:** the registration type is audited (`customer.updated`).
6. **Blocks:** GST-1.
7. **Independent work:** yes.

## G10 — E-invoicing and e-way bills

1. **Question:** are IRN/QR (e-invoice) and e-way bills in scope now?
2. **Options:**
   - (a) later, as an integration;
   - (b) now.
3. **Recommendation:** **(a)**. It depends on the company's turnover (> ₹5 crore in any year since 2017-18) and on a GSP/IRP integration (Q2/#35). GST-2's snapshot already holds what the IRN payload needs.
4. **Financial/inventory impact:** none.
5. **Security/audit:** API credentials would be a new secret to manage.
6. **Blocks:** nothing in the first milestone.
7. **Independent work:** yes.

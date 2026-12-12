# Owner decisions required: one register

**Prepared:** 2026-11-28, on `feature/operations-intelligence` at `8343f1c`.

**Status (updated 2026-11-28):** **D8-A approved and executed through step 7, and REL-1 decided** (§8). Everything else is still open. Before that update, nothing in this file was approved. Every decision below is open until the owner records an answer in §8 (or in writing in the session). No decision has been taken silently, and none is assumed.

**What this file is:** every outstanding decision in one place, in one format, with what each answer **authorises Claude to execute**. The detailed analysis stays in the source documents; this register does not change any recommendation in them.

| Source | Decisions |
|---|---|
| [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md), [D8_STAGE_A_REHEARSAL_REPORT.md](D8_STAGE_A_REHEARSAL_REPORT.md), [D8_ROLLOUT_PROCEDURE.md](D8_ROLLOUT_PROCEDURE.md) | D8-A, D8-B |
| [GST_APPROVAL_CHECKLIST.md](GST_APPROVAL_CHECKLIST.md), [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md), [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md) | G1–G10, Q-G4a…Q-CUT, CA items 1–16 |
| [A11R_LEDGER_CORRECTION_DESIGN.md](A11R_LEDGER_CORRECTION_DESIGN.md) §11 | R1–R9 |
| [POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md), [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md) | D1–D5, D14, Q2, Q3 |

**Readiness reviews prepared with this register:**
- [GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md);
- [A11R_IMPLEMENTATION_READINESS.md](A11R_IMPLEMENTATION_READINESS.md);
- the D8 Stage A operational checklist, in [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §6 (updated 2026-11-28).

---

## 0. At a glance

### Independent milestones

Each row can be approved on its own. Approving one never approves another.

| Milestone | Needs | What Claude may then do | What stays forbidden |
|---|---|---|---|
| **M-A: D8 Stage A** on `neuraops` | D8-A (+ its sub-choices A2–A5) | Run the preflight §6 checklist exactly: freeze, backup, dry run, 7 migrations, link Shivneri, reconcile | Stage B; Rajhans changes; any other migration; any change to quantities |
| **M-G1: GST milestone 1 build** (GST-1, GST-2, GST-3) | G2–G7 + G9 approved; Q-G4a…Q-CUT and T1 answered | Write code, the one GST migration and tests; run them on `neuraops_test` and scratch copies only | Applying the GST migration to `neuraops`; go-live; any change to issued invoices |
| **M-G1 on `neuraops`** | M-G1 built + M-A done + a separate approval | Back up, rehearse and `migrate deploy` the GST migration on `neuraops` | Go-live (issuing GST_V1 invoices for real) |
| **M-G1 go-live** | CA answers (§2.5) + data entry complete + a separate approval | Nothing by Claude: go-live is the owner's act | — |
| **M-R: A11-R build** | R1–R9 | Write code, the one A11-R migration and tests on `neuraops_test` and scratch copies | Applying it to `neuraops` without a separate approval |
| **M-B: D8 Stage B** | D8-B conditions met + a separate approval | Nothing in advance | Everything until then |
| D1–D5, D14, Q2, Q3 | each its own decision | Plan that item only; each is a separate milestone with its own approval to build | — |

### Every decision

The "blocks" column says whether a missing answer stops implementation work. "No" means a safe default exists and work can continue without the answer.

| # | Decision | Recommendation (existing) | Blocks implementation? |
|---|---|---|---|
| D8-A | Execute Stage A on `neuraops` | Approve as in preflight §6 | **Yes**: Stage A; also the order of every later migration on `neuraops` |
| D8-B | Stage B (Shivneri to unified) | Keep gated: 10 pilot days, all checks, sign-off, separate approval | **Yes**: Stage B; Mould Master (accepted rollout) |
| G1 | Invoices already issued | (b) keep as issued + review list | No for M1 (safe default (a) built in); **yes** for GST-5 |
| G2 | HSN digits | Company setting 4/6 (8 allowed) | **Yes**: GST-1 |
| G3 | Invoice snapshot and immutability | Freeze all particulars; trigger on every invoice | **Yes**: GST-2, GST-3 |
| G4 | Place of supply | SEZ → inter; bill-to-ship-to → billing; ship-to → ship-to; else billing | **Yes**: GST-2 |
| G5 | Freight | Composite by default; pure agent after CA | **Yes**: GST-2 |
| G6 | Rounding | Integer paise, per line and head; round-off optional | **Yes**: GST-2 |
| G7 | Tax rate source | Company rate schedule by HSN prefix, effective-dated | **Yes**: GST-1, GST-2 |
| G8 | Credit/debit notes as GST documents | One `tax_notes` design, warn on s.34 limit | No for M1; **yes** for GST-4 |
| G9 | Customer and product types | Registered / B2C / SEZ / overseas (refused in M1); taxability | **Yes**: GST-1, GST-2 |
| G10 | E-invoicing and e-way bills | Later, as an integration | No for M1; **yes** for go-live if turnover > ₹5 cr |
| Q-G4a…Q-CUT | Nine business facts and choices | Defaults in §2.2 | **Yes** for M1 (the code will not guess) |
| T1 | Order value once invoices are GST_V1 (new) | (a) Σ issued invoices + estimate of the undelivered part | **Yes**: GST-2 |
| CA 1–16 | Legal confirmations | — | No for the build; **yes** for go-live |
| R1–R9 | A11-R correction rules | As in the design §11 | **Yes**: A11-R |
| D1 | OEE quality and rework | (c) strict headline, old kept | Yes: OEE change, quality phase |
| D2 | Cancelled order status | (b) add `Cancelled` | Yes: that migration; multi-line orders |
| D3 | Sales returns | (b) quarantine → inspect → release/scrap | Yes: returns, receipt inspection |
| D4 | Costing basis | (b) weighted average + hour rate + packaging | Yes: costing upgrade |
| D5 | Money precision | migrate to `numeric` after a dry run | Yes: the precision migration only |
| D14 | GRN reversal and purchase returns | (c) both | Yes: purchasing (also on hold by owner instruction) |
| Q2 | Accounting scope | (c) Tally export first, GL later | Yes: finance integrations, e-invoice routing |
| Q3 | Multi-line orders and history | (a) new orders multi-line; history one-line | Yes: multi-line orders |

---

## 1. D8 rollout

### D8-A: Execute Stage A on the dev database `neuraops`

| | |
|---|---|
| **Question** | May Claude execute Stage A on `neuraops`: freeze the dev app, back up, apply the 7 D8 migrations, link Shivneri's history (254 exact matches) and reconcile? |
| **Options** | (a) approve, as in preflight §6; (b) approve later (nothing happens meanwhile); (c) reject (the D8 code stays unused on `neuraops`; the dev app keeps running D8 code against a pre-D8 schema, see §7 item 6) |
| **Recommendation (existing)** | (a). Rehearsed in full on a restored copy on 2026-11-26. Re-verified read-only on 2026-11-28: checksums still equal the rehearsal's, 254/0 for Shivneri, 305/0 for Rajhans, 0 stock mismatches |
| **Business impact** | Shivneri gets the D8 screens (production run entry, production orders, corrections, pilot readiness) once moved to pilot. Rajhans is unchanged. The dev app is down for about 30–45 minutes |
| **Financial impact** | None. No amount, invoice, ledger or finance record changes (checksums are compared before and after each step) |
| **Inventory impact** | None. No stock level or movement changes. The link writes only `product_productions.production_id` (and `updated_at`, O-1) on 254 Shivneri rows |
| **Security and audit** | New tables have RLS forced. The link records one `production.history_linked` audit row for Shivneri. The pilot switch is audited with a reason. Backups are taken before migrating and before linking |
| **Dependencies** | None outstanding. Code and migrations are unchanged since the rehearsal (verified 2026-11-28: no change in `Backend/src`, `Backend/prisma` or scripts since `a7c46a2`) |
| **Blocks implementation?** | **Yes.** Stage B, the Mould Master (needs the rollout accepted), and the application of any later migration (GST, A11-R) to `neuraops`, which must come after the D8 migrations |

**Sub-choices inside D8-A** (answer with the approval):

| # | Choice | Options | Recommendation |
|---|---|---|---|
| A2 | Repeat the dry run on a copy of the new backup (preflight §6 step 3)? | (a) run it, about 15 minutes; (b) waive it when the step-4 checksums equal the rehearsal's (the rehearsal report §7 allows this) | (a). The preflight requires it; it is cheap and uses the very backup that will be restored if anything fails |
| A3 | Who moves Shivneri to `pilot` (step 8)? | (a) the owner, as Super Admin in the UI, with a reason; (b) Claude, through the API, which needs the Super Admin's credentials or the real JWT secret | (a). The audit row then names a real person, and Claude never handles credentials. Claude verifies the result read-only |
| A4 | Pilot smoke check (step 9) records **one run and one production order** in Shivneri's data. Unified runs cannot be deleted, only corrected | (a) the owner (or Claude, if A3 (b)) records them, accepting permanent test records; (b) skip the write part; read-only checks only. The pilot screens are covered by the browser walkthrough on a copy | Owner's choice. (b) keeps the pilot data clean; (a) proves the screens on the real database |
| A5 | Restart the dev app after Stage A | (a) Claude restarts `nest start --watch` and Vite as they were; (b) the owner restarts them | (b). They are the owner's processes, started on 2026-11-21 and 2026-11-26 |

**What approval authorises Claude to do, and nothing more:**
- stop the owner's dev backend and Vite processes (§6 step 1 lists the commands);
- `pg_dump` `neuraops` twice (before migrating, before linking);
- create and drop the scratch databases `neuraops_restore_check` and `neuraops_rollout_dryrun`;
- `prisma migrate deploy` on `neuraops` (never `migrate dev`, `reset` or `db:migrate`);
- run the linker with `--apply --company 6affee05e05fdade26204698` only;
- start a backend on `neuraops` for the reconciliation checks;
- restore the backup **only** if a step fails its check (§7 of the preflight).

**Not authorised by D8-A:** moving Rajhans; moving any company to `unified`; editing any record; any other migration.

### D8-B: Stage B (Shivneri to `unified`)

| | |
|---|---|
| **Question** | Under what conditions, and with whose approval, does Shivneri move from `pilot` to `unified` (old machine and product daily entries closed)? |
| **Options** | The conditions were approved on 2026-11-25 and are enforced in code and in the database. The open question is only **the separate approval when they are met**, plus how pilot days will be produced on the dev DB (below) |
| **Recommendation (existing)** | Keep the gate: at least 10 production days of unified runs, every readiness check passing, a sign-off by a Production Manager or Company Admin with explicit readiness confirmation, then the owner's separate approval |
| **Business impact** | Shivneri stops using the old daily entries; every run is one record moving time and stock |
| **Financial impact** | None directly. Finance records are never recalculated |
| **Inventory impact** | Production stock moves only through unified runs and their corrections |
| **Security and audit** | The move re-runs every check in the switch transaction; the audit holds the checks and the sign-off. The database refuses `legacy → unified` and a move without a valid sign-off |
| **Dependencies** | D8-A done. **Pilot days on the dev DB:** check 0 counts distinct days of active unified runs since the pilot started. The demo generator records Shivneri through the old daily entries (a known D8 limitation), so on `neuraops` pilot days accrue only if someone records runs on the production run entry screen. Changing the generator is a code change that needs its own approval |
| **Blocks implementation?** | **Yes**: Stage B, and through the accepted rollout, the Mould Master (D12) |

**Owner question with D8-B (not needed now):** on the dev DB, will pilot days come from (a) runs entered by hand on 10 production days, or (b) a demo-generator change (separate approval)?

---

## 2. GST

**Gate:** milestone 1 (GST-1, GST-2, GST-3) is built only after G2–G7 and G9 are approved and Q-G4a…Q-CUT and T1 are answered. T1 is new on 2026-11-28; the rest is unchanged. Go-live also needs the CA's written answers and complete master data. Details: [GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md).

**Version note:** where [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md) and [GST_MILESTONE_1_CONTRACT.md](GST_MILESTONE_1_CONTRACT.md) differ (G2, G7, G9; §7 items 1–3), the contract is the later and more precise text. Approving a G-decision here approves the **contract** version.

### 2.1 Milestone-1 rules

#### G2: HSN digits

| | |
|---|---|
| **Question** | Is HSN mandatory on invoiced products, and with how many digits? |
| **Options** | (a) always 8 digits; (b) a company setting: 4 (turnover ≤ ₹5 cr) or 6 (> ₹5 cr), 8 allowed; B2C may omit HSN only at 4; (c) optional |
| **Recommendation** | (b), set by the Company Admin from the preceding year's turnover. NeuraOps does not decide the turnover |
| **Business impact** | Every product must carry a valid HSN before it can be invoiced to a registered buyer. Data entry before go-live |
| **Financial impact** | None on amounts |
| **Inventory impact** | None |
| **Security and audit** | `hsnDigitsRequired` behind `settings.edit`; HSN edits audited as `product.updated` |
| **Dependencies** | CA item 1 (thresholds, which turnover) |
| **Blocks implementation?** | **Yes**: GST-1; G7 (rates are keyed by HSN) |

#### G3: Invoice snapshot and immutability

| | |
|---|---|
| **Question** | What is frozen on an invoice when it is issued, and may an issued invoice ever change? |
| **Options** | (a) freeze parties, addresses, GSTINs, state codes, place of supply, supply type, HSN, description, unit, rate and per-head tax, per line and total, plus the calculation version; (b) amounts only, parties read live (today) |
| **Recommendation** | (a), with a database trigger refusing any change except `status` (and `updated_at`), and any deletion, on **every** invoice, legacy ones included |
| **Business impact** | A printed invoice never changes when a customer, product or company profile is edited. Corrections only by credit/debit notes (G8) |
| **Financial impact** | None on figures. Existing invoices are flagged `legacy_unsplit` by adding a column, without touching any amount |
| **Inventory impact** | None |
| **Security and audit** | The trigger also binds the database owner. `invoice.issued` is audited with the snapshot. Verified today: no code path changes anything but `status` (`invoices.service.ts:139`, `order-finance.service.ts:197`) |
| **Dependencies** | G4, G6, G9 (fields frozen); CA item 2 (Rule 46 particulars) |
| **Blocks implementation?** | **Yes**: GST-2, GST-3 |

#### G4: Place of supply

| | |
|---|---|
| **Question** | Which state decides intra-state (CGST + SGST) versus inter-state (IGST)? |
| **Options** | (a) always the billing state; (b) the ship-to state when delivered elsewhere; (c) (b), except the billing state for bill-to-ship-to on the buyer's instruction; SEZ always inter-state |
| **Recommendation** | (c), with ship-to addresses and a third-party flag per order |
| **Business impact** | Company state code and each customer's billing state become required before invoicing; ship-to addresses on the order form |
| **Financial impact** | Decides the tax heads; the invoice total is the same either way |
| **Inventory impact** | None |
| **Security and audit** | Place of supply and supply type are frozen in the snapshot and audited with the invoice |
| **Dependencies** | G9; Q-G4a, Q-G4b; CA items 4, 5, 13 |
| **Blocks implementation?** | **Yes**: GST-1 (states), GST-2 (calculation) |

#### G5: Freight

| | |
|---|---|
| **Question** | Freight (`Order.deliveryCost`) is untaxed today. How is it taxed? |
| **Options** | (a) composite supply: a freight line taxed at the goods' rate, inside the taxable value; (b) a separate line with its own rate; (c) outside the taxable value (pure agent, Rule 33 conditions) |
| **Recommendation** | (a) by default per order; (c) selectable only after the CA confirms Rule 33. Freight stays tax-exclusive and on the final delivery's invoice, as today |
| **Business impact** | Customers pay GST on freight on new invoices. Open orders at go-live: see Q-G5a |
| **Financial impact** | Invoice totals and receivables rise by freight × rate; the sales-ledger order value uses the same calculation. Demo data: 8 open orders with ₹55,500 freight |
| **Inventory impact** | None |
| **Security and audit** | The per-order treatment is audited with the order |
| **Dependencies** | G6, G7; Q-G5a; CA item 6 |
| **Blocks implementation?** | **Yes**: GST-2 |

#### G6: Rounding

| | |
|---|---|
| **Question** | How are tax amounts rounded? |
| **Options** | (a) per line and per head to the paise; totals are sums of lines; (b) (a) + a round-off line to the rupee; (c) tax on the invoice total only |
| **Recommendation** | (a), with (b) as a company setting, off by default (Q-G6a). CGST = SGST = round(taxable × rate/2); integer paise |
| **Business impact** | Totals may differ by one paisa from "total × rate"; this is accepted and documented |
| **Financial impact** | Paise-level only. The receivable equals the invoice total; the ₹0.50 settle tolerance is unchanged |
| **Inventory impact** | None |
| **Security and audit** | `taxCalcVersion` stored on each invoice so a later formula change never alters history |
| **Dependencies** | CA item 7. Independent of D5 |
| **Blocks implementation?** | **Yes**: GST-2 |

#### G7: Tax rate source

| | |
|---|---|
| **Question** | The rate is typed per order today (default 18; the company default is unused). Where should it come from? |
| **Options** | (a) a company **rate schedule** by HSN prefix with effective-from dates, resolved at invoice date (contract); (b) a rate per product with history (Q-G7a alternative); (c) keep per order |
| **Recommendation** | (a). Append-only; longest HSN prefix, then latest date ≤ invoice date; copied onto the line and frozen. No built-in rate table |
| **Business impact** | The order form shows the rate for information; the invoice uses the rate in force on the invoice date, with a warning if it differs |
| **Financial impact** | An order invoiced after a rate change is taxed at the new rate |
| **Inventory impact** | None |
| **Security and audit** | Rates can be added only (`settings.edit`, Q-G7b), never edited or deleted; each row audited `gst_rate.created` |
| **Dependencies** | G2; Q-G7a, Q-G7b; CA items 8, 9 |
| **Blocks implementation?** | **Yes**: GST-1 (table, screens), GST-2 (resolution) |

#### G9: Customer and product types

| | |
|---|---|
| **Question** | How are unregistered (B2C) buyers, SEZ buyers, exports, exempt products and an unregistered company handled? |
| **Options** | Customers: `REGISTERED` / `UNREGISTERED` / `SEZ_UNIT` / `SEZ_DEVELOPER` (with or without payment under an LUT) / `OVERSEAS`. Products: taxable / exempt / nil / non-GST. Company not registered → no tax heads |
| **Recommendation** | All types in the data model. M1 invoices registered, B2C and SEZ; overseas stored but refused in M1. Existing customers become `REGISTERED` |
| **Business impact** | B2C customers become possible (GSTIN optional for them). SEZ without payment needs a valid LUT |
| **Financial impact** | None on existing data. SEZ without payment carries 0 tax |
| **Inventory impact** | None |
| **Security and audit** | Registration-type changes audited as `customer.updated` |
| **Dependencies** | G4; Q-G9a, Q-G9b; CA items 10, 11, 12 |
| **Blocks implementation?** | **Yes**: GST-1, GST-2 |

### 2.2 Open questions for milestone 1 (business facts; the code will not guess)

Each has no financial or inventory effect except where stated. None changes security beyond the audit of the field it sets.

| # | Question | Options | Default proposed | Impact if answered differently | Blocks |
|---|---|---|---|---|---|
| **Q-G4a** | Do you deliver to an address other than the buyer's billing address? | yes / no | Build ship-to anyway (cheap, avoids a second migration) | "No" makes GST-1 smaller; nothing else changes | GST-1 scope |
| **Q-G4b** | Do buyers collect at the plant (ex-works)? Which state then? | yes (state per CA) / no | Billing state until the CA rules | Decides the tax heads of collected goods | GST-2; CA item 5 |
| **Q-G5a** | Open orders with freight at go-live: tax the freight, or honour the untaxed price? | tax at invoice date / honour old price | Tax at invoice date, with a dry-run list of affected orders first | **Financial:** what customers pay on orders already agreed (demo: 8 orders, ₹55,500 freight) | GST-2 cut-over |
| **Q-G6a** | Round totals to the rupee? | off / on | Off; a company setting | Printed totals and receivables differ by up to ±₹0.50 per invoice | GST-2 |
| **Q-G7a** | Rate schedule by HSN prefix, or per product with history? | HSN / product | HSN prefix | Different table and screens | GST-1 |
| **Q-G7b** | Who may add tax rates? | Company Admin (`settings.edit`) / also the accountant | Company Admin only; every row audited | **Security:** a wrong rate taxes every invoice of that HSN | GST-1 |
| **Q-G9a** | Any SEZ customers today? Does the company hold an LUT? | yes / no | Build SEZ (small once types exist) | "No" may defer SEZ to a later slice | GST-1 scope; CA item 10 |
| **Q-G9b** | Any export (overseas) customers? | yes / no | Refuse in M1; a separate slice later | "Yes" needs currency, shipping bill and LUT handling: a new slice | GST-2 scope |
| **Q-CUT** | Go-live date; orders created before it | date | Every invoice issued after go-live is GST_V1; earlier invoices stay legacy | Decides which invoices use the new rules | go-live |
| **T1** (new 2026-11-28) | How is an order's value (and so its pending amount and the sales-ledger total) computed once its invoices are GST_V1? Today six places compute it as `qty × price × (1 + rate%) + freight` on the whole order ([GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md) §1) | (a) Σ issued invoices + an estimate of the undelivered part from the same GST module; (b) freeze the order value at order time and post differences as adjustments | (a): the receivable follows the documents issued; legacy orders unchanged | **Financial:** pending amounts and sales-ledger totals of orders spanning the cut-over or a rate change; without it, order value ≠ Σ invoices (freight tax, rate change, paise) | GST-2 |

### 2.3 G1: Invoices already issued (the owner asked to decide this personally)

| | |
|---|---|
| **Question** | Every invoice issued so far stores one tax figure and prints CGST + SGST. What happens to them? |
| **Options** | (a) keep as issued, flagged `LEGACY_UNSPLIT`, printed as issued with a note; (b) (a) + a review list of legacy inter-state invoices, corrected by the CA outside NeuraOps; (c) a credit note plus a new IGST invoice per wrong invoice, inside NeuraOps; (d) rewrite stored invoices (**not recommended**) |
| **Recommendation** | (b), keeping (c) available per invoice if the CA asks |
| **Business impact** | Demo data: 56 of 233 invoices go to customers with another state's GSTIN (Shivneri 33, ₹18,51,390 tax; Rajhans 23, ₹5,60,448 tax). On real data the count is redone once billing and ship-to states are entered |
| **Financial impact** | (a)/(b): no figure changes. (c): new documents, net receivable unchanged; sales and tax registers show both. (d): alters issued documents |
| **Inventory impact** | None in any option |
| **Security and audit** | (b)/(c) audited; (d) breaks invoice immutability (G3) and is refused by the G3 trigger |
| **Dependencies** | GST-2 (the legacy flag); CA item 14 |
| **Blocks implementation?** | **No** for M1: (a) is built in as the safe default. **Yes** for GST-5 (the review list or correction workflow) |

### 2.4 G8: Credit and debit notes as GST documents (GST-4, after M1)

| | |
|---|---|
| **Question** | Which events produce a GST credit or debit note, how are they numbered, and who issues them? |
| **Options** | Design in the checklist §3: one `tax_notes` table (types `CREDIT`, `DEBIT`), own series per type ≤ 16 characters, original invoice's heads and rates, immutable. Sub-choices: permission `sales.edit` or a new `invoicing.credit`; the s.34 time limit as a warning or a refusal |
| **Recommendation** | Approve the design; **warn** on the time limit until the CA confirms the current s.34 text; permission is the owner's choice (separation of duties favours `invoicing.credit`) |
| **Business impact** | Returns, quality issues and price reductions produce tax credit notes; price increases produce debit notes; cancelling an undelivered quantity produces none (receivable only, as today) |
| **Financial impact** | Output tax reduced correctly; receivable logic unchanged (the existing `OrderCreditNote` links to the tax note). A note never exceeds the invoice it reverses |
| **Inventory impact** | None by itself. Returns into stock stay with D3 |
| **Security and audit** | `credit_note.issued` / `debit_note.issued`; immutable after issue |
| **Dependencies** | GST-2 (the snapshot's heads); D3 for returned goods; CA item 14 for notes against legacy invoices |
| **Blocks implementation?** | **No** for M1. **Yes** for GST-4. Until GST-4, credit notes keep today's receivable-only behaviour |

### 2.5 G10: E-invoicing (IRN/QR) and e-way bills

| | |
|---|---|
| **Question** | Are e-invoicing and e-way bills in scope now? |
| **Options** | (a) later, as a GSP/IRP integration; (b) now (credentials management, an external dependency) |
| **Recommendation** | (a). GST-2's snapshot holds what the IRN payload needs |
| **Business impact** | **If the company's aggregate turnover exceeded ₹5 crore in any year since 2017-18, B2B invoices from M1 alone are not compliant.** This must be known before go-live |
| **Financial impact** | None directly |
| **Inventory impact** | None |
| **Security and audit** | API credentials would be a new secret to manage |
| **Dependencies** | Q2 (integration route); CA item 15; the owner's turnover answer |
| **Blocks implementation?** | **No** for building M1. **Yes** for go-live if e-invoicing is mandatory |

**Owner fact needed with G10:** turnover above ₹5 crore in any year since 2017-18? ☐ yes ☐ no.

### 2.6 CA validation requirements

The chartered accountant answers in writing; the answers are recorded in [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md). Each item is a legal confirmation, not a choice for Claude. None blocks **building** M1, because every CA-dependent rule is either configurable (G2 digits, G6 round-off, G7 rates) or disabled until confirmed (pure-agent freight). The full mapping to code is in [GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md) §3.

| # | Item | Blocks |
|---|---|---|
| 1 | HSN digits by turnover; B2C omission up to ₹5 cr; which turnover | go-live (G2) |
| 2 | Tax invoice particulars, incl. unregistered recipients ≥ ₹50,000 (Rule 46) | go-live (G3) |
| 3 | Invoice number ≤ 16 characters, unique per financial year | go-live |
| 4 | Place of supply: delivered goods, bill-to-ship-to, SEZ | go-live (G4) |
| 5 | Place of supply for ex-works sales to out-of-state buyers | go-live if Q-G4b = yes |
| 6 | Freight: composite vs pure agent; Rule 33 | go-live (G5); pure agent stays disabled until answered |
| 7 | Rounding per line and head; CGST = SGST; round-off; 1-paisa difference | go-live (G6) |
| 8 | Rate when it changes between order, invoice and payment (s.12, s.14) | go-live (G7) |
| 9 | Current rate for each HSN used (after the Sept 2025 rationalisation) | data entry before go-live |
| 10 | SEZ with and without payment; LUT; endorsement text | go-live if Q-G9a = yes |
| 11 | Document title for exempt/nil supplies, mixed invoices, an unregistered company | go-live if used |
| 12 | Reverse charge never applies to the company's outward supplies | go-live |
| 13 | State code list (incl. 26 and 97) | go-live |
| 14 | Legacy invoices: what the CA does for past inter-state invoices printed CGST + SGST | G1 only |
| 15 | Is e-invoicing mandatory for this company? | go-live for B2B if yes (G10) |
| 16 | ITC reversal on stock losses recorded by ledger corrections (s.17(5)(h)) | A11-R register text only |

---

## 3. Inventory: A11-R decisions R1–R9

**Context:** A11 (done) reports stock-ledger discrepancies and never repairs them. A11-R adds an approved, audited correction. Today's exposure: 0 discrepancies on `neuraops` (re-checked read-only on 2026-11-28: Shivneri 14 items / 1,033 movements, Rajhans 15 / 1,287, 0 mismatches). It is needed before real plants go live and before Stage B (pilot-readiness check 3 has no in-app remedy). **R1–R9 all block A11-R implementation**; they are independent of GST and of Stage A/B. Readiness: [A11R_IMPLEMENTATION_READINESS.md](A11R_IMPLEMENTATION_READINESS.md).

#### R1: Correction model

| | |
|---|---|
| **Question** | How is a confirmed ledger difference corrected? |
| **Options** | (a) two steps: a ledger-only `LEDGER_CORRECTION` movement restores balance = Σ movements, then the existing counted adjustment matches the physical count; (b) set the balance to the ledger, then count (changes the balance without a movement, breaks D6); (c) a DBA fix outside the app (no trail in the app) |
| **Recommendation** | (a) |
| **Business impact** | A case workflow: open, investigate, count, propose, approve. The stock card tells the whole story |
| **Financial impact** | Ledger-only lines: no stock value change. Count adjustments: inventory gains or losses at current unit value, as any adjustment |
| **Inventory impact** | Balances change only through the counted adjustment (or the void of a duplicate that also moved the balance) |
| **Security and audit** | Append-only ledger kept; every step audited in the same transaction |
| **Dependencies** | D6 (done); A11 (done) |
| **Blocks implementation?** | **Yes**: the whole design rests on it |

#### R2: Four eyes when the company has one administrator

| | |
|---|---|
| **Question** | May a sole administrator approve their own correction? |
| **Options** | (a) a company setting, off by default, allowing self-approval, flagged in the register; (b) always four eyes (a sole admin must first grant the approve permission to someone else); (c) never four eyes |
| **Recommendation** | (a) |
| **Business impact** | Small plants are not blocked; larger ones keep separation of duties |
| **Financial impact** | None directly |
| **Inventory impact** | None directly |
| **Security and audit** | Four eyes enforced in the service and by a database trigger; `self_approved` recorded and shown; the setting change is audited |
| **Dependencies** | R3 |
| **Blocks implementation?** | **Yes**: trigger, setting and UI depend on it |

#### R3: Who proposes and who approves

| | |
|---|---|
| **Question** | Which roles may propose and which may approve a correction? |
| **Options** | (a) propose: Company Admin + Inventory Manager (`inventory.reconcile`); approve: Company Admin only (`inventory.reconcile_approve`); (b) Inventory Manager may also approve (no separation of duties) |
| **Recommendation** | (a) |
| **Business impact** | The Inventory Manager investigates; the Company Admin decides |
| **Financial impact** | None directly |
| **Inventory impact** | None directly |
| **Security and audit** | Two new permissions, grantable to custom roles. **Implementation note found 2026-11-28:** the Inventory Manager role is defined as "all inventory permissions" (`catalog.ts:420`), and new permissions are granted to existing system roles at startup, so under (a) the approve permission must be excluded from that role explicitly, with a test |
| **Dependencies** | — |
| **Blocks implementation?** | **Yes** |

#### R4: Physical count mandatory?

| | |
|---|---|
| **Question** | Must a physical count be recorded before a correction is proposed? |
| **Options** | (a) yes, always (it may equal the balance; then no adjustment is posted); (b) optional for ledger-only explanations |
| **Recommendation** | (a) |
| **Business impact** | Every case involves a count on the floor |
| **Financial impact** | The count decides the gain or loss booked |
| **Inventory impact** | Balance ends at the counted quantity |
| **Security and audit** | Who counted, where and when, recorded on the case |
| **Dependencies** | R1. **To confirm with R4:** a *reversal* case needs no new count, because it restores a previous state ([A11R_IMPLEMENTATION_READINESS.md](A11R_IMPLEMENTATION_READINESS.md) §9) |
| **Blocks implementation?** | **Yes** |

#### R5: Date of the correction

| | |
|---|---|
| **Question** | Which date do correction movements carry? |
| **Options** | (a) the approval date, never backdated; the believed divergence date informational only; (b) backdate to the divergence date |
| **Recommendation** | (a) |
| **Business impact** | Earlier months' reports are not restated; the CA decides whether an earlier period needs a manual adjustment |
| **Financial impact** | Gains or losses fall in the period of approval |
| **Inventory impact** | Stock history before the approval is unchanged |
| **Security and audit** | No backdating means no silent change to reported periods |
| **Dependencies** | — |
| **Blocks implementation?** | **Yes** |

#### R6: Value threshold for extra approval

| | |
|---|---|
| **Question** | Do large corrections need a second approver? |
| **Options** | (a) none in v1: every case needs one approval; (b) a second approver above ₹X |
| **Recommendation** | (a) |
| **Business impact** | Simple workflow; (b) adds a step for large cases |
| **Financial impact** | (b) adds control over large write-offs |
| **Inventory impact** | None |
| **Security and audit** | (b) needs a second approval record and a threshold setting |
| **Dependencies** | R3 |
| **Blocks implementation?** | **Yes** (decides the approval schema) |

#### R7: Accounting hand-off

| | |
|---|---|
| **Question** | How do corrections reach the books? |
| **Options** | (a) a correction register CSV for the CA; no GL posting; possible ITC reversals flagged; (b) post to a GL once Q2 is decided |
| **Recommendation** | (a) |
| **Business impact** | The CA books gains and losses from the register |
| **Financial impact** | Balance-moving lines are inventory gains/losses; ledger-only lines are listed separately so they are not booked as losses |
| **Inventory impact** | None |
| **Security and audit** | Export needs `reports.export`; GST ITC reversal flagged "confirm with the CA" (CA item 16) |
| **Dependencies** | Q2 for (b); CA item 16 for the flag text |
| **Blocks implementation?** | **Yes** (the register's shape) |

#### R8: Reversal

| | |
|---|---|
| **Question** | Can an applied correction be reversed? |
| **Options** | (a) yes, by a reversal case with the same approval, once per case; (b) no: open a new correction case instead |
| **Recommendation** | (a) |
| **Business impact** | A wrong correction is undone with a full trail |
| **Financial impact** | The reversal posts the opposite lines at the same unit values |
| **Inventory impact** | Refused if it would make stock negative |
| **Security and audit** | Original lines never touched; "Reversed by / Reverses" links; unique index allows one reversal |
| **Dependencies** | R1 |
| **Blocks implementation?** | **Yes** |

#### R9: Duplicate GRN whose payable was also doubled

| | |
|---|---|
| **Question** | When a duplicated GRN receipt also doubled the supplier payable, does the stock case fix the payable? |
| **Options** | (a) flag it in the case; the purchase-ledger fix belongs to D14; (b) correct the payable in the same case (crosses into purchasing) |
| **Recommendation** | (a) |
| **Business impact** | The payable stays wrong until handled under D14 or by the accountant |
| **Financial impact** | (a) leaves an overstated payable visible and flagged; (b) changes the purchase ledger |
| **Inventory impact** | None (the stock side is corrected either way) |
| **Security and audit** | (b) would need purchase-ledger permissions and locks inside an inventory workflow |
| **Dependencies** | D14 |
| **Blocks implementation?** | **Yes** for the scope of A11-R; (a) keeps it independent of D14 |

---

## 4. Existing business decisions

#### D1: OEE quality and reworked parts

| | |
|---|---|
| **Question** | Should reworked parts count as good in OEE quality? |
| **Options** | (a) keep (rework = good); (b) strict (first-pass good ÷ total); (c) both, strict as the headline |
| **Recommendation** | (c) |
| **Business impact** | Headline OEE drops by the rework rate (typically 0.2–1 point); the old figure stays as "OEE (rework accepted)" |
| **Financial impact** | None |
| **Inventory impact** | None (reworked parts still go to stock) |
| **Security and audit** | A recalculation migration of stored `quality`/`oee`, audited with a backup; **every historical OEE figure changes** |
| **Dependencies** | — (it would interact with D8 production records; schedule after Stage A) |
| **Blocks implementation?** | **Yes**: the OEE change, the quality phase metric, OI OEE thresholds |

#### D2: Financial status of a cancelled order

| | |
|---|---|
| **Question** | A fully cancelled, unpaid order reads "Fully Paid". Add a `Cancelled` status? |
| **Options** | (a) keep; (b) a new status plus a relabel migration; (c) a UI label only |
| **Recommendation** | (b) |
| **Business impact** | Reports that count "Fully Paid" orders (collection rate, payment behaviour) stop overstating settled orders |
| **Financial impact** | No amount changes |
| **Inventory impact** | None |
| **Security and audit** | The relabel migration changes existing records' status: backed up and audited |
| **Dependencies** | Q3 should include it |
| **Blocks implementation?** | **Yes**: that migration; multi-line orders |

#### D3: Sales returns

| | |
|---|---|
| **Question** | Where do returned goods go? |
| **Options** | (a) saleable stock; (b) quarantine → inspect → release or scrap; (c) scrap |
| **Recommendation** | (b) |
| **Business impact** | Returned goods are inspected before resale; also provides the quarantine stock that receipt inspection needs |
| **Financial impact** | Value held in quarantine until release; scrap written off; a GST credit note per G8 |
| **Inventory impact** | New quarantine stock; finished goods rise only on release |
| **Security and audit** | Release and scrap audited and permission-gated |
| **Dependencies** | G8 for the tax document |
| **Blocks implementation?** | **Yes**: returns, receipt inspection (#12), quality hold (#19) |

#### D4: Costing basis

| | |
|---|---|
| **Question** | Standard cost (today) or actual cost? Machine-hour rate and packaging in standard cost? |
| **Options** | (a) standard + reported variances; (b) weighted-average material cost; (c) FIFO by batch (needs #21). Independently: hour rate and packaging |
| **Recommendation** | (b), plus the hour rate and packaging |
| **Business impact** | Product costs rise when packaging is included; margins fall to their true level |
| **Financial impact** | Inventory value and COGS change from the switch-over date; history is not recomputed |
| **Inventory impact** | Stock valuation follows purchases |
| **Security and audit** | Price and BOM edits are audited (A5), so cost changes are traceable |
| **Dependencies** | Mould Master (machine-hour costing) for the full benefit; A11-R and D14 use "current unit value" until then |
| **Blocks implementation?** | **Yes**: costing upgrade, profitability by order |

#### D5: Money precision

| | |
|---|---|
| **Question** | Migrate money from `double precision` to `numeric(14,2)` (quantities `numeric(14,4)`)? |
| **Options** | (a) keep (rounded in code, ₹0.50 tolerance); (b) migrate |
| **Recommendation** | (b), with a dry run on a copy, a backup and a downtime window |
| **Business impact** | None visible if done carefully |
| **Financial impact** | Sums become exact; the tolerance could later drop to ₹0.01 |
| **Inventory impact** | Quantities become exact decimals |
| **Security and audit** | A one-off migration over every financial column; checksums before and after |
| **Dependencies** | Independent of GST (GST calculates in integer paise) |
| **Blocks implementation?** | **Yes**: the precision migration only |

#### D14: GRN reversal and purchase returns

| | |
|---|---|
| **Question** | How are wrong receipts reversed, and goods returned to a supplier? |
| **Options** | (a) GRN cancel only (unused stock, unpaid payable); (b) purchase return only, with a debit note; (c) both |
| **Recommendation** | (c) |
| **Business impact** | Receipt mistakes and rejects are handled in the app |
| **Financial impact** | Stock and payable reduced; supplier balance can go negative; last purchase price restored on cancel |
| **Inventory impact** | Stock out by REVERSAL or return movements |
| **Security and audit** | New permissions (e.g. `grn.cancel`, `grn.return`); audited; same-transaction locks on stock and payable |
| **Dependencies** | Procurement is on hold by owner instruction (2026-11-26); R9 defers to it |
| **Blocks implementation?** | **Yes**: purchasing (#10, #11) |

#### Q2: Accounting scope

| | |
|---|---|
| **Question** | A general ledger with GST returns inside NeuraOps, or an export to the plant's accounting software (usually Tally)? |
| **Options** | (a) a full GL; (b) a Tally export; (c) both, export first |
| **Recommendation** | (c) |
| **Business impact** | Plants keep filing through their accountant |
| **Financial impact** | None in NeuraOps; the export must reconcile to invoices, notes and ledgers |
| **Inventory impact** | None |
| **Security and audit** | Exports audited and permission-gated |
| **Dependencies** | GST-2's snapshot is the export's source |
| **Blocks implementation?** | **Yes**: #26, #35, G10 routing, R7 option (b) |

#### Q3: Multi-line sales orders and history

| | |
|---|---|
| **Question** | Orders hold one product. How are multi-line orders introduced, and what happens to history? |
| **Options** | (a) new orders can have lines; every existing order becomes a one-line order; (b) also merge historical orders sharing a customer PO |
| **Recommendation** | (a) |
| **Business impact** | One invoice per delivery can carry several lines |
| **Financial impact** | (a) none; (b) would renumber and merge receivables |
| **Inventory impact** | None |
| **Security and audit** | Additive, audited migration |
| **Dependencies** | Best after GST-2 (multi-line invoices with per-line rates); D2 |
| **Blocks implementation?** | **Yes**: #23 sales |

---

## 5. Dependencies between decisions

```
D8-A (Stage A) ──▶ D8-B (Stage B, after 10 pilot days + sign-off) ──▶ Mould Master (D12)
   │
   └──▶ order of migrations on neuraops: D8 (7) → then GST and/or A11-R (each rehearsed on top of the other)

G2, G7 ─┐
G9 ─────┼─▶ GST-1 ─┐
G3–G6 ──┘          ├─▶ GST-2 ─▶ GST-3 ─▶ (CA 1–15 + data entry + Q-CUT) ─▶ go-live
Q-G4a…Q-CUT ───────┘
GST-2 ─▶ G8 (GST-4), G1 (GST-5), GST-6 reports, Q3 multi-line, Q2 export
R1–R9 ─▶ A11-R          (independent of GST and of Stage A/B; its migration lands after D8)
D14 ─▶ purchasing (on hold) ; R9 defers to it
D3 ─▶ returns, receipt inspection ; G8 supplies the tax document
```

---

## 6. Standing restrictions (unchanged by any single approval)

- No push, merge, amend or history rewrite unless asked.
- `npm run db:migrate` (`prisma migrate dev` on `neuraops`) is never run. Migrations reach `neuraops` only through `migrate deploy` after an approval and a backup.
- No Mould Master until the D8 rollout is accepted; no procurement.
- No GST tax behaviour, invoice schema or invoice print changes before G2–G7 + G9 are approved. Issued invoices are never rewritten.
- No A11-R code before R1–R9 are answered.
- Read-only `SELECT`s on `neuraops` only when a task needs them.

---

## 7. Inconsistencies found on 2026-11-28 (and how they are handled)

| # | Finding | Handling |
|---|---|---|
| 1 | The preflight §6 required the step-3 dry run; the rehearsal report §7 and the handoff allowed skipping it when checksums match | Made an explicit owner choice (D8-A, A2); recommendation: run it |
| 2 | The preflight did not list the freeze commands, the zero-connection check, the link's audit row, the backend's startup permission sync, UTC on restored copies in steps 2–3, or the migration-file checksums | Added to the preflight §6 (2026-11-28) |
| 3 | The dev app is still writing to `neuraops` (refresh-token rotation at 2026-11-28 10:31 IST; 190 rows). `audit_logs` unchanged since 2026-11-26 22:41 IST | Freeze stays step 1; write-sentinel counts added to the checklist |
| 4 | Steps 8–9 of the preflight (pilot switch, smoke check) did not say who performs them or that the smoke check writes permanent records | D8-A sub-choices A3, A4 |
| 5 | Stage B pilot days cannot accrue from the demo generator on `neuraops` (it records Shivneri through the old daily entries) | Stated in D8-B; owner question added |
| 6 | The owner's dev backend (started 2026-11-26 22:25) runs D8 code against `neuraops`, which has no D8 schema. It has already synced the D8 permissions into `neuraops` (65 permissions; `production.signoff` granted to the Company Admin and Production Manager roles in both companies). D8 screens on the dev app are expected to fail until Stage A (not tested) | Recorded; no data risk to ERP tables (the 2026-11-28 checksums equal the rehearsal's). Stage A step 7 therefore expects no new permission grants |
| 7 | GST register (older) vs contract (later): G2 register offers 4/6 digits, the contract also allows 8; G7 register recommends a per-product rate, the contract an HSN rate schedule (Q-G7a keeps the choice open); G9 register treats overseas as INTER with an endorsement, the contract refuses overseas in M1 | §2 states that approval means the contract version |
| 8 | A11-R design R3 (approve = Company Admin only) conflicts with the role catalogue, which gives the Inventory Manager every inventory permission (`catalog.ts:420`) | Implementation note in R3 and in the A11-R readiness review |
| 9 | The GST contract names one place that computes the tax-inclusive order value (`order-finance.service.ts:593`); the code has six (`order.model.ts:196-199`, `receivables.ts:57`, `order-finance.service.ts:593`, `dashboard.service.ts:352`, `invoices.service.ts:236`, the order form) | New owner question T1 (§2.2); all six listed in [GST_IMPLEMENTATION_READINESS.md](GST_IMPLEMENTATION_READINESS.md) §1 |
| 10 | GRN tax rate is validated 0–28% (`stock-intake.service.ts:42`), while a 40% rate exists since September 2025 | Outside GST M1 (purchase side); noted for a later small fix and decision |

---

## 8. Sign-off

Write the decision, a change, or "later". An empty row means **not approved**.

| Item | Decision | Owner | Date |
|---|---|---|---|
| D8-A Stage A | **☑ approve** · A2 dry run: **☑ run** · A3 pilot switch: **☑ owner** · A4 smoke writes: **☑ read-only** · A5 restart: **☑ owner**. Executed 2026-11-28 through step 7 ([D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §10); steps 7.3, 8, 9 and the restart are the owner's | Owner (in session) | 2026-11-28 |
| REL-1 Release scope | **☑ (b) Goods receipt released with limitations; Invoicing held** ([RELEASE_SCOPE.md](RELEASE_SCOPE.md) §5) | Owner (in session) | 2026-11-28 |
| D8-B Stage B | (only when the conditions are met) · pilot days from: ☐ manual runs ☐ generator change | | |
| G2, G3, G4, G5, G6, G7, G9 | ☐ approved as in the contract ☐ approved with changes: ____ | | |
| Q-G4a, Q-G4b, Q-G5a, Q-G6a, Q-G7a, Q-G7b, Q-G9a, Q-G9b, Q-CUT, T1 | answers: ____ | | |
| G1 | ☐ (a) ☐ (b) ☐ (c) | | |
| G8 | ☐ design approved · permission ☐ `sales.edit` ☐ `invoicing.credit` · time limit ☐ warn ☐ refuse | | |
| G10 | ☐ later ☐ now · turnover > ₹5 cr since 2017-18: ☐ yes ☐ no | | |
| CA items 1–16 | ☐ received in writing (attach) | | |
| R1–R9 | ☐ all as recommended ☐ changes: ____ | | |
| D1, D2, D3, D4, D5 | each: ____ | | |
| D14, Q2, Q3 | each: ____ | | |

# Post-D8 stabilisation report — 2026-11-26

**Scope:**
- close the technical findings of the capability audit (`docs/CAPABILITY_AUDIT_2026-11-26.md`);
- plan A8 without changing behaviour;
- prepare GST invoice correctness without implementing tax behaviour.

**Branch:** `feature/operations-intelligence`. Not pushed, not merged.

**Not touched:**
- the dev DB `neuraops` (no migration, no query, no mode change, no linker);
- D8 Stage A/B;
- the Mould Master;
- procurement.

## 1. Starting state

- Branch `feature/operations-intelligence` at `f7a3fe7` (the audit commit), one commit ahead of `origin`. Working tree clean.
- **Documents named in the brief that did not exist:**
  - `docs/POST_D8_REMAINING_ROADMAP.md` and `docs/POST_D8_BUSINESS_DECISIONS.md` (both created now);
  - `docs/POST_D8_PRODUCTION_READINESS.md` (not created: not a deliverable). The existing `docs/PRODUCTION_READINESS_CHECKLIST.md` covers that ground.
- **Baseline browser walkthrough before any change:** 95/95 (19:35).

## 2. Findings: what was fixed, what was already resolved, what remains

| Finding | Status | What was done | Evidence |
|---|---|---|---|
| **F1** flaky e2e (corrections test compared two unordered reads) | ✅ fixed | Both reads (and the reversal read) ordered by id; an explicit check that the two movements exist. Assertion not weakened | 12/12 on six consecutive runs; commit `870c838` |
| **F2** `route-coverage.spec` checked 20 of 31 controllers | ✅ fixed | Routes discovered from `AppModule` metadata (`route-inventory.ts`). The unit spec cross-checks every `@Controller` in `src/`, proves the check is not vacuous and that the guard refuses a route without a policy. A new e2e checks the running router equals the inventory and calls **every route** as anonymous (401), with an invalid token (401), as a user without permissions (403), as an admin without the module (403) and as the Super Admin (403 on company routes) | unit route-coverage 9/9; `route-access.e2e` 6/6; all 267 routes comply; commit `98782f5` |
| Reports without value checks | ✅ fixed | **Correction to the audit:** 15 reports, not 14 (the reconciliation suite has 10 tests but covers 9 reports). A new suite asserts hand-calculated values for all 15, with filters, an empty period and tenant isolation. **No report defect found** | `report-values.e2e` 16/16 on three consecutive runs; commit `cade101` |
| **A5** audit gaps | ✅ fixed | Master data (create/edit with changed fields/delete), order creation, deliveries (invoice), payments from order and ledger, supplier payments, manual payables, GRNs, monthly finance, daily machine entry edits. All in the same transaction | `audit-trail.e2e` 8/8; **7 of the 8 fail on the previous code** (run in a temporary worktree); commit `d86a915` |
| **F3** stale TPM readiness text | ✅ fixed | TPM is partially ready (D9, D10 exist; OI-11 metrics missing); totals 9/16/1 | `operations-intelligence.e2e` 14/14; commit `7d0054f` |
| **F4** stale documents | ✅ updated | `KNOWN_LIMITATIONS.md`, `FRONTEND_ROUTE_AUDIT.md`, `API_DOCUMENTATION.md` (route count, `/health/ready`, audited events), OI plan TPM note, matrix, `Memory.md`, `SESSION_HANDOFF.md` | this commit |
| **A8** stock edits through master `PUT/PATCH` | 🟥 plan ready, **awaiting approval** | §5. No behaviour changed | — |
| **A1** GST | 🟥 design ready, **awaiting decisions** | [GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md), [GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md) | — |
| **A11** data-quality stock check ignores counted adjustments | open | Not in this brief's A–F list; needs stock movements in the report dataset (S) | `intelligence/data-quality.ts:254` |
| Already resolved before this work | — | Stock ledger on the dev DB (since 2026-11-20); production orders (D8 slice 5) and maintenance work orders (D10); the documents still saying otherwise are now corrected | — |

### A5 in detail

**Events added:**
- master data: `raw_material.*`, `packaging_material.*`, `product.*`, `machine.*`, `supplier.*`, `customer.*`, `manual_job.*`, `defect_type.*`, `downtime_reason.*` (`.created` / `.updated` / `.deleted`);
- sales: `order.created`, `order.delivered`, `order.payment_recorded`;
- purchases: `purchase_ledger.payment_recorded`, `purchase_ledger.created`, `grn.created`;
- finance: `finance.created` / `finance.updated` / `finance.deleted`;
- production: `production.machine_entry_updated`.

**Each row carries:**
- the actor (from the request: id, email, role);
- the company;
- the entity id;
- the record's code and name;
- for edits, `changes: { field: { from, to } }` for changed fields only, so a save with no change writes nothing.

**Exclusions and behaviour:**
- Stock levels are excluded from master edits because they are audited as `inventory.stock_adjusted`.
- A refused change (e.g. a payment above what is pending) leaves no audit row.
- The audit log remains append-only. The new test proves that UPDATE and DELETE are refused even for the database owner, and that the API role cannot TRUNCATE.

**Already audited before (verified):** permission and configuration changes (roles, employee role and status, invitations, module entitlements, company settings, recording mode, OI settings), cancellations, credit notes, invoice status, stock adjustments, production deletions, corrections, sign-off.

**Deliberately not audited:**
- creation of production records (the record and its stock movements are the trail);
- read-only previews.

**Business behaviour:** no figure, rule or permission changed.

## 3. Tests run (exact results)

| Check | Before (start of day) | After all changes |
|---|---|---|
| Backend typecheck / lint / format | clean | clean |
| Unit | 256/256 (34 suites) | **259/259** (34 suites; +3 route coverage) |
| E2E on `neuraops_test` | 318/319 (F1 flaky) | **349/349** (28 suites; +6 route access, +16 report values, +8 audit trail) |
| Tenant isolation (`tenancy-isolation.e2e`) | 35/35 | 35/35; plus isolation checks in the three new suites |
| Concurrency (in e2e: simultaneous deliveries, run saves, corrections, order limits) | pass | pass |
| Frontend `tsc -b` / eslint / build | clean / 0 errors, 23 warnings / OK | same (no frontend code changed) |
| Frontend → backend API paths | — | **99 distinct calls, all resolve** to registered routes |
| Browser walkthrough (95 checks, throwaway DB, dropped) | 95/95 at 19:35 | **95/95 at 19:57** on the changed backend |

**Flaky or failing:** none after the F1 fix.

**Not run:**
- the smoke safety self-test (`safety.test.cjs`): its runner was not changed this session; it passed 8/8 earlier on 2026-11-26;
- load tests and Docker runtime (unchanged gaps).

## 4. Database and migration impact

- **No migration was created. No schema changed.**
- E2E ran on `neuraops_test`. The browser walkthrough ran twice, each time on its own `neuraops_smoke_*` database, dropped afterwards (none remain).
- **The dev DB `neuraops` was not touched.**
- The A5 change writes extra `audit_logs` rows only. A8 needs no migration. GST will need one additive migration (design §5), after the D8 migrations and with its own approval.

## 5. A8 — implementation plan (awaiting approval; nothing changed)

**1. Every affected endpoint:**
- `PUT` and `PATCH /rawmaterial/:id` (`inventory.edit`);
- `PUT` and `PATCH /packaging-materials/:id` (`inventory.edit`);
- `PUT` and `PATCH /product/:id` (**`products.edit`**).

Each calls `recordStockEdit()` (`masters/master-crud.service.ts`), which posts an `ADJUSTMENT` movement with the generic reason "Changed on the master record" and audits `inventory.stock_adjusted`. Creation with opening stock (`POST` on the same three) posts an `OPENING` movement and is a separate, legitimate path.

**2. Frontend forms:**
- `MaterialForm.tsx:108` removes `currentStockLevel` from the body when editing;
- `ProductDetailsInputForm.tsx:167` sends `currentStock` only on create, and the field is disabled on edit (line 384).

**The web app never changes stock through these endpoints.**

**3. Legitimate workflows:**
- receipts (GRN);
- production;
- deliveries;
- corrections;
- the stock card's **counted adjustment** (`POST /inventory/adjustments`: counted quantity, mandatory reason, `inventory.edit`, audited, `StockCardPage.tsx:82`).

The demo generator updates materials only for price and packaging links, never stock.

**4. How stock adjustments should be done:** through the stock card's counted adjustment only.

**5. Change proposed (option A in the register):**
- `PUT/PATCH` refuses a `currentStockLevel` / `currentStock` that differs from the stored value: 400 with the field error "Change stock with a counted adjustment on the stock card". An unchanged value is accepted, so forms that echo it keep working.
- Opening stock on create is unchanged.
- `recordStockEdit` is no longer called from updates.

**Migration and compatibility impact:**
- no database migration;
- no stored figure changes;
- the web app is unaffected;
- **4 e2e tests use the old behaviour** and would move to `/inventory/adjustments`: `integrity.e2e:301`, `stock-ledger.e2e:202`, `masters.e2e:191`, `masters.e2e:198`. The assertions on movements and audit stay, with the adjustment's reason;
- external API clients: none known. The change would be listed in `API_DOCUMENTATION.md`.

**Security:** closes the path by which `products.edit` alone can change finished-goods stock.

**Tests to add:**
- each of the six routes refuses a stock change and accepts an unchanged value;
- the stock card still adjusts;
- a test that fails on the current code.

**Size:** S.

## 6. GST — remaining scope and decisions

The design ([GST_IMPLEMENTATION_DESIGN.md](GST_IMPLEMENTATION_DESIGN.md)) found nine defects or gaps. Beyond A1, the most important are:
- printed invoices read today's company and customer data (no snapshot);
- freight is untaxed;
- credit notes are not GST documents;
- B2C buyers cannot be invoiced;
- the company's `gstRegistered` and `defaultGstRate` are ignored.

**Proposed slices:** GST-1 masters, GST-2 calculation + snapshot + immutability, GST-3 printing, GST-4 credit/debit notes, GST-5 history per G1, GST-6 tax reports.

**Decisions needed:** G1 (historical invoices) and G2 (HSN) as asked, plus G3–G10 ([GST_BUSINESS_DECISIONS.md](GST_BUSINESS_DECISIONS.md)). The cross-module register is [POST_D8_BUSINESS_DECISIONS.md](POST_D8_BUSINESS_DECISIONS.md).

## 7. Recommended next implementation milestone

**GST milestone 1 = GST-1 + GST-2 + GST-3:** new invoices correct, snapshotted and immutable.

It can start as soon as the owner decides G2, G3, G4, G5, G6, G7 and G9. G1 only gates GST-5, so its safe default (keep issued invoices as issued) does not block the milestone.

**In parallel, independent of GST:**
- the D8 Stage A approval;
- the A8 change (S) once approved;
- A11 (S).

## 8. Outstanding risks

- **D8 is not deployed** on the dev DB. Every day of delay keeps the double entry in legacy recording.
- **Inter-state invoices are wrong today** (A1) and will stay so until GST milestone 1.
- The audit log grows faster (one row per payment, receipt, delivery and master edit). Volume is small for plant-scale data, but the audit page lists without archiving.
- Frontend has no automated unit tests. The browser walkthrough covers the D8 production screens only.

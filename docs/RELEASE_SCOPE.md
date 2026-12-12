# Release scope: initial controlled release

**Prepared:** 2026-11-28, on `feature/operations-intelligence` (on top of `69eb1fa`).
**Decision it implements:** the owner's instruction of 2026-11-28 to ship only functionality that is implemented and verified. Only RELEASE_READY is on by default; RELEASE_READY_WITH_LIMITATIONS needs the owner's explicit approval before it is exposed.
**Status:** the release gate is built and tested. **Owner decision REL-1 (2026-11-28): Goods receipt is released with its limitations; Invoicing stays held back until GST milestone 1 (§5).** Nothing in this document approves D8 Stage A or B, GST, A11-R, a migration or any change to `neuraops`. (Stage A was approved separately by the owner the same day; see [D8_STAGE_A_PREFLIGHT.md](D8_STAGE_A_PREFLIGHT.md) §10.)

The capability evidence comes from [MODULE_COMPLETENESS_MATRIX.md](MODULE_COMPLETENESS_MATRIX.md), [CAPABILITY_AUDIT_2026-11-26.md](CAPABILITY_AUDIT_2026-11-26.md) and [STABILISATION_VERIFICATION_REPORT.md](STABILISATION_VERIFICATION_REPORT.md). Each status was then re-checked against the code: routes, guards, screens and the e2e suites named below. A page that renders, or an API that returns 200, did not count as evidence.

---

## 1. Classification rules

| Status | Meaning | Exposed? |
|---|---|---|
| **RELEASE_READY** | Every screen and route in the module completes its workflow for the cases it accepts, is verified on PostgreSQL with row-level security, and records correct documents and amounts. Missing adjacent features are simply absent, with no half-built screens, and are listed in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). | Yes |
| **RELEASE_READY_WITH_LIMITATIONS** | Built and tested, but an exposed workflow can, in a normal case the screen accepts, **issue a wrong legal/tax document** or **create an accounting record the app cannot correct**. | **Only after owner approval** |
| **UNDER_CONSTRUCTION** | Designed or catalogued, not built (e.g. planned reports, the A11-R and GST designs). | No: Under Construction page |
| **NOT_AVAILABLE** | Not built and not designed for this release (e.g. moulds, scheduling). | No: no screen, no route |
| **BLOCKED_PENDING_APPROVAL** | Built or ready to build, waiting for a separate owner approval (D8 Stage A/B, GST M1, A11-R, procurement). | No |

Status labels (D2) and metric definitions (D1) were treated as **documented limitations of a ready module**, not as grounds to hold it back. Neither changes an amount, and the OEE screen shows first-pass yield beside OEE. The owner may want a stricter line; see §8.

## 2. Modules (the unit the release gate switches)

The eight questions from the brief, per module. ✔ = yes, with the evidence named; ✖ = no; — = not applicable.

| Module | Backend | Frontend | Business rules | Permissions | Tenancy | Constraints & transactions | Tested workflows (e2e on PostgreSQL) | Safe for real use | **Release status** |
|---|---|---|---|---|---|---|---|---|---|
| Dashboard | ✔ | ✔ | ✔ | ✔ | ✔ per-company totals | — (read) | `tenancy-isolation`, `report-values` (executive overview) | ✔ | **RELEASE_READY** |
| Reports & Intelligence | ✔ 25 built | ✔ | ✔ | ✔ per-report `requires` | ✔ | — (read) | `report-values` 16, `intelligence-reconciliation` 10, `intelligence` 8 | ✔ for the 25 built; 30 planned are UNDER_CONSTRUCTION (§4) | **RELEASE_READY** |
| Operations Intelligence | ✔ | ✔ | ✔ OI-1…OI-7 | ✔ view/manage/approve/configure | ✔ | ✔ | `operations` 21, `operations-intelligence` 14, `fmea` 6, `pokayoke` 5, `fives` 6, `defect-capture` 10 | ✔ | **RELEASE_READY** (non-core: the Super Admin approves it per company) |
| Machines | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | fixtures of every production suite, `maintenance` 8 (release sets status), `route-access` | ✔ (no hour rate or status history: absent, not broken) | **RELEASE_READY** |
| Maintenance | ✔ | ✔ | ✔ D10 | ✔ incl. approve | ✔ | ✔ | `maintenance` 8 | ✔ | **RELEASE_READY** |
| Products & BOM | ✔ | ✔ | ✔ cycle check, multi-level cost | ✔ | ✔ | ✔ | `masters` 11, `integrity` (BOM), `audit-trail` | ✔ | **RELEASE_READY** |
| Inventory | ✔ | ✔ | ✔ ledger, A8, A11 | ✔ | ✔ | ✔ locks, append-only ledger | `stock-ledger` 9, `stock-edit-control` 9, `stock-ledger-data-quality` 9 | ✔ (A11-R correction is BLOCKED, R1–R9) | **RELEASE_READY** |
| Production (daily entries, downtime, changeovers, defects) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ per-machine-day lock | `integrity`, `changeovers` 6, `downtime-reasons` 6, `defect-capture` 10, `audit-trail` | ✔ | **RELEASE_READY**. The D8 run entry, orders, corrections and sign-off are BLOCKED (§3) |
| Suppliers | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `masters`, `integrity` (delete with payables refused) | ✔ | **RELEASE_READY** |
| **Goods receipt (GRN)** | ✔ | ✔ | ✖ **no reversal or purchase return (D14)** | ✔ | ✔ | ✔ | `integrity`, `audit-trail` | ✖ a mistaken receipt leaves a supplier payable the app cannot reduce (only a payment lowers it) | **RELEASE_READY_WITH_LIMITATIONS → held** |
| Customers | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `masters`, `tenancy-isolation` | ✔ | **RELEASE_READY** |
| Sales (orders, deliveries, payments, credit notes) | ✔ | ✔ | ✔ (one product per order, Q3; a cancelled unpaid order reads "Fully Paid", D2) | ✔ | ✔ | ✔ concurrency-safe | `integrity`, `audit-trail`, `tenancy-isolation` | ✔ amounts correct; label caveat documented | **RELEASE_READY** |
| **Invoicing** | ✔ | ✔ | ✖ **always CGST + SGST: no IGST, place of supply or HSN (A1); no issue-time snapshot (G3); freight after tax (G5)** | ✔ | ✔ | ✔ | `integrity` (status rules), `tenancy-isolation` | ✖ an inter-state tax invoice is non-compliant | **RELEASE_READY_WITH_LIMITATIONS → held** |
| Ledgers | ✔ | ✔ | ✔ invoiced-basis receivable | ✔ | ✔ | ✔ | `integrity` (receivables), `audit-trail`, `tenancy-isolation` | ✔ | **RELEASE_READY** |
| Finance & P&L | ✔ | ✔ | ✔ manual monthly P&L | ✔ | ✔ | ✔ | `audit-trail` (finance), `tenancy-isolation`, P&L unit tests | ✔ | **RELEASE_READY** |
| Employees, Settings (core) | ✔ | ✔ | ✔ | ✔ 9 system roles | ✔ | ✔ | `auth` 22, `onboarding` 40, `platform` 11, `route-access` 6 | ✔ (no MFA: hardening item) | **RELEASE_READY** |

**Result:** 15 of 17 modules are release-ready. Of the two released only with limitations, the owner approved Goods receipt on 2026-11-28 (REL-1), so **16 of 17 are offered**. Invoicing is held back.

**What holding a module back means in practice** (written for both; since REL-1 only Invoicing is held):
- **Deliveries still raise their invoice record.** The receivable is invoiced-and-unpaid, and numbering continues. Only the Invoicing screens are unavailable: the list, the detail and the printed tax invoice.
- **Material comes into stock through a counted adjustment on the stock card** (`inventory.edit`, with a reason, audited). Manual payables and supplier payments remain in Ledgers.
- **Reports:** 4 of the 25 built reports need Goods receipt data and move to "Planned" while it is held: inventory ageing, procurement spend, supplier scorecard, purchase price variance. That leaves **21 reports, or all 25 now that Goods receipt is approved.** No report needs Invoicing.

## 3. Features gated inside released modules

| Feature | Status | How it is gated (server) | What a user sees |
|---|---|---|---|
| D8 production run entry, production orders, authorised corrections, pilot verification and sign-off | **BLOCKED_PENDING_APPROVAL** (Stage A / Stage B) | The company's production recording mode. Only a Super Admin can change it; the change is audited and needs a reason. Legacy companies get 409 on runs, orders and sign-off; corrections need a linked run, which legacy companies do not have | Not in the menu; typed URLs show "Not enabled for this company" |
| Run links (D8 history review) | **BLOCKED_PENDING_APPROVAL** | The page is now shown only with the run entry. The read-only review API `GET /production/history-links` stays open, because it only counts the company's own entries and its e2e asserts access for a legacy company | Not in the menu for legacy companies; the URL shows "Not enabled for this company" (new) |
| 30 catalogued reports without a builder | **UNDER_CONSTRUCTION** | `GET /intelligence/reports/:key` → 404 "not available yet" | Hidden by default; listed under "Planned"; the URL shows the Under Construction page (new) |
| A11-R ledger correction | BLOCKED (R1–R9) | Not built | Nothing |
| GST milestone 1 | BLOCKED (G2–G7, G9, T1) | Not built | Nothing |
| Moulds, procurement, inspection, scheduling, shift master, batch traceability, process sheets, parameters, energy | NOT_AVAILABLE / BLOCKED (procurement: owner hold, D14) | No routes | No menu entries, no screens |

**The Super Admin's switch to pilot is the D8 approval gate.** Stage A also involves migrations, linking and the dev database, and none of that is touched by this work.

## 4. How availability is enforced

The existing access architecture is extended, not duplicated:

```
request → AccessGuard → policy → session (from DB) → RELEASE (new) → entitlement + dependencies → permission
```

- **`Backend/src/modules/access/release.ts`:** a code-reviewed table with each module's release status, the planned description shown to users, and the limitations.
- **`RELEASE_APPROVED_MODULES`:** an environment variable listing the WITH_LIMITATIONS modules the owner has approved. Approval is server-side, reviewable in the deployment config, and needs no migration.
  - Only `invoicing` and `grn` are accepted.
  - Any other value (a release-ready module, an unknown key, an UNDER_CONSTRUCTION module) **stops the API booting**.
- **`AccessService`:** every module view carries `release: { status, available, approved, planned }`. `effective` now also requires `release.available`. Because company permissions are already filtered by `effective`, the menu, "All modules", search and report access follow automatically.
- **`AccessGuard`:** checks release **before** entitlement and permission. It answers `403 MODULE_NOT_RELEASED` ("GST & Invoicing is not available in this release of NeuraOps.") to every company and every role, Company Admin included.
- **Entitlements stay separate:**
  - a company may still request a module, and the Super Admin may still approve it in advance;
  - nothing in the database changes;
  - the module only becomes usable once it is released.
  - Existing APPROVED entitlements (Shivneri, Rajhans) are untouched.
- **The Super Admin and Company Admin boundaries are unchanged.** Super Admins still get `COMPANY_ONLY` on ERP routes.
- **Web app:**
  - `Allowed` (the page guard) shows the shared **Under Construction** page (`components/common/UnderConstruction.tsx`): module name, neutral "Under construction" label, planned functionality, "not available in the current release", Back to Dashboard. It never shows a date (no approved date exists);
  - links into held modules are shown only when they can open (dashboard tile, order detail, stock card references, "Order" on low-stock rows);
  - the company Modules page shows "Under construction" with no Request option;
  - the Super Admin pages show "Not in this release".

## 5. Decision for the owner: REL-1

| | |
|---|---|
| **Question** | Release Invoicing and/or Goods receipt with their limitations? |
| **Options** | (a) hold both (the default, as built); (b) release Goods receipt only: receipts work; correct a mistaken receipt with a stock count, and settle the payable outside the app; (c) release Invoicing only: inter-state invoices must be corrected outside the app until GST M1; (d) release both |
| **Recommendation** | **(b)**. GRN mistakes are rare and visible, and the purchase ledger stays reviewable. Without GRNs a plant has no supplier payables from receipts and loses 4 reports. **Keep Invoicing held** until GST milestone 1, because a non-compliant tax invoice leaves the plant. If the plant only has intra-state customers, (d) is defensible. |
| **Owner decision (2026-11-28)** | **(b) Goods receipt only.** Recorded as `RELEASE_APPROVED_MODULES=grn` in the dev `Backend/.env`; set the same in `deploy.env` for a deployment |
| **What approval authorises** | Setting `RELEASE_APPROVED_MODULES` (e.g. `grn`) in the deployment configuration and recording it here. **No code, migration or data change.** |
| **Reversal** | Remove the value and restart the API. No data changes either way. |

## 6. Release verification matrix

All runs on 2026-11-28. The e2e suites run on `neuraops_test`, and the browser walkthrough on a throwaway `neuraops_smoke_*` database. **`neuraops` was not touched.**

### Functional

| Check | Evidence | Result |
|---|---|---|
| Primary workflows of every released module | 388 e2e tests in 31 suites (§2 names the suite per module) | ✔ 388/388 |
| CRUD and validation | `masters` 11 (create, merged update, duplicates 409, all missing fields at once, delete blocked when referenced), `integrity` 21 | ✔ |
| Search and filters | Lists search, sort and page in the browser (`DataTable`); report filters go to the API (`report-values`). No frontend unit tests exist (known gap) | ✔ API · ⚠ UI by typecheck, build and walkthrough only |
| Reports and dashboards | 25 built reports value-checked (`report-values` 16 + reconciliation suites); dashboard per company (`tenancy-isolation`) | ✔ |
| Error handling | Coded errors (`CodedError` codes in API_DOCUMENTATION); `ErrorState` in the UI; the release refusal has its own message | ✔ |
| Audit history | `audit-trail` 8 (master data, BOM, GRN, order/delivery/invoice/payments, supplier payments, finance, machine-entry edits, append-only) | ✔ |
| Released workflows work with the held modules off | `release-availability`: stock counted in, production, order delivered (invoice record raised), ledgers, machines | ✔ |

### Security

| Check | Evidence | Result |
|---|---|---|
| Direct API access to unreleased modules | `release-availability`: 5 Invoicing/GRN routes (GET list/one, PUT status, GET/POST receipts) → 403 `MODULE_NOT_RELEASED`; nothing written | ✔ |
| Release before role | An operator without the permission gets `MODULE_NOT_RELEASED`; on a released module the same operator gets `PERMISSION_DENIED` | ✔ |
| Entitlement cannot override release | A company with Invoicing APPROVED is still refused; a request is recorded as PENDING and stays unusable | ✔ |
| Approval works and is scoped | Approving `invoicing` opens it; `grn` stays refused until approved too | ✔ |
| Invalid approval cannot widen the release | `RELEASE_APPROVED_MODULES=sales,moulds,…` refused at boot (`release.spec`) | ✔ |
| Direct URL access to disabled screens | Page guard shows the Under Construction page; D8 screens show "Not enabled for this company" | ✔ browser (§7) |
| Unbuilt reports | API 404; Under Construction page in the UI | ✔ |
| D8 closed to legacy companies | `release-availability` (runs, orders 409, sign-off refused, mode legacy) + D8 suites + walkthrough step 1 | ✔ |
| Tenant isolation | `tenancy-isolation` 21 (RLS sweep, composite FKs, pooled-connection leak test) | ✔ |
| Role and permission enforcement | `route-access` (every one of the 267 routes called without access), `route-coverage` (unit), `auth` 22 | ✔ |
| Super Admin restrictions | `release-availability` (Super Admin → `COMPANY_ONLY` on ERP); `platform` 11; `onboarding` 40 | ✔ |

### UI

| Check | Evidence | Result |
|---|---|---|
| No dead navigation links | The menu, "All modules" and search are built from permissions, which exclude unreleased modules; Run links follows the run entry. Code sweep: no `href="#"`, no empty `onClick`, no "coming soon" | ✔ |
| No non-functional buttons | Code sweep (above). Every "Receive stock" / "Order" / invoice link is gated on the permission | ✔ |
| No unfinished forms exposed | The GRN form is behind the release gate; no other partial form exists | ✔ |
| No misleading success messages | No action reports success without saving (sweep); the refused APIs return 403 before any write | ✔ |
| Under Construction pages render | Browser walkthrough, release checks (§7) | ✔ |
| Responsive behaviour | Unchanged layout primitives; the new page is a centred card (`max-w-xl`) | ✔ by construction · ⚠ not screenshot-checked on a phone |

### Regression

| Gate | Result |
|---|---|
| Backend typecheck, lint, format | ✔ clean |
| Backend unit | ✔ **281/281** (36 suites; was 272/35, +9 `release.spec`) |
| Backend e2e | ✔ **388/388** (31 suites; was 379/30, +9 `release-availability`) |
| Frontend typecheck (`tsc -b`) | ✔ 0 errors |
| Frontend lint | ✔ 0 errors, 23 warnings (baseline unchanged) |
| Frontend build | ✔ |
| Walkthrough safety tests | ✔ 8/8 |
| Browser walkthrough | ✔ **103/103** (95 existing + 8 release checks) |

## 7. Browser walkthrough

**103/103 on 2026-11-28 12:22 IST**, run on a throwaway database. That's the 95 existing D8 checks plus 8 new release checks, which run as Rajhans's Company Admin in step 1's session:
1. the menu has no Invoices, Stock intake, Intake history or Run links;
2. `/invoices` shows the Under Construction page (name, status, planned functionality, "not available in the current release", Back to Dashboard);
3. `/rawmaterialstock-entry` shows the Under Construction page and no form;
4. Back to Dashboard returns to the dashboard;
5. `/run-links` says "Not enabled for this company";
6. `/reports` opens on Available, with no planned or GRN-based report;
7. a planned report's URL shows the Under Construction page;
8. the API answers 403 `MODULE_NOT_RELEASED`.

The walkthrough backend pins `RELEASE_APPROVED_MODULES=''` (the release default), whatever `Backend/.env` approves.

**Two earlier runs failed, and both failures were fixed:**
- **12:14:** the demo generator could not onboard companies, because a first version refused entitlement *requests* for unreleased modules. That refusal was removed, so entitlements stay separate from release.
- **12:18:** the release checks first used extra sign-ins and hit the 10-per-minute login limit. They now reuse step 1's session.

## 8. Completed and remaining

### By capability (35, from the completeness matrix)

| | Count | Share |
|---|---|---|
| ✅ complete, verified on PostgreSQL | 15 | 43% |
| 🟨 built, not fully verified | 1 | 3% |
| 🟧 partial | 11 | 31% |
| ⬜ not implemented | 8 | 23% |

### By release status (each capability once, by what is exposed)

| Release status | Count | Capabilities |
|---|---|---|
| RELEASE_READY, complete | 14 (40%) | #1 tenants, #2 users/roles, #3 dashboard & OI, #6 products, #7 BOM, #8 materials, #15 production execution (daily entries), #22 maintenance, #24 dispatch, #28 suppliers, #29 ledgers, #32 reports (25 built), #33 audit, #34 settings |
| RELEASE_READY, built part only | 10 (29%) | #4 machines, #9 inventory, #16 shift (field only), #19 quality (SPC, FMEA, Poka-Yoke), #20 rejection (defect lines), #23 sales (single-line), #26 finance (manual P&L), #27 costing (standard), #31 alerts (computed), #35 integrations (email) |
| RELEASE_READY_WITH_LIMITATIONS, approved (REL-1) | 1 (3%) | #11 goods receipt (no reversal, D14) |
| RELEASE_READY_WITH_LIMITATIONS, held | 1 (3%) | #25 invoicing (GST, A1) |
| BLOCKED_PENDING_APPROVAL | 2 (6%) | #10 procurement (owner hold, D14), #13 production planning (D8 orders) |
| NOT_AVAILABLE | 7 (20%) | #5 moulds, #12 inspection, #14 scheduling, #17 parameters, #18 process sheets, #21 traceability, #30 energy |

**Offered in this release:** 25 of 35 capabilities (71%) have something usable: 24 release-ready plus Goods receipt under REL-1. 14 of them (40%) are complete. **Reports:** 25 of the 55 catalogued are built (45%), and all 25 are available now that Goods receipt is released.

### What remains

Sizes from [POST_D8_REMAINING_ROADMAP.md](POST_D8_REMAINING_ROADMAP.md): S is up to 2 days, M is about a week, L is 2–4 weeks. The totals are effort estimates from those sizes, not delivery dates.

| Group | Items | Effort |
|---|---|---|
| Waiting only for an owner decision (no build needed) | REL-1 (§5), D8 Stage A (rehearsed), Stage B after a 10-day pilot | ops only |
| Ready to build once decided | GST M1 (3a: M+M+S), GST-4/5/6 (3b, 3c), A11-R (4c: M) | ≈ 4–5 weeks |
| Needs the D8 rollout accepted first | Mould Master (6: L), planning upgrade (9: M), scheduling (11: L), process/parameters/energy (14: L) | ≈ 7–13 weeks |
| On hold or needs decisions | Purchasing (7: L, D14 + owner hold), quality & inspection (8: L, D3/D1), multi-line orders (13: L, Q3/D2), costing (15: M, D4), money as numeric (16: M, D5), Tally/GL (17: M–L, Q2) | ≈ 10–17 weeks |
| Independent | Shift master (10: S–M), traceability (12: L), alerts/scheduler (18: M), go-live hardening (19: M: MFA, CSP, frontend tests, server paging, code splitting), OI-4/OI-5 (20: L) | ≈ 7–12 weeks |

**Total remaining:** roughly 28–47 developer-weeks of build, plus owner decisions and the D8 pilot calendar. Of the full lifecycle chain (Memory.md §4), the following are released: master data, inventory, production recording, maintenance, sales/dispatch, payments, ledgers, P&L and intelligence. Held: invoicing. Missing: procurement, inspection, scheduling, moulds, traceability.

## 9. Change record

| Date | Change |
|---|---|
| 2026-11-28 | REL-1 decided by the owner: (b) Goods receipt released with limitations, Invoicing held. |
| 2026-11-28 | First version. Release gate built (`release.ts`, guard, session, page guard, Under Construction page, Reports catalogue, Run links). Invoicing and Goods receipt held pending REL-1. |

# Frontend route audit

## Update 2026-11-26 (after D8)

The tables below the line are the audit of 2026-11-18, kept as written. Since then the routes in this section were added, and three checks were re-run.

**Checks re-run:**
- **API paths:** all **99 distinct API calls** in `Frontend/src` resolve to a registered backend route. The 267 routes come from `src/common/auth/route-inventory.ts`, matched segment by segment; 18 calls are built on a base-path variable and matched by suffix. One call appends a query string to `GET /intelligence/reports/:key/export` and was checked by hand.
- **Backend access:** every one of the 267 routes is called without the required access in `route-access.e2e-spec.ts` (refused at the guard). The frontend gates below are convenience only.
- **Typecheck, lint, build:** `tsc -b` clean, eslint 0 errors / 23 warnings, build OK. The main chunk has grown to **901 kB (237 kB gzip)**: ⚠ code-split routes.

| Route | Permission (frontend gate) | Purpose | How verified |
|---|---|---|---|
| `/production-runs` | production.create | D8 run entry (pilot/unified only; menu hidden in legacy) | Browser walkthrough (95 checks, latest 2026-11-26): review step, idempotent retry, shortage/duplicate warnings, time edits with reason, corrections |
| `/production-orders`, `/production-orders/:id` | production.view (changes need production.plan) | Production orders and progress | Browser walkthrough: lifecycle, over-order override, B7/dashboard agreement; fixed list crash and breadcrumb (`15fef8c`) |
| `/production-readiness` | production.view (sign-off needs production.signoff) | Pilot readiness checks and sign-off | Browser walkthrough (sign-off and both confirmations in DB and audit) |
| `/run-links` | production.view | Review of history linking | Browser walkthrough (runner links history on its throwaway DB) |
| `/defect-types`, `/downtime-reasons` | production.view (changes need production.edit) | Masters for defect and stop reasons | Browser check 2026-11-21 [DOC]; e2e |
| `/maintenance`, `/maintenance/:id` | maintenance.view | Maintenance jobs, by-machine MTBF/MTTR, job workflow | Browser walk-through as operator, technician and manager 2026-11-21 [DOC]; e2e |
| `/operations` and 18 sub-routes (problems, projects, one-pager, Pareto, quality, FMEA, Poka-Yoke, SMED, 5S, frameworks, settings, targets) | operations.view (`/operations/5s/new` needs operations.manage) | Operations Intelligence | Headless click-through of every Operations page 2026-11-21 [DOC]; later pages checked when built [DOC]; e2e per feature |
| `/production` (records) | production.view | Now shows corrected originals on request, locks unified runs, offers *Correct* with production.correct | Browser walkthrough |
| `/production-entry`, `/productproduction-entry` | production.create | In unified mode the machine daily entry is closed and the product daily entry lists only products not made on a machine | Browser walkthrough (unified section) |

**Still open:**
- ⚠ No automated frontend unit tests.
- ⚠ Daily machine entries (legacy recording) still have no edit screen (delete and re-enter); the API allows edits and now audits them (`production.machine_entry_updated`).
- ⚠ The invoice page prints CGST/SGST for every invoice and reads today's company and customer details (A1; see `docs/GST_IMPLEMENTATION_DESIGN.md`).
- ⚠ The Operations Frameworks page now shows TPM as *partial* (since 2026-11-26).

---

# Audit of 2026-11-18

**Method.**
1. Every route in `Frontend/src/App.tsx` was listed with the permission guarding it.
2. Every API path the frontend calls (76 distinct) was matched against the backend's 180 routes by script: **all 76 resolve**. The 3 dynamic ones were checked by hand.
3. Every business form's fields were compared with its backend DTO. The API silently drops unknown fields, so a misnamed field would lose data: **no mismatches** (form-only fields are transformed before sending).
4. Each page was read for loading / error / empty states, confirmation of consequential actions, permission gating and stale text.
5. Typecheck, lint (0 errors) and production build pass.

**Not done:** clicking through in a browser. The changed screens are verified by typecheck, lint, build and code review only. See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

Legend: **States** L = loading, E = error, Z = empty (DataTable provides all three plus search, sort, pagination and CSV). **Confirm** = consequential actions confirmed. ✔ ok · ✚ changed in this audit · ⚠ open item.

## Public / auth

| Route | Purpose | Notes |
|---|---|---|
| `/login`, `/super-admin/login` | Sign in (company / platform) | ✔ Same answer for wrong portal, wrong password, unknown email (e2e) |
| `/forgot-password`, `/reset-password/:token` | Reset | ✔ One-time links, expiry (e2e) |
| `/accept-invitation`, `/accept-invitation/:token` | Join a company | ✔ Strong password and terms required (e2e) |
| `/verify-email/:token` | New Super Admin | ✔ (e2e) |

## Super Admin (`/super-admin/*`, platform session only)

| Route | States | Confirm | Notes |
|---|---|---|---|
| index (dashboard) | LE | — | ✔ Metrics from the DB (e2e) |
| `companies`, `companies/new` | E, DataTable | — | ✔ Search, filter, pagination server-side (e2e) |
| `companies/:id` | LE | ✔ suspend/archive with reason | ✔ No operational data (e2e); ✚ status race closed (R16) |
| `companies/:id/modules` | LE | ✔ | ✔ Dependencies enforced (e2e) |
| `modules`, `module-requests` | LEZ | ✔ reject needs reason | ✔ |
| `invitations`, `emails` | LE | ✔ | ✔ One-time links never blindly retried (e2e) |
| `audit-logs`, `settings` | LE | ✔ last-admin protection | ✔ |

## Company ERP

| Route | Permission | States | Confirm | Notes |
|---|---|---|---|---|
| `/dashboard` | dashboard.view | LEZ | — | ✚ Receivable and payment alerts corrected (R1, R2); shortcuts gated |
| `/links` | — | Z | — | ✔ Lists only allowed pages |
| `/reports`, `/reports/:key`, `/reports/kpis`, `/reports/data-quality` | reports.view | LEZ | — | ✔ CSV export, financial figures need `reports.financial`; ✚ quality source note (R17) |
| `/account`, `/onboarding` | — | LE | — | ✔ |
| `/settings/company` | settings.view | LE | — | ✔ GSTIN/logo validation (e2e) |
| `/settings/modules` | settings.modules | LE | ✔ | ✔ |
| `/settings/employees`, `/settings/roles` | employees.view | LE | ✔ deactivate, delete role | ✔ Self-change and last-admin blocked (e2e) |
| `/settings/audit` | settings.audit | (table) | — | ✔ Now includes ERP actions (R14) |
| `/ordermanagement` | sales.create | — | — | ✔ Credit period defaults from customer; ⚠ single product per order |
| `/orderupdate` | sales.edit | LEZ | ✚ review dialog | ✚ Deliveries reviewed before invoicing (R18); ✚ tile relabelled (R19) |
| `/in-progressorders`, `/completedorders` | sales.view | LEZ | — | ✔ |
| `/orders/:orderId` | sales.view | LE | ✔ cancel with note | ✚ Cancel shown only with `sales.cancel` (R20) |
| `/customerinsights` | sales.view | LZ | — | ✔ |
| `/production-entry` | production.create | LE | — | ✚ Duplicate warning matches the rule (R21); ⚠ no edit for machine entries (delete and re-enter) |
| `/productproduction-entry` | production.create | LE | — | ✔ Live material needs vs stock |
| `/production` | production.view | LE | ✔ delete | ✚ Delete hidden without `production.delete` |
| `/inventory` | inventory.view | LE | — | ✚ Rows open the stock card; reconciliation warning; Receive/Produce gated |
| `/inventory/:type/:id` (new) | inventory.view | LE | ✔ count dialog | ✚ Stock card; Record a count needs `inventory.edit` (R25) |
| `/rawmaterialstock-entry` | grn.create | — | — | ⚠ No GRN reversal/purchase return after saving |
| `/stock-intake` | grn.view | LEZ | — | ✔ |
| `/rawmaterial`, `/packaging` (+ entry/:id) | inventory.* | LEZ | ✔ delete | ✚ Add/Edit/Delete/Receive gated; ✔ stock not editable on the edit form |
| `/products`, `/product-entry(/:id)` | products.* | LEZ | ✔ delete | ✔ Live cost; ✚ loop error (R6) |
| `/machines`, `/machine-entry(/:id)` | machines.* | LEZ | ✔ delete | ✔ Shot cycle ÷ cavities |
| `/manualjobs`, `/manualjob-entry(/:id)` | products.* | LEZ | ✔ delete | ✔ |
| `/businesscustomers`, `/businesscustomer-entry(/:id)` | customers.* | LEZ | ✔ delete | ✔ |
| `/suppliers`, `/supplier-entry(/:id)` | suppliers.* | LEZ | ✔ delete | ✚ Deletion with payables refused (R13) |
| `/financialdashboard` | ledgers.view | LEZ | — | ✚ Receivable, advances, ageing corrected (R1) |
| `/ledgermanagement` | ledgers.view | LEZ | — | ✔ Payments capped at balance |
| `/invoices`, `/invoicedetails/:id` | invoicing.view | LEZ | — | ✔ Printable |
| `/finance` | finance.view | E | — | ✔ "Fill from system data" |
| `/data-entry`, `/y` | — | — | — | Legacy redirects |

## Cross-cutting

| Check | Result |
|---|---|
| Drafts | All 12 ERP forms autosave a draft and restore it; ✚ deliveries now reviewed so a stale draft can't post silently |
| Mobile | Sidebar becomes a drawer below `lg`; tables hide secondary columns on mobile; forms stack. Not tested on a device. |
| Errors | API errors shown as toasts with field highlighting; ✚ 5xx bodies carry a request id |
| Bundle size | Main chunk 571 kB (156 kB gzip) — ⚠ code-split routes |

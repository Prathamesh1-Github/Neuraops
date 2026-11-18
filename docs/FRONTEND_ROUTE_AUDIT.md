# Frontend route audit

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

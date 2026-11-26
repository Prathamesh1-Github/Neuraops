# D8 — Unified production recording and production orders: implementation plan

**Status:** approved 2026-11-21 (Q1–Q7, see the register); pilot exit criteria, unified behaviour and the slice 5 choices approved 2026-11-25. **Slices 1–7 built and verified (2026-11-26)**: run linking (1), unified run save and rollout mode (2), run entry screen (3), authorised corrections (4a/4b), production orders (5), final verification and rollout procedure (6), pilot exit checks, sign-off and unified mode (7, §13). Nothing is applied to the dev DB; the rollout is in [D8_ROLLOUT_PROCEDURE.md](D8_ROLLOUT_PROCEDURE.md). Background and options: [D8_UNIFIED_PRODUCTION_PROPOSAL.md](D8_UNIFIED_PRODUCTION_PROPOSAL.md).

## 1. Existing behaviour (inspected in code, 2026-11-21)

### Machine daily entry — `productions`
- **Write:** `ProductionService` (`production/production.service.ts`): `POST /production`, `POST /production/batch` (all machines of a shift, one transaction), `PUT /production/:id`, `DELETE /production/:id`.
- **Validation:** `validateProduction` (times ≤ 1,440, planned ≤ available, downtime + changeover ≤ planned, scrap ≤ total, rework ≤ good); OEE fields computed on save (`oee.ts`).
- **Concurrency:** per machine-day advisory lock (`production:<machine>:<day>`); refuses a second entry for the same machine/shift/product and more than 1,440 planned minutes a day.
- **Edits:** quantities and times are edited **in place**; **no audit** of edits; **no stock effect**. Deletion is audited.
- **Optional lines (phase 3–4):** defect lines, downtime reasons, changeover detail (cascade-deleted with the entry).

### Product daily entry — `product_productions` (+ `_materials`, `_components`)
- **Write:** `ProductProductionService.record()`: `POST /productproduction`, `POST /productproduction/batch` (intermediates first, one transaction), `DELETE /productproduction/:id`. **No edit route.**
- **Stock:** locks product, component and raw-material rows (sorted, `FOR UPDATE`), refuses negative stock, issues raw materials (actual or BOM estimate) and components, adds good units to finished stock, writes `stock_movements` (`PRODUCTION_ISSUE`, `PRODUCTION_OUTPUT`) with `referenceType 'ProductProduction'`; material cost stored on the entry.
- **Delete:** reverses every movement (`PRODUCTION_REVERSAL`), refuses if the output was already consumed, audited (`production.product_entry_deleted`).
- **Form:** `ProductProductionInputForm.tsx` — "Copy from machines" **sums** the shift's machine entries per product (so one product entry can stand for several machines); actual material totals are split across products in proportion to the BOM estimate.

### Readers (each aggregates quantities — all must stay consistent)
| Reader | Table | Purpose |
|---|---|---|
| `production.service` list / summary / latest / machineAverage | productions | history, OEE trend, per-machine OEE |
| `dashboard.service` (2 queries) | both | output and OEE tiles |
| `intelligence.service` dataset (2 queries) | both | ~24 reports, data-quality checks, all OI measures and detection |
| `finance.service` (2 queries) | product_productions | material cost in the monthly P&L |
| `fmea.service`, `pokayoke.service` | productions | occurrence / before-during evidence |
| `product-production.service` list / usage | product_productions | history, material usage |
| `machines.service`, `products.service` | counts | delete guards |
| data-quality "machine and product entries disagree" | both | today's D8 gap |

### Data
Dev DB `neuraops`: 559 machine entries, 559 product entries, all pairing 1:1 on (company, day, shift, product, machine). Demo DB: same. Real plants will have product entries summed over machines, machine-less product entries and unit differences.

### Tests covering these paths
`operations.e2e-spec.ts` (OEE on save, batch all-or-nothing, BOM consumption, components, negative stock refused, undo refused after consumption, delete reverses movements), `stock-ledger.e2e-spec.ts`, `integrity.e2e-spec.ts`, `intelligence-reconciliation.e2e-spec.ts` (reports = entries; quality report flags machine/product disagreement; material consumption = stock moved), phase 3–4 suites (defects, downtime, changeovers, FMEA, Poka-Yoke, OI).

## 2. Affected modules

| Area | Change |
|---|---|
| Database | additive: `production_orders`, link columns, correction records, company rollout mode (§4) |
| `production` | new unified run service/routes; machine-entry quantity edits restricted for linked runs; time-only edits audited |
| `product-production` | stock posting reused unchanged (`record()`), callable from the run service; guard against double posting during the pilot |
| New: production orders | service, routes, permissions, audit |
| Readers (§1) | exclude superseded rows after a correction (one shared filter) |
| Data quality | "unlinked history" check replaces/extends the disagreement check |
| Access catalogue | new production actions (§8 Q2, Q4, Q5) |
| Frontend | new run entry screen (machine entry + material actuals + order link), correction dialog, orders pages, rollout setting, unlinked-history review page |
| Demo environment | orders and unified runs for pilot company; legacy for the other until verified |
| Docs | API, register, progress, Memory.md, handoff |

## 3. How each approved condition is met

1. **One screen, one transactional save.** `POST /production-runs` (batch per shift). In one transaction: machine-day advisory lock → validate → stock row locks (sorted, same order as `record()`) → insert `productions` → `record()` the stock side with the **same** total/scrap/rework → set the 1:1 link → order progress check → audit. Any failure rolls back both.
2. **Quantities entered once.** The run DTO has one `totalUnitsProduced / scrapUnits / reworkUnits`; both rows are written from it. A DB check (trigger) refuses a link whose two rows disagree on units, so they can never drift apart afterwards.
3. **Historical linking.** One-off, additive backfill: link a product entry to a machine entry only when exactly one of each exists for (company, day, shift, product, machine) **and** total, scrap and rework are equal. Nothing else is touched. Dry-run report first (linked / unmatched counts and list). Unmatched records are listed on a review page and by a data-quality check, never merged or recalculated.
4. **Authorised corrections, originals preserved.** A quantity correction (§8 Q1, recommended *supersede*) keeps the original pair untouched but marks it superseded, writes a new linked pair with the corrected quantities, reverses the original stock movements and posts the new ones in one transaction, and records a `production_corrections` row (original, replacement, reason, who, permission used, before/after quantities). Audited. Readers count only non-superseded rows.
5. **Company-by-company rollout with a pilot.** `companies.production_recording_mode`: `legacy` (today) → `pilot` (unified screen available; old screens kept; a guard refuses a second posting for the same day/shift/product/machine from either path) → `unified` (old machine/product screens read-only for machine-made products; product entry kept for machine-less runs). Moving to `unified` records who verified it and requires the verification checks in §6 to pass.
6. **Over-order override.** A run that takes produced quantity above the order quantity is refused with a clear warning unless the caller has the override permission and gives a reason; then it is saved, flagged, and audited (`production.order_overrun`). Orders show produced vs ordered and an over-production badge.

## 4. Schema and migration (all additive)

| Object | Purpose |
|---|---|
| `product_productions.production_id` (nullable, unique, FK to `productions`, same-company trigger) | the 1:1 link |
| trigger on the link | refuses linking rows whose total/scrap/rework differ |
| `productions.production_order_id`, `product_productions.production_order_id` (nullable FKs) | run ↔ order |
| `productions.superseded_at` / `superseded_by_id`, same on `product_productions` | correction history (originals kept) |
| `production_corrections` (append-only) | reason, who, before/after, links |
| `production_orders` (RLS, `PO-` numbering, statuses, override flags) | planning/execution layer |
| `companies.production_recording_mode` + `production_mode_changed_at/by` | rollout |
| new permissions (catalogue sync) | §8 |

**Data migration:** only the backfill sets `production_id` on existing product entries (an UPDATE of a nullable link column). It is reversible (`SET NULL`), changes no quantity, and runs after a `pg_dump`, first on a copy, with a dry-run report. Stock, money and OEE history are untouched.

## 5. Build slices (each: DB → rules → API → UI → permissions → audit → unit + e2e → demo → docs)

1. **Schema + backfill tool** (dry-run report; link exact matches only) and the unlinked-history review/data-quality check.
2. **Unified run save** (API) with pilot guard; tests: atomicity (stock failure saves nothing), equal quantities in both rows, lock ordering under concurrency, tenant isolation, reports and OEE equal stock units.
3. **Run entry screen** (pilot only) + rollout setting. ✅ 2026-11-22 — see §9.
4. **Corrections** (supersede), permission, reason, audit; every reader filters superseded rows; a reconciliation e2e proves all reports, dashboard, OEE, finance and stock equal the corrected figures after a correction.
5. **Production orders** (create/release/close/cancel, produced vs ordered, override).
6. **Pilot in the demo** (one plant unified, the other legacy), verification checks, docs.

## 6. Verification before a company leaves the pilot
- 0 unlinked or disagreeing runs since the pilot started (data-quality check).
- Stock ledger reconciles; production achievement (OEE units) = finished-goods output for the pilot period.
- At least N working days in pilot (proposed 10) with no correction backlog.
Recorded with who verified and when.

## 7. Risks
- **A reader that forgets the superseded filter double counts.** Mitigation: one shared `activeRun` filter, and an e2e that compares every report/dashboard/finance figure after a correction.
- **Deadlocks** between the machine-day lock and stock row locks. Mitigation: one lock order everywhere (advisory → products → raw materials, sorted); concurrency e2e.
- **Machine-less and multi-machine products** in real plants: handled by keeping product entries for machine-less runs and one run per machine × product × shift; summed legacy entries stay unlinked (reported).
- **Frontend size:** the run screen is the largest UI change; built behind the pilot mode so legacy users are unaffected.
- **Demo determinism:** the generator changes for the pilot plant; detection counts may change and will be reported.

## 8. Decisions needed before building

| # | Question | Recommendation |
|---|---|---|
| Q1 | **Correction model** | **Supersede**: originals kept and marked superseded, a new linked pair holds the corrected quantities, stock reversed and re-posted, correction record links both. (Alternatives: adjustment deltas — every reader must add deltas, OEE gets harder; or in-place update with snapshot — simplest, but the live row changes, which reads against "never overwrite".) |
| Q2 | **Who may correct quantities** | New permission `production.correct`, granted by default to Company Admin and Production Manager; single step with mandatory reason. (Alternative: maker-checker — one person requests, another approves.) |
| Q3 | **Who moves a company between legacy / pilot / unified** | Super Admin (NeuraOps controls the rollout), after the §6 checks; the Company Admin sees the mode. (Alternative: Company Admin.) |
| Q4 | **Over-order override permission** | New permission `production.override`, default Company Admin and Production Manager; operators are refused with the warning and ask a manager. |
| Q5 | **Production orders permissions** | New action `production.plan` on the existing production module (create, release, close, cancel orders) — no new module request for existing companies. |
| Q6 | **Time-only edits** (downtime, operator, changeover minutes) on unified runs | Allowed in place (no stock effect) but now audited with before/after values. |
| Q7 | **Pilot company for the demo** | Shivneri (Pune) unified, Rajhans (Vapi) legacy. |

## 9. Slice 3 as built (2026-11-22)

Owner decisions for the slice (2026-11-22): **A** over-order warning and `production.override` deferred to slice 5, no placeholder order fields; **B** `productions.recorded_via` (existing rows `machine_entry`, unified runs `run_entry`), immutable in the database, unified runs not deletable through any backend path, history-linked pairs unchanged; **C** Q6 reason + audit only for unified runs, legacy edits unchanged; **D** time-only fields = operator, available/planned/downtime/changeover minutes, defect, stop-reason and changeover lines (ideal cycle time excluded); **E** pending submissions in browser storage per signed-in user, exact body and key kept across reloads, tab closure and uncertain outcomes, cleared for that user only on sign-out; **F** Super Admin mode screen in this slice; **G** scripted Playwright check, no new frontend test framework; **H** sub-forms exported from `ProductionInputForm.tsx`.

| Part | What |
|---|---|
| Migration `20261122160000_d8_run_entry` | enum `ProductionRecordedVia`, `productions.recorded_via` NOT NULL default `machine_entry`; trigger `productions_recorded_via_unchanged`; triggers `productions_unified_no_delete` / `product_productions_unified_no_delete` (row DELETE of either record of a `run_entry` run is refused; TRUNCATE unaffected). Additive, no data changed. |
| Save | `ProductionRunService` inserts machine entries with `RUN_ENTRY`; errors carry `entries.<i>` (and `entries.<i>.<field>`). Lock order unchanged. |
| Delete | `DELETE /production/:id` and `DELETE /productproduction/:id` → 409 for a unified run (shared `unifiedRunNotDeletable`). |
| Time edits (Q6) | `PUT /production/:id` on a unified run: `reason` required (≤ 500); quantities/identity/date (slice 1) and ideal cycle time refused; no-op refused; audit `production.run_times_edited` in the same transaction with reason, changed fields, before/after, availability and OEE before/after; actor and timestamp from the audit record. |
| Preview | `POST /production/runs/preview` (`production.create`, 409 in legacy): read-only, no locks; `production-run.rules.ts` `simulateRuns` mirrors `record()` (actual or BOM estimate, components first, good = total − scrap, shortage against what is left after earlier runs); warnings for an existing machine entry / stock record of the same run, a product twice in the batch, > 1,440 planned minutes a machine-day; unknown BOM material codes are notices (the save skips them). The save recalculates everything itself. |
| Super Admin | `GET /platform/companies/:id/production-recording-mode` (mode + audited history, no ERP data); company page tab *Production recording* (legacy ⇄ pilot with reason; unified disabled). |
| Screen | `/production-runs`, menu item only in pilot/unified (`useRecordingMode`); legacy companies see *Not enabled* and keep both daily entries unchanged. Date + shift, one card per machine, several product runs per machine; time, output, defect/stop/changeover lines, optional actual material; live run time, downtime, changeover, A/P/Q/OEE; *Review stock impact* (server preview) must be current before *Save*; save disabled on shortages, refusals or a stale review. |
| Idempotency in the UI | On Save the key (`crypto.randomUUID`, or `getRandomValues` without HTTPS) and the exact JSON body are written to `localStorage` (`neuraops:pending:<userId>:production-runs`) before sending; the form is locked; network error / timeout / 5xx / 401 / 429 = uncertain → banner with *Retry* that resends the stored body unchanged; 400/403/404/409/422 = definitive refusal → pending cleared, errors shown on the runs, the next save gets a new key. Sign-out clears only that user's pending submissions. |
| Records page | Unified runs show a lock instead of the delete menu (machine and product tabs). |

**Temporary limitation until slice 4 (resolved in the backend by 4a; the correction screen comes with 4b):** a unified run cannot be deleted and its quantities, product, machine, shift, date and ideal cycle time cannot be changed, so a wrong quantity **cannot be fixed at all** until the authorised correction workflow (slice 4, Q1/Q2) exists. Only time-only fields can be edited (with a reason). Pilot companies should be told before they start.

**Tests:** e2e `production-run-entry.e2e-spec.ts` (9: marking, delete refused via API and DB, immutable column, audited time edit + refusals + operator 403, legacy edit and history-linked delete unchanged, preview = what the save does and writes nothing, shortage/overlap warned and refused independently, errors name the run, Super Admin history, tenant isolation and legacy refusal); unit `production-run.rules.spec.ts` (4). Browser walkthrough 44/44 on a throwaway demo DB (see `Memory.md` §13).

## 10. Slice 4 — authorised corrections

Owner decisions 1–7 and the mandatory requirements: see D8 *Slice 4 decisions* in [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md). Built in two commits: **4a** (backend) then **4b** (frontend).

### 10.1 Slice 4a scope (written before coding, 2026-11-22)

**Migration `20261122170000_d8_corrections` (additive):**

| Object | Purpose | Effect on existing rows |
|---|---|---|
| `productions.superseded_at`, `superseded_by_id`; same on `product_productions` (nullable; composite FK to the replacement, `RESTRICT`; check: both set or both null) | marks an original as replaced | none (all stay active) |
| `production_corrections` (RLS, insert-only for the app, composite FKs `RESTRICT` to the original and replacement machine entry and stock record, each unique) | the correction record: reason, before/after, stock effect, original and replacement periods, previous-period confirmation, who | new, empty |
| Trigger: an original can be marked superseded only when its correction row exists; a superseded row can never change again (not un-superseded, no edits) | correction history is frozen | none |
| Trigger: defect, downtime, changeover, material and component lines of a superseded record cannot be inserted, changed or deleted | original detail preserved | none |

No backfill, no quantity, stock or money change. `production.correct` is a new catalogue action on the existing Production module: the startup catalogue sync grants it to every existing Company Admin and Production Manager role (no data migration). Rollback while no correction exists: drop the table, triggers, indexes and columns. **Not applied to the dev DB** (four D8 migrations then pending there).

**Shared filter** — `production/active-records.ts`: `ACTIVE` (`{ supersededAt: null }`) and `INCLUDING_CORRECTED` (explicit historical access). Applied to the 15 analytic reads (production list/summary/latest ×2/machineAverage, dashboard ×2, intelligence dataset ×2, finance ×2, FMEA, Poka-Yoke, product-entry list/usage) and the 6 write-path guards (machine-day overlap/minutes, run-save stock clash, the three preview checks, legacy product-entry clash) plus the history linker. Delete-guard counts (machines, products, changeovers) and lookups by id use `INCLUDING_CORRECTED`. A unit test scans the source and fails if any production or product-entry read names neither.

**API:**
- `POST /production/:id/corrections` (`production.correct`; `:id` = the machine entry of a linked pair): `{ reason, confirmPreviousPeriod?, productId?, machineId?, productionDate?, shift?, totalUnitsProduced?, scrapUnits?, reworkUnits?, idealCycleTime?, defects?, downtimes?, changeovers?, actualMaterialUsed? }`. Omitted fields keep the original's values; defect/stop/changeover lines are copied unless sent. Raw material: the actuals sent, else the original's actuals when product and total are unchanged, else the BOM estimate.
- `POST /production/:id/corrections/preview` (`production.correct`): runs the same correction in a transaction that is always rolled back; returns before/after, changed fields, the net stock effect per item, periods, whether confirmation is needed, saved finance records to review, or the refusal.
- `GET /production/:id/corrections` (`production.view`): the whole correction chain of a run (original ↔ replacements).
- `GET /production?includeCorrected=true` and `GET /productproduction?includeCorrected=true`: superseded records included and marked.
- Refusals: unlinked entry (409), already superseded (409, names the replacement), nothing changed (400), operator / missing permission (403), other company (404), net stock below zero (400), previous period without confirmation (409, names both periods), any existing validation/duplicate/overlap rule (400).
- `PUT` and `DELETE` on a superseded record or a replacement: 409 (time edits go to the active replacement; corrected pairs are not deletable).

**Transaction (one, all or nothing):** (1) lock the original machine entry and its stock record (`FOR UPDATE`), re-read, refuse if unlinked or superseded; (2) machine-day advisory locks of the original and the replacement, sorted; (3) product rows (both products and their components), then raw-material rows (both BOMs), sorted; (4) validate the replacement with the machine-entry rules and the stock-clash check (excluding the original); (5) give back the original's raw materials and components (`PRODUCTION_REVERSAL`); (6) post the replacement through `insertEntry` + `record()` (same recording source; `record()` checks every shortage against the restored levels); (7) take back the original's finished goods (`PRODUCTION_REVERSAL`), refused if that product would end below zero — so every item is checked on the net effect; (8) insert the correction row, mark both originals superseded; (9) audit `production.run_corrected`. Reversal movements are dated at the original's production date, the new ones at the replacement's, so the ledger's history by date shows the corrected run. Time edits and product-entry deletes now lock their row first, so every path that changes an existing run uses the same order.

**Finance (decision 5):** live figures (reports, dashboard, `finance/suggest`, inventory value) follow the replacement date. Saved `finances` rows are never changed; the response lists the saved months whose figures need review: raw-material cost, production volume (original and replacement months) and opening/closing inventory value (from the earlier of the two months to the current month).

**Tests:** unit (rules, source scan); e2e `production-corrections.e2e-spec.ts`: quantity and identity corrections, history-linked pair (keeps `machine_entry`, then undeletable), net stock (partly consumed output allowed, below zero refused, extra material needed), failed correction leaves nothing, previous period confirmation, finance records untouched and listed, permission/tenant/unlinked/superseded refusals, delete and edit refusals (API and DB), two concurrent corrections = one 201 + one 409, correction concurrent with a run save, preview = correction and writes nothing, and a reconciliation test: a corrected run and a run saved with the corrected figures give the same production, dashboard, report, OEE, finance, stock, quality and OI figures.

### 10.2 Slice 4a as built (2026-11-22)

Built as scoped in 10.1, with these differences found while building:
- **No partial indexes.** Prisma's schema diff does not track them (they would show as drift); the existing `(company_id, production_date)` indexes serve the active readers.
- **Child-line triggers** cover `production_defects`, `production_downtimes`, `production_changeovers`, `product_production_materials` and `product_production_components`; `production_corrections` also has a consistency trigger (each side is a machine entry with its own stock record; original ≠ replacement) and a reason check (1–500 characters).
- **`ProductionCorrection` registered in `src/database/tenant-models.ts`.** Without it, reads outside a transaction ran without the tenant context and RLS returned nothing.
- **`changedFields`** lists `materials` only when `actualMaterialUsed` was sent and differs; otherwise material follows the corrected product or quantity (BOM estimate). A correction that changes none of the eight correctable fields (or the material sent) is refused: defect, stop and changeover lines alone are edited on the run.
- **Ledger label** of `PRODUCTION_REVERSAL` is now "Production reversed (entry deleted or corrected)"; the movement reason says `Corrected: <reason>`.
- **Lock order everywhere:** the correction, `PUT /production/:id` (now locks the run's rows first and re-checks they are not superseded) and `DELETE /productproduction/:id` (locks its row first) take row locks before advisory and stock locks.

| Part | Where |
|---|---|
| Migration | `20261122170000_d8_corrections` (verified on a scratch DB: applies cleanly, `prisma migrate diff` shows no drift; scratch DB dropped). **Not applied to the dev DB.** |
| Shared filter | `production/active-records.ts` (`ACTIVE`, `INCLUDING_CORRECTED`, `activeUnless`); applied at 23 read sites (15 analytic, 6 guards, 2 linker); by-id lookups, history and the machine/product delete-guard counts use `INCLUDING_CORRECTED` |
| Correction | `production/production-correction.service.ts` (transaction, preview by rollback, history), `production-correction.rules.ts` (changed fields, periods, finance review, stock effect), `production-correction.dto.ts` |
| Guards | `production.service.ts` (`update` refuses superseded, `remove` refuses corrected originals and replacements), `product-production.service.ts` (`remove` likewise), `production.rules.ts` (`supersededRecord`, `correctedRunNotDeletable`) |
| Permission | `production.correct` in `access/catalog.ts` (Company Admin; Production Manager via `all('production')`; not operators or custom roles) |

**Tests:** unit `active-records.spec.ts` (5: source scan — every production/product-entry read names the filter; per-file counts of active reads; delete guards keep history) and `production-correction.rules.spec.ts` (4). E2E `production-corrections.e2e-spec.ts` (12) and `production-corrections-reconciliation.e2e-spec.ts` (6: two identical plants, one corrected and one saved directly; production lists/summary/latest/machine averages, product entries, material usage, stock levels and ledger reconciliation, dashboard, every implemented report, KPIs, data quality, finance suggestions for every touched month, OI overview/measures/check sheet/p-chart/SMED, every Pareto measure × dimension, FMEA and Poka-Yoke evidence all equal). Removing `ACTIVE` from one reader (intelligence dataset) makes the reconciliation suite and the source scan fail. Totals: unit 237/237, e2e 292/292.

**Known limits (4a):** no correction screen yet (4b); renaming a machine code still fails for linked or corrected runs (slice 1 behaviour; the database refuses the cascaded change); saved finance records are listed for review, never recalculated.

### 10.3 Slice 4b scope (written before coding, 2026-11-22)

**Migration impact: none.** No schema change, no data change, no new permission. One additive, read-only API enrichment the screens need: `GET /production` rows gain `productEntryId` (the linked stock record, so only linked runs offer *Correct*) and `correctedFromId` (the record this one replaced); `GET /productproduction` rows gain `correctedFromId`. Covered by an e2e assertion.

**Frontend:**
- **Correction dialog** (`components/production/CorrectionDialog.tsx`), shown only with `production.correct`, on linked runs: from the run entry screen's saved runs and from the Production records page (machine entries tab). Fields: product, machine, production date, shift, total, scrap and rework units, ideal cycle time, defect lines (prefilled from the run), mandatory reason.
- **Review before saving:** *Review correction* calls `/corrections/preview`; shows original vs corrected (changed values highlighted), the net stock effect per item (before → after, change), the reporting periods, and the saved finance records to review — or the refusal, with field errors on the fields. Any edit invalidates the review; *Save correction* needs a current review.
- **Previous-period warning:** when the preview says confirmation is needed, a warning names the original and the corrected period and an explicit checkbox must be ticked before *Save correction*; the save sends `confirmPreviousPeriod` only then.
- **Correction history** (`CorrectionHistory`): on every corrected run (original or replacement), a *History* dialog lists each correction: when, who, reason, and before → after of the changed fields, with the periods.
- **Production records page:** *Show corrected originals* toggle (both tabs) — off by default; originals shown muted with a *Corrected original* badge and *History*, no actions. Replacements show *Corrected* and *History*. Corrected runs (originals and replacements) and unified runs show the lock; uncorrected history-linked and legacy entries keep their delete menu.
- **Saving safety:** the save button is disabled while sending; a repeated or retried save of the same original gets 409 *already corrected* from the server (nothing applied twice) and the dialog reloads the list.
- **Copy:** "not available yet" texts replaced.

**Playwright smoke test:** the existing 44 checks stay; new checks: correction from the run entry screen (review, comparison, stock impact, save, database and stock match the review), the previous-period warning (both periods named, save blocked until confirmed), the records page toggle and history, operator sees no *Correct*, corrected runs not deletable in the UI. `EXPECTED_CHECKS` updated.

### 10.4 Slice 4b as built (2026-11-25)

Built as scoped in 10.3 (no migration, no new permission), with these differences:
- **409 on save** (e.g. another user corrected the same run first): the dialog shows the server's message (it names the current record by id), clears the review so *Save* is disabled again, and reloads the list behind it (`onListStale`), where the other user's replacement now shows as *Corrected*. Verified once in a browser on a kept smoke DB (ad-hoc script; not one of the 60 checks).
- **Ideal cycle time** is shown to 3 decimals in the comparison and the history (0.275 s was shown as 0.28 s, which looked like a change).
- **Smoke-test runner** links Shivneri's history with the real slice 1 tool (`production:link-history --apply --backup … --company …`) after loading the demo data, taking the required `pg_dump` backup first (262 pairs linked, 0 unmatched). It checks that `psql` and `pg_dump` are on `PATH`.
- **Corrected-run lock in the browser:** the walkthrough corrects a unified run, which shows the unified-run lock. `CorrectedLock` (corrected history-linked pairs) is covered by the API/DB delete refusals in `production-corrections.e2e-spec.ts`, not by a browser check.

| Part | Where |
|---|---|
| Dialogs | `Frontend/src/components/production/CorrectionDialog.tsx` (`CorrectionDialog`, `CorrectionHistoryDialog`) |
| Run entry screen | `ProductionRunEntryPage.tsx` saved runs: *Correct* (with `production.correct`, linked runs only), *Corrected* badge, *History* |
| Records page | `ProductionPage.tsx`: `#show-corrected` toggle (both tabs), *Corrected original* / *Corrected* badges, *Correct* and *History*, `CorrectedLock` instead of delete for corrected history-linked pairs |
| API enrichment | `GET /production` rows: `productEntryId` (linked runs), `correctedFromId` (replacements); `GET /productproduction` rows: `correctedFromId` |
| Browser test | `Frontend/scripts/production-run-smoke/walkthrough.cjs`: 44 → **60** checks |

**The 16 new browser checks:**
- **run entry screen (9):** *Save* disabled before a review; changed rows highlighted; net stock −100; *Save* disabled after an edit until reviewed again; DB has one correction with the original pair superseded and a `run_entry` replacement; product stock moved by exactly −100; *Corrected* badge; history shows the reason and who corrected; audit `production.run_corrected` by the Production Manager with the reason;
- **previous period (3):** moving the run to a free day of the previous month names both periods; *Save* is blocked until confirmed; DB `previous_period_confirmed = true`;
- **records page (3):** originals hidden by default; the toggle shows them (2); the history lists both corrections in order;
- **operator (1):** no *Correct* button.

**Tests (2026-11-25):**
- backend: unit 237/237, e2e 292/292, typecheck, lint and prettier clean;
- frontend: `tsc -b`, eslint (0 errors, 23 warnings baseline), build;
- smoke-runner safety self-test 8/8;
- browser smoke test 60/60 on four consecutive runs, two of them on the final code (`run.sh`, each on its own throwaway DB, dropped afterwards).

**Dev DB untouched:** no migration applied, linker not run, no company mode changed.

**Known limits (4b):**
- The 409 message names the current record by id, not by machine/date.
- Renaming a machine code still fails for linked or corrected runs.
- Saved finance records are listed for review, never recalculated.
- The smoke test must run before 20:15 local time.

### 10.5 Slice 4 verification review (2026-11-25)

Verification only: each owner requirement checked against the code and a passing test. **No defect found.** Two missing tests were added (test-only commit).

| # | Requirement | Evidence |
|---|---|---|
| 1–2 | The 15 analytic reads and 6 write-path guards exclude superseded records | `active-records.spec.ts`: a source scan fails on any `production`/`productProduction` read naming neither filter, plus per-file counts of `ACTIVE`. **Also checked by hand** (the scan only sees Prisma calls): no raw SQL reads either table (only the row locks in `database/locks.ts`); no relation `include` of `productions`/`productProductions` from machines or products; the child tables (defects, stop lines, changeovers, materials, components) are read only through their parent entry, except one delete-guard count that should include history. `production-corrections-reconciliation.e2e-spec.ts` compares every reader across two identical plants. |
| 3 | Product, machine, date and shift corrections | e2e *corrects the identity — product, machine, date and shift* |
| 4 | Net stock when finished goods were already consumed | e2e *checks stock on the net effect* (preforms consumed into bottles; 500 back with 1,000 in stock is accepted; below zero is refused; nothing written) |
| 5 | Extra material consumption validated | same test: a larger output needing more resin than in stock → 400, nothing written |
| 6 | Previous-month finance identified, never changed | e2e *asks for confirmation when a previous period is touched … saved finance is untouched* |
| 7 | Corrections and pairs cannot be deleted or altered | e2e *keeps corrected records* (API 409; DB triggers freeze originals and lines; FKs block deletes). **Added:** the application role cannot UPDATE or DELETE `production_corrections` (permission denied). |
| 8 | Concurrent corrections and saves | e2e *two simultaneous corrections … one 201, one 409* and *a correction concurrent with a run save* |
| 9 | Tenant isolation | e2e *enforces production.correct, tenant isolation and the reason* (another company → 404). **Added** to `tenancy-isolation.e2e-spec.ts`: every table with `company_id`, except the 8 listed platform tables, has forced RLS and a tenant policy. This also guards the slice 5 tables. |
| 10 | 60-check browser smoke test reproducible | 60/60 on four consecutive runs on 2026-11-25 (each on its own throwaway DB) |

## 11. Slice 5 — production orders

### 11.1 Scope (written before coding, 2026-11-25)

Built on the approved decisions: approach A condition 6 (over-order override), Q4 `production.override` (Company Admin and Production Manager, reason, excess shown, audited), Q5 `production.plan` on the production module (no new module), slice 3 decision A (the over-order warning and the override go live with orders). Implementation choices made within those decisions are listed at the end; none changes stock, money or production history.

**Migration `20261125100000_d8_production_orders` (additive).**
- **Enums:** `ProductionOrderStatus` (draft, planned, released, in_progress, completed, partially_completed, cancelled) and `ProductionOrderPriority` (low, normal, high, urgent).
- **`production_orders`** (RLS, unique `(company_id, number)`). Columns:
  - number `PO-<year>-0001` (through `nextNumber`);
  - product, optional customer and optional sales order (composite FKs);
  - ordered and planned quantity;
  - priority, planned start/end dates, notes, customer reference;
  - status, plus who and when for each step and the cancel/close reason.

  DB checks: quantities > 0, planned ≥ ordered, end ≥ start, the facts each status needs. No DELETE for the app role: orders are cancelled, never deleted.
- **`production_order_events`** (RLS, append-only): the order's visible history (created, edited with before/after, each status change, notes, first run, overrides).
- **`production_order_overruns`** (RLS, append-only): one row per authorised over-order run. It records:
  - the order and the run pair;
  - ordered quantity, good units before and after, excess;
  - the reason, who authorised it and when.
- **`productions.production_order_id`, `product_productions.production_order_id`:** nullable composite FKs, set only when a run is saved against an order. DB triggers enforce three things:
  - the link is set only on insert and never changed afterwards, so **history is never assigned to an order**;
  - the order's product equals the run's product, and the order is not draft, planned or cancelled;
  - both records of a linked pair carry the same order. A correction's replacement inherits it.
- **Permissions** `production.plan` and `production.override` (catalogue sync grants them to Company Admin and Production Manager).

**Upgrade and rollback:** existing rows get NULL links and no data changes. Rollback before any order exists = drop the new objects. After orders exist, run links reference them, so rollback means restoring the pre-migration backup (documented in the rollout procedure).

**Lifecycle** (server-validated; each step is an event plus an audit row):

| Action | From → to | Needs |
|---|---|---|
| create | → draft | `production.plan` |
| plan | draft → planned | planned start and end dates |
| release | planned → released | — (orders become selectable on the run entry screen) |
| unrelease | released → planned | no runs yet |
| *(first run)* | released → in_progress | automatic, recorded as an event naming the run |
| complete | in_progress → completed | good units ≥ ordered |
| close | in_progress → partially_completed | reason; good units < ordered (closed short) |
| cancel | draft / planned / released → cancelled | reason; never with runs |

Editing: everything while draft or planned. Once released: ordered and planned quantity (never below the good units already made), priority, dates and notes; the product, customer and sales order are fixed. Closed orders are not edited; notes can always be added.

**Quantities** (one function, used by every view and every check):
- **Source:** the order's active (`ACTIVE`) stock records. From them come produced (total units), good (`goodUnitsProduced`, the units put into stock), scrap and rework.
- **Derived:** remaining = max(ordered − good, 0); overproduction = max(good − ordered, 0); completion = good ÷ ordered.
- **After a correction:** the replacement inherits the order and the original is superseded, so nothing double counts. Order OEE comes from `aggregateOee` over the order's active machine entries.

**Over-order control (unified run save, preview and corrections):**
- A run linked to an order is refused if the order's good units would exceed the ordered quantity, unless:
  - the run carries `orderOverrideReason`, **and**
  - the caller holds `production.override` (403 otherwise; operators cannot authorise).
- Concurrency: the order row is locked inside the transaction, so two saves cannot both pass the limit. The lock order is: key → machine-day locks → **order rows (sorted)** → products → raw materials. Corrections lock original rows → machine-day → order row → products → raw materials.
- The preview shows ordered, good before and after, and excess per order, and blocks the save until the override is given.

**Integrations:**
- **Run entry:** optional order per run (released or in progress, same product).
- **Orders pages:** list with filters, search, sort and paging; detail showing progress, runs, OEE, material use vs BOM requirement, material cost, overruns and history.
- **Dashboard:** open, overdue and overproduced orders.
- **Reports:** new *Production order progress* report built on the existing engine (same `sumMachine`/`machineRatios`), with orders as a dimension.
- **Operations Intelligence:** order filter and order context in the dataset.
- **No change** to stock posting, material costing, finance records or KPI formulas.

**Availability:** pilot and unified companies only, like the run entry. Legacy companies get 409 and do not see the menu. Legacy daily entries are never linked to orders.

**Implementation choices within the approved decisions (to confirm at review):**
1. The limit counts **good units** (what goes to stock) against the **ordered** quantity. Planned quantity is the planner's total including expected scrap, shown but not enforced.
2. Orders are available to pilot and unified companies only.
3. A correction cannot move a run to another order, or to a product other than its order's. The order link is not in the correctable-field list (decision 3); changing that would need the owner's decision.

### 11.2 Slice 5 as built (2026-11-25)

Built as scoped in 11.1, with these differences found while building:
- **The dashboard reads the company's recording mode by id.** `companies` is a platform table without RLS, so an unfiltered `findFirst` could read another company's row. Caught while writing it, before it ran.
- **The customer and sales-order pickers** in the order form appear only to users with `customers.view` / `sales.view`; Production Managers have neither by default. An order still shows its customer's name to anyone who can see the order.
- **The over-order reason in the correction dialog** is sent with the save, like the previous-period confirmation, so typing it does not invalidate the review. On the run entry screen it is part of the reviewed run, so it needs a new review.
- **Report B7 *Production order progress*** (25 implemented reports) with KPIs `porder.open`, `porder.overdue`, `porder.completion` and `porder.overproduced`. Quantities come from the orders' rule; OEE from `sumMachine`/`machineRatios`. The dataset carries `orderId` on machine and product entries and the orders with their progress, so Operations Intelligence readers can use them. B1's "no production plan quantities" limit now points to B7.

| Part | Where |
|---|---|
| Migration | `20261125100000_d8_production_orders`, applied to a scratch DB on top of every earlier migration: `prisma migrate diff` shows no drift. **Not applied to the dev DB.** |
| Rules | `production-orders/production-order.rules.ts`: lifecycle, `orderProgress`, `overrunOf`, `runsAgainstOrders` (shared by preview and save), editable fields, overdue |
| Quantities | `production-orders/order-runs.ts` `orderRunTotals`: the only database read of order quantities (`ACTIVE`) |
| API | `production-orders/production-order.{controller,service,dto}.ts`; run save and preview (`production-run.service.ts`: order lock, problems, limit, overruns, first-run start); corrections (`production-correction.service.ts`: inherit, product fixed, order lock, limit) |
| Locks | `lockProductionOrders` (sorted), taken after the machine-day locks and before product rows |
| Permissions | `production.plan`, `production.override` (catalogue) |
| Integrations | dashboard `productionOrders` and alerts; report B7; dataset; production list `productionOrderNumber`; product entries `productionOrderId` |
| Frontend | `pages/production-orders/` (list, detail, form); run entry order picker, override reason, review orders table; correction dialog order impact and reason; records page order link; dashboard card; menu entry (pilot only) |

**Tests:**
- unit `production-order.rules.spec.ts` (9), plus B7 in `intelligence.spec.ts` (1);
- e2e `production-orders.e2e-spec.ts` (12): legacy 409; permissions; creation and validation (product, quantities, dates, sales order); every lifecycle step and the edit rules; runs only against released orders of the same product; the first run starts the order; over-production (operator 403 even with a reason, manager 409 without a reason, authorised save recorded and audited, a batch's crossing run); two concurrent saves cannot both pass the limit; corrections (inherit, count once, product fixed, over-order authorisation); complete, close short and cancel rules; DB triggers and append-only grants; tenant isolation; lists, dashboard and B7 agree.

**Totals:** unit 247/247, e2e 305/305.

## 12. Slice 6 — final D8 verification (2026-11-25)

**Scope.** Verify the whole production lifecycle end to end and prepare the controlled rollout. No migration.

**Browser walkthrough: 60 → 82 checks** (`Frontend/scripts/production-run-smoke/`; Shivneri pilot, Rajhans legacy, own throwaway DB):
- legacy menu without orders;
- create, plan and release an order in the UI (DB: released by the Production Manager);
- a run against the order: the run entry offers it, the review shows 0 → 800 of 1,000, both records are linked and the order is in progress;
- operator: sees the orders but cannot create one; an over-order run is blocked in the review (needs a manager); save disabled, no reason field, nothing saved;
- Production Manager: the over-order run needs a reason, then the save is allowed; DB has the overrun (300 over, reason, who) and the audit row;
- order page: 1,300 good of 1,000, 300 over, reason listed;
- a correction of the order's run shows the order impact (1,300 → 1,200) and the corrected run counts once (page = DB);
- report B7 and the dashboard agree;
- complete, close short with a reason, cancel with a reason;
- no legacy entry linked to an order;
- production orders refused (409) for the legacy company.

It found **two slice 5 defects**, fixed in a separate commit (`15fef8c`):
1. the orders list crashed: an empty value in the status filter, which Radix Select refuses;
2. the order breadcrumb was wrong.

**Lifecycle coverage** (the owner's slice 6 list → evidence):

| # | Step | Evidence |
|---|---|---|
| 1–2 | create, release | browser; e2e lifecycle |
| 3 | record with the unified run entry | browser; e2e |
| 4–7 | machine production and OEE; product production; material and component consumption; finished stock | browser (stock, OEE, materials from slice 3 checks + order page); e2e `production-runs`, `production-run-entry`, `production-orders` |
| 8–9 | correct a run; orders and every report reflect it | browser; e2e `production-corrections-reconciliation` (every reader) + `production-orders` (counts once) |
| 10 | authorised and unauthorised over-production | browser (operator, manager); e2e (403, 409, 201, batch) |
| 11–12 | completion, cancellation, other transitions | browser; e2e lifecycle matrix + unit transition matrix |
| 13 | tenant isolation | e2e (orders, runs, corrections, RLS sweep of every company table); browser (legacy 409, cross-company 404) |
| 14 | concurrency and duplicate submissions | e2e (two concurrent saves vs the order limit; idempotent retries; concurrent corrections) ; browser (lost response, double click) |
| 15 | dashboard, finance, quality, OI | e2e reconciliation (every reader after corrections) + B7/dashboard agreement (e2e and browser) |

**Results (2026-11-25):**
- browser 82/82 on three consecutive runs, the last two on the final code;
- backend unit 247/247, e2e 305/305, typecheck, lint and prettier clean;
- frontend `tsc -b`, eslint (0 errors, 23 warnings baseline), build;
- smoke-runner safety self-test 8/8.

**Rollout:** `docs/D8_ROLLOUT_PROCEDURE.md`. Rehearsed on a copy of the dev DB:
- 5 migrations applied, no drift;
- all checksums identical after migrating and after linking;
- Shivneri 254 linked, Rajhans untouched, idempotent;
- rollback by restore and by unlink both tested.

**Dev DB untouched.**

**Not built (owner decision needed):**
- the pilot verification checks that unlock `unified` mode;
- the `unified` behaviour itself (plan §3.5, §6);
- the demo generator recording Shivneri through unified runs and orders.

The plan marks the exit criteria (10 working days, "no correction backlog") as *proposed*, and moving a company to `unified` changes how its plant records production. `unified` stays refused by the API.

## 13. Slice 7 — pilot exit and unified mode

### 13.1 Scope (written before coding, 2026-11-25)

**Owner decisions, 2026-11-25:**
- Decision 1, Option A, with extra safeguards;
- Decision 2, the three slice 5 choices, confirmed and to be enforced in the database where appropriate.

See the register for both.

**Pilot exit checks.** Computed by the server, never typed in:

| # | Check | How it is measured |
|---|---|---|
| 0 | at least 10 working days of pilot operation | distinct production days with active unified runs (`run_entry`) dated on or after the day the pilot started |
| 1 | zero unresolved unlinked production entries | the Run links review, all time: exact matches not yet linked, plus unmatched entries. Product entries without a machine, for products that are not machine-made, are excluded: legitimately machine-less work. |
| 2 | stock ledger reconciles with inventory balances | `/inventory/reconciliation`: 0 mismatches |
| 3 | no production-to-stock discrepancies | for every product entry since the pilot started, the net finished-goods movements equal its good units (0 once superseded), and a linked pair's machine and stock records have equal good units |
| 4 | corrections have complete audit history | every correction, all time: an audit row, both originals superseded by the replacement pair, and stock reversal movements |
| 5 | quantities, OEE and inventory reports reconcile | since the pilot started: machine-entry good units = stock-record good units = net finished-goods ledger output; every active run's stored OEE equals the shared formula (`validateProduction`) recomputed |
| 6 | no unresolved critical production workflow defects | 0 high-severity production data-quality findings since the pilot started, and the Production Manager attests it at sign-off |
| 7 | verification report reviewed and approved | a Production Manager sign-off (`production.verify_pilot`) made after the pilot started, with checks 0–6 passing at that moment; the report is stored with it |

**Mode switch.**
- The Super Admin moves a company from pilot to unified with a reason.
- The server re-runs every check in the same transaction as the switch, under an exclusive per-company lock. Every mode-dependent production write takes the same lock in shared mode, so no write slips in between the check and the switch.
- Any failure refuses the switch (409) and names the failing checks.
- A database trigger also refuses unified without a sign-off made after the pilot started, and refuses any move other than legacy ⇄ pilot ⇄ unified.

**Unified behaviour** (API, plus the database as the last line of defence):
- **New machine entries:** the machine daily entry (`POST /production`, `/production/batch`) is refused.
- **Legacy machine entries:** editing or deleting one (`recorded_via = machine_entry`) is refused.
- **Machine-made product entries:** creating or deleting one with the product daily entry is refused.
  - *Machine-made* means the entry names a machine, or the product has a machine routing or has ever been recorded on a machine.
  - Product entries for other products (manual or assembly work) stay available.
- **Unaffected:** unified runs, their audited time edits, corrections, orders, history, reports and exports.
- **Database:** a deferred trigger refuses a new `machine_entry` row unless it is a correction's replacement. Triggers refuse unlinked machine-made product entries, and edits or deletes of legacy rows.

**Decision 2 in the database:**
- production orders can be created only by pilot or unified companies;
- a correction's replacement keeps the original's order and, when there is one, its product.

**Not in scope:** Mould Master; the demo generator (still records Shivneri through the legacy entries).

### 13.2 As built (2026-11-26)

**Migration** `20261126100000_d8_unified_mode`, additive:
- table `production_pilot_signoffs`: forced RLS, insert-only for the app role, a check that the note and attestation are present;
- functions `company_recording_mode` and `is_machine_made_product`;
- triggers:
  - the mode-move guard;
  - a deferred check that a new `machine_entry` row in a unified company is a correction's replacement;
  - unified guards on legacy machine-entry updates and deletes, and on product-entry inserts and deletes;
  - production orders only for pilot or unified companies;
  - the correction trigger now also checks the order and product.

No company's mode or data changes.

**Backend:**
- `production/recording-mode.ts`:
  - the mode under a shared advisory lock, `production-recording-mode:<company>`, taken first in the machine entry create, batch, edit and delete, the product entry save and delete, and the run save;
  - the machine-made rule;
  - the `UNIFIED_RECORDING` refusals.
- `pilot-readiness.rules.ts`: the 8 checks, pure and unit-tested.
- `pilot-readiness.service.ts` and controller: `GET /production-readiness`, and `POST /production-readiness/signoff` (`production.signoff`).
- **Platform:** the mode screen shows the verification (results and counts). The move to unified runs the checks as the company, under the exclusive lock, in the switch transaction; the audit row carries the checks and the sign-off.
- `GET /production/recording-mode` lists the machine-made products in unified mode.

**Frontend:**
- the *Pilot readiness* page (checks, sign-off, history);
- the Super Admin panel (verification, *Move to unified*);
- unified mode:
  - the machine daily entry shows a closed screen;
  - the product daily entry lists only products not made on a machine and loses "Copy from machine entry";
  - Production records shows legacy rows locked and hides the *Machine entry* button.

**Defect found by the browser check, fixed before commit:**
- the audit log redacts keys matching `pass…`, so each check's `passed` flag was stored as `"[redacted]"` in both audit entries. They are now recorded as `ok`.
- The e2e assertions now require a real `true`; the old ones accepted the truthy string.

**Interpretations (in the register, to confirm):**
- working days are production days with unified runs;
- a product is machine-made when the entry names a machine, or the product has a machine routing or a machine entry;
- the Company Admin also holds `production.signoff`.

### 13.3 Owner decision 2026-11-26 and follow-up

The three interpretations are approved (register). Sign-off by a Company Admin or Production Manager needs:
- an explicit operational-readiness confirmation;
- a mandatory note;
- the no-critical-defects confirmation;
- every other check passing.

**Migration** `20261126110000_d8_signoff_readiness`, additive:
- adds `production_pilot_signoffs.operational_readiness`, with a check on new rows;
- the mode-move trigger accepts only a sign-off carrying both confirmations.

**API and UI:**
- `operationalReadiness: true` is required (400 otherwise);
- the readiness check counts only sign-offs with both confirmations;
- the audit row records the signer's identity, role, time and confirmations;
- the sign-off form has the readiness checkbox (`#signoff-ready`).

**Tests:** the e2e covers a missing confirmation, the database refusal, a Company Admin sign-off and the audit content; the browser walkthrough checks both confirmations in the database and the audit row.

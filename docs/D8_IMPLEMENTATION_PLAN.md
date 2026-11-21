# D8 — Unified production recording and production orders: implementation plan

**Status:** approved 2026-11-21 (Q1–Q7, see the register). Slices 1–2 done (slice 2: `POST /production/runs`, rollout mode, idempotency); slices 3–6 next. Legacy workflow unchanged except that a linked run's quantities change only through a correction. Approach A and its six conditions were approved by the owner (see D8 in [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md)); this document turns them into a build plan and lists the decisions still needed (§8). Background and options: [D8_UNIFIED_PRODUCTION_PROPOSAL.md](D8_UNIFIED_PRODUCTION_PROPOSAL.md).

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
3. **Run entry screen** (pilot only) + rollout setting.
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

# D8 — Unified production record and production orders: inspection and migration proposal

**Status:** **approach A approved 2026-11-21** with six conditions recorded under D8 in `BUSINESS_RULE_DECISIONS.md` (they refine §5: corrections need authorisation + reason and keep the originals; over-production needs an authorised override; rollout per company with a pilot). Not built yet; no existing workflow has changed.

## 1. What exists today (inspected 2026-11-21)

| | Machine daily entry | Product daily entry |
|---|---|---|
| Table | `productions` | `product_productions` (+ `product_production_materials`, `product_production_components`) |
| Screen | `ProductionInputForm.tsx` — all machines for a shift, saved together (`POST /production/batch`) | `ProductProductionInputForm.tsx` — all products for a shift (`POST /productproduction/batch`); a **"Copy from machines"** button sums the machine entries of the shift per product |
| Records | machine, product (optional), date, shift, operator, available/planned/downtime/changeover minutes, ideal cycle, total/scrap/rework units, computed OEE fields; since phase 3 optional defect lines | product, machine (optional), date, shift, total/scrap/rework units, BOM estimate vs actual material per code, components, material cost |
| Moves stock | **no** | **yes**: raw materials and components issued, good units to finished stock, `stock_movements` (`PRODUCTION_ISSUE`, `PRODUCTION_OUTPUT`), negative stock refused |
| Edit | `PUT /production/:id` (re-validates; per machine-day advisory lock against overlaps) | **no edit**; delete reverses the stock movements (audited) |
| Read by | OEE, production summary, dashboard trend, machine performance/loss reports, OI measures (OEE, cycle, downtime, scrap by machine), defect analytics, FMEA/Poka-Yoke evidence | stock, stock card, finance (material cost), dashboard output, product costing variance, quality report, OI material/scrap-cost measures, MRP actuals |
| Delete guard | machine master cannot be deleted while entries exist | product master cannot be deleted while entries exist |

**Data (read-only queries):** dev DB `neuraops`: 559 machine entries, 559 product entries; **all 559 product entries pair 1:1** with a machine entry on (company, date, shift, product, machine). Demo DB: same, 1:1. In a real plant the pairing can fail: the product form can sum several machines into one product entry, product entries may have no machine (manual/assembly work), and the two can disagree on units (the D8 problem).

## 2. Target (owner decision)

One **production run record** per machine (or work centre) × product × shift (× mould once the mould master exists), linked to the **production order** when there is one. The same record drives OEE, product output, KPIs and stock. No duplicate entry. Production orders are the planning/execution layer and link to the actual runs. History and traceability preserved.

## 3. Options for getting there

### A. Unify the write path, keep both tables, link them 1:1 — **recommended**

- One screen and one API call (`POST /production-runs`, batch per shift) records a run. In **one transaction** it writes the `productions` row (time, OEE, defect/downtime/changeover lines) **and** the `product_productions` row (material actuals, stock movements), with a new unique link `product_productions.production_id` → `productions.id`. Units are entered once, so OEE and stock agree by construction.
- Runs without a machine (manual assembly) write only the stock record, with `production_id` null.
- `productions.production_order_id` (nullable) links a run to its order; later `mould_id` the same way.
- Every existing report, stock calculation and OI measure keeps working unchanged, because both tables are still filled the way they are today.
- **History:** a one-off, additive backfill sets `production_id` on product entries that match exactly one machine entry on (company, date, shift, product, machine) **and** have equal total/scrap/rework units. Nothing is merged, deleted or recalculated. Unmatched or disagreeing pairs stay as they are and are listed by a new data-quality check (with the unit difference), so the past D8 gaps stay visible.
- **Corrections:** editing a run's quantities reverses its stock movements and posts new ones in the same transaction (audited), instead of today's "delete the product entry and enter it again". Time-only edits (downtime, operator) do not touch stock.
- Old screens: the product daily entry stays only for runs without a machine; the machine daily entry becomes the run entry (adds the material-actuals section). Old routes stay for API compatibility.

**Risk:** low; additive schema (two nullable FKs, one unique index, `production_orders`), existing tested stock code reused. **Cost:** two rows per run (internal only).

### B. One new `production_runs` table replacing both

Move both histories into a new table and rewrite every reader (stock, finance, dashboard, ~15 reports, OI). Cleaner model, but a large rewrite of tested money/stock paths and a data migration that must merge pairs, which the owner asked not to do silently. **Not recommended now.**

### C. Keep both screens, add only links and a consistency check

Does not remove double entry; does not meet the decision.

## 4. Production orders (first slice, with A)

`production_orders`: number `PO-0001` (`nextNumber`), product, quantity, due date, optional planned machine (and mould), optional customer order link, status `planned → released → in_progress → completed → closed` (or `cancelled`). Produced quantity = Σ good units of linked runs (calculated, never typed). No material reservation and no automatic MRP firming in the first slice (MRP already shows requirements; reservations are a separate decision). Audit on release, completion, closure, cancellation.

## 5. Decisions needed before building

1. **Approach A** (unified write path + 1:1 link, both tables kept) — approve, or prefer B.
2. **Backfill rule:** link only exact matches (same day, shift, product, machine **and** equal units); everything else stays unlinked and is reported. Approve.
3. **Quantity corrections** on a run = stock reversal + re-posting in one audited transaction (today: delete and re-enter). Approve.
4. **Cut-over:** switch per company (a setting the Company Admin turns on once operators are trained) vs one date for everyone. Recommended: per company.
5. **Over-production:** may runs exceed the order quantity? Recommended: allowed, shown as over-production, never blocked.

## 6. Order of work after approval

1. Migration (additive): `production_orders`; `productions.production_order_id`; `product_productions.production_id` (unique, same-company triggers, RLS).
2. Backfill script with a dry-run report (counts linked / unmatched), run on a copy first, then on the dev DB after a `pg_dump`.
3. Unified run service + API + tests (stock = OEE units by construction; reversal on correction; concurrency per machine-day and per stock row as today).
4. Run entry screen; product entry limited to machine-less runs; data-quality check for unlinked history.
5. Production orders: API, screens, link from runs, produced vs ordered.
6. Docs, demo environment (orders and unified runs), Memory.md.

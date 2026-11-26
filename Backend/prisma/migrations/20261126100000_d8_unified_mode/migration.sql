-- D8 slice 7: pilot exit and unified mode (owner decisions 2026-11-25).
-- Additive. No existing row, quantity, stock, OEE or money changes, and no company's mode changes. The new triggers
-- act only for a company in unified mode (none until a Super Admin moves one), plus two checks of rules the API
-- already enforces (production orders for pilot/unified companies; a correction keeps the run's order).

-- CreateTable
CREATE TABLE "production_pilot_signoffs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "pilot_started_at" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT NOT NULL,
    "no_critical_defects" BOOLEAN NOT NULL,
    "report" JSONB NOT NULL,
    "signed_by_id" CHAR(24),
    "signed_by_email" TEXT,
    "signed_by_role" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_pilot_signoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "production_pilot_signoffs_company_id_created_at_idx" ON "production_pilot_signoffs"("company_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "production_pilot_signoffs_company_id_id_key" ON "production_pilot_signoffs"("company_id", "id");

-- AddForeignKey
ALTER TABLE "production_pilot_signoffs" ADD CONSTRAINT "production_pilot_signoffs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A sign-off attests that no critical workflow defect is open, and says why.
ALTER TABLE "production_pilot_signoffs" ADD CONSTRAINT "production_pilot_signoffs_facts"
  CHECK ("no_critical_defects" AND length(btrim("note")) BETWEEN 1 AND 1000);

ALTER TABLE "production_pilot_signoffs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_pilot_signoffs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_pilot_signoffs"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
-- A sign-off is a record of a decision: insert-only for the app.
GRANT SELECT, INSERT ON "production_pilot_signoffs" TO neuraops_app;
REVOKE UPDATE, DELETE ON "production_pilot_signoffs" FROM neuraops_app;

-- The company's recording mode.
CREATE FUNCTION company_recording_mode(c char(24)) RETURNS "ProductionRecordingMode"
LANGUAGE sql STABLE AS $$
  SELECT production_recording_mode FROM companies WHERE id = c
$$;

-- A machine-made product: it has a machine routing, or it was ever recorded on a machine.
CREATE FUNCTION is_machine_made_product(c char(24), p char(24)) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM product_machines WHERE company_id = c AND product_id = p)
      OR EXISTS (SELECT 1 FROM productions WHERE company_id = c AND product_id = p)
$$;

-- Mode moves: legacy ⇄ pilot ⇄ unified only. Unified needs a Production Manager's sign-off made during the current
-- pilot; the API also re-runs every verification check in the same transaction.
CREATE FUNCTION assert_recording_mode_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.production_recording_mode = OLD.production_recording_mode THEN RETURN NEW; END IF;
  IF NOT ((OLD.production_recording_mode = 'legacy' AND NEW.production_recording_mode = 'pilot')
       OR (OLD.production_recording_mode = 'pilot' AND NEW.production_recording_mode IN ('legacy', 'unified'))
       OR (OLD.production_recording_mode = 'unified' AND NEW.production_recording_mode = 'pilot')) THEN
    RAISE EXCEPTION 'production recording moves only legacy ⇄ pilot ⇄ unified (not % to %)',
      OLD.production_recording_mode, NEW.production_recording_mode USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.production_recording_mode = 'unified' AND NOT EXISTS (
       SELECT 1 FROM production_pilot_signoffs s
        WHERE s.company_id = NEW.id
          AND s.created_at >= coalesce(OLD.production_mode_changed_at, '-infinity'::timestamptz)) THEN
    RAISE EXCEPTION 'unified needs a Production Manager''s pilot sign-off made during the current pilot'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "companies_recording_mode_change" BEFORE UPDATE OF "production_recording_mode" ON "companies"
  FOR EACH ROW EXECUTE FUNCTION assert_recording_mode_change();

-- Unified: a new machine entry comes only from the production run entry, or is a correction's replacement of a
-- legacy run (checked at commit, once the correction record exists).
CREATE FUNCTION assert_unified_machine_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.recorded_via = 'machine_entry'
     AND company_recording_mode(NEW.company_id) = 'unified'
     AND NOT EXISTS (SELECT 1 FROM production_corrections
                      WHERE company_id = NEW.company_id AND replacement_production_id = NEW.id) THEN
    RAISE EXCEPTION 'this company records machine production with the production run entry only (unified)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER "productions_unified_entry" AFTER INSERT ON "productions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_unified_machine_entry();

-- Unified: legacy machine entries are history. Not deleted; their run, times and quantities do not change (marking
-- one superseded by its correction and renaming a machine code are not refused here).
CREATE FUNCTION assert_unified_legacy_machine_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.recorded_via <> 'machine_entry' OR company_recording_mode(OLD.company_id) <> 'unified' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'unified: machine daily entries are kept as history and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.product_id, NEW.production_date, NEW.shift, NEW.operator_name, NEW.available_machine_time,
      NEW.planned_production_time, NEW.total_downtime, NEW.changeover_time, NEW.ideal_cycle_time,
      NEW.total_units_produced, NEW.scrap_units, NEW.rework_units)
     IS DISTINCT FROM
     (OLD.product_id, OLD.production_date, OLD.shift, OLD.operator_name, OLD.available_machine_time,
      OLD.planned_production_time, OLD.total_downtime, OLD.changeover_time, OLD.ideal_cycle_time,
      OLD.total_units_produced, OLD.scrap_units, OLD.rework_units) THEN
    RAISE EXCEPTION 'unified: machine daily entries are kept as history; correct a linked run instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "productions_unified_legacy" BEFORE UPDATE OR DELETE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_unified_legacy_machine_entry();

-- Unified: a machine-made product's stock record belongs to a run (linked); it is not added or deleted on its own.
-- Product entries of other products (manual or assembly work) are unaffected.
CREATE FUNCTION assert_unified_product_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  IF company_recording_mode(r.company_id) <> 'unified' THEN RETURN r; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.production_id IS NULL
       AND (NEW.machine_code IS NOT NULL OR is_machine_made_product(NEW.company_id, NEW.product_id)) THEN
      RAISE EXCEPTION 'unified: production of a machine-made product is recorded with the production run entry'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.production_id IS NOT NULL OR OLD.machine_code IS NOT NULL
        OR is_machine_made_product(OLD.company_id, OLD.product_id) THEN
    RAISE EXCEPTION 'unified: product entries of machine-made products are kept as history and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN r;
END
$$;
CREATE TRIGGER "product_productions_unified" BEFORE INSERT OR DELETE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION assert_unified_product_entry();

-- Decision 2, choice 2: production orders belong to the run workflow (pilot and unified companies).
CREATE FUNCTION assert_production_order_company_mode() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF company_recording_mode(NEW.company_id) = 'legacy' THEN
    RAISE EXCEPTION 'production orders are available only to companies in pilot or unified production recording'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "production_orders_company_mode" BEFORE INSERT ON "production_orders"
  FOR EACH ROW EXECUTE FUNCTION assert_production_order_company_mode();

-- Decision 2, choice 3: a correction keeps the run's production order and, when it has one, the run's product.
-- (Same body as slice 4a plus the two order checks.)
CREATE OR REPLACE FUNCTION assert_production_correction() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE o record; r record;
BEGIN
  IF NEW.original_production_id = NEW.replacement_production_id
     OR NEW.original_product_entry_id = NEW.replacement_product_entry_id THEN
    RAISE EXCEPTION 'a correction must replace the run with a new one' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM product_productions
                 WHERE id = NEW.original_product_entry_id AND company_id = NEW.company_id
                   AND production_id = NEW.original_production_id)
     OR NOT EXISTS (SELECT 1 FROM product_productions
                 WHERE id = NEW.replacement_product_entry_id AND company_id = NEW.company_id
                   AND production_id = NEW.replacement_production_id) THEN
    RAISE EXCEPTION 'a correction links a machine entry to its own stock record on each side' USING ERRCODE = 'check_violation';
  END IF;
  SELECT production_order_id, product_id INTO o FROM productions
   WHERE id = NEW.original_production_id AND company_id = NEW.company_id;
  SELECT production_order_id, product_id INTO r FROM productions
   WHERE id = NEW.replacement_production_id AND company_id = NEW.company_id;
  IF o.production_order_id IS DISTINCT FROM r.production_order_id THEN
    RAISE EXCEPTION 'a correction keeps the run''s production order' USING ERRCODE = 'check_violation';
  END IF;
  IF o.production_order_id IS NOT NULL AND o.product_id IS DISTINCT FROM r.product_id THEN
    RAISE EXCEPTION 'a run saved against a production order keeps its product' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

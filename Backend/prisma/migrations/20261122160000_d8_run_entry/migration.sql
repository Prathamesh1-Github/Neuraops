-- D8 slice 3: record how each machine entry was created, so unified runs can be protected.
-- Additive. Every existing row becomes 'machine_entry' (they were all saved by the machine daily entry);
-- no quantity, stock or money changes.

-- CreateEnum
CREATE TYPE "ProductionRecordedVia" AS ENUM ('machine_entry', 'run_entry');

-- AlterTable
ALTER TABLE "productions" ADD COLUMN "recorded_via" "ProductionRecordedVia" NOT NULL DEFAULT 'machine_entry';

-- How a row was recorded never changes.
CREATE FUNCTION assert_production_recorded_via_unchanged() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.recorded_via IS DISTINCT FROM OLD.recorded_via THEN
    RAISE EXCEPTION 'how a production entry was recorded cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "productions_recorded_via_unchanged" BEFORE UPDATE OF "recorded_via" ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_production_recorded_via_unchanged();

-- A unified run (both its machine entry and its stock record) is never deleted: it is corrected through the
-- authorised correction workflow, which keeps the original (owner decision D8 Q1). The API refuses first with a
-- clear message; these triggers are the last line of defence. TRUNCATE (test clean-up) is not affected.
CREATE FUNCTION refuse_unified_run_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'productions' THEN
    IF OLD.recorded_via = 'run_entry' THEN
      RAISE EXCEPTION 'a unified production run cannot be deleted; correct it instead' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.production_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM productions p
    WHERE p.id = OLD.production_id AND p.company_id = OLD.company_id AND p.recorded_via = 'run_entry'
  ) THEN
    RAISE EXCEPTION 'a unified production run cannot be deleted; correct it instead' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END
$$;
CREATE TRIGGER "productions_unified_no_delete" BEFORE DELETE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION refuse_unified_run_delete();
CREATE TRIGGER "product_productions_unified_no_delete" BEFORE DELETE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION refuse_unified_run_delete();

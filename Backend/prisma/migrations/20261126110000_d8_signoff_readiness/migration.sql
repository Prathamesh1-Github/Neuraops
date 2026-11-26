-- D8 slice 7 follow-up (owner decision 2026-11-26): a pilot sign-off records the signer's explicit confirmation of
-- operational readiness, next to the note and the no-critical-defects confirmation. Additive; no company's mode
-- or data changes. Sign-offs made before this migration (test databases only) keep false and can no longer unlock
-- unified.

-- AlterTable
ALTER TABLE "production_pilot_signoffs" ADD COLUMN "operational_readiness" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "production_pilot_signoffs" ALTER COLUMN "operational_readiness" DROP DEFAULT;

-- Every new sign-off confirms operational readiness (existing rows are not re-validated).
ALTER TABLE "production_pilot_signoffs" ADD CONSTRAINT "production_pilot_signoffs_readiness"
  CHECK ("operational_readiness") NOT VALID;

-- Unified needs a sign-off of the current pilot that confirms operational readiness and no open critical defect.
CREATE OR REPLACE FUNCTION assert_recording_mode_change() RETURNS trigger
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
          AND s.operational_readiness AND s.no_critical_defects
          AND s.created_at >= coalesce(OLD.production_mode_changed_at, '-infinity'::timestamptz)) THEN
    RAISE EXCEPTION 'unified needs a Production Manager''s pilot sign-off made during the current pilot'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

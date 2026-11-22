-- D8 slice 4a: authorised corrections (owner decisions Q1/Q2 and slice 4 decisions 1–7).
-- Additive. An original machine entry + stock record is kept and marked superseded; a new linked pair holds the
-- corrected figures; production_corrections links both. No existing row, quantity, stock or money changes.

-- AlterTable
ALTER TABLE "product_productions" ADD COLUMN     "superseded_at" TIMESTAMPTZ(3),
ADD COLUMN     "superseded_by_id" CHAR(24);

-- AlterTable
ALTER TABLE "productions" ADD COLUMN     "superseded_at" TIMESTAMPTZ(3),
ADD COLUMN     "superseded_by_id" CHAR(24);

-- CreateTable
CREATE TABLE "production_corrections" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "original_production_id" CHAR(24) NOT NULL,
    "original_product_entry_id" CHAR(24) NOT NULL,
    "replacement_production_id" CHAR(24) NOT NULL,
    "replacement_product_entry_id" CHAR(24) NOT NULL,
    "reason" TEXT NOT NULL,
    "changed_fields" TEXT[],
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "stock_effect" JSONB NOT NULL,
    "original_period" TEXT NOT NULL,
    "replacement_period" TEXT NOT NULL,
    "previous_period_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "corrected_by_id" CHAR(24),
    "corrected_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "production_corrections_original_production_id_key" ON "production_corrections"("original_production_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_corrections_original_product_entry_id_key" ON "production_corrections"("original_product_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_corrections_replacement_production_id_key" ON "production_corrections"("replacement_production_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_corrections_replacement_product_entry_id_key" ON "production_corrections"("replacement_product_entry_id");

-- CreateIndex
CREATE INDEX "production_corrections_company_id_created_at_idx" ON "production_corrections"("company_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "production_corrections_company_id_id_key" ON "production_corrections"("company_id", "id");

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_superseded_by_id_fkey" FOREIGN KEY ("company_id", "superseded_by_id") REFERENCES "productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_company_id_original_production_id_fkey" FOREIGN KEY ("company_id", "original_production_id") REFERENCES "productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_company_id_original_product_entry_i_fkey" FOREIGN KEY ("company_id", "original_product_entry_id") REFERENCES "product_productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_company_id_replacement_production_i_fkey" FOREIGN KEY ("company_id", "replacement_production_id") REFERENCES "productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_company_id_replacement_product_entr_fkey" FOREIGN KEY ("company_id", "replacement_product_entry_id") REFERENCES "product_productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_company_id_superseded_by_id_fkey" FOREIGN KEY ("company_id", "superseded_by_id") REFERENCES "product_productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Superseded flag and pointer are set together, and never point at the record itself.
ALTER TABLE "productions" ADD CONSTRAINT "productions_superseded_pair"
  CHECK (("superseded_at" IS NULL) = ("superseded_by_id" IS NULL) AND "superseded_by_id" IS DISTINCT FROM "id");
ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_superseded_pair"
  CHECK (("superseded_at" IS NULL) = ("superseded_by_id" IS NULL) AND "superseded_by_id" IS DISTINCT FROM "id");
ALTER TABLE "production_corrections" ADD CONSTRAINT "production_corrections_reason"
  CHECK (length(btrim("reason")) BETWEEN 1 AND 500);

-- A correction links an original run to a different replacement run; each side is a linked pair of the company.
CREATE FUNCTION assert_production_correction() RETURNS trigger
LANGUAGE plpgsql AS $$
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
  RETURN NEW;
END
$$;
CREATE TRIGGER "production_corrections_consistent" BEFORE INSERT ON "production_corrections"
  FOR EACH ROW EXECUTE FUNCTION assert_production_correction();

-- A record is marked superseded only by its correction, and a superseded record never changes again.
CREATE FUNCTION assert_supersede() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.superseded_at IS NOT NULL THEN
    RAISE EXCEPTION 'a corrected production record is kept as history and cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.superseded_at IS NOT NULL THEN
    IF TG_TABLE_NAME = 'productions' THEN
      IF NOT EXISTS (SELECT 1 FROM production_corrections
                     WHERE company_id = NEW.company_id AND original_production_id = NEW.id
                       AND replacement_production_id = NEW.superseded_by_id) THEN
        RAISE EXCEPTION 'a production record is superseded only by its correction' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM production_corrections
                      WHERE company_id = NEW.company_id AND original_product_entry_id = NEW.id
                        AND replacement_product_entry_id = NEW.superseded_by_id) THEN
      RAISE EXCEPTION 'a production record is superseded only by its correction' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "productions_supersede" BEFORE UPDATE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_supersede();
CREATE TRIGGER "product_productions_supersede" BEFORE UPDATE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION assert_supersede();

-- The detail lines of a superseded record are history too (TRUNCATE for test clean-up is not affected).
CREATE FUNCTION refuse_superseded_machine_lines() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE ids char(24)[] := ARRAY[]::char(24)[];
BEGIN
  IF TG_OP <> 'INSERT' THEN ids := ids || OLD.production_id; END IF;
  IF TG_OP <> 'DELETE' THEN ids := ids || NEW.production_id; END IF;
  IF EXISTS (SELECT 1 FROM productions WHERE id = ANY(ids) AND superseded_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a corrected production record is kept as history and cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
CREATE TRIGGER "production_defects_superseded" BEFORE INSERT OR UPDATE OR DELETE ON "production_defects"
  FOR EACH ROW EXECUTE FUNCTION refuse_superseded_machine_lines();
CREATE TRIGGER "production_downtimes_superseded" BEFORE INSERT OR UPDATE OR DELETE ON "production_downtimes"
  FOR EACH ROW EXECUTE FUNCTION refuse_superseded_machine_lines();
CREATE TRIGGER "production_changeovers_superseded" BEFORE INSERT OR UPDATE OR DELETE ON "production_changeovers"
  FOR EACH ROW EXECUTE FUNCTION refuse_superseded_machine_lines();

CREATE FUNCTION refuse_superseded_stock_lines() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE ids char(24)[] := ARRAY[]::char(24)[];
BEGIN
  IF TG_OP <> 'INSERT' THEN ids := ids || OLD.product_production_id; END IF;
  IF TG_OP <> 'DELETE' THEN ids := ids || NEW.product_production_id; END IF;
  IF EXISTS (SELECT 1 FROM product_productions WHERE id = ANY(ids) AND superseded_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a corrected production record is kept as history and cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
CREATE TRIGGER "product_production_materials_superseded" BEFORE INSERT OR UPDATE OR DELETE ON "product_production_materials"
  FOR EACH ROW EXECUTE FUNCTION refuse_superseded_stock_lines();
CREATE TRIGGER "product_production_components_superseded" BEFORE INSERT OR UPDATE OR DELETE ON "product_production_components"
  FOR EACH ROW EXECUTE FUNCTION refuse_superseded_stock_lines();

-- Tenant isolation, and corrections are a record of what was done: insert-only for the app.
ALTER TABLE "production_corrections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_corrections" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_corrections"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
GRANT SELECT, INSERT ON "production_corrections" TO neuraops_app;
REVOKE UPDATE, DELETE ON "production_corrections" FROM neuraops_app;

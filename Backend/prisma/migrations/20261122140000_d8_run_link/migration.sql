-- D8 slice 1: link a product entry (stock) to the machine entry (time/OEE) of the same run.
-- Additive: a nullable unique link. Linked records must agree; quantities are never changed here.

-- AlterTable
ALTER TABLE "product_productions" ADD COLUMN     "production_id" CHAR(24);

-- CreateIndex
CREATE UNIQUE INDEX "product_productions_production_id_key" ON "product_productions"("production_id");

-- AddForeignKey
ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_production_id_fkey" FOREIGN KEY ("production_id") REFERENCES "productions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A linked pair is one run: same company, product, machine and shift, within the same day, and the same
-- total / scrap / rework units (owner decision D8: quantities entered once, shared by both records).
CREATE FUNCTION assert_production_link() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF NEW.production_id IS NULL THEN RETURN NEW; END IF;
  SELECT company_id, product_id, machine_code, shift, production_date, total_units_produced, scrap_units, rework_units
    INTO p FROM productions WHERE id = NEW.production_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'linked machine entry % does not exist', NEW.production_id; END IF;
  IF p.company_id <> NEW.company_id THEN
    RAISE EXCEPTION 'production link crosses companies' USING ERRCODE = 'check_violation';
  END IF;
  IF p.product_id IS DISTINCT FROM NEW.product_id OR p.machine_code IS DISTINCT FROM NEW.machine_code
     OR p.shift <> NEW.shift OR abs(extract(epoch FROM p.production_date - NEW.production_date)) >= 86400 THEN
    RAISE EXCEPTION 'production link: machine and product entries are not the same run' USING ERRCODE = 'check_violation';
  END IF;
  IF p.total_units_produced <> NEW.total_units_produced OR p.scrap_units <> NEW.scrap_units OR p.rework_units <> NEW.rework_units THEN
    RAISE EXCEPTION 'production link: quantities differ' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "product_productions_production_link" BEFORE INSERT OR UPDATE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION assert_production_link();

-- Once linked, the machine entry's run identity and quantities cannot drift from its product entry.
CREATE FUNCTION assert_linked_production_unchanged() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM product_productions WHERE production_id = OLD.id)
     AND (NEW.total_units_produced <> OLD.total_units_produced OR NEW.scrap_units <> OLD.scrap_units
          OR NEW.rework_units <> OLD.rework_units OR NEW.product_id IS DISTINCT FROM OLD.product_id
          OR NEW.machine_code <> OLD.machine_code OR NEW.shift <> OLD.shift) THEN
    RAISE EXCEPTION 'a linked run''s quantities and identity change only through a correction' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "productions_linked_unchanged" BEFORE UPDATE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_linked_production_unchanged();

-- D8 slice 5: production orders (approach A condition 6; plan decisions Q4, Q5; slice 3 decision A).
-- Additive. Existing rows get no order link; history is never assigned to an order (links are set at insert only).
-- CreateEnum
CREATE TYPE "ProductionOrderStatus" AS ENUM ('draft', 'planned', 'released', 'in_progress', 'completed', 'partially_completed', 'cancelled');

-- CreateEnum
CREATE TYPE "ProductionOrderPriority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- AlterTable
ALTER TABLE "product_productions" ADD COLUMN     "production_order_id" CHAR(24);

-- AlterTable
ALTER TABLE "productions" ADD COLUMN     "production_order_id" CHAR(24);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "product_id" CHAR(24) NOT NULL,
    "customer_id" CHAR(24),
    "sales_order_id" CHAR(24),
    "customer_reference" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "planned_quantity" DOUBLE PRECISION NOT NULL,
    "priority" "ProductionOrderPriority" NOT NULL DEFAULT 'normal',
    "status" "ProductionOrderStatus" NOT NULL DEFAULT 'draft',
    "planned_start_date" TIMESTAMPTZ(3),
    "planned_end_date" TIMESTAMPTZ(3),
    "notes" TEXT,
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "released_at" TIMESTAMPTZ(3),
    "released_by_email" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_email" TEXT,
    "close_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_email" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_order_events" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "order_id" CHAR(24) NOT NULL,
    "action" TEXT NOT NULL,
    "from_status" "ProductionOrderStatus",
    "to_status" "ProductionOrderStatus",
    "note" TEXT,
    "changes" JSONB,
    "by_id" CHAR(24),
    "by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_order_overruns" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "order_id" CHAR(24) NOT NULL,
    "production_id" CHAR(24) NOT NULL,
    "product_entry_id" CHAR(24) NOT NULL,
    "ordered_quantity" DOUBLE PRECISION NOT NULL,
    "good_before" DOUBLE PRECISION NOT NULL,
    "good_after" DOUBLE PRECISION NOT NULL,
    "excess" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "authorised_by_id" CHAR(24),
    "authorised_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_order_overruns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "production_orders_company_id_status_idx" ON "production_orders"("company_id", "status");

-- CreateIndex
CREATE INDEX "production_orders_company_id_product_id_idx" ON "production_orders"("company_id", "product_id");

-- CreateIndex
CREATE INDEX "production_orders_company_id_planned_end_date_idx" ON "production_orders"("company_id", "planned_end_date");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_company_id_number_key" ON "production_orders"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_company_id_id_key" ON "production_orders"("company_id", "id");

-- CreateIndex
CREATE INDEX "production_order_events_company_id_order_id_created_at_idx" ON "production_order_events"("company_id", "order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "production_order_events_company_id_id_key" ON "production_order_events"("company_id", "id");

-- CreateIndex
CREATE INDEX "production_order_overruns_company_id_order_id_created_at_idx" ON "production_order_overruns"("company_id", "order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "production_order_overruns_company_id_id_key" ON "production_order_overruns"("company_id", "id");

-- CreateIndex
CREATE INDEX "product_productions_company_id_production_order_id_idx" ON "product_productions"("company_id", "production_order_id");

-- CreateIndex
CREATE INDEX "productions_company_id_production_order_id_idx" ON "productions"("company_id", "production_order_id");

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_production_order_id_fkey" FOREIGN KEY ("company_id", "production_order_id") REFERENCES "production_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_company_id_customer_id_fkey" FOREIGN KEY ("company_id", "customer_id") REFERENCES "business_customers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_company_id_sales_order_id_fkey" FOREIGN KEY ("company_id", "sales_order_id") REFERENCES "orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_events" ADD CONSTRAINT "production_order_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_events" ADD CONSTRAINT "production_order_events_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "production_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_overruns" ADD CONSTRAINT "production_order_overruns_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_overruns" ADD CONSTRAINT "production_order_overruns_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "production_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_overruns" ADD CONSTRAINT "production_order_overruns_company_id_production_id_fkey" FOREIGN KEY ("company_id", "production_id") REFERENCES "productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "production_order_overruns" ADD CONSTRAINT "production_order_overruns_company_id_product_entry_id_fkey" FOREIGN KEY ("company_id", "product_entry_id") REFERENCES "product_productions"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_company_id_production_order_id_fkey" FOREIGN KEY ("company_id", "production_order_id") REFERENCES "production_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;



-- Quantities, dates and the facts each status needs (the API checks the order of the steps and the permissions).
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_quantities"
  CHECK ("quantity" > 0 AND "planned_quantity" >= "quantity");
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_dates"
  CHECK ("planned_start_date" IS NULL OR "planned_end_date" IS NULL OR "planned_end_date" >= "planned_start_date");
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_status_facts" CHECK (
  ("status" IN ('draft', 'cancelled') OR ("planned_start_date" IS NOT NULL AND "planned_end_date" IS NOT NULL))
  AND ("status" NOT IN ('released', 'in_progress', 'completed', 'partially_completed') OR "released_at" IS NOT NULL)
  AND ("status" NOT IN ('in_progress', 'completed', 'partially_completed') OR "started_at" IS NOT NULL)
  AND ("status" NOT IN ('completed', 'partially_completed') OR "closed_at" IS NOT NULL)
  AND ("status" <> 'partially_completed' OR length(btrim(coalesce("close_reason", ''))) > 0)
  AND ("status" <> 'cancelled' OR ("cancelled_at" IS NOT NULL AND length(btrim(coalesce("cancel_reason", ''))) > 0))
);
ALTER TABLE "production_order_overruns" ADD CONSTRAINT "production_order_overruns_facts" CHECK (
  "excess" > 0 AND "good_after" > "ordered_quantity" AND "source" IN ('run_save', 'correction')
  AND length(btrim("reason")) BETWEEN 1 AND 500
);

-- A run's order: set when the run is saved, never changed; the order makes the run's product and is open.
-- A correction's replacement may carry the order of a closed order (the original's), so only draft, planned and
-- cancelled orders are refused here; the API accepts new runs only for released or in-progress orders.
CREATE FUNCTION assert_production_order_link() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE o record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.production_order_id IS DISTINCT FROM OLD.production_order_id THEN
      RAISE EXCEPTION 'the production order of a run is set when the run is saved and never changed'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.production_order_id IS NULL THEN RETURN NEW; END IF;
  SELECT product_id, status INTO o FROM production_orders
   WHERE id = NEW.production_order_id AND company_id = NEW.company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'production order % does not exist', NEW.production_order_id; END IF;
  IF o.product_id IS DISTINCT FROM NEW.product_id THEN
    RAISE EXCEPTION 'a run can only be saved against an order for the same product' USING ERRCODE = 'check_violation';
  END IF;
  IF o.status IN ('draft', 'planned', 'cancelled') THEN
    RAISE EXCEPTION 'a % production order takes no runs', o.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "productions_order_link" BEFORE INSERT OR UPDATE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_production_order_link();
CREATE TRIGGER "product_productions_order_link" BEFORE INSERT OR UPDATE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION assert_production_order_link();

-- Both records of a run carry the same order.
CREATE FUNCTION assert_run_pair_same_order() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE m_order char(24);
BEGIN
  IF NEW.production_id IS NULL THEN RETURN NEW; END IF;
  SELECT production_order_id INTO m_order FROM productions WHERE id = NEW.production_id;
  IF m_order IS DISTINCT FROM NEW.production_order_id THEN
    RAISE EXCEPTION 'production link: the machine and product entries belong to different production orders'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "product_productions_pair_order" BEFORE INSERT OR UPDATE ON "product_productions"
  FOR EACH ROW EXECUTE FUNCTION assert_run_pair_same_order();

-- Row-level security.
ALTER TABLE "production_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_orders"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
ALTER TABLE "production_order_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_order_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_order_events"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
ALTER TABLE "production_order_overruns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_order_overruns" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_order_overruns"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- Orders are cancelled or closed, never deleted; their history and authorised overruns are append-only.
GRANT SELECT, INSERT, UPDATE ON "production_orders" TO neuraops_app;
REVOKE DELETE ON "production_orders" FROM neuraops_app;
GRANT SELECT, INSERT ON "production_order_events" TO neuraops_app;
REVOKE UPDATE, DELETE ON "production_order_events" FROM neuraops_app;
GRANT SELECT, INSERT ON "production_order_overruns" TO neuraops_app;
REVOKE UPDATE, DELETE ON "production_order_overruns" FROM neuraops_app;

-- Operations Intelligence phase 2: company KPI targets (docs/OPERATIONS_INTELLIGENCE_PLAN.md).
-- Additive and append-only: a new target is a new row; a row with a null target clears it.

-- CreateTable
CREATE TABLE "oi_kpi_targets" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "kpi_id" TEXT NOT NULL,
    "kpi_version" INTEGER NOT NULL,
    "machine_code" TEXT,
    "product_id" CHAR(24),
    "target" DOUBLE PRECISION,
    "reason" TEXT NOT NULL,
    "set_by_id" CHAR(24),
    "set_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oi_kpi_targets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oi_kpi_targets_company_id_kpi_id_created_at_idx" ON "oi_kpi_targets"("company_id", "kpi_id", "created_at");

-- AddForeignKey
ALTER TABLE "oi_kpi_targets" ADD CONSTRAINT "oi_kpi_targets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A target can only point at a product of its own company.
CREATE TRIGGER "oi_kpi_targets_product_id_same_company" BEFORE INSERT OR UPDATE OF "product_id", "company_id" ON "oi_kpi_targets"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('products', 'product_id');

-- Append-only, like baselines.
CREATE TRIGGER "oi_kpi_targets_append_only" BEFORE UPDATE OR DELETE ON "oi_kpi_targets"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();

ALTER TABLE "oi_kpi_targets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oi_kpi_targets" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "oi_kpi_targets"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

GRANT SELECT, INSERT ON "oi_kpi_targets" TO neuraops_app;
REVOKE UPDATE, DELETE ON "oi_kpi_targets" FROM neuraops_app;

-- Phase 4 (owner decision D11): changeover detail on machine entries. Additive; changeover minutes and OEE unchanged.

-- CreateTable
CREATE TABLE "production_changeovers" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "production_id" CHAR(24) NOT NULL,
    "from_product_id" CHAR(24) NOT NULL,
    "to_product_id" CHAR(24) NOT NULL,
    "total_minutes" DOUBLE PRECISION NOT NULL,
    "internal_minutes" DOUBLE PRECISION NOT NULL,
    "external_minutes" DOUBLE PRECISION NOT NULL,
    "activities" JSONB NOT NULL DEFAULT '[]',
    "position" INTEGER NOT NULL,

    CONSTRAINT "production_changeovers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "production_changeovers_company_id_production_id_idx" ON "production_changeovers"("company_id", "production_id");

-- AddForeignKey
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_company_id_production_id_fkey" FOREIGN KEY ("company_id", "production_id") REFERENCES "productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_company_id_from_product_id_fkey" FOREIGN KEY ("company_id", "from_product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_company_id_to_product_id_fkey" FOREIGN KEY ("company_id", "to_product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Consistent times: total = internal + external (minutes, 0.0001 tolerance for decimals), all non-negative, total > 0,
-- and a changeover goes to a different product. Σ internal ≤ the entry's changeover minutes is checked by the API.
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_times"
  CHECK ("internal_minutes" >= 0 AND "external_minutes" >= 0 AND "total_minutes" > 0
         AND abs("total_minutes" - "internal_minutes" - "external_minutes") < 0.0001);
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_products_differ"
  CHECK ("from_product_id" <> "to_product_id");
ALTER TABLE "production_changeovers" ADD CONSTRAINT "production_changeovers_activities_array"
  CHECK (jsonb_typeof("activities") = 'array');

ALTER TABLE "production_changeovers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_changeovers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_changeovers"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "production_changeovers" TO neuraops_app;

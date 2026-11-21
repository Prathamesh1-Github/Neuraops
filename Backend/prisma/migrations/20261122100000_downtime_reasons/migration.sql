-- Phase 4 (owner decision D9): downtime reasons and optional reason lines on machine entries.
-- Additive: downtime totals, changeover and OEE are unchanged. Standard reasons are created per company by the app.

-- CreateTable
CREATE TABLE "downtime_reasons" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "planned" BOOLEAN NOT NULL DEFAULT false,
    "standard" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "downtime_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_downtimes" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "production_id" CHAR(24) NOT NULL,
    "reason_id" CHAR(24) NOT NULL,
    "minutes" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "production_downtimes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "downtime_reasons_company_id_code_key" ON "downtime_reasons"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "downtime_reasons_company_id_id_key" ON "downtime_reasons"("company_id", "id");

-- CreateIndex
CREATE INDEX "production_downtimes_company_id_reason_id_idx" ON "production_downtimes"("company_id", "reason_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_downtimes_production_id_reason_id_key" ON "production_downtimes"("production_id", "reason_id");

-- AddForeignKey
ALTER TABLE "downtime_reasons" ADD CONSTRAINT "downtime_reasons_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_downtimes" ADD CONSTRAINT "production_downtimes_company_id_production_id_fkey" FOREIGN KEY ("company_id", "production_id") REFERENCES "productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_downtimes" ADD CONSTRAINT "production_downtimes_company_id_reason_id_fkey" FOREIGN KEY ("company_id", "reason_id") REFERENCES "downtime_reasons"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "production_downtimes" ADD CONSTRAINT "production_downtimes_minutes_positive" CHECK ("minutes" > 0);

ALTER TABLE "downtime_reasons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "downtime_reasons" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "downtime_reasons"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
ALTER TABLE "production_downtimes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_downtimes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_downtimes"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "downtime_reasons", "production_downtimes" TO neuraops_app;

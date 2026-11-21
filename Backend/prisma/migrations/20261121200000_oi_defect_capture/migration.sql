-- Operations Intelligence phase 3: defect capture (docs/OPERATIONS_INTELLIGENCE_PLAN.md, owner decision OI-7).
-- Additive and optional: a defect-type master and defect lines that classify the scrap and rework a machine
-- entry already records. No existing column, total or calculation changes.

-- CreateEnum
CREATE TYPE "DefectDisposition" AS ENUM ('scrap', 'rework');

-- CreateTable
CREATE TABLE "defect_types" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "defect_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_defects" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "production_id" CHAR(24) NOT NULL,
    "defect_type_id" CHAR(24) NOT NULL,
    "disposition" "DefectDisposition" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "production_defects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "defect_types_company_id_code_key" ON "defect_types"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "defect_types_company_id_id_key" ON "defect_types"("company_id", "id");

-- CreateIndex
CREATE INDEX "production_defects_company_id_defect_type_id_idx" ON "production_defects"("company_id", "defect_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_defects_production_id_defect_type_id_disposition_key" ON "production_defects"("production_id", "defect_type_id", "disposition");

-- CreateIndex
CREATE UNIQUE INDEX "productions_company_id_id_key" ON "productions"("company_id", "id");

-- AddForeignKey
ALTER TABLE "defect_types" ADD CONSTRAINT "defect_types_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_defects" ADD CONSTRAINT "production_defects_company_id_production_id_fkey" FOREIGN KEY ("company_id", "production_id") REFERENCES "productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_defects" ADD CONSTRAINT "production_defects_company_id_defect_type_id_fkey" FOREIGN KEY ("company_id", "defect_type_id") REFERENCES "defect_types"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A defect line always classifies at least one unit.
ALTER TABLE "production_defects" ADD CONSTRAINT "production_defects_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "defect_types" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "defect_types" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "defect_types"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "production_defects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_defects" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_defects"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "defect_types", "production_defects" TO neuraops_app;

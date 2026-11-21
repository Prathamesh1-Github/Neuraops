-- Operations Intelligence phase 3: Poka-Yoke (mistake-proofing) proposals (owner decision OI-10).
-- Verified only by an approver with evidence; the database refuses a verified row without them.

-- CreateEnum
CREATE TYPE "OiPokaYokeKind" AS ENUM ('prevention', 'detection');

-- CreateEnum
CREATE TYPE "OiPokaYokeMethod" AS ENUM ('contact', 'fixed_value', 'motion_step');

-- CreateEnum
CREATE TYPE "OiPokaYokeStatus" AS ENUM ('proposed', 'trial', 'verified', 'rejected');

-- CreateTable
CREATE TABLE "oi_poka_yokes" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "kind" "OiPokaYokeKind" NOT NULL,
    "method" "OiPokaYokeMethod" NOT NULL,
    "status" "OiPokaYokeStatus" NOT NULL DEFAULT 'proposed',
    "defect_type_id" CHAR(24),
    "fmea_item_id" CHAR(24),
    "project_id" CHAR(24),
    "problem_id" CHAR(24),
    "machine_code" TEXT,
    "product_id" CHAR(24),
    "trial_from" TIMESTAMPTZ(3),
    "trial_to" TIMESTAMPTZ(3),
    "test_result" TEXT,
    "verification_evidence" TEXT,
    "verified_by" TEXT,
    "verified_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_poka_yokes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oi_poka_yokes_company_id_status_idx" ON "oi_poka_yokes"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "oi_poka_yokes_company_id_id_key" ON "oi_poka_yokes"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "oi_poka_yokes_company_id_number_key" ON "oi_poka_yokes"("company_id", "number");

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_defect_type_id_fkey" FOREIGN KEY ("defect_type_id") REFERENCES "defect_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_fmea_item_id_fkey" FOREIGN KEY ("fmea_item_id") REFERENCES "oi_fmea_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "oi_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "oi_problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Verification needs evidence and a verifier; a trial needs its start date; dates in order.
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_verified_has_evidence"
  CHECK ("status" <> 'verified' OR (length(btrim(coalesce("verification_evidence", ''))) > 0 AND "verified_by" IS NOT NULL AND "verified_at" IS NOT NULL));
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_trial_has_start"
  CHECK ("status" NOT IN ('trial', 'verified') OR "trial_from" IS NOT NULL);
ALTER TABLE "oi_poka_yokes" ADD CONSTRAINT "oi_poka_yokes_trial_dates_ordered"
  CHECK ("trial_to" IS NULL OR "trial_from" IS NULL OR "trial_to" >= "trial_from");

CREATE TRIGGER "oi_poka_yokes_defect_type_id_same_company" BEFORE INSERT OR UPDATE OF "defect_type_id", "company_id" ON "oi_poka_yokes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('defect_types', 'defect_type_id');
CREATE TRIGGER "oi_poka_yokes_fmea_item_id_same_company" BEFORE INSERT OR UPDATE OF "fmea_item_id", "company_id" ON "oi_poka_yokes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_fmea_items', 'fmea_item_id');
CREATE TRIGGER "oi_poka_yokes_project_id_same_company" BEFORE INSERT OR UPDATE OF "project_id", "company_id" ON "oi_poka_yokes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_projects', 'project_id');
CREATE TRIGGER "oi_poka_yokes_problem_id_same_company" BEFORE INSERT OR UPDATE OF "problem_id", "company_id" ON "oi_poka_yokes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_problems', 'problem_id');
CREATE TRIGGER "oi_poka_yokes_product_id_same_company" BEFORE INSERT OR UPDATE OF "product_id", "company_id" ON "oi_poka_yokes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('products', 'product_id');

ALTER TABLE "oi_poka_yokes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oi_poka_yokes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "oi_poka_yokes"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- Proposals are rejected, never deleted.
GRANT SELECT, INSERT, UPDATE ON "oi_poka_yokes" TO neuraops_app;
REVOKE DELETE ON "oi_poka_yokes" FROM neuraops_app;

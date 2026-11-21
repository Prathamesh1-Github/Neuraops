-- Operations Intelligence phase 3: FMEA register (docs/OPERATIONS_INTELLIGENCE_PLAN.md, owner decision OI-9).
-- Ratings are entered by people, append-only and method-versioned; the default method is the traditional RPN.

-- CreateEnum
CREATE TYPE "OiFmeaStatus" AS ENUM ('open', 'action_planned', 'action_taken', 'closed');

-- CreateEnum
CREATE TYPE "OiFmeaRatingStage" AS ENUM ('initial', 'revised');

-- CreateTable
CREATE TABLE "oi_fmea_items" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "process_step" TEXT NOT NULL,
    "function" TEXT,
    "failure_mode" TEXT NOT NULL,
    "effect" TEXT NOT NULL,
    "cause" TEXT NOT NULL,
    "prevention_controls" TEXT,
    "detection_controls" TEXT,
    "recommended_action" TEXT,
    "action_owner_user_id" CHAR(24),
    "action_due_date" TIMESTAMPTZ(3),
    "action_taken" TEXT,
    "status" "OiFmeaStatus" NOT NULL DEFAULT 'open',
    "problem_id" CHAR(24),
    "project_id" CHAR(24),
    "defect_type_id" CHAR(24),
    "machine_code" TEXT,
    "product_id" CHAR(24),
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_fmea_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_fmea_ratings" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "item_id" CHAR(24) NOT NULL,
    "stage" "OiFmeaRatingStage" NOT NULL,
    "severity" INTEGER NOT NULL,
    "occurrence" INTEGER NOT NULL,
    "detection" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "method_version" INTEGER NOT NULL,
    "result" JSONB NOT NULL,
    "rationale" TEXT NOT NULL,
    "rated_by_id" CHAR(24),
    "rated_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oi_fmea_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oi_fmea_items_company_id_status_idx" ON "oi_fmea_items"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "oi_fmea_items_company_id_id_key" ON "oi_fmea_items"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "oi_fmea_items_company_id_number_key" ON "oi_fmea_items"("company_id", "number");

-- CreateIndex
CREATE INDEX "oi_fmea_ratings_company_id_item_id_created_at_idx" ON "oi_fmea_ratings"("company_id", "item_id", "created_at");

-- AddForeignKey
ALTER TABLE "oi_fmea_items" ADD CONSTRAINT "oi_fmea_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_fmea_items" ADD CONSTRAINT "oi_fmea_items_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "oi_problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_fmea_items" ADD CONSTRAINT "oi_fmea_items_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "oi_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_fmea_items" ADD CONSTRAINT "oi_fmea_items_defect_type_id_fkey" FOREIGN KEY ("defect_type_id") REFERENCES "defect_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_fmea_items" ADD CONSTRAINT "oi_fmea_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_fmea_ratings" ADD CONSTRAINT "oi_fmea_ratings_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "oi_fmea_items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ratings use the 1–10 scales of a classic FMEA.
ALTER TABLE "oi_fmea_ratings" ADD CONSTRAINT "oi_fmea_ratings_scales"
  CHECK ("severity" BETWEEN 1 AND 10 AND "occurrence" BETWEEN 1 AND 10 AND "detection" BETWEEN 1 AND 10);
ALTER TABLE "oi_fmea_ratings" ADD CONSTRAINT "oi_fmea_ratings_method_version_positive" CHECK ("method_version" >= 1);
ALTER TABLE "oi_fmea_ratings" ADD CONSTRAINT "oi_fmea_ratings_result_is_object" CHECK (jsonb_typeof("result") = 'object');

-- Links on an FMEA item point only at records of its own company.
CREATE TRIGGER "oi_fmea_items_problem_id_same_company" BEFORE INSERT OR UPDATE OF "problem_id", "company_id" ON "oi_fmea_items"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_problems', 'problem_id');
CREATE TRIGGER "oi_fmea_items_project_id_same_company" BEFORE INSERT OR UPDATE OF "project_id", "company_id" ON "oi_fmea_items"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_projects', 'project_id');
CREATE TRIGGER "oi_fmea_items_defect_type_id_same_company" BEFORE INSERT OR UPDATE OF "defect_type_id", "company_id" ON "oi_fmea_items"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('defect_types', 'defect_type_id');
CREATE TRIGGER "oi_fmea_items_product_id_same_company" BEFORE INSERT OR UPDATE OF "product_id", "company_id" ON "oi_fmea_items"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('products', 'product_id');

-- An assessment is never changed or removed: a new rating is a new row.
CREATE TRIGGER "oi_fmea_ratings_append_only" BEFORE UPDATE OR DELETE ON "oi_fmea_ratings"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();

ALTER TABLE "oi_fmea_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oi_fmea_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "oi_fmea_items"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());
ALTER TABLE "oi_fmea_ratings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oi_fmea_ratings" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "oi_fmea_ratings"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- Items are closed, never deleted; ratings are insert-only.
GRANT SELECT, INSERT, UPDATE ON "oi_fmea_items" TO neuraops_app;
REVOKE DELETE ON "oi_fmea_items" FROM neuraops_app;
GRANT SELECT, INSERT ON "oi_fmea_ratings" TO neuraops_app;
REVOKE UPDATE, DELETE ON "oi_fmea_ratings" FROM neuraops_app;

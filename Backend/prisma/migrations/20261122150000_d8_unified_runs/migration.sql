-- D8 slice 2: company rollout mode (default legacy for every company) and idempotent unified run submissions.
-- Additive. No company's mode changes; existing workflows are unaffected.

-- CreateEnum
CREATE TYPE "ProductionRecordingMode" AS ENUM ('legacy', 'pilot', 'unified');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "production_mode_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "production_mode_changed_by" TEXT,
ADD COLUMN     "production_mode_note" TEXT,
ADD COLUMN     "production_recording_mode" "ProductionRecordingMode" NOT NULL DEFAULT 'legacy';

-- CreateTable
CREATE TABLE "production_run_submissions" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_run_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "production_run_submissions_company_id_idempotency_key_key" ON "production_run_submissions"("company_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "production_run_submissions" ADD CONSTRAINT "production_run_submissions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "production_run_submissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_run_submissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_run_submissions"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- Submissions are a record of what was saved: insert-only for the app.
GRANT SELECT, INSERT ON "production_run_submissions" TO neuraops_app;
REVOKE UPDATE, DELETE ON "production_run_submissions" FROM neuraops_app;

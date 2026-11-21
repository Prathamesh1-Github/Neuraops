-- Phase 4 (owner decision D10): maintenance jobs and an optional preventive-maintenance interval per machine.
-- Additive. Machine dates change only when a completed job is approved; status only by a recorded release.

-- CreateEnum
CREATE TYPE "MaintenanceJobType" AS ENUM ('breakdown', 'request', 'preventive', 'inspection');

-- CreateEnum
CREATE TYPE "MaintenanceJobStatus" AS ENUM ('reported', 'planned', 'in_progress', 'completed', 'approved', 'cancelled');

-- AlterTable
ALTER TABLE "machines" ADD COLUMN     "maintenance_interval_days" INTEGER;

-- CreateTable
CREATE TABLE "maintenance_jobs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "machine_code" TEXT NOT NULL,
    "type" "MaintenanceJobType" NOT NULL,
    "status" "MaintenanceJobStatus" NOT NULL DEFAULT 'reported',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "reported_by_id" CHAR(24),
    "reported_by_email" TEXT,
    "reported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_to_user_id" CHAR(24),
    "planned_date" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "completed_by_email" TEXT,
    "work_done" TEXT,
    "approved_by_email" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "approval_note" TEXT,
    "set_last_maintenance" TIMESTAMPTZ(3),
    "set_next_maintenance" TIMESTAMPTZ(3),
    "released_by_email" TEXT,
    "released_at" TIMESTAMPTZ(3),
    "release_note" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "maintenance_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_jobs_company_id_machine_code_reported_at_idx" ON "maintenance_jobs"("company_id", "machine_code", "reported_at");

-- CreateIndex
CREATE INDEX "maintenance_jobs_company_id_status_idx" ON "maintenance_jobs"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_jobs_company_id_id_key" ON "maintenance_jobs"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_jobs_company_id_number_key" ON "maintenance_jobs"("company_id", "number");

-- AddForeignKey
ALTER TABLE "maintenance_jobs" ADD CONSTRAINT "maintenance_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_jobs" ADD CONSTRAINT "maintenance_jobs_company_id_machine_code_fkey" FOREIGN KEY ("company_id", "machine_code") REFERENCES "machines"("company_id", "machine_id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "machines" ADD CONSTRAINT "machines_maintenance_interval_positive"
  CHECK ("maintenance_interval_days" IS NULL OR "maintenance_interval_days" > 0);

-- The facts each status needs are present (the API checks the order of the steps and the permissions).
ALTER TABLE "maintenance_jobs" ADD CONSTRAINT "maintenance_jobs_status_facts" CHECK (
  ("status" NOT IN ('completed', 'approved') OR ("completed_at" IS NOT NULL AND length(btrim(coalesce("work_done", ''))) > 0))
  AND ("status" <> 'approved' OR ("approved_at" IS NOT NULL AND "approved_by_email" IS NOT NULL))
  AND ("status" <> 'cancelled' OR length(btrim(coalesce("cancel_reason", ''))) > 0)
  AND ("released_at" IS NULL OR ("status" = 'approved' AND length(btrim(coalesce("release_note", ''))) > 0))
);

ALTER TABLE "maintenance_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "maintenance_jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "maintenance_jobs"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- Jobs are cancelled, never deleted: the history is kept.
GRANT SELECT, INSERT, UPDATE ON "maintenance_jobs" TO neuraops_app;
REVOKE DELETE ON "maintenance_jobs" FROM neuraops_app;

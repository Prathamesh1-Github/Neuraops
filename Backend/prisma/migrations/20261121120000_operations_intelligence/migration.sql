-- Operations Intelligence, phase 1 (docs/OPERATIONS_INTELLIGENCE_PLAN.md).
--
-- Additive only: new tables for detected problems, the continuous improvement register and
-- per-company detection settings. No existing table, row, balance or calculation changes.
-- Every table follows the ERP tenancy rules: company_id, forced row-level security, composite
-- (company_id, id) foreign keys, and a same-company check on the one nullable reference.

-- CreateEnum
CREATE TYPE "oi_problem_status" AS ENUM ('detected', 'validated', 'in_project', 'resolved', 'dismissed');

-- CreateEnum
CREATE TYPE "oi_project_stage" AS ENUM ('identified', 'baseline', 'target', 'investigation', 'plan', 'approved', 'implementation', 'measurement', 'evaluation', 'standardised', 'monitoring', 'closed', 'cancelled');

-- CreateEnum
CREATE TYPE "oi_methodology" AS ENUM ('pdca', 'dmaic', 'a3', 'quick_fix');

-- CreateEnum
CREATE TYPE "oi_measurement_kind" AS ENUM ('baseline', 'check', 'monitor');

-- CreateEnum
CREATE TYPE "oi_action_status" AS ENUM ('open', 'in_progress', 'done', 'cancelled');

-- CreateEnum
CREATE TYPE "oi_cause_status" AS ENUM ('suspected', 'investigating', 'verified', 'rejected');

-- CreateEnum
CREATE TYPE "oi_decision" AS ENUM ('adopt', 'adapt', 'abandon');

-- CreateEnum
CREATE TYPE "oi_raci_role" AS ENUM ('responsible', 'accountable', 'consulted', 'informed');

-- CreateTable
CREATE TABLE "oi_problems" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "rule_key" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "oi_problem_status" NOT NULL DEFAULT 'detected',
    "kpi_id" TEXT,
    "unit" TEXT,
    "scope_label" TEXT NOT NULL,
    "machine_code" TEXT,
    "product_id" TEXT,
    "material_code" TEXT,
    "customer_id" TEXT,
    "shift" TEXT,
    "window_from" TIMESTAMPTZ(3) NOT NULL,
    "window_to" TIMESTAMPTZ(3) NOT NULL,
    "baseline_from" TIMESTAMPTZ(3),
    "baseline_to" TIMESTAMPTZ(3),
    "baseline_value" DOUBLE PRECISION,
    "actual_value" DOUBLE PRECISION,
    "target_value" DOUBLE PRECISION,
    "deviation" DOUBLE PRECISION,
    "impact_value" DOUBLE PRECISION,
    "impact_unit" TEXT,
    "impact_basis" TEXT,
    "confidence" TEXT NOT NULL,
    "requires" TEXT[],
    "financial" BOOLEAN NOT NULL DEFAULT false,
    "detection" JSONB NOT NULL,
    "latest" JSONB NOT NULL,
    "priority_score" DOUBLE PRECISION NOT NULL,
    "priority_breakdown" JSONB NOT NULL,
    "priority_override" INTEGER,
    "priority_rationale" TEXT,
    "priority_overridden_by" TEXT,
    "priority_overridden_at" TIMESTAMPTZ(3),
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "first_detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_detected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recurrence_of_id" CHAR(24),
    "validated_at" TIMESTAMPTZ(3),
    "validated_by" TEXT,
    "validation_note" TEXT,
    "dismissed_at" TIMESTAMPTZ(3),
    "dismissed_by" TEXT,
    "dismissed_reason" TEXT,
    "suppressed_until" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),
    "project_id" CHAR(24),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_problems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_projects" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "problem_statement" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "methodology" "oi_methodology" NOT NULL DEFAULT 'pdca',
    "frameworks" TEXT[],
    "stage" "oi_project_stage" NOT NULL DEFAULT 'identified',
    "category" TEXT,
    "process" TEXT,
    "department" TEXT,
    "machine_code" TEXT,
    "product_id" TEXT,
    "material_code" TEXT,
    "mould" TEXT,
    "shift" TEXT,
    "kpi_id" TEXT,
    "target_value" DOUBLE PRECISION,
    "target_date" TIMESTAMPTZ(3),
    "hypothesis" TEXT,
    "intervention" TEXT,
    "data_quality_note" TEXT,
    "estimated_benefit" DOUBLE PRECISION,
    "estimated_benefit_note" TEXT,
    "verified_benefit" DOUBLE PRECISION,
    "verified_benefit_note" TEXT,
    "verified_benefit_by" TEXT,
    "verified_benefit_at" TIMESTAMPTZ(3),
    "decision" "oi_decision",
    "decision_note" TEXT,
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "standardisation" TEXT,
    "lessons_learned" TEXT,
    "owner_user_id" CHAR(24),
    "start_date" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_project_measurements" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "kind" "oi_measurement_kind" NOT NULL,
    "kpi_id" TEXT NOT NULL,
    "kpi_version" INTEGER NOT NULL,
    "scope" JSONB NOT NULL,
    "period_from" TIMESTAMPTZ(3) NOT NULL,
    "period_to" TIMESTAMPTZ(3) NOT NULL,
    "value" DOUBLE PRECISION,
    "unit" TEXT NOT NULL,
    "basis" TEXT NOT NULL,
    "records_used" JSONB NOT NULL,
    "notes" TEXT[],
    "completeness" TEXT NOT NULL,
    "reason" TEXT,
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oi_project_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_project_actions" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "phase" TEXT,
    "owner_user_id" CHAR(24),
    "due_date" TIMESTAMPTZ(3),
    "status" "oi_action_status" NOT NULL DEFAULT 'open',
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_project_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_project_causes" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "status" "oi_cause_status" NOT NULL DEFAULT 'suspected',
    "evidence" TEXT,
    "verified_by" TEXT,
    "verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_project_causes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_project_members" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "user_id" CHAR(24) NOT NULL,
    "role" "oi_raci_role" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oi_project_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_project_events" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "from_stage" "oi_project_stage",
    "to_stage" "oi_project_stage" NOT NULL,
    "note" TEXT,
    "actor_id" CHAR(24),
    "actor_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oi_project_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oi_settings" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oi_problems_company_id_dedupe_key_idx" ON "oi_problems"("company_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "oi_problems_company_id_status_idx" ON "oi_problems"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "oi_problems_company_id_id_key" ON "oi_problems"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "oi_problems_company_id_number_key" ON "oi_problems"("company_id", "number");

-- CreateIndex
CREATE INDEX "oi_projects_company_id_stage_idx" ON "oi_projects"("company_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "oi_projects_company_id_id_key" ON "oi_projects"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "oi_projects_company_id_number_key" ON "oi_projects"("company_id", "number");

-- CreateIndex
CREATE INDEX "oi_project_measurements_company_id_project_id_created_at_idx" ON "oi_project_measurements"("company_id", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "oi_project_actions_company_id_project_id_idx" ON "oi_project_actions"("company_id", "project_id");

-- CreateIndex
CREATE INDEX "oi_project_actions_company_id_status_due_date_idx" ON "oi_project_actions"("company_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "oi_project_causes_company_id_project_id_idx" ON "oi_project_causes"("company_id", "project_id");

-- CreateIndex
CREATE INDEX "oi_project_members_company_id_user_id_idx" ON "oi_project_members"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "oi_project_members_project_id_user_id_role_key" ON "oi_project_members"("project_id", "user_id", "role");

-- CreateIndex
CREATE INDEX "oi_project_events_company_id_project_id_created_at_idx" ON "oi_project_events"("company_id", "project_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "oi_settings_company_id_key_key" ON "oi_settings"("company_id", "key");

-- AddForeignKey
ALTER TABLE "oi_problems" ADD CONSTRAINT "oi_problems_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_problems" ADD CONSTRAINT "oi_problems_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "oi_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_projects" ADD CONSTRAINT "oi_projects_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_project_measurements" ADD CONSTRAINT "oi_project_measurements_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_project_actions" ADD CONSTRAINT "oi_project_actions_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_project_causes" ADD CONSTRAINT "oi_project_causes_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_project_members" ADD CONSTRAINT "oi_project_members_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_project_events" ADD CONSTRAINT "oi_project_events_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_settings" ADD CONSTRAINT "oi_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────── A problem may only point at a project of its own company ─────────────
CREATE TRIGGER "oi_problems_project_id_same_company" BEFORE INSERT OR UPDATE OF "project_id", "company_id" ON "oi_problems"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_projects', 'project_id');
CREATE TRIGGER "oi_problems_recurrence_of_id_same_company" BEFORE INSERT OR UPDATE OF "recurrence_of_id", "company_id" ON "oi_problems"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_problems', 'recurrence_of_id');

-- ───────────── Append-only: baselines and measurements, stage history ─────────────
-- A baseline is never overwritten: re-baselining adds a new measurement with a reason.
CREATE FUNCTION reject_oi_history_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: add a new record instead', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER "oi_project_measurements_append_only" BEFORE UPDATE OR DELETE ON "oi_project_measurements"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();
CREATE TRIGGER "oi_project_events_append_only" BEFORE UPDATE OR DELETE ON "oi_project_events"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();

-- ───────────── Row-level security (same policy as every ERP table) ─────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['oi_problems', 'oi_projects', 'oi_project_measurements', 'oi_project_actions',
                           'oi_project_causes', 'oi_project_members', 'oi_project_events', 'oi_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "tenant_isolation" ON %I USING ("company_id" = current_company_id()) WITH CHECK ("company_id" = current_company_id())', t);
  END LOOP;
END
$$;

-- ───────────── Privileges of the API role ─────────────
-- Problems and projects are dismissed or cancelled, never deleted; settings are reset by deleting the override.
GRANT SELECT, INSERT, UPDATE ON "oi_problems", "oi_projects", "oi_project_actions", "oi_project_causes" TO neuraops_app;
REVOKE DELETE ON "oi_problems", "oi_projects", "oi_project_actions", "oi_project_causes" FROM neuraops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "oi_settings" TO neuraops_app;
GRANT SELECT, INSERT, DELETE ON "oi_project_members" TO neuraops_app;
REVOKE UPDATE ON "oi_project_members" FROM neuraops_app;
GRANT SELECT, INSERT ON "oi_project_measurements", "oi_project_events" TO neuraops_app;
REVOKE UPDATE, DELETE ON "oi_project_measurements", "oi_project_events" FROM neuraops_app;

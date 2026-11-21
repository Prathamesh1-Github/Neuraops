-- Operations Intelligence phase 3: 5 Whys chains on improvement projects (docs/OPERATIONS_INTELLIGENCE_PLAN.md).
-- Additive. Concluding a chain records a suspected cause; verification stays a person's act with evidence.

-- CreateTable
CREATE TABLE "oi_why_chains" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "project_id" CHAR(24) NOT NULL,
    "effect" TEXT NOT NULL,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "cause_id" CHAR(24),
    "concluded_at" TIMESTAMPTZ(3),
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "oi_why_chains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "oi_why_chains_company_id_project_id_idx" ON "oi_why_chains"("company_id", "project_id");

-- AddForeignKey
ALTER TABLE "oi_why_chains" ADD CONSTRAINT "oi_why_chains_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "oi_projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oi_why_chains" ADD CONSTRAINT "oi_why_chains_cause_id_fkey" FOREIGN KEY ("cause_id") REFERENCES "oi_project_causes"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A chain's cause must belong to the same company (nullable FK, like other OI links).
CREATE TRIGGER "oi_why_chains_cause_id_same_company" BEFORE INSERT OR UPDATE OF "cause_id", "company_id" ON "oi_why_chains"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('oi_project_causes', 'cause_id');

ALTER TABLE "oi_why_chains" ADD CONSTRAINT "oi_why_chains_steps_is_array" CHECK (jsonb_typeof("steps") = 'array');

ALTER TABLE "oi_why_chains" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "oi_why_chains" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "oi_why_chains"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "oi_why_chains" TO neuraops_app;

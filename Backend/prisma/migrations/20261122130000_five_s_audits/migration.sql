-- Phase 4 (owner decision D13): 5S checklist and audits. Audits and their scores are append-only.

-- CreateEnum
CREATE TYPE "FiveSPillar" AS ENUM ('sort', 'set_in_order', 'shine', 'standardise', 'sustain');

-- CreateTable
CREATE TABLE "five_s_items" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "code" TEXT,
    "pillar" "FiveSPillar" NOT NULL,
    "text" TEXT NOT NULL,
    "standard" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "five_s_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "five_s_audits" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "number" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "machine_code" TEXT,
    "audited_on" TIMESTAMPTZ(3) NOT NULL,
    "scoring_version" INTEGER NOT NULL,
    "overall" DOUBLE PRECISION,
    "pillar_scores" JSONB NOT NULL,
    "notes" TEXT,
    "auditor_id" CHAR(24),
    "auditor_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "five_s_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "five_s_audit_scores" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "audit_id" CHAR(24) NOT NULL,
    "item_id" CHAR(24),
    "pillar" "FiveSPillar" NOT NULL,
    "item_text" TEXT NOT NULL,
    "score" INTEGER,
    "note" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "five_s_audit_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "five_s_items_company_id_code_key" ON "five_s_items"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "five_s_items_company_id_id_key" ON "five_s_items"("company_id", "id");

-- CreateIndex
CREATE INDEX "five_s_audits_company_id_area_audited_on_idx" ON "five_s_audits"("company_id", "area", "audited_on");

-- CreateIndex
CREATE UNIQUE INDEX "five_s_audits_company_id_id_key" ON "five_s_audits"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "five_s_audits_company_id_number_key" ON "five_s_audits"("company_id", "number");

-- CreateIndex
CREATE INDEX "five_s_audit_scores_company_id_audit_id_idx" ON "five_s_audit_scores"("company_id", "audit_id");

-- AddForeignKey
ALTER TABLE "five_s_items" ADD CONSTRAINT "five_s_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "five_s_audits" ADD CONSTRAINT "five_s_audits_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "five_s_audit_scores" ADD CONSTRAINT "five_s_audit_scores_company_id_audit_id_fkey" FOREIGN KEY ("company_id", "audit_id") REFERENCES "five_s_audits"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "five_s_audit_scores" ADD CONSTRAINT "five_s_audit_scores_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "five_s_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "five_s_audit_scores" ADD CONSTRAINT "five_s_audit_scores_range" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 4);
ALTER TABLE "five_s_items" ADD CONSTRAINT "five_s_items_standard_has_code" CHECK ("standard" = ("code" IS NOT NULL));
ALTER TABLE "five_s_audits" ADD CONSTRAINT "five_s_audits_pillar_scores_array" CHECK (jsonb_typeof("pillar_scores") = 'array');

CREATE TRIGGER "five_s_audit_scores_item_id_same_company" BEFORE INSERT OR UPDATE OF "item_id", "company_id" ON "five_s_audit_scores"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('five_s_items', 'item_id');

-- A recorded audit is never changed: a correction is a new audit.
CREATE TRIGGER "five_s_audits_append_only" BEFORE UPDATE OR DELETE ON "five_s_audits"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();
CREATE TRIGGER "five_s_audit_scores_append_only" BEFORE UPDATE OF "score", "note", "item_text", "pillar", "audit_id" OR DELETE ON "five_s_audit_scores"
  FOR EACH ROW EXECUTE FUNCTION reject_oi_history_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['five_s_items', 'five_s_audits', 'five_s_audit_scores'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "tenant_isolation" ON %I USING ("company_id" = current_company_id()) WITH CHECK ("company_id" = current_company_id())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON "five_s_items" TO neuraops_app;
REVOKE DELETE ON "five_s_items" FROM neuraops_app;
GRANT SELECT, INSERT ON "five_s_audits" TO neuraops_app;
REVOKE UPDATE, DELETE ON "five_s_audits" FROM neuraops_app;
-- item_id may be set to null by the database when an item row is removed (SET NULL); the app never deletes items.
GRANT SELECT, INSERT ON "five_s_audit_scores" TO neuraops_app;
REVOKE UPDATE, DELETE ON "five_s_audit_scores" FROM neuraops_app;

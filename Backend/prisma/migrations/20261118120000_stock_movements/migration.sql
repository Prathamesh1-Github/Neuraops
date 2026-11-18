-- Stock movement ledger (docs/BUSINESS_RULE_DECISIONS.md D6).
--
-- An append-only record of every stock change: receipts, production issues and output, reversals,
-- deliveries and adjustments. For each item the balance equals the sum of its movements.
-- Existing balances are carried in as one OPENING movement per item, so the ledger reconciles from the
-- moment it starts. No existing row or balance is changed.
--
-- Order matters: opening rows are inserted BEFORE row-level security is forced on the table, because
-- forced RLS also filters the table owner (the role running this migration has no company context).

-- CreateEnum
CREATE TYPE "stock_item_type" AS ENUM ('raw', 'packaging', 'product');

-- CreateEnum
CREATE TYPE "stock_movement_type" AS ENUM ('opening', 'receipt', 'production_issue', 'production_output', 'production_reversal', 'delivery', 'adjustment');

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL DEFAULT current_company_id(),
    "item_type" "stock_item_type" NOT NULL,
    "item_id" CHAR(24) NOT NULL,
    "item_code" TEXT NOT NULL,
    "item_name" TEXT NOT NULL,
    "movement_type" "stock_movement_type" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "balance_after" DOUBLE PRECISION NOT NULL,
    "unit_value" DOUBLE PRECISION,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "reference_number" TEXT,
    "reason" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" CHAR(24),
    "created_by_email" TEXT,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_movements_company_id_item_type_item_id_created_at_idx" ON "stock_movements"("company_id", "item_type", "item_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_company_id_occurred_at_idx" ON "stock_movements"("company_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_company_id_reference_type_reference_id_idx" ON "stock_movements"("company_id", "reference_type", "reference_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────── Opening balances (before RLS) ─────────────
INSERT INTO "stock_movements" ("company_id", "item_type", "item_id", "item_code", "item_name", "movement_type",
                               "quantity", "balance_after", "unit_value", "reason", "occurred_at")
SELECT "company_id", 'raw', "id", "raw_material_code", "raw_material_name", 'opening',
       "current_stock_level", "current_stock_level", "price_per_unit", 'Balance when the stock ledger started', CURRENT_TIMESTAMP
  FROM "raw_materials" WHERE "current_stock_level" <> 0;

INSERT INTO "stock_movements" ("company_id", "item_type", "item_id", "item_code", "item_name", "movement_type",
                               "quantity", "balance_after", "unit_value", "reason", "occurred_at")
SELECT "company_id", 'packaging', "id", "raw_material_code", "raw_material_name", 'opening',
       "current_stock_level", "current_stock_level", "price_per_unit", 'Balance when the stock ledger started', CURRENT_TIMESTAMP
  FROM "packaging_materials" WHERE "current_stock_level" <> 0;

INSERT INTO "stock_movements" ("company_id", "item_type", "item_id", "item_code", "item_name", "movement_type",
                               "quantity", "balance_after", "unit_value", "reason", "occurred_at")
SELECT "company_id", 'product', "id", "product_id", "product_name", 'opening',
       "current_stock", "current_stock", "total_production_cost", 'Balance when the stock ledger started', CURRENT_TIMESTAMP
  FROM "products" WHERE "current_stock" <> 0;

-- ───────────── Append-only ─────────────
CREATE FUNCTION reject_stock_movement_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: record a correcting movement instead' USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER "stock_movements_append_only" BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION reject_stock_movement_change();

-- ───────────── Row-level security (same policy as every ERP table) ─────────────
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "stock_movements"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

-- The API role reads and appends; it never needs to change or remove a movement.
GRANT SELECT, INSERT ON "stock_movements" TO neuraops_app;
REVOKE UPDATE, DELETE ON "stock_movements" FROM neuraops_app;

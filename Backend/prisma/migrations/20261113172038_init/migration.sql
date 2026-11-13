-- ObjectId-compatible primary keys.
-- Rows migrated from MongoDB keep their original 24-hex _id; new rows get the same format:
-- 4-byte big-endian Unix timestamp (so ids sort by creation time) + 8 random bytes.
CREATE FUNCTION generate_object_id() RETURNS CHAR(24)
LANGUAGE sql VOLATILE PARALLEL SAFE AS $$
  SELECT lpad(to_hex(floor(extract(epoch FROM clock_timestamp()))::bigint), 8, '0')
      || substr(md5(gen_random_uuid()::text), 1, 16)
$$;

-- Business-code columns that the API sorts by, or that generate sequential numbers
-- (SO-/INV-/GRN-), use COLLATE "C" so ordering is byte-wise, identical to MongoDB.

-- CreateEnum
CREATE TYPE "payment_mode" AS ENUM ('UPI', 'NEFT', 'RTGS', 'Bank Transfer', 'Cash', 'Cheque');

-- CreateEnum
CREATE TYPE "uom" AS ENUM ('Kg', 'Liters', 'Meters', 'Pieces', 'Rolls', 'Boxes', 'Other');

-- CreateEnum
CREATE TYPE "payment_term" AS ENUM ('Advance Payment', 'COD', 'Net 15', 'Net 30', 'Net 45', 'Net 60');

-- CreateEnum
CREATE TYPE "shift" AS ENUM ('General', 'Day', 'Night');

-- CreateEnum
CREATE TYPE "machine_status" AS ENUM ('Running', 'Idle', 'Under Maintenance', 'Breakdown');

-- CreateEnum
CREATE TYPE "credit_of_payment" AS ENUM ('In Advance', 'Within 15 Days', 'Within 30 Days', 'Within 45 Days', 'Within 60 Days', 'Custom');

-- CreateEnum
CREATE TYPE "order_frequency" AS ENUM ('Weekly', 'Fortnightly', 'Monthly', 'Quarterly', 'Yearly');

-- CreateEnum
CREATE TYPE "job_type" AS ENUM ('Process', 'Quality Check', 'Packaging', 'Other');

-- CreateEnum
CREATE TYPE "cost_type" AS ENUM ('Fixed', 'Per Unit', 'Hourly');

-- CreateEnum
CREATE TYPE "workflow_step_type" AS ENUM ('machine', 'manual');

-- CreateEnum
CREATE TYPE "material_type" AS ENUM ('raw', 'packaging');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('In Progress', 'Completed', 'Partially Cancelled', 'Fully Cancelled');

-- CreateEnum
CREATE TYPE "financial_status" AS ENUM ('Pending', 'Advance Received', 'Partially Paid', 'Fully Paid', 'Overdue', 'Credit Note Pending');

-- CreateEnum
CREATE TYPE "credit_note_reason" AS ENUM ('Cancellation', 'Return', 'Rate Difference', 'Quality Issue');

-- CreateEnum
CREATE TYPE "credit_note_status" AS ENUM ('Pending', 'Adjusted', 'Refunded');

-- CreateEnum
CREATE TYPE "invoice_type" AS ENUM ('Partial', 'Final');

-- CreateEnum
CREATE TYPE "invoice_status" AS ENUM ('Draft', 'Issued', 'Paid', 'Cancelled');

-- CreateEnum
CREATE TYPE "ledger_status" AS ENUM ('Pending', 'Partially Paid', 'Paid');

-- CreateEnum
CREATE TYPE "impact" AS ENUM ('High', 'Medium', 'Low');

-- CreateTable
CREATE TABLE "suppliers" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "supplier_name" TEXT COLLATE "C" NOT NULL,
    "contact_person" TEXT NOT NULL,
    "phone_number" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "gst_number" TEXT NOT NULL,
    "payment_terms" "payment_term" NOT NULL,
    "credit_days" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "materials_supplied" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "raw_materials" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "raw_material_name" TEXT NOT NULL,
    "raw_material_code" TEXT COLLATE "C" NOT NULL,
    "category" TEXT NOT NULL,
    "preferred_suppliers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "supplier_part_number" TEXT,
    "purchase_uom" "uom" NOT NULL,
    "lead_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minimum_order_quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "price_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_purchase_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stock_location" TEXT,
    "current_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reorder_point" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "safety_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shelf_life" TEXT,
    "storage_conditions" TEXT,
    "scrap_wastage_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quality_standards" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "testing_requirements" BOOLEAN NOT NULL DEFAULT false,
    "msds" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "raw_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packaging_materials" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "raw_material_name" TEXT NOT NULL,
    "raw_material_code" TEXT COLLATE "C" NOT NULL,
    "category" TEXT NOT NULL,
    "preferred_suppliers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "supplier_part_number" TEXT,
    "purchase_uom" "uom" NOT NULL,
    "lead_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minimum_order_quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "price_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_purchase_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stock_location" TEXT,
    "current_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reorder_point" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "safety_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shelf_life" TEXT,
    "storage_conditions" TEXT,
    "scrap_wastage_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quality_standards" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "testing_requirements" BOOLEAN NOT NULL DEFAULT false,
    "msds" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "packaging_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packaging_product_usages" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "packaging_material_id" CHAR(24) NOT NULL,
    "product_id" CHAR(24) NOT NULL,
    "units_per_package" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "packaging_product_usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machines" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "machine_id" TEXT COLLATE "C" NOT NULL,
    "machine_name" TEXT NOT NULL,
    "machine_type" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "model_number" TEXT NOT NULL,
    "year_of_manufacture" DOUBLE PRECISION,
    "machine_location" TEXT NOT NULL,
    "status" "machine_status" NOT NULL DEFAULT 'Running',
    "power_requirement" DOUBLE PRECISION,
    "voltage_phase" TEXT NOT NULL,
    "operating_pressure" DOUBLE PRECISION,
    "number_of_cavities" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "ideal_cycle_time" DOUBLE PRECISION,
    "max_production_capacity" DOUBLE PRECISION,
    "available_machine_time" DOUBLE PRECISION,
    "chiller_requirement" DOUBLE PRECISION,
    "compressed_air_requirement" DOUBLE PRECISION,
    "cooling_system_type" TEXT NOT NULL,
    "last_maintenance_date" TIMESTAMPTZ(3) NOT NULL,
    "next_scheduled_maintenance_date" TIMESTAMPTZ(3) NOT NULL,
    "maintenance_frequency" TEXT NOT NULL,
    "mtbf" DOUBLE PRECISION,
    "mttr" DOUBLE PRECISION,
    "supplier_contact" TEXT NOT NULL,
    "oee" DOUBLE PRECISION,
    "machine_downtime" DOUBLE PRECISION,
    "unplanned_downtime" DOUBLE PRECISION,
    "predictive_maintenance_system" BOOLEAN NOT NULL DEFAULT false,
    "initial_machine_cost" DOUBLE PRECISION,
    "annual_maintenance_cost" DOUBLE PRECISION,
    "energy_consumption_per_unit" DOUBLE PRECISION,
    "total_energy_cost_per_month" DOUBLE PRECISION,
    "material_cost_per_unit" DOUBLE PRECISION,
    "additional_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "machines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_jobs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "job_name" TEXT COLLATE "C" NOT NULL,
    "department" TEXT NOT NULL,
    "job_type" "job_type" NOT NULL,
    "job_description" TEXT,
    "expected_time_per_unit" DOUBLE PRECISION NOT NULL,
    "tool_requirement" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cost_type" "cost_type" NOT NULL,
    "cost_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "manual_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_job_raw_materials" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "manual_job_id" CHAR(24) NOT NULL,
    "raw_material_id" CHAR(24) NOT NULL,
    "raw_material_name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "manual_job_raw_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" TEXT COLLATE "C" NOT NULL,
    "product_name" TEXT NOT NULL,
    "product_category" TEXT NOT NULL,
    "product_sku" TEXT NOT NULL,
    "product_variant" TEXT,
    "selling_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "batch_size" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "product_weight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cycle_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_material_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "labor_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "machine_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overhead_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_production_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "profit_margin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "final_selling_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "current_stock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minimum_stock_level" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reorder_point" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lead_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quality_check_required" BOOLEAN NOT NULL DEFAULT false,
    "inspection_criteria" TEXT,
    "defect_tolerance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_raw_materials" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "raw_material_code" TEXT COLLATE "C" NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_raw_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_components" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "component_product_id" CHAR(24) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_machines" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "machine_code" TEXT COLLATE "C" NOT NULL,
    "cycle_time" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_machines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_manual_jobs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "manual_job_id" CHAR(24) NOT NULL,
    "expected_time_per_unit" DOUBLE PRECISION,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_manual_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_workflow_steps" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "type" "workflow_step_type" NOT NULL,
    "ref_id" TEXT NOT NULL,
    "step_name" TEXT,
    "order" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_customers" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "customer_name" TEXT COLLATE "C" NOT NULL,
    "contact_person" TEXT NOT NULL,
    "phone_number" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "company_address" TEXT NOT NULL,
    "gst_number" TEXT NOT NULL,
    "fssai_number" TEXT,
    "cin_number" TEXT,
    "preferred_payment_terms" "payment_term" NOT NULL,
    "credit_of_payment" "credit_of_payment" NOT NULL,
    "credit_days" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "order_frequency" "order_frequency" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "business_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_products" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "customer_id" CHAR(24) NOT NULL,
    "product_id" CHAR(24),
    "product_name" TEXT,
    "average_quantity" DOUBLE PRECISION,
    "position" INTEGER NOT NULL,

    CONSTRAINT "customer_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productions" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "machine_code" TEXT COLLATE "C" NOT NULL,
    "product_id" CHAR(24),
    "production_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shift" "shift" NOT NULL DEFAULT 'General',
    "operator_name" TEXT,
    "available_machine_time" DOUBLE PRECISION NOT NULL,
    "planned_production_time" DOUBLE PRECISION NOT NULL,
    "total_downtime" DOUBLE PRECISION NOT NULL,
    "changeover_time" DOUBLE PRECISION NOT NULL,
    "ideal_cycle_time" DOUBLE PRECISION NOT NULL,
    "total_units_produced" DOUBLE PRECISION NOT NULL,
    "scrap_units" DOUBLE PRECISION NOT NULL,
    "rework_units" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "actual_machine_run_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "actual_production_time" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_time_taken" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "good_units_produced" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "good_units_without_rework" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "max_production_capacity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "availability" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "performance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quality" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "oee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "productions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_productions" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_id" CHAR(24) NOT NULL,
    "machine_code" TEXT,
    "production_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shift" "shift" NOT NULL DEFAULT 'General',
    "total_units_produced" DOUBLE PRECISION NOT NULL,
    "scrap_units" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rework_units" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "good_units_produced" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "good_units_without_rework" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "material_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_productions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_production_materials" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_production_id" CHAR(24) NOT NULL,
    "material_code" TEXT NOT NULL,
    "estimated_quantity" DOUBLE PRECISION,
    "actual_quantity" DOUBLE PRECISION,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_production_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_production_components" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "product_production_id" CHAR(24) NOT NULL,
    "component_product_id" CHAR(24) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "product_production_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_intakes" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "grn_number" TEXT COLLATE "C",
    "material_type" "material_type" NOT NULL DEFAULT 'raw',
    "material_code" TEXT NOT NULL,
    "material_name" TEXT,
    "batch_number" TEXT NOT NULL,
    "date_received" TIMESTAMPTZ(3) NOT NULL,
    "expiry_date" TIMESTAMPTZ(3),
    "quantity_received" DOUBLE PRECISION NOT NULL,
    "unit_of_measurement" "uom" NOT NULL,
    "price_per_unit" DOUBLE PRECISION NOT NULL,
    "gst_rate" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "total_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tax_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grand_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stock_location" TEXT NOT NULL,
    "supplier_name" TEXT NOT NULL,
    "supplier_invoice_number" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_intakes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_ledgers" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "purchase_ref" TEXT COLLATE "C" NOT NULL,
    "supplier_id" CHAR(24),
    "supplier_name" TEXT NOT NULL,
    "supplier_contact_person" TEXT,
    "supplier_phone" TEXT,
    "supplier_email" TEXT,
    "supplier_gst_number" TEXT,
    "grn_id" CHAR(24),
    "supplier_invoice_number" TEXT,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "status" "ledger_status" NOT NULL DEFAULT 'Pending',
    "purchase_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_payments" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "purchase_ledger_id" CHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "transaction_id" TEXT NOT NULL DEFAULT '',
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mode" "payment_mode" NOT NULL,
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "purchase_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_ledger_items" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "purchase_ledger_id" CHAR(24) NOT NULL,
    "material_code" TEXT,
    "material_name" TEXT,
    "quantity" DOUBLE PRECISION,
    "unit_price" DOUBLE PRECISION,
    "total_price" DOUBLE PRECISION,
    "position" INTEGER NOT NULL,

    CONSTRAINT "purchase_ledger_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_number" TEXT COLLATE "C",
    "customer_id" CHAR(24) NOT NULL,
    "product_id" CHAR(24) NOT NULL,
    "quantity_ordered" DOUBLE PRECISION NOT NULL,
    "quantity_delivered" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "remaining_quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "order_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivery_date" TIMESTAMPTZ(3) NOT NULL,
    "selling_price" DOUBLE PRECISION NOT NULL,
    "gst_rate" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "delivery_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "order_completion_date" TIMESTAMPTZ(3),
    "status" "order_status" NOT NULL DEFAULT 'In Progress',
    "advance_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "advance_date" TIMESTAMPTZ(3),
    "advance_transaction_id" TEXT,
    "advance_mode" "payment_mode",
    "financial_status" "financial_status" NOT NULL DEFAULT 'Pending',
    "credit_period" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "advance_required" BOOLEAN NOT NULL DEFAULT false,
    "advance_percentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_deliveries" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_id" CHAR(24) NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quantity" DOUBLE PRECISION NOT NULL,
    "invoice_id" CHAR(24),
    "position" INTEGER NOT NULL,

    CONSTRAINT "order_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_payments" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_id" CHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transaction_id" TEXT,
    "mode" "payment_mode" NOT NULL,
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "order_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_credit_notes" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_id" CHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "reason" "credit_note_reason" NOT NULL,
    "adjustment_order_id" CHAR(24),
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "credit_note_status" NOT NULL DEFAULT 'Adjusted',
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "order_credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_ledgers" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "order_id" CHAR(24) NOT NULL,
    "customer_id" CHAR(24) NOT NULL,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "status" "ledger_status" NOT NULL DEFAULT 'Pending',
    "due_date" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_ledger_payments" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "sales_ledger_id" CHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "transaction_id" TEXT NOT NULL DEFAULT '',
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mode" "payment_mode" NOT NULL,
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "sales_ledger_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_ledger_adjustments" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "sales_ledger_id" CHAR(24) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "reason" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "sales_ledger_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "invoice_number" TEXT COLLATE "C" NOT NULL,
    "order_id" CHAR(24) NOT NULL,
    "sales_ledger_id" CHAR(24) NOT NULL,
    "customer_id" CHAR(24) NOT NULL,
    "type" "invoice_type" NOT NULL,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "tax_rate" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "tax" DOUBLE PRECISION NOT NULL,
    "delivery_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_amount" DOUBLE PRECISION NOT NULL,
    "status" "invoice_status" NOT NULL DEFAULT 'Issued',
    "issue_date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "terms_and_conditions" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "invoice_id" CHAR(24) NOT NULL,
    "product_id" CHAR(24) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL,
    "total_price" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finances" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "period" TEXT COLLATE "C" NOT NULL,
    "raw_material_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "packaging_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "labor_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "utility_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shipping_logistics_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overhead_costs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "machine_maintenance_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "machine_depreciation_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "marketing_advertising_expense" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "warehousing_storage_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "other_fixed_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_production_volume" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "units_sold" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "opening_inventory_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "closing_inventory_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lead_time_for_material_procurement" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "monthly_inflow" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "monthly_outflow" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_variable_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_fixed_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "production_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost_of_goods_sold" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "operating_expenses" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gross_profit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_profit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "gross_profit_margin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_profit_margin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "variable_cost_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "selling_price_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "breakeven_point" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "breakeven_revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "average_inventory_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "inventory_turnover" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "net_cash_flow" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "finances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_upcoming_payments" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "finance_id" CHAR(24) NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "due_in_days" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "finance_upcoming_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_cost_reductions" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "finance_id" CHAR(24) NOT NULL,
    "area" TEXT NOT NULL,
    "saving_per_unit" DOUBLE PRECISION NOT NULL,
    "impact" "impact" NOT NULL,
    "description" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "finance_cost_reductions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legacy_documents" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "collection" TEXT NOT NULL,
    "legacy_id" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legacy_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_migration_runs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "source_db" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "summary" JSONB,

    CONSTRAINT "data_migration_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_migration_failures" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "run_id" CHAR(24) NOT NULL,
    "collection" TEXT NOT NULL,
    "legacy_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "document" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_migration_failures_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_supplier_name_key" ON "suppliers"("supplier_name");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_email_key" ON "suppliers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_gst_number_key" ON "suppliers"("gst_number");

-- CreateIndex
CREATE UNIQUE INDEX "raw_materials_raw_material_code_key" ON "raw_materials"("raw_material_code");

-- CreateIndex
CREATE UNIQUE INDEX "packaging_materials_raw_material_code_key" ON "packaging_materials"("raw_material_code");

-- CreateIndex
CREATE INDEX "packaging_product_usages_packaging_material_id_position_idx" ON "packaging_product_usages"("packaging_material_id", "position");

-- CreateIndex
CREATE INDEX "packaging_product_usages_product_id_idx" ON "packaging_product_usages"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "machines_machine_id_key" ON "machines"("machine_id");

-- CreateIndex
CREATE INDEX "manual_jobs_job_name_idx" ON "manual_jobs"("job_name");

-- CreateIndex
CREATE INDEX "manual_job_raw_materials_manual_job_id_position_idx" ON "manual_job_raw_materials"("manual_job_id", "position");

-- CreateIndex
CREATE INDEX "manual_job_raw_materials_raw_material_id_idx" ON "manual_job_raw_materials"("raw_material_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_product_id_key" ON "products"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_product_sku_key" ON "products"("product_sku");

-- CreateIndex
CREATE INDEX "product_raw_materials_product_id_position_idx" ON "product_raw_materials"("product_id", "position");

-- CreateIndex
CREATE INDEX "product_raw_materials_raw_material_code_idx" ON "product_raw_materials"("raw_material_code");

-- CreateIndex
CREATE INDEX "product_components_product_id_position_idx" ON "product_components"("product_id", "position");

-- CreateIndex
CREATE INDEX "product_components_component_product_id_idx" ON "product_components"("component_product_id");

-- CreateIndex
CREATE INDEX "product_machines_product_id_position_idx" ON "product_machines"("product_id", "position");

-- CreateIndex
CREATE INDEX "product_machines_machine_code_idx" ON "product_machines"("machine_code");

-- CreateIndex
CREATE INDEX "product_manual_jobs_product_id_position_idx" ON "product_manual_jobs"("product_id", "position");

-- CreateIndex
CREATE INDEX "product_manual_jobs_manual_job_id_idx" ON "product_manual_jobs"("manual_job_id");

-- CreateIndex
CREATE INDEX "product_workflow_steps_product_id_position_idx" ON "product_workflow_steps"("product_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "business_customers_phone_number_key" ON "business_customers"("phone_number");

-- CreateIndex
CREATE UNIQUE INDEX "business_customers_email_key" ON "business_customers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "business_customers_gst_number_key" ON "business_customers"("gst_number");

-- CreateIndex
CREATE UNIQUE INDEX "business_customers_fssai_number_key" ON "business_customers"("fssai_number");

-- CreateIndex
CREATE UNIQUE INDEX "business_customers_cin_number_key" ON "business_customers"("cin_number");

-- CreateIndex
CREATE INDEX "business_customers_customer_name_idx" ON "business_customers"("customer_name");

-- CreateIndex
CREATE INDEX "customer_products_customer_id_position_idx" ON "customer_products"("customer_id", "position");

-- CreateIndex
CREATE INDEX "customer_products_product_id_idx" ON "customer_products"("product_id");

-- CreateIndex
CREATE INDEX "productions_production_date_idx" ON "productions"("production_date" DESC);

-- CreateIndex
CREATE INDEX "productions_machine_code_production_date_idx" ON "productions"("machine_code", "production_date" DESC);

-- CreateIndex
CREATE INDEX "productions_product_id_idx" ON "productions"("product_id");

-- CreateIndex
CREATE INDEX "product_productions_production_date_idx" ON "product_productions"("production_date" DESC);

-- CreateIndex
CREATE INDEX "product_productions_product_id_idx" ON "product_productions"("product_id");

-- CreateIndex
CREATE INDEX "product_production_materials_material_code_idx" ON "product_production_materials"("material_code");

-- CreateIndex
CREATE UNIQUE INDEX "product_production_materials_product_production_id_material_key" ON "product_production_materials"("product_production_id", "material_code");

-- CreateIndex
CREATE INDEX "product_production_components_component_product_id_idx" ON "product_production_components"("component_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_production_components_product_production_id_compone_key" ON "product_production_components"("product_production_id", "component_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_intakes_grn_number_key" ON "stock_intakes"("grn_number");

-- CreateIndex
CREATE INDEX "stock_intakes_date_received_idx" ON "stock_intakes"("date_received" DESC);

-- CreateIndex
CREATE INDEX "stock_intakes_material_code_idx" ON "stock_intakes"("material_code");

-- CreateIndex
CREATE INDEX "stock_intakes_supplier_name_idx" ON "stock_intakes"("supplier_name");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_ledgers_purchase_ref_key" ON "purchase_ledgers"("purchase_ref");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_ledgers_grn_id_key" ON "purchase_ledgers"("grn_id");

-- CreateIndex
CREATE INDEX "purchase_ledgers_due_date_idx" ON "purchase_ledgers"("due_date");

-- CreateIndex
CREATE INDEX "purchase_ledgers_supplier_id_idx" ON "purchase_ledgers"("supplier_id");

-- CreateIndex
CREATE INDEX "purchase_ledgers_status_idx" ON "purchase_ledgers"("status");

-- CreateIndex
CREATE INDEX "purchase_payments_purchase_ledger_id_position_idx" ON "purchase_payments"("purchase_ledger_id", "position");

-- CreateIndex
CREATE INDEX "purchase_payments_date_idx" ON "purchase_payments"("date");

-- CreateIndex
CREATE INDEX "purchase_ledger_items_purchase_ledger_id_position_idx" ON "purchase_ledger_items"("purchase_ledger_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE INDEX "orders_status_order_date_idx" ON "orders"("status", "order_date" DESC);

-- CreateIndex
CREATE INDEX "orders_order_date_idx" ON "orders"("order_date");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_product_id_idx" ON "orders"("product_id");

-- CreateIndex
CREATE INDEX "order_deliveries_order_id_position_idx" ON "order_deliveries"("order_id", "position");

-- CreateIndex
CREATE INDEX "order_deliveries_invoice_id_idx" ON "order_deliveries"("invoice_id");

-- CreateIndex
CREATE INDEX "order_payments_order_id_position_idx" ON "order_payments"("order_id", "position");

-- CreateIndex
CREATE INDEX "order_credit_notes_order_id_position_idx" ON "order_credit_notes"("order_id", "position");

-- CreateIndex
CREATE INDEX "order_credit_notes_adjustment_order_id_idx" ON "order_credit_notes"("adjustment_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_ledgers_order_id_key" ON "sales_ledgers"("order_id");

-- CreateIndex
CREATE INDEX "sales_ledgers_customer_id_idx" ON "sales_ledgers"("customer_id");

-- CreateIndex
CREATE INDEX "sales_ledgers_due_date_idx" ON "sales_ledgers"("due_date");

-- CreateIndex
CREATE INDEX "sales_ledger_payments_sales_ledger_id_position_idx" ON "sales_ledger_payments"("sales_ledger_id", "position");

-- CreateIndex
CREATE INDEX "sales_ledger_payments_date_idx" ON "sales_ledger_payments"("date");

-- CreateIndex
CREATE INDEX "sales_ledger_adjustments_sales_ledger_id_position_idx" ON "sales_ledger_adjustments"("sales_ledger_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "invoices_order_id_idx" ON "invoices"("order_id");

-- CreateIndex
CREATE INDEX "invoices_issue_date_idx" ON "invoices"("issue_date" DESC);

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoice_items_invoice_id_position_idx" ON "invoice_items"("invoice_id", "position");

-- CreateIndex
CREATE INDEX "invoice_items_product_id_idx" ON "invoice_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "finances_period_key" ON "finances"("period");

-- CreateIndex
CREATE INDEX "finance_upcoming_payments_finance_id_position_idx" ON "finance_upcoming_payments"("finance_id", "position");

-- CreateIndex
CREATE INDEX "finance_cost_reductions_finance_id_position_idx" ON "finance_cost_reductions"("finance_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "legacy_documents_collection_legacy_id_key" ON "legacy_documents"("collection", "legacy_id");

-- CreateIndex
CREATE INDEX "data_migration_failures_run_id_idx" ON "data_migration_failures"("run_id");

-- CreateIndex
CREATE INDEX "data_migration_failures_collection_legacy_id_idx" ON "data_migration_failures"("collection", "legacy_id");

-- AddForeignKey
ALTER TABLE "packaging_product_usages" ADD CONSTRAINT "packaging_product_usages_packaging_material_id_fkey" FOREIGN KEY ("packaging_material_id") REFERENCES "packaging_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_product_usages" ADD CONSTRAINT "packaging_product_usages_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_job_raw_materials" ADD CONSTRAINT "manual_job_raw_materials_manual_job_id_fkey" FOREIGN KEY ("manual_job_id") REFERENCES "manual_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_job_raw_materials" ADD CONSTRAINT "manual_job_raw_materials_raw_material_id_fkey" FOREIGN KEY ("raw_material_id") REFERENCES "raw_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_raw_materials" ADD CONSTRAINT "product_raw_materials_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_raw_materials" ADD CONSTRAINT "product_raw_materials_raw_material_code_fkey" FOREIGN KEY ("raw_material_code") REFERENCES "raw_materials"("raw_material_code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_component_product_id_fkey" FOREIGN KEY ("component_product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_machines" ADD CONSTRAINT "product_machines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_machines" ADD CONSTRAINT "product_machines_machine_code_fkey" FOREIGN KEY ("machine_code") REFERENCES "machines"("machine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_manual_jobs" ADD CONSTRAINT "product_manual_jobs_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_manual_jobs" ADD CONSTRAINT "product_manual_jobs_manual_job_id_fkey" FOREIGN KEY ("manual_job_id") REFERENCES "manual_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_workflow_steps" ADD CONSTRAINT "product_workflow_steps_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_products" ADD CONSTRAINT "customer_products_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "business_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_products" ADD CONSTRAINT "customer_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_machine_code_fkey" FOREIGN KEY ("machine_code") REFERENCES "machines"("machine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_production_materials" ADD CONSTRAINT "product_production_materials_product_production_id_fkey" FOREIGN KEY ("product_production_id") REFERENCES "product_productions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_production_components" ADD CONSTRAINT "product_production_components_product_production_id_fkey" FOREIGN KEY ("product_production_id") REFERENCES "product_productions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_ledgers" ADD CONSTRAINT "purchase_ledgers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_ledgers" ADD CONSTRAINT "purchase_ledgers_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "stock_intakes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_payments" ADD CONSTRAINT "purchase_payments_purchase_ledger_id_fkey" FOREIGN KEY ("purchase_ledger_id") REFERENCES "purchase_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_ledger_items" ADD CONSTRAINT "purchase_ledger_items_purchase_ledger_id_fkey" FOREIGN KEY ("purchase_ledger_id") REFERENCES "purchase_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "business_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_deliveries" ADD CONSTRAINT "order_deliveries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_deliveries" ADD CONSTRAINT "order_deliveries_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_credit_notes" ADD CONSTRAINT "order_credit_notes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_credit_notes" ADD CONSTRAINT "order_credit_notes_adjustment_order_id_fkey" FOREIGN KEY ("adjustment_order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_ledgers" ADD CONSTRAINT "sales_ledgers_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_ledgers" ADD CONSTRAINT "sales_ledgers_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "business_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_ledger_payments" ADD CONSTRAINT "sales_ledger_payments_sales_ledger_id_fkey" FOREIGN KEY ("sales_ledger_id") REFERENCES "sales_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_ledger_adjustments" ADD CONSTRAINT "sales_ledger_adjustments_sales_ledger_id_fkey" FOREIGN KEY ("sales_ledger_id") REFERENCES "sales_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_sales_ledger_id_fkey" FOREIGN KEY ("sales_ledger_id") REFERENCES "sales_ledgers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "business_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_upcoming_payments" ADD CONSTRAINT "finance_upcoming_payments_finance_id_fkey" FOREIGN KEY ("finance_id") REFERENCES "finances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_cost_reductions" ADD CONSTRAINT "finance_cost_reductions_finance_id_fkey" FOREIGN KEY ("finance_id") REFERENCES "finances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_migration_failures" ADD CONSTRAINT "data_migration_failures_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "data_migration_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

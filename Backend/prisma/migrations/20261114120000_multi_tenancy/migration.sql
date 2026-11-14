-- Multi-tenancy (see MULTI_TENANCY_PLAN.md).
--
-- Additive: no table or column is dropped and no row is deleted. Existing ids are unchanged.
-- 1. Platform tables (companies, users, roles, modules, invitations, tokens, email outbox, audit log).
-- 2. If the database already holds ERP data, an initial company "NeuraOps Plastics" is created with every
--    module approved, and every existing ERP row is assigned to it.
-- 3. company_id on all 35 ERP tables; per-company unique keys (same index names as before);
--    composite (company_id, id) foreign keys so rows can only reference rows of the same company.
-- 4. Same-company triggers for the optional (ON DELETE SET NULL) references.
-- 5. Row-level security on every ERP table, enforced for every role except superusers / BYPASSRLS,
--    and the neuraops_app role the API runs as.
-- 6. Append-only audit log.

-- Tenant of the current transaction, set by the API with set_config('app.company_id', id, true).
-- NULL when unset, so row-level security then matches nothing and inserts fail.
CREATE FUNCTION current_company_id() RETURNS CHAR(24)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT NULLIF(current_setting('app.company_id', true), '')::char(24)
$$;

-- ───────────── Enums and platform tables ─────────────

CREATE TYPE "company_status" AS ENUM ('INVITED', 'ONBOARDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

CREATE TYPE "user_status" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

CREATE TYPE "membership_status" AS ENUM ('ACTIVE', 'DEACTIVATED');

CREATE TYPE "entitlement_status" AS ENUM ('NOT_REQUESTED', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'REVOKED');

CREATE TYPE "module_request_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TYPE "invitation_kind" AS ENUM ('COMPANY_ADMIN', 'EMPLOYEE');

CREATE TYPE "invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

CREATE TYPE "auth_token_purpose" AS ENUM ('PASSWORD_RESET', 'EMAIL_VERIFICATION');

CREATE TYPE "email_status" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'DELAYED', 'BOUNCED', 'COMPLAINED', 'FAILED', 'SKIPPED');

CREATE TYPE "invoice_year_basis" AS ENUM ('CALENDAR', 'FINANCIAL');

CREATE TABLE "companies" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "name" TEXT NOT NULL,
    "legal_name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "gstin" TEXT,
    "pan" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT NOT NULL DEFAULT 'India',
    "postal_code" TEXT,
    "industry" TEXT,
    "logo" TEXT,
    "status" "company_status" NOT NULL DEFAULT 'INVITED',
    "status_reason" TEXT,
    "financial_year_start_month" INTEGER NOT NULL DEFAULT 4,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "gst_registered" BOOLEAN NOT NULL DEFAULT true,
    "default_gst_rate" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "invoice_prefix" TEXT NOT NULL DEFAULT 'INV',
    "invoice_number_padding" INTEGER NOT NULL DEFAULT 4,
    "invoice_year_basis" "invoice_year_basis" NOT NULL DEFAULT 'CALENDAR',
    "invoice_terms" TEXT,
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "onboarding_completed_at" TIMESTAMPTZ(3),
    "activated_at" TIMESTAMPTZ(3),
    "suspended_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_by_id" CHAR(24),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "users" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'PENDING',
    "is_super_admin" BOOLEAN NOT NULL DEFAULT false,
    "email_verified_at" TIMESTAMPTZ(3),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "password_changed_at" TIMESTAMPTZ(3),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_memberships" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL,
    "user_id" CHAR(24) NOT NULL,
    "role_id" CHAR(24) NOT NULL,
    "status" "membership_status" NOT NULL DEFAULT 'ACTIVE',
    "job_title" TEXT,
    "invited_by_id" CHAR(24),
    "deactivated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "roles" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "permissions" (
    "key" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "role_permissions" (
    "role_id" CHAR(24) NOT NULL,
    "permission_key" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_key")
);

CREATE TABLE "modules" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "display_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "is_implemented" BOOLEAN NOT NULL DEFAULT true,
    "is_core" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "modules_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "module_dependencies" (
    "module_key" TEXT NOT NULL,
    "depends_on_key" TEXT NOT NULL,

    CONSTRAINT "module_dependencies_pkey" PRIMARY KEY ("module_key","depends_on_key")
);

CREATE TABLE "company_modules" (
    "company_id" CHAR(24) NOT NULL,
    "module_key" TEXT NOT NULL,
    "status" "entitlement_status" NOT NULL,
    "status_reason" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "updated_by_id" CHAR(24),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_modules_pkey" PRIMARY KEY ("company_id","module_key")
);

CREATE TABLE "module_requests" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL,
    "module_key" TEXT NOT NULL,
    "batch_id" CHAR(24) NOT NULL,
    "status" "module_request_status" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "decision_note" TEXT,
    "internal_note" TEXT,
    "requested_by_id" CHAR(24),
    "decided_by_id" CHAR(24),
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "module_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "module_entitlement_events" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24) NOT NULL,
    "module_key" TEXT NOT NULL,
    "from_status" "entitlement_status" NOT NULL,
    "to_status" "entitlement_status" NOT NULL,
    "actor_id" CHAR(24),
    "actor_role" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "module_entitlement_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invitations" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "kind" "invitation_kind" NOT NULL,
    "company_id" CHAR(24) NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role_id" CHAR(24) NOT NULL,
    "job_title" TEXT,
    "token_hash" TEXT NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "invited_by_id" CHAR(24),
    "accepted_at" TIMESTAMPTZ(3),
    "accepted_user_id" CHAR(24),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" CHAR(24),
    "send_count" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_tokens" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" CHAR(24) NOT NULL,
    "purpose" "auth_token_purpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "refresh_tokens" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "user_id" CHAR(24) NOT NULL,
    "family_id" CHAR(24) NOT NULL,
    "token_hash" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "remember_me" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "rotated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "user_agent" TEXT,
    "ip" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "email_messages" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24),
    "template" TEXT NOT NULL,
    "to_email" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" "email_status" NOT NULL DEFAULT 'QUEUED',
    "provider_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "payload" JSONB,
    "related_type" TEXT,
    "related_id" CHAR(24),
    "sent_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "last_event_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "email_webhook_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider_id" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" CHAR(24) NOT NULL DEFAULT generate_object_id(),
    "company_id" CHAR(24),
    "actor_id" CHAR(24),
    "actor_email" TEXT,
    "actor_role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "ip" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- ───────────── Drop global unique keys and single-column foreign keys (recreated per company below) ─────────────

ALTER TABLE "customer_products" DROP CONSTRAINT "customer_products_customer_id_fkey";

ALTER TABLE "finance_cost_reductions" DROP CONSTRAINT "finance_cost_reductions_finance_id_fkey";

ALTER TABLE "finance_upcoming_payments" DROP CONSTRAINT "finance_upcoming_payments_finance_id_fkey";

ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_invoice_id_fkey";

ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_product_id_fkey";

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_customer_id_fkey";

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_order_id_fkey";

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_sales_ledger_id_fkey";

ALTER TABLE "manual_job_raw_materials" DROP CONSTRAINT "manual_job_raw_materials_manual_job_id_fkey";

ALTER TABLE "manual_job_raw_materials" DROP CONSTRAINT "manual_job_raw_materials_raw_material_id_fkey";

ALTER TABLE "order_credit_notes" DROP CONSTRAINT "order_credit_notes_order_id_fkey";

ALTER TABLE "order_deliveries" DROP CONSTRAINT "order_deliveries_order_id_fkey";

ALTER TABLE "order_payments" DROP CONSTRAINT "order_payments_order_id_fkey";

ALTER TABLE "orders" DROP CONSTRAINT "orders_customer_id_fkey";

ALTER TABLE "orders" DROP CONSTRAINT "orders_product_id_fkey";

ALTER TABLE "packaging_product_usages" DROP CONSTRAINT "packaging_product_usages_packaging_material_id_fkey";

ALTER TABLE "packaging_product_usages" DROP CONSTRAINT "packaging_product_usages_product_id_fkey";

ALTER TABLE "product_components" DROP CONSTRAINT "product_components_component_product_id_fkey";

ALTER TABLE "product_components" DROP CONSTRAINT "product_components_product_id_fkey";

ALTER TABLE "product_machines" DROP CONSTRAINT "product_machines_machine_code_fkey";

ALTER TABLE "product_machines" DROP CONSTRAINT "product_machines_product_id_fkey";

ALTER TABLE "product_manual_jobs" DROP CONSTRAINT "product_manual_jobs_manual_job_id_fkey";

ALTER TABLE "product_manual_jobs" DROP CONSTRAINT "product_manual_jobs_product_id_fkey";

ALTER TABLE "product_production_components" DROP CONSTRAINT "product_production_components_product_production_id_fkey";

ALTER TABLE "product_production_materials" DROP CONSTRAINT "product_production_materials_product_production_id_fkey";

ALTER TABLE "product_productions" DROP CONSTRAINT "product_productions_product_id_fkey";

ALTER TABLE "product_raw_materials" DROP CONSTRAINT "product_raw_materials_product_id_fkey";

ALTER TABLE "product_raw_materials" DROP CONSTRAINT "product_raw_materials_raw_material_code_fkey";

ALTER TABLE "product_workflow_steps" DROP CONSTRAINT "product_workflow_steps_product_id_fkey";

ALTER TABLE "productions" DROP CONSTRAINT "productions_machine_code_fkey";

ALTER TABLE "purchase_ledger_items" DROP CONSTRAINT "purchase_ledger_items_purchase_ledger_id_fkey";

ALTER TABLE "purchase_payments" DROP CONSTRAINT "purchase_payments_purchase_ledger_id_fkey";

ALTER TABLE "sales_ledger_adjustments" DROP CONSTRAINT "sales_ledger_adjustments_sales_ledger_id_fkey";

ALTER TABLE "sales_ledger_payments" DROP CONSTRAINT "sales_ledger_payments_sales_ledger_id_fkey";

ALTER TABLE "sales_ledgers" DROP CONSTRAINT "sales_ledgers_customer_id_fkey";

ALTER TABLE "sales_ledgers" DROP CONSTRAINT "sales_ledgers_order_id_fkey";

DROP INDEX "business_customers_cin_number_key";

DROP INDEX "business_customers_customer_name_idx";

DROP INDEX "business_customers_email_key";

DROP INDEX "business_customers_fssai_number_key";

DROP INDEX "business_customers_gst_number_key";

DROP INDEX "business_customers_phone_number_key";

DROP INDEX "finances_period_key";

DROP INDEX "invoice_items_product_id_idx";

DROP INDEX "invoices_invoice_number_key";

DROP INDEX "invoices_issue_date_idx";

DROP INDEX "invoices_order_id_idx";

DROP INDEX "invoices_status_idx";

DROP INDEX "machines_machine_id_key";

DROP INDEX "manual_jobs_job_name_idx";

DROP INDEX "orders_customer_id_idx";

DROP INDEX "orders_order_date_idx";

DROP INDEX "orders_order_number_key";

DROP INDEX "orders_product_id_idx";

DROP INDEX "orders_status_order_date_idx";

DROP INDEX "packaging_materials_raw_material_code_key";

DROP INDEX "product_components_component_product_id_idx";

DROP INDEX "product_machines_machine_code_idx";

DROP INDEX "product_manual_jobs_manual_job_id_idx";

DROP INDEX "product_productions_product_id_idx";

DROP INDEX "product_productions_production_date_idx";

DROP INDEX "product_raw_materials_raw_material_code_idx";

DROP INDEX "productions_machine_code_production_date_idx";

DROP INDEX "productions_production_date_idx";

DROP INDEX "products_product_id_key";

DROP INDEX "products_product_sku_key";

DROP INDEX "purchase_ledgers_due_date_idx";

DROP INDEX "purchase_ledgers_purchase_ref_key";

DROP INDEX "purchase_ledgers_status_idx";

DROP INDEX "raw_materials_raw_material_code_key";

DROP INDEX "sales_ledgers_customer_id_idx";

DROP INDEX "sales_ledgers_due_date_idx";

DROP INDEX "sales_ledgers_order_id_key";

DROP INDEX "stock_intakes_date_received_idx";

DROP INDEX "stock_intakes_grn_number_key";

DROP INDEX "stock_intakes_material_code_idx";

DROP INDEX "stock_intakes_supplier_name_idx";

DROP INDEX "suppliers_email_key";

DROP INDEX "suppliers_gst_number_key";

DROP INDEX "suppliers_supplier_name_key";

-- ───────────── Module and permission catalogue (src/modules/access/catalog.ts) ─────────────

INSERT INTO "modules" ("key", "name", "description", "category", "icon", "display_order", "is_core", "updated_at") VALUES
  ('dashboard', 'Dashboard', 'Company overview: production, stock health, sales and alerts. Each section appears only for modules the company has.', 'Overview', 'LayoutDashboard', 0, true, CURRENT_TIMESTAMP),
  ('machines', 'Machines', 'Moulding machines, capacity, cycle times and maintenance schedule.', 'Production', 'Cog', 10, false, CURRENT_TIMESTAMP),
  ('products', 'Products & BOM', 'Products and SKUs with bill of materials, components, machine routing, manual jobs and costing.', 'Production', 'Box', 20, false, CURRENT_TIMESTAMP),
  ('inventory', 'Inventory', 'Raw and packaging materials, stock levels, days of cover, reorder points and EOQ.', 'Inventory', 'Boxes', 30, false, CURRENT_TIMESTAMP),
  ('production', 'Production & OEE', 'Machine daily entries with live OEE, product daily entries that consume the BOM, production history.', 'Production', 'Factory', 40, false, CURRENT_TIMESTAMP),
  ('suppliers', 'Suppliers', 'Vendors, GST details, payment terms and credit days.', 'Purchasing', 'Building2', 50, false, CURRENT_TIMESTAMP),
  ('grn', 'Goods Receipt (GRN)', 'Receive material from suppliers: adds stock, updates purchase price and opens a payable.', 'Purchasing', 'PackagePlus', 60, false, CURRENT_TIMESTAMP),
  ('customers', 'Customers', 'Business customers, GST, FSSAI and CIN details, payment terms.', 'Sales', 'Handshake', 70, false, CURRENT_TIMESTAMP),
  ('sales', 'Sales', 'Sales orders with GST, deliveries, payments, credit notes and customer insights.', 'Sales', 'ShoppingCart', 80, false, CURRENT_TIMESTAMP),
  ('invoicing', 'GST & Invoicing', 'Tax invoices raised on delivery, invoice status and printing.', 'Sales', 'FileText', 90, false, CURRENT_TIMESTAMP),
  ('ledgers', 'Customer & Supplier Ledgers', 'Receivables and payables, ageing, and payments against each ledger.', 'Finance', 'BookOpen', 100, false, CURRENT_TIMESTAMP),
  ('finance', 'Finance & P&L', 'Monthly finance: COGS, gross and net profit, break-even, inventory turnover and cash flow.', 'Finance', 'Landmark', 110, false, CURRENT_TIMESTAMP),
  ('employees', 'Employee Management', 'Invite employees, assign roles and permissions, activate and deactivate accounts.', 'Administration', 'Users', 120, true, CURRENT_TIMESTAMP),
  ('settings', 'Company Settings', 'Company profile, GST and invoice settings, module requests and the company audit log.', 'Administration', 'Settings', 130, true, CURRENT_TIMESTAMP);

INSERT INTO "module_dependencies" ("module_key", "depends_on_key") VALUES
  ('production', 'machines'),
  ('production', 'products'),
  ('production', 'inventory'),
  ('grn', 'inventory'),
  ('grn', 'suppliers'),
  ('sales', 'customers'),
  ('sales', 'products'),
  ('sales', 'inventory'),
  ('invoicing', 'sales');

INSERT INTO "permissions" ("key", "module_key", "action", "name", "description", "position") VALUES
  ('dashboard.view', 'dashboard', 'view', 'Dashboard: View', 'Open the screens and read the data', 0),
  ('machines.view', 'machines', 'view', 'Machines: View', 'Open the screens and read the data', 10),
  ('machines.create', 'machines', 'create', 'Machines: Create', 'Add new records', 11),
  ('machines.edit', 'machines', 'edit', 'Machines: Edit', 'Change existing records', 12),
  ('machines.delete', 'machines', 'delete', 'Machines: Delete', 'Delete records that nothing else depends on', 13),
  ('products.view', 'products', 'view', 'Products & BOM: View', 'Open the screens and read the data', 20),
  ('products.create', 'products', 'create', 'Products & BOM: Create', 'Add new records', 21),
  ('products.edit', 'products', 'edit', 'Products & BOM: Edit', 'Change existing records', 22),
  ('products.delete', 'products', 'delete', 'Products & BOM: Delete', 'Delete records that nothing else depends on', 23),
  ('inventory.view', 'inventory', 'view', 'Inventory: View', 'Open the screens and read the data', 30),
  ('inventory.create', 'inventory', 'create', 'Inventory: Create', 'Add new records', 31),
  ('inventory.edit', 'inventory', 'edit', 'Inventory: Edit & adjust', 'Change materials and adjust stock levels', 32),
  ('inventory.delete', 'inventory', 'delete', 'Inventory: Delete', 'Delete records that nothing else depends on', 33),
  ('production.view', 'production', 'view', 'Production & OEE: View', 'Open the screens and read the data', 40),
  ('production.create', 'production', 'create', 'Production & OEE: Create', 'Add new records', 41),
  ('production.edit', 'production', 'edit', 'Production & OEE: Edit', 'Change existing records', 42),
  ('production.delete', 'production', 'delete', 'Production & OEE: Delete', 'Delete records that nothing else depends on', 43),
  ('suppliers.view', 'suppliers', 'view', 'Suppliers: View', 'Open the screens and read the data', 50),
  ('suppliers.create', 'suppliers', 'create', 'Suppliers: Create', 'Add new records', 51),
  ('suppliers.edit', 'suppliers', 'edit', 'Suppliers: Edit', 'Change existing records', 52),
  ('suppliers.delete', 'suppliers', 'delete', 'Suppliers: Delete', 'Delete records that nothing else depends on', 53),
  ('grn.view', 'grn', 'view', 'Goods Receipt (GRN): View', 'Open the screens and read the data', 60),
  ('grn.create', 'grn', 'create', 'Goods Receipt (GRN): Create', 'Add new records', 61),
  ('customers.view', 'customers', 'view', 'Customers: View', 'Open the screens and read the data', 70),
  ('customers.create', 'customers', 'create', 'Customers: Create', 'Add new records', 71),
  ('customers.edit', 'customers', 'edit', 'Customers: Edit', 'Change existing records', 72),
  ('customers.delete', 'customers', 'delete', 'Customers: Delete', 'Delete records that nothing else depends on', 73),
  ('sales.view', 'sales', 'view', 'Sales: View', 'Open the screens and read the data', 80),
  ('sales.create', 'sales', 'create', 'Sales: Create', 'Add new records', 81),
  ('sales.edit', 'sales', 'edit', 'Sales: Deliver & record payments', 'Record deliveries, payments and credit notes, complete orders', 82),
  ('sales.cancel', 'sales', 'cancel', 'Sales: Cancel', 'Cancel orders', 83),
  ('invoicing.view', 'invoicing', 'view', 'GST & Invoicing: View', 'Open the screens and read the data', 90),
  ('invoicing.create', 'invoicing', 'create', 'GST & Invoicing: Create', 'Add new records', 91),
  ('invoicing.edit', 'invoicing', 'edit', 'GST & Invoicing: Change status', 'Mark invoices paid or cancelled', 92),
  ('ledgers.view', 'ledgers', 'view', 'Customer & Supplier Ledgers: View', 'Open the screens and read the data', 100),
  ('ledgers.create', 'ledgers', 'create', 'Customer & Supplier Ledgers: Create', 'Add new records', 101),
  ('ledgers.edit', 'ledgers', 'edit', 'Customer & Supplier Ledgers: Record payments', 'Record payments and adjustments', 102),
  ('finance.view', 'finance', 'view', 'Finance & P&L: View', 'Open the screens and read the data', 110),
  ('finance.create', 'finance', 'create', 'Finance & P&L: Create', 'Add new records', 111),
  ('finance.edit', 'finance', 'edit', 'Finance & P&L: Edit', 'Change existing records', 112),
  ('finance.delete', 'finance', 'delete', 'Finance & P&L: Delete', 'Delete records that nothing else depends on', 113),
  ('employees.view', 'employees', 'view', 'Employee Management: View', 'See employees and invitations', 120),
  ('employees.invite', 'employees', 'invite', 'Employee Management: Invite', 'Invite employees, resend and revoke invitations', 121),
  ('employees.edit', 'employees', 'edit', 'Employee Management: Edit', 'Change employee details and roles', 122),
  ('employees.deactivate', 'employees', 'deactivate', 'Employee Management: Deactivate', 'Deactivate and reactivate employees', 123),
  ('employees.roles', 'employees', 'roles', 'Employee Management: Manage roles', 'Create roles and change their permissions', 124),
  ('settings.view', 'settings', 'view', 'Company Settings: View', 'See company settings', 130),
  ('settings.edit', 'settings', 'edit', 'Company Settings: Edit', 'Change company profile and settings', 131),
  ('settings.modules', 'settings', 'modules', 'Company Settings: Request modules', 'Request and see ERP modules', 132),
  ('settings.audit', 'settings', 'audit', 'Company Settings: Audit log', 'See the company audit log', 133);

-- ───────────── Initial company for existing data ─────────────
-- Created only when ERP data exists. Its first Company Admin is invited with `npm run tenancy:bootstrap`.
INSERT INTO "companies" ("id", "name", "email", "status", "activated_at", "onboarding_completed_at", "updated_at")
SELECT '000000000000000000000001', 'NeuraOps Plastics', 'admin@company.invalid', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "business_customers" UNION ALL SELECT 1 FROM "customer_products" UNION ALL SELECT 1 FROM "finance_cost_reductions" UNION ALL SELECT 1 FROM "finance_upcoming_payments" UNION ALL SELECT 1 FROM "finances" UNION ALL SELECT 1 FROM "invoice_items" UNION ALL SELECT 1 FROM "invoices" UNION ALL SELECT 1 FROM "machines" UNION ALL SELECT 1 FROM "manual_job_raw_materials" UNION ALL SELECT 1 FROM "manual_jobs" UNION ALL SELECT 1 FROM "order_credit_notes" UNION ALL SELECT 1 FROM "order_deliveries" UNION ALL SELECT 1 FROM "order_payments" UNION ALL SELECT 1 FROM "orders" UNION ALL SELECT 1 FROM "packaging_materials" UNION ALL SELECT 1 FROM "packaging_product_usages" UNION ALL SELECT 1 FROM "product_components" UNION ALL SELECT 1 FROM "product_machines" UNION ALL SELECT 1 FROM "product_manual_jobs" UNION ALL SELECT 1 FROM "product_production_components" UNION ALL SELECT 1 FROM "product_production_materials" UNION ALL SELECT 1 FROM "product_productions" UNION ALL SELECT 1 FROM "product_raw_materials" UNION ALL SELECT 1 FROM "product_workflow_steps" UNION ALL SELECT 1 FROM "productions" UNION ALL SELECT 1 FROM "products" UNION ALL SELECT 1 FROM "purchase_ledger_items" UNION ALL SELECT 1 FROM "purchase_ledgers" UNION ALL SELECT 1 FROM "purchase_payments" UNION ALL SELECT 1 FROM "raw_materials" UNION ALL SELECT 1 FROM "sales_ledger_adjustments" UNION ALL SELECT 1 FROM "sales_ledger_payments" UNION ALL SELECT 1 FROM "sales_ledgers" UNION ALL SELECT 1 FROM "stock_intakes" UNION ALL SELECT 1 FROM "suppliers");

-- Keep today's behaviour for the existing business: every implemented module is approved.
INSERT INTO "company_modules" ("company_id", "module_key", "status", "status_reason", "approved_at", "updated_at")
SELECT c.id, m.key, 'APPROVED', 'Granted when the existing data was migrated to multi-tenancy', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "companies" c CROSS JOIN "modules" m WHERE c.id = '000000000000000000000001';

-- ───────────── company_id on ERP tables: add, backfill, then require ─────────────

ALTER TABLE "business_customers" ADD COLUMN "company_id" CHAR(24);
UPDATE "business_customers" SET "company_id" = '000000000000000000000001';
ALTER TABLE "business_customers" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "customer_products" ADD COLUMN "company_id" CHAR(24);
UPDATE "customer_products" SET "company_id" = '000000000000000000000001';
ALTER TABLE "customer_products" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "finance_cost_reductions" ADD COLUMN "company_id" CHAR(24);
UPDATE "finance_cost_reductions" SET "company_id" = '000000000000000000000001';
ALTER TABLE "finance_cost_reductions" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "finance_upcoming_payments" ADD COLUMN "company_id" CHAR(24);
UPDATE "finance_upcoming_payments" SET "company_id" = '000000000000000000000001';
ALTER TABLE "finance_upcoming_payments" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "finances" ADD COLUMN "company_id" CHAR(24);
UPDATE "finances" SET "company_id" = '000000000000000000000001';
ALTER TABLE "finances" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "invoice_items" ADD COLUMN "company_id" CHAR(24);
UPDATE "invoice_items" SET "company_id" = '000000000000000000000001';
ALTER TABLE "invoice_items" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "invoices" ADD COLUMN "company_id" CHAR(24);
UPDATE "invoices" SET "company_id" = '000000000000000000000001';
ALTER TABLE "invoices" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "machines" ADD COLUMN "company_id" CHAR(24);
UPDATE "machines" SET "company_id" = '000000000000000000000001';
ALTER TABLE "machines" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "manual_job_raw_materials" ADD COLUMN "company_id" CHAR(24);
UPDATE "manual_job_raw_materials" SET "company_id" = '000000000000000000000001';
ALTER TABLE "manual_job_raw_materials" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "manual_jobs" ADD COLUMN "company_id" CHAR(24);
UPDATE "manual_jobs" SET "company_id" = '000000000000000000000001';
ALTER TABLE "manual_jobs" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "order_credit_notes" ADD COLUMN "company_id" CHAR(24);
UPDATE "order_credit_notes" SET "company_id" = '000000000000000000000001';
ALTER TABLE "order_credit_notes" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "order_deliveries" ADD COLUMN "company_id" CHAR(24);
UPDATE "order_deliveries" SET "company_id" = '000000000000000000000001';
ALTER TABLE "order_deliveries" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "order_payments" ADD COLUMN "company_id" CHAR(24);
UPDATE "order_payments" SET "company_id" = '000000000000000000000001';
ALTER TABLE "order_payments" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "orders" ADD COLUMN "company_id" CHAR(24);
UPDATE "orders" SET "company_id" = '000000000000000000000001';
ALTER TABLE "orders" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "packaging_materials" ADD COLUMN "company_id" CHAR(24);
UPDATE "packaging_materials" SET "company_id" = '000000000000000000000001';
ALTER TABLE "packaging_materials" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "packaging_product_usages" ADD COLUMN "company_id" CHAR(24);
UPDATE "packaging_product_usages" SET "company_id" = '000000000000000000000001';
ALTER TABLE "packaging_product_usages" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_components" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_components" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_components" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_machines" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_machines" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_machines" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_manual_jobs" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_manual_jobs" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_manual_jobs" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_production_components" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_production_components" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_production_components" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_production_materials" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_production_materials" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_production_materials" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_productions" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_productions" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_productions" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_raw_materials" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_raw_materials" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_raw_materials" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "product_workflow_steps" ADD COLUMN "company_id" CHAR(24);
UPDATE "product_workflow_steps" SET "company_id" = '000000000000000000000001';
ALTER TABLE "product_workflow_steps" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "productions" ADD COLUMN "company_id" CHAR(24);
UPDATE "productions" SET "company_id" = '000000000000000000000001';
ALTER TABLE "productions" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "products" ADD COLUMN "company_id" CHAR(24);
UPDATE "products" SET "company_id" = '000000000000000000000001';
ALTER TABLE "products" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "purchase_ledger_items" ADD COLUMN "company_id" CHAR(24);
UPDATE "purchase_ledger_items" SET "company_id" = '000000000000000000000001';
ALTER TABLE "purchase_ledger_items" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "purchase_ledgers" ADD COLUMN "company_id" CHAR(24);
UPDATE "purchase_ledgers" SET "company_id" = '000000000000000000000001';
ALTER TABLE "purchase_ledgers" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "purchase_payments" ADD COLUMN "company_id" CHAR(24);
UPDATE "purchase_payments" SET "company_id" = '000000000000000000000001';
ALTER TABLE "purchase_payments" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "raw_materials" ADD COLUMN "company_id" CHAR(24);
UPDATE "raw_materials" SET "company_id" = '000000000000000000000001';
ALTER TABLE "raw_materials" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "sales_ledger_adjustments" ADD COLUMN "company_id" CHAR(24);
UPDATE "sales_ledger_adjustments" SET "company_id" = '000000000000000000000001';
ALTER TABLE "sales_ledger_adjustments" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "sales_ledger_payments" ADD COLUMN "company_id" CHAR(24);
UPDATE "sales_ledger_payments" SET "company_id" = '000000000000000000000001';
ALTER TABLE "sales_ledger_payments" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "sales_ledgers" ADD COLUMN "company_id" CHAR(24);
UPDATE "sales_ledgers" SET "company_id" = '000000000000000000000001';
ALTER TABLE "sales_ledgers" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "stock_intakes" ADD COLUMN "company_id" CHAR(24);
UPDATE "stock_intakes" SET "company_id" = '000000000000000000000001';
ALTER TABLE "stock_intakes" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

ALTER TABLE "suppliers" ADD COLUMN "company_id" CHAR(24);
UPDATE "suppliers" SET "company_id" = '000000000000000000000001';
ALTER TABLE "suppliers" ALTER COLUMN "company_id" SET NOT NULL, ALTER COLUMN "company_id" SET DEFAULT current_company_id();

-- ───────────── Per-company unique keys and tenant indexes ─────────────

CREATE INDEX "companies_status_idx" ON "companies"("status");

CREATE INDEX "companies_created_at_idx" ON "companies"("created_at");

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE INDEX "users_is_super_admin_idx" ON "users"("is_super_admin");

CREATE UNIQUE INDEX "company_memberships_user_id_key" ON "company_memberships"("user_id");

CREATE INDEX "company_memberships_company_id_status_idx" ON "company_memberships"("company_id", "status");

CREATE INDEX "company_memberships_company_id_role_id_idx" ON "company_memberships"("company_id", "role_id");

CREATE UNIQUE INDEX "company_memberships_company_id_user_id_key" ON "company_memberships"("company_id", "user_id");

CREATE UNIQUE INDEX "roles_company_id_id_key" ON "roles"("company_id", "id");

CREATE UNIQUE INDEX "roles_company_id_name_key" ON "roles"("company_id", "name");

CREATE UNIQUE INDEX "roles_company_id_key_key" ON "roles"("company_id", "key");

CREATE INDEX "permissions_module_key_idx" ON "permissions"("module_key");

CREATE INDEX "role_permissions_permission_key_idx" ON "role_permissions"("permission_key");

CREATE INDEX "company_modules_module_key_status_idx" ON "company_modules"("module_key", "status");

CREATE INDEX "module_requests_status_created_at_idx" ON "module_requests"("status", "created_at" DESC);

CREATE INDEX "module_requests_company_id_created_at_idx" ON "module_requests"("company_id", "created_at" DESC);

CREATE INDEX "module_requests_module_key_idx" ON "module_requests"("module_key");

CREATE INDEX "module_entitlement_events_company_id_created_at_idx" ON "module_entitlement_events"("company_id", "created_at" DESC);

CREATE INDEX "module_entitlement_events_created_at_idx" ON "module_entitlement_events"("created_at" DESC);

CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

CREATE INDEX "invitations_company_id_status_idx" ON "invitations"("company_id", "status");

CREATE INDEX "invitations_email_status_idx" ON "invitations"("email", "status");

CREATE INDEX "invitations_status_created_at_idx" ON "invitations"("status", "created_at" DESC);

CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

CREATE INDEX "auth_tokens_user_id_purpose_idx" ON "auth_tokens"("user_id", "purpose");

CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

CREATE UNIQUE INDEX "email_messages_dedupe_key_key" ON "email_messages"("dedupe_key");

CREATE UNIQUE INDEX "email_messages_provider_id_key" ON "email_messages"("provider_id");

CREATE INDEX "email_messages_related_type_related_id_idx" ON "email_messages"("related_type", "related_id");

CREATE INDEX "email_messages_status_created_at_idx" ON "email_messages"("status", "created_at");

CREATE INDEX "audit_logs_company_id_created_at_idx" ON "audit_logs"("company_id", "created_at" DESC);

CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at" DESC);

CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

CREATE INDEX "business_customers_company_id_customer_name_idx" ON "business_customers"("company_id", "customer_name");

CREATE UNIQUE INDEX "business_customers_phone_number_key" ON "business_customers"("company_id", "phone_number");

CREATE UNIQUE INDEX "business_customers_email_key" ON "business_customers"("company_id", "email");

CREATE UNIQUE INDEX "business_customers_gst_number_key" ON "business_customers"("company_id", "gst_number");

CREATE UNIQUE INDEX "business_customers_fssai_number_key" ON "business_customers"("company_id", "fssai_number");

CREATE UNIQUE INDEX "business_customers_cin_number_key" ON "business_customers"("company_id", "cin_number");

CREATE UNIQUE INDEX "business_customers_company_id_id_key" ON "business_customers"("company_id", "id");

CREATE UNIQUE INDEX "finances_period_key" ON "finances"("company_id", "period");

CREATE UNIQUE INDEX "finances_company_id_id_key" ON "finances"("company_id", "id");

CREATE INDEX "invoice_items_company_id_product_id_idx" ON "invoice_items"("company_id", "product_id");

CREATE INDEX "invoices_company_id_order_id_idx" ON "invoices"("company_id", "order_id");

CREATE INDEX "invoices_company_id_issue_date_idx" ON "invoices"("company_id", "issue_date" DESC);

CREATE INDEX "invoices_company_id_status_idx" ON "invoices"("company_id", "status");

CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("company_id", "invoice_number");

CREATE UNIQUE INDEX "invoices_company_id_id_key" ON "invoices"("company_id", "id");

CREATE UNIQUE INDEX "machines_machine_id_key" ON "machines"("company_id", "machine_id");

CREATE INDEX "manual_jobs_company_id_job_name_idx" ON "manual_jobs"("company_id", "job_name");

CREATE UNIQUE INDEX "manual_jobs_company_id_id_key" ON "manual_jobs"("company_id", "id");

CREATE INDEX "orders_company_id_status_order_date_idx" ON "orders"("company_id", "status", "order_date" DESC);

CREATE INDEX "orders_company_id_order_date_idx" ON "orders"("company_id", "order_date");

CREATE INDEX "orders_company_id_customer_id_idx" ON "orders"("company_id", "customer_id");

CREATE INDEX "orders_company_id_product_id_idx" ON "orders"("company_id", "product_id");

CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("company_id", "order_number");

CREATE UNIQUE INDEX "orders_company_id_id_key" ON "orders"("company_id", "id");

CREATE UNIQUE INDEX "packaging_materials_raw_material_code_key" ON "packaging_materials"("company_id", "raw_material_code");

CREATE UNIQUE INDEX "packaging_materials_company_id_id_key" ON "packaging_materials"("company_id", "id");

CREATE INDEX "product_components_company_id_component_product_id_idx" ON "product_components"("company_id", "component_product_id");

CREATE INDEX "product_machines_company_id_machine_code_idx" ON "product_machines"("company_id", "machine_code");

CREATE INDEX "product_manual_jobs_company_id_manual_job_id_idx" ON "product_manual_jobs"("company_id", "manual_job_id");

CREATE INDEX "product_productions_company_id_production_date_idx" ON "product_productions"("company_id", "production_date" DESC);

CREATE INDEX "product_productions_company_id_product_id_idx" ON "product_productions"("company_id", "product_id");

CREATE UNIQUE INDEX "product_productions_company_id_id_key" ON "product_productions"("company_id", "id");

CREATE INDEX "product_raw_materials_company_id_raw_material_code_idx" ON "product_raw_materials"("company_id", "raw_material_code");

CREATE INDEX "productions_company_id_production_date_idx" ON "productions"("company_id", "production_date" DESC);

CREATE INDEX "productions_company_id_machine_code_production_date_idx" ON "productions"("company_id", "machine_code", "production_date" DESC);

CREATE UNIQUE INDEX "products_product_id_key" ON "products"("company_id", "product_id");

CREATE UNIQUE INDEX "products_product_sku_key" ON "products"("company_id", "product_sku");

CREATE UNIQUE INDEX "products_company_id_id_key" ON "products"("company_id", "id");

CREATE INDEX "purchase_ledgers_company_id_due_date_idx" ON "purchase_ledgers"("company_id", "due_date");

CREATE INDEX "purchase_ledgers_company_id_status_idx" ON "purchase_ledgers"("company_id", "status");

CREATE UNIQUE INDEX "purchase_ledgers_purchase_ref_key" ON "purchase_ledgers"("company_id", "purchase_ref");

CREATE UNIQUE INDEX "purchase_ledgers_company_id_id_key" ON "purchase_ledgers"("company_id", "id");

CREATE UNIQUE INDEX "raw_materials_raw_material_code_key" ON "raw_materials"("company_id", "raw_material_code");

CREATE UNIQUE INDEX "raw_materials_company_id_id_key" ON "raw_materials"("company_id", "id");

CREATE INDEX "sales_ledgers_company_id_customer_id_idx" ON "sales_ledgers"("company_id", "customer_id");

CREATE INDEX "sales_ledgers_company_id_due_date_idx" ON "sales_ledgers"("company_id", "due_date");

CREATE UNIQUE INDEX "sales_ledgers_order_id_key" ON "sales_ledgers"("company_id", "order_id");

CREATE UNIQUE INDEX "sales_ledgers_company_id_id_key" ON "sales_ledgers"("company_id", "id");

CREATE INDEX "stock_intakes_company_id_date_received_idx" ON "stock_intakes"("company_id", "date_received" DESC);

CREATE INDEX "stock_intakes_company_id_material_code_idx" ON "stock_intakes"("company_id", "material_code");

CREATE INDEX "stock_intakes_company_id_supplier_name_idx" ON "stock_intakes"("company_id", "supplier_name");

CREATE UNIQUE INDEX "stock_intakes_grn_number_key" ON "stock_intakes"("company_id", "grn_number");

CREATE UNIQUE INDEX "suppliers_supplier_name_key" ON "suppliers"("company_id", "supplier_name");

CREATE UNIQUE INDEX "suppliers_email_key" ON "suppliers"("company_id", "email");

CREATE UNIQUE INDEX "suppliers_gst_number_key" ON "suppliers"("company_id", "gst_number");

-- ───────────── Foreign keys (composite where the reference is required) ─────────────

ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "packaging_materials" ADD CONSTRAINT "packaging_materials_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "packaging_product_usages" ADD CONSTRAINT "packaging_product_usages_company_id_packaging_material_id_fkey" FOREIGN KEY ("company_id", "packaging_material_id") REFERENCES "packaging_materials"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "packaging_product_usages" ADD CONSTRAINT "packaging_product_usages_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "machines" ADD CONSTRAINT "machines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "manual_jobs" ADD CONSTRAINT "manual_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "manual_job_raw_materials" ADD CONSTRAINT "manual_job_raw_materials_company_id_manual_job_id_fkey" FOREIGN KEY ("company_id", "manual_job_id") REFERENCES "manual_jobs"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "manual_job_raw_materials" ADD CONSTRAINT "manual_job_raw_materials_company_id_raw_material_id_fkey" FOREIGN KEY ("company_id", "raw_material_id") REFERENCES "raw_materials"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "products" ADD CONSTRAINT "products_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_raw_materials" ADD CONSTRAINT "product_raw_materials_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_raw_materials" ADD CONSTRAINT "product_raw_materials_company_id_raw_material_code_fkey" FOREIGN KEY ("company_id", "raw_material_code") REFERENCES "raw_materials"("company_id", "raw_material_code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_components" ADD CONSTRAINT "product_components_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_components" ADD CONSTRAINT "product_components_company_id_component_product_id_fkey" FOREIGN KEY ("company_id", "component_product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_machines" ADD CONSTRAINT "product_machines_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_machines" ADD CONSTRAINT "product_machines_company_id_machine_code_fkey" FOREIGN KEY ("company_id", "machine_code") REFERENCES "machines"("company_id", "machine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_manual_jobs" ADD CONSTRAINT "product_manual_jobs_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_manual_jobs" ADD CONSTRAINT "product_manual_jobs_company_id_manual_job_id_fkey" FOREIGN KEY ("company_id", "manual_job_id") REFERENCES "manual_jobs"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_workflow_steps" ADD CONSTRAINT "product_workflow_steps_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "business_customers" ADD CONSTRAINT "business_customers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_products" ADD CONSTRAINT "customer_products_company_id_customer_id_fkey" FOREIGN KEY ("company_id", "customer_id") REFERENCES "business_customers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_machine_code_fkey" FOREIGN KEY ("company_id", "machine_code") REFERENCES "machines"("company_id", "machine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_productions" ADD CONSTRAINT "product_productions_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_production_materials" ADD CONSTRAINT "product_production_materials_company_id_product_production_fkey" FOREIGN KEY ("company_id", "product_production_id") REFERENCES "product_productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_production_components" ADD CONSTRAINT "product_production_components_company_id_product_productio_fkey" FOREIGN KEY ("company_id", "product_production_id") REFERENCES "product_productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stock_intakes" ADD CONSTRAINT "stock_intakes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_ledgers" ADD CONSTRAINT "purchase_ledgers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_payments" ADD CONSTRAINT "purchase_payments_company_id_purchase_ledger_id_fkey" FOREIGN KEY ("company_id", "purchase_ledger_id") REFERENCES "purchase_ledgers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "purchase_ledger_items" ADD CONSTRAINT "purchase_ledger_items_company_id_purchase_ledger_id_fkey" FOREIGN KEY ("company_id", "purchase_ledger_id") REFERENCES "purchase_ledgers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_company_id_customer_id_fkey" FOREIGN KEY ("company_id", "customer_id") REFERENCES "business_customers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_deliveries" ADD CONSTRAINT "order_deliveries_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "orders"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "orders"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "order_credit_notes" ADD CONSTRAINT "order_credit_notes_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "orders"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_ledgers" ADD CONSTRAINT "sales_ledgers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_ledgers" ADD CONSTRAINT "sales_ledgers_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_ledgers" ADD CONSTRAINT "sales_ledgers_company_id_customer_id_fkey" FOREIGN KEY ("company_id", "customer_id") REFERENCES "business_customers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_ledger_payments" ADD CONSTRAINT "sales_ledger_payments_company_id_sales_ledger_id_fkey" FOREIGN KEY ("company_id", "sales_ledger_id") REFERENCES "sales_ledgers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_ledger_adjustments" ADD CONSTRAINT "sales_ledger_adjustments_company_id_sales_ledger_id_fkey" FOREIGN KEY ("company_id", "sales_ledger_id") REFERENCES "sales_ledgers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_sales_ledger_id_fkey" FOREIGN KEY ("company_id", "sales_ledger_id") REFERENCES "sales_ledgers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_customer_id_fkey" FOREIGN KEY ("company_id", "customer_id") REFERENCES "business_customers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_id_invoice_id_fkey" FOREIGN KEY ("company_id", "invoice_id") REFERENCES "invoices"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "finances" ADD CONSTRAINT "finances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "finance_upcoming_payments" ADD CONSTRAINT "finance_upcoming_payments_company_id_finance_id_fkey" FOREIGN KEY ("company_id", "finance_id") REFERENCES "finances"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "finance_cost_reductions" ADD CONSTRAINT "finance_cost_reductions_company_id_finance_id_fkey" FOREIGN KEY ("company_id", "finance_id") REFERENCES "finances"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "companies" ADD CONSTRAINT "companies_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "company_memberships" ADD CONSTRAINT "company_memberships_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_memberships" ADD CONSTRAINT "company_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_memberships" ADD CONSTRAINT "company_memberships_company_id_role_id_fkey" FOREIGN KEY ("company_id", "role_id") REFERENCES "roles"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "roles" ADD CONSTRAINT "roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "permissions" ADD CONSTRAINT "permissions_module_key_fkey" FOREIGN KEY ("module_key") REFERENCES "modules"("key") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions"("key") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "module_dependencies" ADD CONSTRAINT "module_dependencies_module_key_fkey" FOREIGN KEY ("module_key") REFERENCES "modules"("key") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "module_dependencies" ADD CONSTRAINT "module_dependencies_depends_on_key_fkey" FOREIGN KEY ("depends_on_key") REFERENCES "modules"("key") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_modules" ADD CONSTRAINT "company_modules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_modules" ADD CONSTRAINT "company_modules_module_key_fkey" FOREIGN KEY ("module_key") REFERENCES "modules"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "module_requests" ADD CONSTRAINT "module_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "module_requests" ADD CONSTRAINT "module_requests_module_key_fkey" FOREIGN KEY ("module_key") REFERENCES "modules"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "module_entitlement_events" ADD CONSTRAINT "module_entitlement_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "module_entitlement_events" ADD CONSTRAINT "module_entitlement_events_module_key_fkey" FOREIGN KEY ("module_key") REFERENCES "modules"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_role_id_fkey" FOREIGN KEY ("company_id", "role_id") REFERENCES "roles"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────── Same-company check for optional references ─────────────
-- These keep a single-column key so ON DELETE SET NULL does not clear company_id; the trigger makes sure the
-- referenced row belongs to the same company. Error code 23503 (foreign_key_violation), like a real key.
CREATE FUNCTION assert_same_company() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ref_table TEXT := TG_ARGV[0];
  fk_column TEXT := TG_ARGV[1];
  ref_id TEXT := to_jsonb(NEW) ->> fk_column;
  ok BOOLEAN;
BEGIN
  IF ref_id IS NULL THEN
    RETURN NEW;
  END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = $1 AND company_id = $2)', ref_table)
    INTO ok USING ref_id, NEW.company_id;
  IF NOT ok THEN
    RAISE EXCEPTION '%.% references a % row of another company', TG_TABLE_NAME, fk_column, ref_table
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "customer_products_product_id_same_company" BEFORE INSERT OR UPDATE OF "product_id", "company_id" ON "customer_products"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('products', 'product_id');

CREATE TRIGGER "productions_product_id_same_company" BEFORE INSERT OR UPDATE OF "product_id", "company_id" ON "productions"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('products', 'product_id');

CREATE TRIGGER "purchase_ledgers_supplier_id_same_company" BEFORE INSERT OR UPDATE OF "supplier_id", "company_id" ON "purchase_ledgers"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('suppliers', 'supplier_id');

CREATE TRIGGER "purchase_ledgers_grn_id_same_company" BEFORE INSERT OR UPDATE OF "grn_id", "company_id" ON "purchase_ledgers"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('stock_intakes', 'grn_id');

CREATE TRIGGER "order_deliveries_invoice_id_same_company" BEFORE INSERT OR UPDATE OF "invoice_id", "company_id" ON "order_deliveries"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('invoices', 'invoice_id');

CREATE TRIGGER "order_credit_notes_adjustment_order_id_same_company" BEFORE INSERT OR UPDATE OF "adjustment_order_id", "company_id" ON "order_credit_notes"
  FOR EACH ROW EXECUTE FUNCTION assert_same_company('orders', 'adjustment_order_id');

-- ───────────── Append-only audit log ─────────────
CREATE FUNCTION reject_audit_log_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_log_change();
CREATE TRIGGER "module_entitlement_events_append_only" BEFORE UPDATE OR DELETE ON "module_entitlement_events"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_log_change();

-- ───────────── Application role ─────────────
-- The API runs as neuraops_app (directly, or by `SET ROLE` from its login role): no superuser, no BYPASSRLS,
-- data access only. Roles are cluster-wide, so it is created once and reused by every database.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neuraops_app') THEN
    CREATE ROLE neuraops_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
DO $$
BEGIN
  -- Let the role that runs migrations (usually the API's login role locally) switch to neuraops_app.
  EXECUTE format('GRANT neuraops_app TO %I', current_user);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Could not grant neuraops_app to %: %', current_user, SQLERRM;
END
$$;
GRANT USAGE ON SCHEMA public TO neuraops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO neuraops_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO neuraops_app;
REVOKE INSERT, UPDATE, DELETE ON "_prisma_migrations" FROM neuraops_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO neuraops_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO neuraops_app;

-- ───────────── Row-level security on every ERP table ─────────────

ALTER TABLE "business_customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_customers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "business_customers"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "customer_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "customer_products"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "finance_cost_reductions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finance_cost_reductions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "finance_cost_reductions"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "finance_upcoming_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finance_upcoming_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "finance_upcoming_payments"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "finances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finances" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "finances"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "invoice_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "invoice_items"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "invoices"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "machines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "machines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "machines"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "manual_job_raw_materials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "manual_job_raw_materials" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "manual_job_raw_materials"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "manual_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "manual_jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "manual_jobs"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "order_credit_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_credit_notes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "order_credit_notes"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "order_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_deliveries" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "order_deliveries"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "order_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "order_payments"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "orders"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "packaging_materials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "packaging_materials" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "packaging_materials"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "packaging_product_usages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "packaging_product_usages" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "packaging_product_usages"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_components" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_components"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_machines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_machines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_machines"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_manual_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_manual_jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_manual_jobs"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_production_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_production_components" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_production_components"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_production_materials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_production_materials" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_production_materials"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_productions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_productions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_productions"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_raw_materials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_raw_materials" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_raw_materials"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "product_workflow_steps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_workflow_steps" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_workflow_steps"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "productions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "productions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "productions"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "products"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "purchase_ledger_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_ledger_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "purchase_ledger_items"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "purchase_ledgers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_ledgers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "purchase_ledgers"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "purchase_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "purchase_payments"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "raw_materials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "raw_materials" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "raw_materials"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "sales_ledger_adjustments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_ledger_adjustments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "sales_ledger_adjustments"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "sales_ledger_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_ledger_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "sales_ledger_payments"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "sales_ledgers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_ledgers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "sales_ledgers"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "stock_intakes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_intakes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "stock_intakes"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "suppliers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "suppliers"
  USING ("company_id" = current_company_id())
  WITH CHECK ("company_id" = current_company_id());

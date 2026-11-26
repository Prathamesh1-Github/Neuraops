/**
 * Module catalogue, permission catalogue and system roles — the single source of truth.
 *
 * The `modules` and `permissions` tables mirror these definitions (inserted by the multi-tenancy
 * migration and kept in sync at boot by CatalogSyncService). A Super Admin can deactivate or hide a
 * module, but the list of modules and what each permission protects is code, because every
 * permission corresponds to guards on real routes.
 */

export type ModuleKey =
  | 'dashboard'
  | 'reports'
  | 'operations'
  | 'machines'
  | 'maintenance'
  | 'products'
  | 'inventory'
  | 'production'
  | 'suppliers'
  | 'grn'
  | 'customers'
  | 'sales'
  | 'invoicing'
  | 'ledgers'
  | 'finance'
  | 'employees'
  | 'settings';

export interface ModuleDefinition {
  key: ModuleKey;
  name: string;
  description: string;
  category: 'Overview' | 'Production' | 'Inventory' | 'Purchasing' | 'Sales' | 'Finance' | 'Administration';
  /** lucide-react icon name used by the frontend. */
  icon: string;
  /** Granted to every company; cannot be requested, suspended or revoked on its own. */
  core: boolean;
  dependsOn: ModuleKey[];
  actions: Array<{ action: string; name: string; description: string }>;
}

const VIEW = { action: 'view', name: 'View', description: 'Open the screens and read the data' };
const CREATE = { action: 'create', name: 'Create', description: 'Add new records' };
const EDIT = { action: 'edit', name: 'Edit', description: 'Change existing records' };
const DELETE = { action: 'delete', name: 'Delete', description: 'Delete records that nothing else depends on' };

export const MODULES: readonly ModuleDefinition[] = [
  {
    key: 'dashboard',
    name: 'Dashboard',
    description:
      'Company overview: production, stock health, sales and alerts. Each section appears only for modules the company has.',
    category: 'Overview',
    icon: 'LayoutDashboard',
    core: true,
    dependsOn: [],
    actions: [VIEW],
  },
  {
    key: 'reports',
    name: 'Reports & Intelligence',
    description:
      'Manufacturing reports, KPI definitions and data quality checks. Each report also needs view access to the modules it reads.',
    category: 'Overview',
    icon: 'BarChart3',
    core: true,
    dependsOn: [],
    actions: [
      { action: 'view', name: 'View', description: 'Open reports for modules the role can already view' },
      { action: 'export', name: 'Export', description: 'Download reports as CSV' },
      {
        action: 'financial',
        name: 'Financial figures',
        description: 'See cost sheets, margins, profitability and stock valuation',
      },
    ],
  },
  {
    key: 'operations',
    name: 'Operations Intelligence',
    description:
      'Problem detection, prioritisation, Pareto and the continuous improvement register (PDCA, DMAIC, A3). Every figure also needs view access to the module it comes from.',
    category: 'Overview',
    icon: 'Target',
    // Requested by the company and approved by the Super Admin (owner decision OI-1, 2026-11-21).
    core: false,
    dependsOn: [],
    actions: [
      { action: 'view', name: 'View', description: 'Open the operations dashboard, problems, projects and Pareto' },
      {
        action: 'manage',
        name: 'Manage',
        description: 'Validate or dismiss problems, run detection, create and run improvement projects',
      },
      {
        action: 'approve',
        name: 'Approve',
        description: 'Approve plans, record decisions and verified benefits, standardise, close, override priorities',
      },
      { action: 'configure', name: 'Configure', description: 'Change detection thresholds and priority weights' },
    ],
  },
  {
    key: 'machines',
    name: 'Machines',
    description: 'Moulding machines, capacity, cycle times and maintenance schedule.',
    category: 'Production',
    icon: 'Cog',
    core: false,
    dependsOn: [],
    actions: [VIEW, CREATE, EDIT, DELETE],
  },
  {
    key: 'maintenance',
    name: 'Maintenance',
    description:
      'Breakdown reports and maintenance requests from the shop floor, maintenance jobs, approval of completed work, machine release after inspection, measured MTBF/MTTR.',
    category: 'Production',
    icon: 'Wrench',
    core: false,
    dependsOn: ['machines'],
    actions: [
      VIEW,
      { action: 'create', name: 'Report', description: 'Report a machine problem or request maintenance' },
      { action: 'manage', name: 'Manage jobs', description: 'Plan, start, complete and cancel maintenance jobs' },
      {
        action: 'approve',
        name: 'Approve & release',
        description:
          'Approve completed work (updates the machine’s maintenance dates) and release machines after inspection',
      },
    ],
  },
  {
    key: 'products',
    name: 'Products & BOM',
    description: 'Products and SKUs with bill of materials, components, machine routing, manual jobs and costing.',
    category: 'Production',
    icon: 'Box',
    core: false,
    dependsOn: [],
    actions: [VIEW, CREATE, EDIT, DELETE],
  },
  {
    key: 'inventory',
    name: 'Inventory',
    description: 'Raw and packaging materials, stock levels, days of cover, reorder points and EOQ.',
    category: 'Inventory',
    icon: 'Boxes',
    core: false,
    dependsOn: [],
    actions: [
      VIEW,
      CREATE,
      { action: 'edit', name: 'Edit & adjust', description: 'Change materials and adjust stock levels' },
      DELETE,
    ],
  },
  {
    key: 'production',
    name: 'Production & OEE',
    description: 'Machine daily entries with live OEE, product daily entries that consume the BOM, production history.',
    category: 'Production',
    icon: 'Factory',
    core: false,
    dependsOn: ['machines', 'products', 'inventory'],
    actions: [
      VIEW,
      CREATE,
      EDIT,
      DELETE,
      // D8 Q2: Company Admin and Production Manager (via all('production')); never operators.
      {
        action: 'correct',
        name: 'Correct runs',
        description: 'Correct the quantities, product, machine, date or shift of a saved run; the original is kept',
      },
      // D8 Q5: production orders on the production module (no new module). Company Admin, Production Manager.
      {
        action: 'plan',
        name: 'Plan orders',
        description: 'Create, edit, release, complete, close and cancel production orders',
      },
      // D8 Q4: authorise a run above the order quantity, with a reason. Company Admin, Production Manager.
      {
        action: 'override',
        name: 'Authorise over-production',
        description: 'Save a run that takes an order above its quantity, with a reason; recorded and audited',
      },
      // D8 slice 7 (owner decision 2026-11-25): the Production Manager confirms operational readiness to leave the
      // pilot. Company Admin and Production Manager (via all('production')); never operators.
      {
        action: 'signoff',
        name: 'Sign off the pilot',
        description:
          'Approve the pilot verification report before a Super Admin moves the company to unified recording',
      },
    ],
  },
  {
    key: 'suppliers',
    name: 'Suppliers',
    description: 'Vendors, GST details, payment terms and credit days.',
    category: 'Purchasing',
    icon: 'Building2',
    core: false,
    dependsOn: [],
    actions: [VIEW, CREATE, EDIT, DELETE],
  },
  {
    key: 'grn',
    name: 'Goods Receipt (GRN)',
    description: 'Receive material from suppliers: adds stock, updates purchase price and opens a payable.',
    category: 'Purchasing',
    icon: 'PackagePlus',
    core: false,
    dependsOn: ['inventory', 'suppliers'],
    actions: [VIEW, CREATE],
  },
  {
    key: 'customers',
    name: 'Customers',
    description: 'Business customers, GST, FSSAI and CIN details, payment terms.',
    category: 'Sales',
    icon: 'Handshake',
    core: false,
    dependsOn: [],
    actions: [VIEW, CREATE, EDIT, DELETE],
  },
  {
    key: 'sales',
    name: 'Sales',
    description: 'Sales orders with GST, deliveries, payments, credit notes and customer insights.',
    category: 'Sales',
    icon: 'ShoppingCart',
    core: false,
    dependsOn: ['customers', 'products', 'inventory'],
    actions: [
      VIEW,
      CREATE,
      {
        action: 'edit',
        name: 'Deliver & record payments',
        description: 'Record deliveries, payments and credit notes, complete orders',
      },
      { action: 'cancel', name: 'Cancel', description: 'Cancel orders' },
    ],
  },
  {
    key: 'invoicing',
    name: 'GST & Invoicing',
    description: 'Tax invoices raised on delivery, invoice status and printing.',
    category: 'Sales',
    icon: 'FileText',
    core: false,
    dependsOn: ['sales'],
    actions: [VIEW, CREATE, { action: 'edit', name: 'Change status', description: 'Mark invoices paid or cancelled' }],
  },
  {
    key: 'ledgers',
    name: 'Customer & Supplier Ledgers',
    description: 'Receivables and payables, ageing, and payments against each ledger.',
    category: 'Finance',
    icon: 'BookOpen',
    core: false,
    dependsOn: [],
    actions: [
      VIEW,
      CREATE,
      { action: 'edit', name: 'Record payments', description: 'Record payments and adjustments' },
    ],
  },
  {
    key: 'finance',
    name: 'Finance & P&L',
    description: 'Monthly finance: COGS, gross and net profit, break-even, inventory turnover and cash flow.',
    category: 'Finance',
    icon: 'Landmark',
    core: false,
    dependsOn: [],
    actions: [VIEW, CREATE, EDIT, DELETE],
  },
  {
    key: 'employees',
    name: 'Employee Management',
    description: 'Invite employees, assign roles and permissions, activate and deactivate accounts.',
    category: 'Administration',
    icon: 'Users',
    core: true,
    dependsOn: [],
    actions: [
      { action: 'view', name: 'View', description: 'See employees and invitations' },
      { action: 'invite', name: 'Invite', description: 'Invite employees, resend and revoke invitations' },
      { action: 'edit', name: 'Edit', description: 'Change employee details and roles' },
      { action: 'deactivate', name: 'Deactivate', description: 'Deactivate and reactivate employees' },
      { action: 'roles', name: 'Manage roles', description: 'Create roles and change their permissions' },
    ],
  },
  {
    key: 'settings',
    name: 'Company Settings',
    description: 'Company profile, GST and invoice settings, module requests and the company audit log.',
    category: 'Administration',
    icon: 'Settings',
    core: true,
    dependsOn: [],
    actions: [
      { action: 'view', name: 'View', description: 'See company settings' },
      { action: 'edit', name: 'Edit', description: 'Change company profile and settings' },
      { action: 'modules', name: 'Request modules', description: 'Request and see ERP modules' },
      { action: 'audit', name: 'Audit log', description: 'See the company audit log' },
    ],
  },
];

export const MODULE_KEYS = MODULES.map((m) => m.key);
export const MODULE_BY_KEY = new Map(MODULES.map((m) => [m.key, m]));

export type PermissionKey = `${ModuleKey}.${string}`;

export interface PermissionDefinition {
  key: PermissionKey;
  moduleKey: ModuleKey;
  action: string;
  name: string;
  description: string;
  position: number;
}

export const PERMISSIONS: readonly PermissionDefinition[] = MODULES.flatMap((m, mi) =>
  m.actions.map((a, ai) => ({
    key: `${m.key}.${a.action}`,
    moduleKey: m.key,
    action: a.action,
    name: `${m.name}: ${a.name}`,
    description: a.description,
    position: mi * 10 + ai,
  })),
);

export const PERMISSION_KEYS = new Set<string>(PERMISSIONS.map((p) => p.key));

export function moduleOfPermission(key: string): ModuleKey {
  return key.slice(0, key.indexOf('.')) as ModuleKey;
}

const all = (m: ModuleKey) => PERMISSIONS.filter((p) => p.moduleKey === m).map((p) => p.key);
const view = (...ms: ModuleKey[]) => ms.map((m) => `${m}.view` as PermissionKey);
const ERP_MODULES = MODULES.filter((m) => m.category !== 'Administration').map((m) => m.key);

export type SystemRoleKey =
  | 'COMPANY_ADMIN'
  | 'PRODUCTION_MANAGER'
  | 'PRODUCTION_OPERATOR'
  | 'MAINTENANCE'
  | 'INVENTORY_MANAGER'
  | 'SALES_MANAGER'
  | 'PURCHASE_MANAGER'
  | 'ACCOUNTANT'
  | 'VIEWER';

export interface SystemRoleDefinition {
  key: SystemRoleKey;
  name: string;
  description: string;
  permissions: PermissionKey[];
}

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    key: 'COMPANY_ADMIN',
    name: 'Company Admin',
    description: 'Full access to the company, its settings, employees and module requests.',
    permissions: PERMISSIONS.map((p) => p.key),
  },
  {
    key: 'PRODUCTION_MANAGER',
    name: 'Production Manager',
    description: 'Runs production: machines, products, BOM and daily entries.',
    permissions: [
      ...view('dashboard', 'inventory', 'reports', 'operations'),
      'reports.export',
      'operations.manage',
      ...all('machines'),
      ...all('products'),
      ...all('production'),
      // Oversight and approval of maintenance (owner decision D10).
      ...all('maintenance'),
    ],
  },
  {
    key: 'PRODUCTION_OPERATOR',
    name: 'Production Operator',
    description: 'Records daily machine and product entries.',
    permissions: [
      ...view('dashboard', 'machines', 'products', 'inventory', 'production', 'maintenance'),
      'production.create',
      // Operators report machine problems and maintenance requests (owner decision D10).
      'maintenance.create',
    ],
  },
  {
    key: 'MAINTENANCE',
    name: 'Maintenance',
    description: 'Records and manages maintenance jobs; completed work is approved by a Production Manager.',
    permissions: [
      ...view('dashboard', 'machines', 'production', 'maintenance'),
      'maintenance.create',
      'maintenance.manage',
    ],
  },
  {
    key: 'INVENTORY_MANAGER',
    name: 'Inventory Manager',
    description: 'Materials, stock and goods receipt.',
    permissions: [
      ...view('dashboard', 'products', 'operations'),
      'operations.manage',
      ...all('reports'),
      ...all('inventory'),
      ...all('grn'),
      ...all('suppliers'),
    ],
  },
  {
    key: 'SALES_MANAGER',
    name: 'Sales Manager',
    description: 'Customers, orders, deliveries and invoices.',
    permissions: [
      ...view('dashboard', 'products', 'inventory', 'invoicing', 'reports', 'operations'),
      'reports.export',
      'operations.manage',
      ...all('customers'),
      ...all('sales'),
      'invoicing.create',
    ],
  },
  {
    key: 'PURCHASE_MANAGER',
    name: 'Purchase Manager',
    description: 'Suppliers, goods receipt and payables.',
    permissions: [
      ...view('dashboard', 'inventory', 'ledgers', 'reports', 'operations'),
      'reports.export',
      'operations.manage',
      ...all('suppliers'),
      ...all('grn'),
    ],
  },
  {
    key: 'ACCOUNTANT',
    name: 'Accountant',
    description: 'Ledgers, invoices and monthly finance.',
    permissions: [
      ...view('dashboard', 'sales', 'customers', 'suppliers', 'grn', 'inventory', 'production', 'products'),
      'operations.view',
      ...all('reports'),
      ...all('ledgers'),
      ...all('invoicing'),
      ...all('finance'),
    ],
  },
  {
    key: 'VIEWER',
    name: 'Viewer',
    description: 'Read-only access to every module the company has.',
    permissions: view(...ERP_MODULES),
  },
];

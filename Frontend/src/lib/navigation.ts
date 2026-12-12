import {
  Building, KeyRound, ScrollText, UserCog, PackageCheck,
  LayoutDashboard, LayoutGrid, ShoppingCart, Truck, ListChecks, CheckCheck, Users, Factory, Cog, Boxes,
  PackagePlus, Package, Archive, Box, Wrench, Hand, Building2, Handshake, Landmark, BookOpen, FileText,
  CalendarRange, Activity, Layers, ClipboardList, BarChart3, Sigma, ShieldCheck, Target, AlertTriangle, ListTodo, Compass, Crosshair, ClipboardCheck, Tags, ShieldAlert, TimerOff, Repeat, Link2, ClipboardPen, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  path: string;
  icon: LucideIcon;
  description: string;
  /** Extra words the search box should match. */
  keywords?: string;
  /** Where to add a new record from this page, if any. */
  createPath?: string;
  /** Permission needed to open it (module must be enabled for the company and the role must hold it). */
  permission?: string;
  /** Shown only to companies on the production run entry (D8 pilot / unified); legacy companies never see it. */
  runEntryOnly?: boolean;
}

/** What else decides visibility besides permissions. */
export interface NavOptions {
  /** The company records production with the run entry (pilot or unified mode). */
  runEntry?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { title: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, permission: 'dashboard.view', description: 'Live OEE, stock health, sales and alerts', keywords: 'home kpi' },
      { title: 'All modules', path: '/links', icon: LayoutGrid, description: 'Every screen in one place', keywords: 'links menu' },
    ],
  },
  {
    title: 'Intelligence',
    items: [
      { title: 'Reports', path: '/reports', icon: BarChart3, permission: 'reports.view', description: 'Production, quality, inventory, procurement, cost and sales reports', keywords: 'analytics oee kpi intelligence pareto profitability' },
      { title: 'KPI definitions', path: '/reports/kpis', icon: Sigma, permission: 'reports.view', description: 'Formula, inputs and aggregation of every KPI', keywords: 'formula metric registry' },
      { title: 'Data quality', path: '/reports/data-quality', icon: ShieldCheck, permission: 'reports.view', description: 'Checks on the records reports rely on', keywords: 'validation missing duplicate reconcile' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { title: 'Operations Intelligence', path: '/operations', icon: Target, permission: 'operations.view', description: 'Problems detected from your records, priorities and improvement results', keywords: 'opex lean continuous improvement problems kaizen' },
      { title: 'Problems', path: '/operations/problems', icon: AlertTriangle, permission: 'operations.view', description: 'Detected and validated operational problems with evidence', keywords: 'alerts deviations anomalies detection' },
      { title: 'Improvement register', path: '/operations/projects', icon: ListTodo, permission: 'operations.view', description: 'PDCA, DMAIC and A3 projects with baselines, targets and results', keywords: 'pdca dmaic a3 kaizen project rca fishbone raci' },
      { title: 'KPI targets', path: '/operations/targets', icon: Crosshair, permission: 'operations.view', description: 'Company targets per KPI, machine or product, against the last 30 days', keywords: 'goals balanced scorecard objectives' },
      { title: 'Pareto', path: '/operations/pareto', icon: BarChart3, permission: 'operations.view', description: 'Rank scrap, downtime, losses, variance and claims by where they happen', keywords: '80 20 abc ranking' },
      { title: 'Quality', path: '/operations/quality', icon: ClipboardCheck, permission: 'operations.view', description: 'Scrap p-chart with control limits and the defect check sheet', keywords: 'spc control chart p-chart western electric check sheet defects tally' },
      { title: 'FMEA', path: '/operations/fmea', icon: ShieldAlert, permission: 'operations.view', description: 'Failure modes, effects and causes rated by severity, occurrence and detection (traditional RPN)', keywords: 'fmea pfmea risk rpn severity occurrence detection failure mode' },
      { title: 'Poka-Yoke', path: '/operations/poka-yoke', icon: ShieldCheck, permission: 'operations.view', description: 'Mistake-proofing proposals, trials and verification', keywords: 'poka yoke mistake proofing error proofing device' },
      { title: 'SMED', path: '/operations/smed', icon: Repeat, permission: 'operations.view', description: 'Changeovers by machine and product transition: internal vs external time', keywords: 'smed changeover setup mould change quick die' },
      { title: '5S audits', path: '/operations/5s', icon: ClipboardList, permission: 'operations.view', description: 'Standard 5S checklist, audits by area and their trend', keywords: '5s sort shine standardise sustain seiri seiton seiso audit housekeeping' },
      { title: 'Framework readiness', path: '/operations/frameworks', icon: Compass, permission: 'operations.view', description: 'Which operational-excellence frameworks your data supports', keywords: 'tpm smed spc fmea vsm toc mrp kanban' },
    ],
  },
  {
    title: 'Sales',
    items: [
      { title: 'New order', path: '/ordermanagement', permission: 'sales.create', icon: ShoppingCart, description: 'Book a customer order with GST, delivery and advance', keywords: 'sales order create so' },
      { title: 'Deliveries & payments', path: '/orderupdate', permission: 'sales.edit', icon: Truck, description: 'Dispatch goods, record receipts and credit notes', keywords: 'dispatch update invoice payment' },
      { title: 'Orders in progress', path: '/in-progressorders', permission: 'sales.view', icon: ListChecks, description: 'Open orders, due dates and balances', keywords: 'open pending' },
      { title: 'Completed orders', path: '/completedorders', permission: 'sales.view', icon: CheckCheck, description: 'Delivered and cancelled orders', keywords: 'closed history' },
      { title: 'Customer insights', path: '/customerinsights', permission: 'sales.view', icon: Users, description: 'Top customers, retention and order history', keywords: 'churn analytics' },
    ],
  },
  {
    title: 'Production',
    items: [
      { title: 'Production run entry', path: '/production-runs', permission: 'production.create', runEntryOnly: true, icon: ClipboardPen, description: 'One entry per run: machine time, OEE, materials and finished stock together (pilot)', keywords: 'run shift unified entry oee stock d8' },
      { title: 'Production orders', path: '/production-orders', permission: 'production.view', runEntryOnly: true, icon: ClipboardList, description: 'What to make, by when, and how far each order is (pilot)', keywords: 'order plan schedule work order po release d8' },
      { title: 'Machine daily entry', path: '/production-entry', permission: 'production.create', icon: Factory, description: 'Shift times, output and scrap per machine — OEE calculated', keywords: 'oee shift daily entry' },
      { title: 'Product daily entry', path: '/productproduction-entry', permission: 'production.create', icon: Layers, description: 'Units made per product — consumes materials, adds stock', keywords: 'production output bom' },
      { title: 'Production records', path: '/production', permission: 'production.view', icon: Activity, description: 'History, OEE trend and machine comparison', keywords: 'analytics history report' },
      { title: 'Maintenance', path: '/maintenance', permission: 'maintenance.view', icon: Wrench, description: 'Breakdown reports, maintenance jobs, approval and machine release', keywords: 'tpm repair breakdown preventive pm mtbf mttr' },
      { title: 'Pilot readiness', path: '/production-readiness', permission: 'production.view', runEntryOnly: true, icon: ShieldCheck, description: 'The checks and Production Manager sign-off before unified production recording (D8)', keywords: 'pilot unified verification sign off readiness d8' },
      { title: 'Run links', path: '/run-links', permission: 'production.view', runEntryOnly: true, icon: Link2, description: 'Machine and product entries of the same run, and what needs review (D8)', keywords: 'link unmatched reconcile machine product entries d8' },
      { title: 'Defect types', path: '/defect-types', permission: 'production.view', icon: Tags, description: 'Defects operators can record against scrap and rework', keywords: 'short shot flash sink rejection reasons quality' },
      { title: 'Downtime reasons', path: '/downtime-reasons', permission: 'production.view', icon: TimerOff, description: 'Why machines stop: standard and company reasons', keywords: 'breakdown stop loss tpm reasons' },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { title: 'Stock overview', path: '/inventory', permission: 'inventory.view', icon: Boxes, description: 'Stock health, days of cover, reorder and EOQ', keywords: 'eoq reorder stock levels' },
      { title: 'Stock intake (GRN)', path: '/rawmaterialstock-entry', permission: 'grn.create', icon: PackagePlus, description: 'Receive material from a supplier — adds stock and a payable', keywords: 'grn receive purchase inward' },
      { title: 'Intake history', path: '/stock-intake', permission: 'grn.view', icon: ClipboardList, description: 'All goods received notes', keywords: 'grn list' },
      { title: 'Raw materials', path: '/rawmaterial', permission: 'inventory.view', icon: Archive, description: 'Resins and masterbatches', keywords: 'pet hdpe pp', createPath: '/rawmaterial-entry' },
      { title: 'Packaging materials', path: '/packaging', permission: 'inventory.view', icon: Package, description: 'Cartons and bags, and what they pack', keywords: 'carton bag', createPath: '/packaginrawmaterial-entry' },
    ],
  },
  {
    title: 'Masters',
    items: [
      { title: 'Products', path: '/products', permission: 'products.view', icon: Box, description: 'Preforms, caps and bottles with bill of materials and cost', keywords: 'bom sku', createPath: '/product-entry' },
      { title: 'Machines', path: '/machines', permission: 'machines.view', icon: Cog, description: 'Moulding machines, capacity and maintenance', keywords: 'equipment', createPath: '/machine-entry' },
      { title: 'Manual jobs', path: '/manualjobs', permission: 'products.view', icon: Hand, description: 'Inspection, packing and other manual steps', keywords: 'labour', createPath: '/manualjob-entry' },
      { title: 'Customers', path: '/businesscustomers', permission: 'customers.view', icon: Handshake, description: 'Business customers and payment terms', keywords: 'clients buyers', createPath: '/businesscustomer-entry' },
      { title: 'Suppliers', path: '/suppliers', permission: 'suppliers.view', icon: Building2, description: 'Vendors, GST and credit days', keywords: 'vendors', createPath: '/supplier-entry' },
    ],
  },
  {
    title: 'Finance',
    items: [
      { title: 'Financial dashboard', path: '/financialdashboard', permission: 'ledgers.view', icon: Landmark, description: 'Receivables, payables, aging and P&L', keywords: 'money cash' },
      { title: 'Ledgers', path: '/ledgermanagement', permission: 'ledgers.view', icon: BookOpen, description: 'Customer and supplier balances, record payments', keywords: 'sales purchase ledger receivable payable' },
      { title: 'Invoices', path: '/invoices', permission: 'invoicing.view', icon: FileText, description: 'Every tax invoice raised on delivery', keywords: 'bill gst' },
      { title: 'Monthly finance', path: '/finance', permission: 'finance.view', icon: CalendarRange, description: 'Month-end costs — P&L and break-even calculated', keywords: 'cost profit breakeven' },
    ],
  },
  {
    title: 'Company',
    items: [
      { title: 'Company settings', path: '/settings/company', icon: Building, description: 'Profile, GST, invoice numbering and preferences', keywords: 'gstin logo invoice prefix financial year', permission: 'settings.view' },
      { title: 'Modules', path: '/settings/modules', icon: PackageCheck, description: 'Modules your company has, and requests for more', keywords: 'subscription plan request', permission: 'settings.modules' },
      { title: 'Employees', path: '/settings/employees', icon: UserCog, description: 'Invite people, set roles, deactivate leavers', keywords: 'users team invite staff', permission: 'employees.view' },
      { title: 'Roles & permissions', path: '/settings/roles', icon: KeyRound, description: 'What each role can see and do', keywords: 'access rights rbac', permission: 'employees.view' },
      { title: 'Audit log', path: '/settings/audit', icon: ScrollText, description: 'Who changed what, and when', keywords: 'history activity log', permission: 'settings.audit' },
    ],
  },
];

/** Forms that are reachable from list pages and search, but not shown in the sidebar. */
export const CREATE_PAGES: NavItem[] = [
  { title: 'Add product', path: '/product-entry', permission: 'products.create', icon: Box, description: 'New preform, cap or bottle', keywords: 'create new product' },
  { title: 'Add machine', path: '/machine-entry', permission: 'machines.create', icon: Cog, description: 'Register a machine', keywords: 'create new machine' },
  { title: 'Add raw material', path: '/rawmaterial-entry', permission: 'inventory.create', icon: Archive, description: 'Resin, masterbatch or additive', keywords: 'create new material' },
  { title: 'Add packaging material', path: '/packaginrawmaterial-entry', permission: 'inventory.create', icon: Package, description: 'Carton, bag or film', keywords: 'create new packaging' },
  { title: 'Add customer', path: '/businesscustomer-entry', permission: 'customers.create', icon: Handshake, description: 'New business customer', keywords: 'create new customer' },
  { title: 'Add supplier', path: '/supplier-entry', permission: 'suppliers.create', icon: Building2, description: 'New vendor', keywords: 'create new supplier' },
  { title: 'Add manual job', path: '/manualjob-entry', permission: 'products.create', icon: Wrench, description: 'Inspection, packing or other manual step', keywords: 'create new job' },
];

export const ALL_PAGES: NavItem[] = [...NAV.flatMap((g) => g.items), ...CREATE_PAGES];

/** Navigation the current user may open (hidden items are also refused by the API). */
const shows = (i: NavItem, can: (permission: string) => boolean, opts: NavOptions) =>
  (!i.permission || can(i.permission)) && (!i.runEntryOnly || !!opts.runEntry);

export function visibleNav(can: (permission: string) => boolean, opts: NavOptions = {}): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => shows(i, can, opts)) })).filter((g) => g.items.length);
}

export const visiblePages = (can: (permission: string) => boolean, opts: NavOptions = {}) => ALL_PAGES.filter((p) => shows(p, can, opts));
export const visibleCreatePages = (can: (permission: string) => boolean) => CREATE_PAGES.filter((p) => !p.permission || can(p.permission));

/** Find the nav item + group for a pathname (used for breadcrumbs and the active state). */
export function findPage(pathname: string): { group?: NavGroup; item?: NavItem } {
  for (const group of NAV) {
    const item =
      group.items.find((i) => i.path === pathname || i.createPath === pathname.replace(/\/[a-f0-9]{24}$/, '')) ??
      (pathname.startsWith('/reports/') ? group.items.find((i) => i.path === '/reports') : undefined);
    if (item) return { group, item };
  }
  const create = CREATE_PAGES.find((c) => pathname.startsWith(c.path));
  if (create) {
    const group = NAV.find((g) => g.items.some((i) => i.createPath === create.path));
    return { group, item: create };
  }
  return {};
}

/** Permission needed to open `path` (from the navigation above), or undefined when none is declared. */
export function permissionForPath(path: string): string | undefined {
  const bare = path.split('?')[0];
  for (const g of NAV) for (const i of g.items) if (i.path === bare) return i.permission;
  return undefined;
}

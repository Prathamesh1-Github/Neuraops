import {
  LayoutDashboard, LayoutGrid, ShoppingCart, Truck, ListChecks, CheckCheck, Users, Factory, Cog, Boxes,
  PackagePlus, Package, Archive, Box, Wrench, Hand, Building2, Handshake, Landmark, BookOpen, FileText,
  CalendarRange, Activity, Layers, ClipboardList, type LucideIcon,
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
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { title: 'Dashboard', path: '/', icon: LayoutDashboard, description: 'Live OEE, stock health, sales and alerts', keywords: 'home kpi' },
      { title: 'All modules', path: '/links', icon: LayoutGrid, description: 'Every screen in one place', keywords: 'links menu' },
    ],
  },
  {
    title: 'Sales',
    items: [
      { title: 'New order', path: '/ordermanagement', icon: ShoppingCart, description: 'Book a customer order with GST, delivery and advance', keywords: 'sales order create so' },
      { title: 'Deliveries & payments', path: '/orderupdate', icon: Truck, description: 'Dispatch goods, record receipts and credit notes', keywords: 'dispatch update invoice payment' },
      { title: 'Orders in progress', path: '/in-progressorders', icon: ListChecks, description: 'Open orders, due dates and balances', keywords: 'open pending' },
      { title: 'Completed orders', path: '/completedorders', icon: CheckCheck, description: 'Delivered and cancelled orders', keywords: 'closed history' },
      { title: 'Customer insights', path: '/customerinsights', icon: Users, description: 'Top customers, retention and order history', keywords: 'churn analytics' },
    ],
  },
  {
    title: 'Production',
    items: [
      { title: 'Machine daily entry', path: '/production-entry', icon: Factory, description: 'Shift times, output and scrap per machine — OEE calculated', keywords: 'oee shift daily entry' },
      { title: 'Product daily entry', path: '/productproduction-entry', icon: Layers, description: 'Units made per product — consumes materials, adds stock', keywords: 'production output bom' },
      { title: 'Production records', path: '/production', icon: Activity, description: 'History, OEE trend and machine comparison', keywords: 'analytics history report' },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { title: 'Stock overview', path: '/inventory', icon: Boxes, description: 'Stock health, days of cover, reorder and EOQ', keywords: 'eoq reorder stock levels' },
      { title: 'Stock intake (GRN)', path: '/rawmaterialstock-entry', icon: PackagePlus, description: 'Receive material from a supplier — adds stock and a payable', keywords: 'grn receive purchase inward' },
      { title: 'Intake history', path: '/stock-intake', icon: ClipboardList, description: 'All goods received notes', keywords: 'grn list' },
      { title: 'Raw materials', path: '/rawmaterial', icon: Archive, description: 'Resins and masterbatches', keywords: 'pet hdpe pp', createPath: '/rawmaterial-entry' },
      { title: 'Packaging materials', path: '/packaging', icon: Package, description: 'Cartons and bags, and what they pack', keywords: 'carton bag', createPath: '/packaginrawmaterial-entry' },
    ],
  },
  {
    title: 'Masters',
    items: [
      { title: 'Products', path: '/products', icon: Box, description: 'Preforms, caps and bottles with bill of materials and cost', keywords: 'bom sku', createPath: '/product-entry' },
      { title: 'Machines', path: '/machines', icon: Cog, description: 'Moulding machines, capacity and maintenance', keywords: 'equipment', createPath: '/machine-entry' },
      { title: 'Manual jobs', path: '/manualjobs', icon: Hand, description: 'Inspection, packing and other manual steps', keywords: 'labour', createPath: '/manualjob-entry' },
      { title: 'Customers', path: '/businesscustomers', icon: Handshake, description: 'Business customers and payment terms', keywords: 'clients buyers', createPath: '/businesscustomer-entry' },
      { title: 'Suppliers', path: '/suppliers', icon: Building2, description: 'Vendors, GST and credit days', keywords: 'vendors', createPath: '/supplier-entry' },
    ],
  },
  {
    title: 'Finance',
    items: [
      { title: 'Financial dashboard', path: '/financialdashboard', icon: Landmark, description: 'Receivables, payables, aging and P&L', keywords: 'money cash' },
      { title: 'Ledgers', path: '/ledgermanagement', icon: BookOpen, description: 'Customer and supplier balances, record payments', keywords: 'sales purchase ledger receivable payable' },
      { title: 'Invoices', path: '/invoices', icon: FileText, description: 'Every tax invoice raised on delivery', keywords: 'bill gst' },
      { title: 'Monthly finance', path: '/finance', icon: CalendarRange, description: 'Month-end costs — P&L and break-even calculated', keywords: 'cost profit breakeven' },
    ],
  },
];

/** Forms that are reachable from list pages and search, but not shown in the sidebar. */
export const CREATE_PAGES: NavItem[] = [
  { title: 'Add product', path: '/product-entry', icon: Box, description: 'New preform, cap or bottle', keywords: 'create new product' },
  { title: 'Add machine', path: '/machine-entry', icon: Cog, description: 'Register a machine', keywords: 'create new machine' },
  { title: 'Add raw material', path: '/rawmaterial-entry', icon: Archive, description: 'Resin, masterbatch or additive', keywords: 'create new material' },
  { title: 'Add packaging material', path: '/packaginrawmaterial-entry', icon: Package, description: 'Carton, bag or film', keywords: 'create new packaging' },
  { title: 'Add customer', path: '/businesscustomer-entry', icon: Handshake, description: 'New business customer', keywords: 'create new customer' },
  { title: 'Add supplier', path: '/supplier-entry', icon: Building2, description: 'New vendor', keywords: 'create new supplier' },
  { title: 'Add manual job', path: '/manualjob-entry', icon: Wrench, description: 'Inspection, packing or other manual step', keywords: 'create new job' },
];

export const ALL_PAGES: NavItem[] = [...NAV.flatMap((g) => g.items), ...CREATE_PAGES];

/** Find the nav item + group for a pathname (used for breadcrumbs and the active state). */
export function findPage(pathname: string): { group?: NavGroup; item?: NavItem } {
  for (const group of NAV) {
    const item = group.items.find((i) => i.path === pathname || i.createPath === pathname.replace(/\/[a-f0-9]{24}$/, ''));
    if (item) return { group, item };
  }
  const create = CREATE_PAGES.find((c) => pathname.startsWith(c.path));
  if (create) {
    const group = NAV.find((g) => g.items.some((i) => i.createPath === create.path));
    return { group, item: create };
  }
  return {};
}

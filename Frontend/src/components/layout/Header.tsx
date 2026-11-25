import { Fragment } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, Menu, Moon, Plus, Search, Sun, Factory, ShoppingCart, PackagePlus, Layers, Truck, LogOut, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/components/theme-provider';
import { findPage, CREATE_PAGES, visibleCreatePages } from '@/lib/navigation';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { Alert } from './AppLayout';

const SEVERITY_DOT = { high: 'bg-destructive', medium: 'bg-warning', low: 'bg-primary' } as const;

export function Header({ onMenu, onSearch, alerts }: { onMenu: () => void; onSearch: () => void; alerts: Alert[] }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { group, item } = findPage(pathname);
  const auth = useAuth();
  const { can } = auth;
  const creates = visibleCreatePages(can);
  const daily = [
    { path: '/production-entry', label: 'Machine daily entry', icon: Factory, permission: 'production.create' },
    { path: '/productproduction-entry', label: 'Product daily entry', icon: Layers, permission: 'production.create' },
    { path: '/ordermanagement', label: 'Sales order', icon: ShoppingCart, permission: 'sales.create' },
    { path: '/orderupdate', label: 'Delivery or payment', icon: Truck, permission: 'sales.edit' },
    { path: '/rawmaterialstock-entry', label: 'Stock intake (GRN)', icon: PackagePlus, permission: 'grn.create' },
  ].filter((d) => can(d.permission));
  const initials = (auth.session?.user.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  // Breadcrumbs: Group › Page (› New / Edit for forms reached from a list)
  const crumbs: { label: string; to?: string }[] = [];
  if (group && group.title !== 'Overview') crumbs.push({ label: group.title });
  if (item) {
    const isForm = item.createPath && pathname.startsWith(item.createPath);
    const isCreateOnly = CREATE_PAGES.some((c) => c.path === item.path);
    if (isForm) {
      crumbs.push({ label: item.title, to: item.path });
      crumbs.push({ label: /[a-f0-9]{24}$/.test(pathname) ? 'Edit' : 'New' });
    } else if (!isCreateOnly) {
      crumbs.push({ label: item.title });
    }
  } else if (pathname.startsWith('/orders/')) {
    crumbs.push({ label: 'Sales' }, { label: 'Orders in progress', to: '/in-progressorders' }, { label: 'Order' });
  } else if (pathname.startsWith('/invoicedetails/')) {
    crumbs.push({ label: 'Finance' }, { label: 'Invoices', to: '/invoices' }, { label: 'Invoice' });
  } else {
    // Operations detail pages: Operations › list › record (e.g. an FMEA item, a project or its one-pager).
    const OPS_DETAIL: Array<[RegExp, string, string, string]> = [
      [/^\/operations\/problems\/[a-f0-9]{24}$/, 'Problems', '/operations/problems', 'Problem'],
      [/^\/operations\/projects\/[a-f0-9]{24}\/one-pager$/, 'Improvement register', '/operations/projects', 'One-pager'],
      [/^\/operations\/projects\/[a-f0-9]{24}$/, 'Improvement register', '/operations/projects', 'Project'],
      [/^\/operations\/fmea\/[a-f0-9]{24}$/, 'FMEA', '/operations/fmea', 'Item'],
      [/^\/operations\/poka-yoke\/[a-f0-9]{24}$/, 'Poka-Yoke', '/operations/poka-yoke', 'Proposal'],
      [/^\/maintenance\/[a-f0-9]{24}$/, 'Maintenance', '/maintenance', 'Job'],
      [/^\/production-orders\/[a-f0-9]{24}$/, 'Production orders', '/production-orders', 'Order'],
      [/^\/operations\/5s\/([a-f0-9]{24}|new)$/, '5S audits', '/operations/5s', 'Audit'],
    ];
    const hit = OPS_DETAIL.find(([re]) => re.test(pathname));
    if (hit) crumbs.push({ label: hit[2].startsWith('/operations') ? 'Operations' : 'Production' }, { label: hit[1], to: hit[2] }, { label: hit[3] });
  }

  const high = alerts.filter((a) => a.severity === 'high').length;

  return (
    <header className="sticky top-0 z-30 flex h-16 print:hidden items-center gap-3 border-b bg-background/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/75 md:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </Button>

      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
        {crumbs.length === 0 && <span className="font-medium">Dashboard</span>}
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            {c.to ? (
              <Link to={c.to} className="truncate text-muted-foreground hover:text-foreground">{c.label}</Link>
            ) : (
              <span className={cn('truncate', i === crumbs.length - 1 ? 'font-medium' : 'text-muted-foreground')}>{c.label}</span>
            )}
          </Fragment>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={onSearch}
          className="flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm text-muted-foreground shadow-sm hover:border-primary/40 hover:text-foreground"
        >
          <Search className="h-4 w-4" />
          <span className="hidden md:inline">Search pages</span>
          <kbd className="hidden rounded border bg-muted px-1.5 text-[11px] md:inline">⌘K</kbd>
        </button>

        {(daily.length > 0 || creates.length > 0) && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" className="h-9">
              <Plus className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">New</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {daily.length > 0 && <DropdownMenuLabel>Daily entries</DropdownMenuLabel>}
            {daily.map((d) => (
              <DropdownMenuItem key={d.path} onSelect={() => navigate(d.path)}><d.icon className="mr-2 h-4 w-4" />{d.label}</DropdownMenuItem>
            ))}
            {daily.length > 0 && creates.length > 0 && <DropdownMenuSeparator />}
            {creates.length > 0 && <DropdownMenuLabel>Master data</DropdownMenuLabel>}
            {creates.map((p) => (
              <DropdownMenuItem key={p.path} onSelect={() => navigate(p.path)}>
                <p.icon className="mr-2 h-4 w-4" />
                {p.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label={`Alerts (${alerts.length})`}>
              <Bell className="h-5 w-5" />
              {alerts.length > 0 && (
                <span className={cn('absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white', high ? 'bg-destructive' : 'bg-warning')}>
                  {alerts.length}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[340px] p-0">
            <div className="border-b px-3 py-2.5 text-sm font-semibold">Needs attention</div>
            <div className="scrollbar-thin max-h-[360px] overflow-y-auto">
              {alerts.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">All clear — nothing needs attention.</p>
              ) : (
                alerts.map((a, i) => (
                  <DropdownMenuItem key={i} onSelect={() => navigate(a.link)} className="items-start gap-2.5 rounded-none border-b px-3 py-2.5 last:border-0">
                    <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', SEVERITY_DOT[a.severity])} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium leading-snug">{a.title}</div>
                      <div className="text-xs text-muted-foreground">{a.detail}</div>
                    </div>
                  </DropdownMenuItem>
                ))
              )}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="ghost" size="icon" onClick={() => setTheme(isDark ? 'light' : 'dark')} aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>
          {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label="Account menu">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials}</span>
              <span className="hidden max-w-[140px] truncate text-left text-sm leading-tight xl:block">
                <span className="block truncate font-medium">{auth.session?.user.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{auth.company?.company.name}</span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="font-normal">
              <div className="truncate text-sm font-medium">{auth.session?.user.name}</div>
              <div className="truncate text-xs text-muted-foreground">{auth.session?.user.email}</div>
              {auth.company && (
                <div className="mt-1.5 truncate text-xs text-muted-foreground">
                  {auth.company.company.name} · {auth.company.role.name}
                </div>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/account')}><UserRound className="mr-2 h-4 w-4" />My account</DropdownMenuItem>
            <DropdownMenuItem
              onSelect={async () => {
                await auth.signOut();
                navigate('/login', { replace: true });
              }}
            >
              <LogOut className="mr-2 h-4 w-4" />Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

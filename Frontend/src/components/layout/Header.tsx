import { Fragment } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, Menu, Moon, Plus, Search, Sun, Factory, ShoppingCart, PackagePlus, Layers, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/components/theme-provider';
import { findPage, CREATE_PAGES } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import type { Alert } from './AppLayout';

const SEVERITY_DOT = { high: 'bg-destructive', medium: 'bg-warning', low: 'bg-primary' } as const;

export function Header({ onMenu, onSearch, alerts }: { onMenu: () => void; onSearch: () => void; alerts: Alert[] }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { group, item } = findPage(pathname);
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

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" className="h-9">
              <Plus className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">New</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel>Daily entries</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => navigate('/production-entry')}><Factory className="mr-2 h-4 w-4" />Machine daily entry</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/productproduction-entry')}><Layers className="mr-2 h-4 w-4" />Product daily entry</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/ordermanagement')}><ShoppingCart className="mr-2 h-4 w-4" />Sales order</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/orderupdate')}><Truck className="mr-2 h-4 w-4" />Delivery or payment</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/rawmaterialstock-entry')}><PackagePlus className="mr-2 h-4 w-4" />Stock intake (GRN)</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Master data</DropdownMenuLabel>
            {CREATE_PAGES.map((p) => (
              <DropdownMenuItem key={p.path} onSelect={() => navigate(p.path)}>
                <p.icon className="mr-2 h-4 w-4" />
                {p.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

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
      </div>
    </header>
  );
}

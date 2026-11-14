import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2, Inbox, LayoutDashboard, LogOut, Mail, Menu, Moon, PackageCheck, ScrollText, Settings, Sun, UserPlus, type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/common/ui';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/components/theme-provider';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

interface Item {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: 'requests';
}

const NAV: Array<{ title: string; items: Item[] }> = [
  { title: 'Overview', items: [{ to: '/super-admin', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  {
    title: 'Tenants',
    items: [
      { to: '/super-admin/companies', label: 'Companies', icon: Building2 },
      { to: '/super-admin/module-requests', label: 'Module requests', icon: Inbox, badge: 'requests' },
      { to: '/super-admin/invitations', label: 'Invitations', icon: UserPlus },
    ],
  },
  {
    title: 'Platform',
    items: [
      { to: '/super-admin/modules', label: 'Module catalogue', icon: PackageCheck },
      { to: '/super-admin/emails', label: 'Email delivery', icon: Mail },
      { to: '/super-admin/audit-logs', label: 'Audit log', icon: ScrollText },
      { to: '/super-admin/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function Nav({ pending, onNavigate }: { pending: number; onNavigate?: () => void }) {
  return (
    <nav aria-label="Platform" className="space-y-5">
      {NAV.map((g) => (
        <div key={g.title}>
          <div className="mb-1 px-3 text-xs font-medium text-sidebar-muted">{g.title}</div>
          <ul className="space-y-0.5">
            {g.items.map((i) => (
              <li key={i.to}>
                <NavLink
                  to={i.to}
                  end={i.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      isActive ? 'bg-sidebar-accent font-medium text-white' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-sidebar-active" aria-hidden />}
                      <i.icon className={cn('h-[18px] w-[18px]', isActive ? 'text-sidebar-active' : 'text-sidebar-muted')} />
                      <span className="flex-1 truncate">{i.label}</span>
                      {i.badge === 'requests' && pending > 0 && (
                        <span className="rounded-full bg-sidebar-active px-1.5 text-[11px] font-semibold text-sidebar" aria-label={`${pending} pending`}>
                          {pending}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-sidebar-active font-display text-lg font-bold text-sidebar">N</span>
      <div className="leading-tight">
        <div className="font-display text-[17px] font-semibold text-white">NeuraOps</div>
        <div className="text-[11px] text-sidebar-muted">Platform administration</div>
      </div>
    </div>
  );
}

/** Super Admin portal shell — separate from the company ERP layout. */
export function PlatformLayout() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { theme, setTheme } = useTheme();
  const [mobile, setMobile] = useState(false);
  const [pending, setPending] = useState(0);
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    api
      .get<{ total: number }>('/platform/module-requests?status=PENDING&pageSize=1')
      .then((r) => setPending(r.data.total))
      .catch(() => undefined);
  }, [pathname]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    setMobile(false);
  }, [pathname]);

  const signOut = async () => {
    await auth.signOut();
    navigate('/super-admin/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex h-16 items-center border-b border-sidebar-border px-4"><Brand /></div>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-2 py-4"><Nav pending={pending} /></div>
      </aside>
      <Sheet open={mobile} onOpenChange={setMobile}>
        <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center border-b border-sidebar-border px-4"><Brand /></div>
          <div className="px-2 py-4"><Nav pending={pending} onNavigate={() => setMobile(false)} /></div>
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </Button>
          <span className="rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-foreground">Super Admin</span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon" onClick={() => setTheme(isDark ? 'light' : 'dark')} aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>
              {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label="Account menu">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                    {(auth.session?.user.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                  <span className="hidden max-w-[160px] truncate text-sm font-medium md:block">{auth.session?.user.name}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="truncate text-sm font-medium">{auth.session?.user.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{auth.session?.user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={signOut}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-6 lg:px-8">
          <Suspense fallback={<LoadingState className="mt-16" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

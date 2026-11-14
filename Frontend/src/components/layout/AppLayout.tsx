import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Sidebar, SidebarNav, Logo } from './Sidebar';
import { Header } from './Header';
import { CommandMenu } from './CommandMenu';

export interface Alert {
  type: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  link: string;
}

const COLLAPSE_KEY = 'neuraops:sidebar-collapsed';

export function AppLayout() {
  const { pathname } = useLocation();
  const { can } = useAuth();
  const canSeeAlerts = can('dashboard.view');
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });

  const lastLoad = useRef(0);
  const loadAlerts = useCallback(async (force = false) => {
    // At most every 30 s on navigation; the interval below forces a refresh.
    if (!canSeeAlerts) return;
    if (!force && Date.now() - lastLoad.current < 30000) return;
    lastLoad.current = Date.now();
    try {
      const { data } = await api.get('/dashboard/summary');
      setAlerts(data.alerts ?? []);
    } catch {
      /* the header simply shows no alerts if the API is down */
    }
  }, [canSeeAlerts]);

  // Refresh alerts on navigation (data may have changed) and every 2 minutes.
  useEffect(() => {
    loadAlerts();
  }, [pathname, loadAlerts]);
  useEffect(() => {
    const t = window.setInterval(() => loadAlerts(true), 120000);
    return () => window.clearInterval(t);
  }, [loadAlerts]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    setMobileOpen(false);
  }, [pathname]);

  return (
    <div className="flex min-h-screen bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggle} />

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center border-b border-sidebar-border px-4">
            <Logo collapsed={false} />
          </div>
          <div className="scrollbar-thin h-[calc(100vh-4rem)] overflow-y-auto px-2 py-4">
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setMobileOpen(true)} onSearch={() => setSearchOpen(true)} alerts={alerts} />
        <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-6 lg:px-8 print:p-0">
          <Outlet />
        </main>
      </div>

      <CommandMenu open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

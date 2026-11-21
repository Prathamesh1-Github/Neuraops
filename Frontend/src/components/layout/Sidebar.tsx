import { NavLink, useLocation } from 'react-router-dom';
import { PanelLeftClose, PanelLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { visibleNav, findPage } from '@/lib/navigation';
import { useAuth } from '@/lib/auth';
import { useRunEntryEnabled } from '@/hooks/useRecordingMode';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

function Logo({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', collapsed && 'justify-center')}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-active font-display text-lg font-bold text-sidebar">N</span>
      {!collapsed && (
        <div className="leading-tight">
          <div className="font-display text-[17px] font-semibold text-white">NeuraOps</div>
          <div className="text-[11px] text-sidebar-muted">Plastics plant ERP</div>
        </div>
      )}
    </div>
  );
}

export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const { can } = useAuth();
  const runEntry = useRunEntryEnabled();
  const current = findPage(pathname).item;

  return (
    <TooltipProvider delayDuration={0}>
      <nav aria-label="Main" className="space-y-5">
        {visibleNav(can, { runEntry }).map((group) => (
          <div key={group.title}>
            {!collapsed ? (
              <div className="mb-1 px-3 text-xs font-medium text-sidebar-muted">{group.title}</div>
            ) : (
              <div className="mx-3 mb-2 border-t border-sidebar-border" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = current?.path === item.path || (item.path !== '/' && pathname.startsWith(item.path + '/'));
                const link = (
                  <NavLink
                    to={item.path}
                    end
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      collapsed && 'justify-center px-0',
                      active
                        ? 'bg-sidebar-accent font-medium text-white'
                        : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white'
                    )}
                  >
                    {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-sidebar-active" aria-hidden />}
                    <item.icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-sidebar-active' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                    {!collapsed && <span className="truncate">{item.title}</span>}
                  </NavLink>
                );
                return (
                  <li key={item.path}>
                    {collapsed ? (
                      <Tooltip>
                        <TooltipTrigger asChild>{link}</TooltipTrigger>
                        <TooltipContent side="right">{item.title}</TooltipContent>
                      </Tooltip>
                    ) : (
                      link
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </TooltipProvider>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-screen shrink-0 flex-col print:!hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[68px]' : 'w-64'
      )}
    >
      <div className={cn('flex h-16 items-center border-b border-sidebar-border px-4', collapsed && 'px-0 justify-center')}>
        <Logo collapsed={collapsed} />
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto px-2 py-4">
        <SidebarNav collapsed={collapsed} />
      </div>
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'flex h-11 items-center gap-2 border-t border-sidebar-border px-4 text-xs text-sidebar-muted hover:text-white',
          collapsed && 'justify-center px-0'
        )}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {collapsed ? <PanelLeft className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse</>}
      </button>
    </aside>
  );
}

export { Logo };

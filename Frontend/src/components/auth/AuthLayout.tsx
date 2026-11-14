import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Factory, Gauge, ShieldCheck, Boxes } from 'lucide-react';
import { cn } from '@/lib/utils';

const POINTS = [
  { icon: Gauge, title: 'Live OEE', text: 'Availability, performance and quality per machine, every shift.' },
  { icon: Boxes, title: 'Stock that moves itself', text: 'Bills of materials consume resin, preforms and cartons as you produce.' },
  { icon: ShieldCheck, title: 'Your data stays yours', text: 'Every company is isolated — down to the database row.' },
];

/**
 * Split-screen layout for sign-in and account pages: brand panel (resin teal, the sidebar colour)
 * on wide screens, the form card on the right. Collapses to the card alone on phones.
 */
export function AuthLayout({ children, variant = 'company', wide }: { children: ReactNode; variant?: 'company' | 'platform'; wide?: boolean }) {
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="relative hidden w-[44%] max-w-[620px] shrink-0 flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border-[40px] border-sidebar-accent/60" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full border-[56px] border-sidebar-accent/40" />
        <Link to={variant === 'platform' ? '/super-admin/login' : '/login'} className="relative flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-sidebar-active font-display text-lg font-bold text-sidebar">N</span>
          <span className="font-display text-xl font-semibold text-white">NeuraOps</span>
          {variant === 'platform' && <span className="rounded bg-sidebar-accent px-2 py-0.5 text-xs font-medium text-sidebar-active">Platform</span>}
        </Link>
        <div className="relative space-y-8">
          <div>
            <h2 className="font-display text-[32px] font-semibold leading-tight text-white">
              {variant === 'platform' ? 'Run the NeuraOps platform.' : 'The ERP that runs the moulding floor.'}
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-sidebar-muted">
              {variant === 'platform'
                ? 'Onboard manufacturers, decide which modules they get, and keep every tenant isolated and audited.'
                : 'Production, stock, sales, GST invoicing and finance for preform, closure and bottle plants — in one place.'}
            </p>
          </div>
          <ul className="space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-accent text-sidebar-active">
                  <p.icon className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <div className="text-sm font-medium text-white">{p.title}</div>
                  <div className="text-sm text-sidebar-muted">{p.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-sidebar-muted">
          <Factory className="h-3.5 w-3.5" /> Built for PET preforms, closures and bottles.
        </p>
      </aside>
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className={cn('w-full', wide ? 'max-w-lg' : 'max-w-[400px]')}>
          <Link to="/login" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary font-display text-lg font-bold text-primary-foreground">N</span>
            <span className="font-display text-lg font-semibold">NeuraOps</span>
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}

export function AuthHeading({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="mb-7">
      <h1 className="font-display text-[26px] font-semibold tracking-tight">{title}</h1>
      {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
    </div>
  );
}

/** Result screen (success, expired link, etc.) with an icon tile. */
export function AuthMessage({ icon: Icon, tone = 'primary', title, children, action }: {
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'primary' | 'success' | 'warning' | 'destructive';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const tones = {
    primary: 'bg-accent text-accent-foreground',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/15 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
  };
  return (
    <div role="status">
      <span className={cn('mb-5 flex h-12 w-12 items-center justify-center rounded-xl', tones[tone])}>
        <Icon className="h-6 w-6" />
      </span>
      <h1 className="font-display text-[24px] font-semibold tracking-tight">{title}</h1>
      {children && <div className="mt-2 space-y-2 text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-7">{action}</div>}
    </div>
  );
}

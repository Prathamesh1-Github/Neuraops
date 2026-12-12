import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Ban, Loader2, LockKeyhole, PackageX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/ui';
import { UnderConstruction } from '@/components/common/UnderConstruction';
import { denialReason, firstAllowedPath, useAuth } from '@/lib/auth';
import { ALL_PAGES } from '@/lib/navigation';
import { moduleOf } from '@/lib/session';
import { AuthLayout, AuthMessage } from './AuthLayout';

export function FullScreenLoader({ label = 'Loading NeuraOps…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        {label}
      </div>
    </div>
  );
}

const BLOCKED_TITLES: Record<string, string> = {
  COMPANY_SUSPENDED: 'Your company’s access is suspended',
  COMPANY_ARCHIVED: 'This company has been closed',
  COMPANY_NOT_ACTIVE: 'Your company is not set up yet',
  ACCOUNT_SUSPENDED: 'Your account is suspended',
  ACCOUNT_DEACTIVATED: 'Your account has been deactivated',
  EMAIL_NOT_VERIFIED: 'Confirm your email address',
  NO_COMPANY: 'Your account has no company',
};

/** Shown when the account or company can no longer use NeuraOps. Data is kept; nothing else is reachable. */
export function BlockedScreen() {
  const { blocked, signOut } = useAuth();
  const code = blocked?.code ?? '';
  return (
    <AuthLayout>
      <AuthMessage
        icon={Ban}
        tone="destructive"
        title={BLOCKED_TITLES[code] ?? 'Access is not available'}
        action={
          <Button variant="outline" onClick={() => signOut()}>
            Sign out
          </Button>
        }
      >
        <p>{blocked?.message}</p>
        <p>
          {code.startsWith('COMPANY')
            ? 'No data has been deleted. Access returns as soon as the NeuraOps team reactivates the company.'
            : 'Contact your Company Admin if you think this is a mistake.'}
        </p>
      </AuthMessage>
    </AuthLayout>
  );
}

/** Company ERP area: signed-in company users only. Super Admins go to their portal; onboarding admins to /onboarding. */
export function RequireCompany({ children, allowOnboarding }: { children: ReactNode; allowOnboarding?: boolean }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <FullScreenLoader />;
  if (auth.status === 'blocked') return <BlockedScreen />;
  if (auth.status === 'signed-out') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (auth.session?.scope === 'platform') return <Navigate to="/super-admin" replace />;
  if (auth.company?.company.status === 'ONBOARDING' && !allowOnboarding) return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}

/** Super Admin portal: platform sessions only. Company users are sent to their own home. */
export function RequirePlatform({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <FullScreenLoader />;
  if (auth.status === 'blocked') return <BlockedScreen />;
  if (auth.status === 'signed-out') return <Navigate to="/super-admin/login" replace state={{ from: location.pathname + location.search }} />;
  if (auth.session?.scope !== 'platform') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Sign-in pages: already signed in → go home. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <FullScreenLoader />;
  if (auth.status === 'signed-in') return <Navigate to={auth.session?.scope === 'platform' ? '/super-admin' : '/'} replace />;
  return <>{children}</>;
}

/** `/` for company users: the dashboard, or the first page they are allowed to open. */
export function CompanyHome() {
  const auth = useAuth();
  return <Navigate to={firstAllowedPath(auth, ALL_PAGES)} replace />;
}

/**
 * Page-level check, so typing a URL shows a clear explanation instead of a broken page.
 * Not a security boundary: the API refuses the same requests.
 */
export function Allowed({ permission, children }: { permission: string; children: ReactNode }) {
  const auth = useAuth();
  const reason = denialReason(auth, permission);
  if (!reason) return <>{children}</>;
  if (auth.company?.company.status === 'ONBOARDING') return <Navigate to="/onboarding" replace />;
  const m = auth.module(moduleOf(permission));
  // Not offered by this release: the same answer for every company and role (the API refuses MODULE_NOT_RELEASED).
  if (m && m.release && !m.release.available) return <UnderConstruction name={m.name} planned={m.release.planned} />;
  if (reason === 'module') {
    const why =
      m?.status === 'SUSPENDED'
        ? 'Access to this module is suspended for your company.'
        : m?.blockedBy.length
          ? `It needs ${m.blockedBy.map((b) => auth.module(b)?.name ?? b).join(', ')}, which is not enabled.`
          : m?.status === 'PENDING'
            ? 'Your request for it is waiting for approval.'
            : 'Your company does not have this module yet.';
    return (
      <EmptyState
        className="mt-16"
        icon={PackageX}
        title={`${m?.name ?? 'This module'} is not enabled`}
        description={why}
        action={
          auth.can('settings.modules') ? (
            <Button asChild>
              <Link to="/settings/modules">See modules</Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link to="/">Back to start</Link>
            </Button>
          )
        }
      />
    );
  }
  return (
    <EmptyState
      className="mt-16"
      icon={LockKeyhole}
      title="You don’t have access to this page"
      description={`Your role (${auth.company?.role.name ?? '—'}) does not include this. Ask your Company Admin if you need it.`}
      action={
        <Button asChild variant="outline">
          <Link to="/">Back to start</Link>
        </Button>
      }
    />
  );
}

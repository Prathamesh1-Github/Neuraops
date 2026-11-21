import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, authEvents, refreshAccessToken, setAccessToken, type BlockedDetail } from './api';
import { clearUserDrafts, setDraftScope } from '@/hooks/useDraftForm';
import { clearUserPending } from '@/lib/pendingSubmission';
import { moduleOf, type CompanySession, type ModuleKey, type ModuleView, type Session } from './session';

type Status = 'loading' | 'signed-out' | 'signed-in' | 'blocked';

interface AuthState {
  status: Status;
  session: Session | null;
  blocked: BlockedDetail | null;
  /** Why the user was signed out (e.g. session expired), shown on the login page. */
  notice: string | null;
}

export interface SignInResult {
  home: string;
  scope: 'company' | 'platform';
}

interface AuthContextValue extends AuthState {
  signIn: (portal: 'company' | 'platform', email: string, password: string, rememberMe: boolean) => Promise<SignInResult>;
  /** Use a token issued by another flow (invitation acceptance). */
  adoptToken: (accessToken: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Reload permissions and module statuses (after a module request, role change…). */
  reload: () => Promise<void>;
  clearNotice: () => void;
  company: CompanySession | null;
  can: (permission: string) => boolean;
  module: (key: ModuleKey) => ModuleView | undefined;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null, blocked: null, notice: null });
  const mounted = useRef(true);

  const loadMe = useCallback(async () => {
    try {
      const { data } = await api.get<Session>('/auth/me');
      setDraftScope(data.user.id);
      if (mounted.current) setState({ status: 'signed-in', session: data, blocked: null, notice: null });
    } catch {
      // A blocking 403 dispatches 'blocked'; anything else means signed out.
      if (mounted.current) setState((s) => (s.status === 'blocked' ? s : { ...s, status: 'signed-out', session: null }));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      const token = await refreshAccessToken();
      if (token) await loadMe();
      else setState((s) => (s.status === 'blocked' ? s : { status: 'signed-out', session: null, blocked: null, notice: null }));
    })();
    const onSignedOut = (e: Event) => {
      const code = (e as CustomEvent<{ code?: string }>).detail?.code;
      setAccessToken(null);
      setState({
        status: 'signed-out',
        session: null,
        blocked: null,
        notice: code === 'SESSION_REVOKED' ? 'You were signed out. Sign in again.' : 'Your session ended. Sign in again.',
      });
    };
    const onBlocked = (e: Event) => {
      const detail = (e as CustomEvent<BlockedDetail>).detail;
      setState((s) => ({ ...s, status: 'blocked', blocked: detail }));
    };
    authEvents.addEventListener('signed-out', onSignedOut);
    authEvents.addEventListener('blocked', onBlocked);
    return () => {
      mounted.current = false;
      authEvents.removeEventListener('signed-out', onSignedOut);
      authEvents.removeEventListener('blocked', onBlocked);
    };
  }, [loadMe]);

  const signIn = useCallback(
    async (portal: 'company' | 'platform', email: string, password: string, rememberMe: boolean) => {
      const { data } = await api.post<{ accessToken: string; home: string; scope: 'company' | 'platform' }>(
        portal === 'platform' ? '/auth/platform/login' : '/auth/login',
        { email, password, rememberMe },
      );
      setAccessToken(data.accessToken);
      await loadMe();
      return { home: data.home, scope: data.scope };
    },
    [loadMe],
  );

  const adoptToken = useCallback(
    async (token: string) => {
      setAccessToken(token);
      await loadMe();
    },
    [loadMe],
  );

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout', {}, { headers: { 'X-NeuraOps-CSRF': '1' } });
    } catch {
      /* the session is cleared locally either way */
    }
    setAccessToken(null);
    setState((s) => {
      // Shared plant PCs: leave nothing of this user's unsaved work behind.
      if (s.session) {
        clearUserDrafts(s.session.user.id);
        clearUserPending(s.session.user.id);
      }
      return { status: 'signed-out', session: null, blocked: null, notice: null };
    });
    setDraftScope(null);
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const company = state.session?.scope === 'company' ? state.session : null;
    // While onboarding, only company administration is usable (the API enforces the same).
    const onboarding = company?.company.status === 'ONBOARDING';
    const permissions = new Set(
      (company?.permissions ?? []).filter((p) => !onboarding || p.startsWith('settings.') || p.startsWith('employees.')),
    );
    return {
      ...state,
      signIn,
      adoptToken,
      signOut,
      reload: loadMe,
      clearNotice: () => setState((s) => ({ ...s, notice: null })),
      company,
      can: (p: string) => permissions.has(p),
      module: (key: ModuleKey) => company?.modules.find((m) => m.key === key),
    };
  }, [state, signIn, adoptToken, signOut, loadMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

/** Why a permission is not usable: the module is not enabled for the company, or the role lacks it. */
export function denialReason(auth: AuthContextValue, permission: string): 'module' | 'permission' | null {
  if (auth.can(permission)) return null;
  const m = auth.module(moduleOf(permission));
  return !m || !m.effective ? 'module' : 'permission';
}

/** First page a company user may open: the dashboard, or the first permitted page. */
export function firstAllowedPath(auth: AuthContextValue, candidates: Array<{ path: string; permission?: string }>): string {
  if (auth.company?.company.status === 'ONBOARDING') return '/onboarding';
  if (auth.can('dashboard.view')) return '/dashboard';
  return candidates.find((c) => c.permission && auth.can(c.permission))?.path ?? '/account';
}

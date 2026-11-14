import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, Loader2, MailCheck, ShieldX, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { AuthHeading, AuthLayout, AuthMessage } from '@/components/auth/AuthLayout';
import { FormRow, PasswordInput, PasswordStrength, passwordProblem, useFieldId } from '@/components/auth/PasswordFields';
import { api, errorCode, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-5 flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function Notice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="mb-5 flex gap-2.5 rounded-md border border-primary/25 bg-accent px-3 py-2.5 text-sm text-accent-foreground">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function SubmitButton({ busy, children, className }: { busy: boolean; children: React.ReactNode; className?: string }) {
  return (
    <Button type="submit" className={className ?? 'h-10 w-full'} disabled={busy} aria-busy={busy}>
      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {children}
    </Button>
  );
}

/* ────────────────────────── Sign in ────────────────────────── */

/** `/login` (Company Admins and employees) and `/super-admin/login` (Super Admins). */
export function LoginPage({ portal }: { portal: 'company' | 'platform' }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const emailId = useFieldId('email');
  const passwordId = useFieldId('password');
  const platform = portal === 'platform';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!EMAIL.test(email.trim())) next.email = 'Enter the email address you were invited with';
    if (!password) next.password = 'Enter your password';
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError(null);
    setCode(undefined);
    auth.clearNotice();
    try {
      const result = await auth.signIn(portal, email.trim(), password, remember);
      // Only return to a page of the same portal.
      const back = from && (platform ? from.startsWith('/super-admin') : !from.startsWith('/super-admin')) ? from : null;
      navigate(back ?? (result.scope === 'platform' ? '/super-admin' : result.home === '/onboarding' ? '/onboarding' : '/'), { replace: true });
    } catch (err) {
      setCode(errorCode(err));
      setError(errorMessage(err));
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    await api.post('/auth/email/resend', { email: email.trim() }).catch(() => undefined);
    setResent(true);
  };

  return (
    <AuthLayout variant={portal}>
      <AuthHeading
        title={platform ? 'Super Admin sign in' : 'Sign in to NeuraOps'}
        description={platform ? 'For the NeuraOps platform team only.' : 'Company Admins and employees sign in here.'}
      />
      <Notice message={auth.notice} />
      <FormError message={error} />
      {code === 'EMAIL_NOT_VERIFIED' && (
        <div className="-mt-3 mb-5 text-sm">
          {resent ? (
            <span className="text-muted-foreground">If the account needs confirming, a new link is on its way.</span>
          ) : (
            <button type="button" className="font-medium text-primary hover:underline" onClick={resendVerification}>
              Send a new confirmation link
            </button>
          )}
        </div>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormRow label="Email" htmlFor={emailId} error={errors.email}>
          <Input
            id={emailId}
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? `${emailId}-error` : undefined}
            className={errors.email ? 'border-destructive' : undefined}
          />
        </FormRow>
        <FormRow
          label="Password"
          htmlFor={passwordId}
          error={errors.password}
          aside={
            <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">
              Forgot password?
            </Link>
          }
        >
          <PasswordInput
            id={passwordId}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            invalid={!!errors.password}
            aria-describedby={errors.password ? `${passwordId}-error` : undefined}
          />
        </FormRow>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
          Keep me signed in for 30 days
        </label>
        <SubmitButton busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</SubmitButton>
      </form>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        {platform ? (
          <Link to="/login" className="hover:text-foreground">
            Company sign in
          </Link>
        ) : (
          <>
            Invited by your company?{' '}
            <Link to="/accept-invitation" className="font-medium text-primary hover:underline">
              Accept your invitation
            </Link>
          </>
        )}
      </p>
    </AuthLayout>
  );
}

/* ────────────────────────── Forgot password ────────────────────────── */

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const emailId = useFieldId('email');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) {
      setFieldError('Enter a valid email address');
      return;
    }
    setFieldError(undefined);
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post<{ message: string }>('/auth/password/forgot', { email: email.trim() });
      setSent(data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout>
        <AuthMessage
          icon={MailCheck}
          tone="success"
          title="Check your email"
          action={
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/login">Back to sign in</Link>
              </Button>
              <Button variant="ghost" onClick={() => setSent(null)}>
                Use another email
              </Button>
            </div>
          }
        >
          <p>{sent}</p>
          <p>Didn’t get it? Check spam, or try again in a minute.</p>
        </AuthMessage>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <AuthHeading title="Reset your password" description="Enter your account email. We’ll send a link to choose a new password." />
      <FormError message={error} />
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormRow label="Email" htmlFor={emailId} error={fieldError}>
          <Input id={emailId} type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!fieldError} />
        </FormRow>
        <SubmitButton busy={busy}>Send reset link</SubmitButton>
      </form>
      <Link to="/login" className="mt-8 flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>
    </AuthLayout>
  );
}

/* ────────────────────────── Shared: link-based pages ────────────────────────── */

type LinkState<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; code?: string; message: string };

function useTokenLookup<T>(path: string | null) {
  const [state, setState] = useState<LinkState<T>>({ kind: 'loading' });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    api
      .get<T>(path)
      .then((r) => alive && setState({ kind: 'ready', data: r.data }))
      .catch((e: unknown) => alive && setState({ kind: 'error', code: errorCode(e), message: errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, [path]);
  return state;
}

function LinkProblem({ code, message, what, retry }: { code?: string; message: string; what: string; retry: React.ReactNode }) {
  const expired = code?.endsWith('EXPIRED');
  const used = code === 'TOKEN_USED' || code === 'INVITATION_ACCEPTED';
  return (
    <AuthLayout>
      <AuthMessage
        icon={expired ? Clock : ShieldX}
        tone={expired ? 'warning' : 'destructive'}
        title={expired ? `This ${what} has expired` : used ? `This ${what} was already used` : `This ${what} doesn’t work`}
        action={retry}
      >
        <p>{message}</p>
      </AuthMessage>
    </AuthLayout>
  );
}

function NewPasswordFields({ email, password, setPassword, confirm, setConfirm, errors }: {
  email?: string;
  password: string;
  setPassword: (v: string) => void;
  confirm: string;
  setConfirm: (v: string) => void;
  errors: Record<string, string | undefined>;
}) {
  const pId = useFieldId('password');
  const cId = useFieldId('confirm');
  return (
    <>
      <FormRow label="New password" htmlFor={pId} error={errors.password}>
        <PasswordInput id={pId} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
        <PasswordStrength password={password} email={email} />
      </FormRow>
      <FormRow label="Confirm password" htmlFor={cId} error={errors.confirm}>
        <PasswordInput id={cId} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} />
      </FormRow>
    </>
  );
}

function checkNewPassword(password: string, confirm: string, email?: string) {
  const errors: Record<string, string> = {};
  const p = passwordProblem(password, email);
  if (p) errors.password = p;
  if (!confirm) errors.confirm = 'Type the password again';
  else if (confirm !== password) errors.confirm = 'The passwords don’t match';
  return errors;
}

/* ────────────────────────── Reset password ────────────────────────── */

export function ResetPasswordPage() {
  const { token = '' } = useParams();
  const lookup = useTokenLookup<{ email: string; expiresAt: string }>(`/auth/password/reset/${encodeURIComponent(token)}`);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (lookup.kind === 'loading') return <AuthLayout><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking your link…</p></AuthLayout>;
  if (lookup.kind === 'error') {
    return <LinkProblem code={lookup.code} message={lookup.message} what="reset link" retry={<Button asChild><Link to="/forgot-password">Request a new link</Link></Button>} />;
  }
  const email = lookup.data.email;

  if (done) {
    return (
      <AuthLayout>
        <AuthMessage icon={CheckCircle2} tone="success" title="Password changed" action={<Button asChild><Link to="/login">Sign in</Link></Button>}>
          <p>You can sign in with your new password. Every other session was signed out.</p>
          <p>
            Super Admin? <Link to="/super-admin/login" className="font-medium text-primary hover:underline">Sign in to the platform</Link>.
          </p>
        </AuthMessage>
      </AuthLayout>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = checkNewPassword(password, confirm, email);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/password/reset', { token, password });
      setDone(true);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeading title="Choose a new password" description={<>For <span className="font-medium text-foreground">{email}</span></>} />
      <FormError message={error} />
      <form onSubmit={submit} noValidate className="space-y-4">
        <NewPasswordFields email={email} password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} errors={errors} />
        <SubmitButton busy={busy}>Change password</SubmitButton>
      </form>
    </AuthLayout>
  );
}

/* ────────────────────────── Accept invitation ────────────────────────── */

interface InvitationInfo {
  kind: 'COMPANY_ADMIN' | 'EMPLOYEE';
  email: string;
  name: string;
  company: { name: string };
  role: { name: string };
  expiresAt: string;
  requiresTerms: boolean;
}

/** `/accept-invitation` without a token: paste the link from the email. */
export function AcceptInvitationStart() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const id = useFieldId('link');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = value.trim().split('/accept-invitation/').pop()?.split(/[?#\s]/)[0] ?? '';
    if (token.length < 20) {
      setError('Paste the full link from your invitation email');
      return;
    }
    navigate(`/accept-invitation/${token}`);
  };
  return (
    <AuthLayout>
      <AuthHeading title="Accept your invitation" description="Open the link in your invitation email, or paste it here." />
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormRow label="Invitation link" htmlFor={id} error={error}>
          <Input id={id} value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…/accept-invitation/…" aria-invalid={!!error} />
        </FormRow>
        <Button type="submit" className="h-10 w-full">Continue</Button>
      </form>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already set up? <Link to="/login" className="font-medium text-primary hover:underline">Sign in</Link>
      </p>
    </AuthLayout>
  );
}

export function AcceptInvitationPage() {
  const { token = '' } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const lookup = useTokenLookup<InvitationInfo>(`/auth/invitations/${encodeURIComponent(token)}`);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const nameId = useFieldId('name');

  useEffect(() => {
    if (lookup.kind === 'ready') setName(lookup.data.name);
  }, [lookup]);

  if (lookup.kind === 'loading') return <AuthLayout><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Opening your invitation…</p></AuthLayout>;
  if (lookup.kind === 'error') {
    return (
      <LinkProblem
        code={lookup.code}
        message={lookup.message}
        what="invitation"
        retry={
          lookup.code === 'INVITATION_ACCEPTED' ? (
            <Button asChild><Link to="/login">Sign in</Link></Button>
          ) : (
            <p className="text-sm text-muted-foreground">Ask the person who invited you to send a new invitation.</p>
          )
        }
      />
    );
  }
  const inv = lookup.data;
  const isAdmin = inv.kind === 'COMPANY_ADMIN';

  if (pendingMessage) {
    return (
      <AuthLayout>
        <AuthMessage icon={CheckCircle2} tone="success" title="Your account is ready" action={<Button asChild variant="outline"><Link to="/login">Go to sign in</Link></Button>}>
          <p>{pendingMessage}</p>
        </AuthMessage>
      </AuthLayout>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = checkNewPassword(password, confirm, inv.email);
    if (!name.trim()) next.name = 'Enter your name';
    if (inv.requiresTerms && !terms) next.acceptTerms = 'Accept the terms of service to continue';
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post<{ signedIn: boolean; accessToken?: string; home: string; message?: string }>('/auth/invitations/accept', {
        token,
        name: name.trim(),
        password,
        acceptTerms: inv.requiresTerms ? terms : undefined,
      });
      if (data.signedIn && data.accessToken) {
        await auth.adoptToken(data.accessToken);
        navigate(data.home === '/onboarding' ? '/onboarding' : '/', { replace: true });
      } else {
        setPendingMessage(data.message ?? 'You can sign in once your company is active.');
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout wide>
      <div className="mb-6 flex items-center gap-3 rounded-lg border bg-card p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <UserPlus className="h-5 w-5" />
        </span>
        <div className="min-w-0 text-sm">
          <div className="font-medium">{inv.company.name}</div>
          <div className="text-muted-foreground">
            {isAdmin ? 'You are invited as Company Admin' : `You are invited as ${inv.role.name}`} · expires{' '}
            {new Date(inv.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
        </div>
      </div>
      <AuthHeading
        title={isAdmin ? 'Set up your company account' : 'Create your account'}
        description={isAdmin ? 'You’ll confirm your company details and choose modules next.' : 'Choose a password to start using NeuraOps.'}
      />
      <FormError message={error} />
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormRow label="Email" htmlFor="invite-email" hint="Invitations are tied to this address.">
          <Input id="invite-email" value={inv.email} readOnly disabled />
        </FormRow>
        <FormRow label="Your name" htmlFor={nameId} error={errors.name}>
          <Input id={nameId} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
        </FormRow>
        <NewPasswordFields email={inv.email} password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} errors={errors} />
        {inv.requiresTerms && (
          <div className="space-y-1">
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={terms} onCheckedChange={(v) => setTerms(v === true)} aria-invalid={!!errors.acceptTerms} />
              <span>
                I accept the NeuraOps terms of service and confirm I may set up {inv.company.name} on its behalf.
              </span>
            </label>
            {errors.acceptTerms && <p className="text-xs font-medium text-destructive" role="alert">{errors.acceptTerms}</p>}
          </div>
        )}
        <SubmitButton busy={busy}>{isAdmin ? 'Create account and continue' : 'Create account'}</SubmitButton>
      </form>
    </AuthLayout>
  );
}

/* ────────────────────────── Verify email ────────────────────────── */

export function VerifyEmailPage() {
  const { token = '' } = useParams();
  const lookup = useTokenLookup<{ email: string; name: string; needsPassword: boolean }>(`/auth/email/verify/${encodeURIComponent(token)}`);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ portal: 'company' | 'platform' } | null>(null);

  if (lookup.kind === 'loading') return <AuthLayout><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking your link…</p></AuthLayout>;
  if (lookup.kind === 'error') {
    return (
      <LinkProblem
        code={lookup.code}
        message={lookup.message}
        what="confirmation link"
        retry={<ResendVerification />}
      />
    );
  }
  const info = lookup.data;
  if (done) {
    const loginPath = done.portal === 'platform' ? '/super-admin/login' : '/login';
    return (
      <AuthLayout variant={done.portal}>
        <AuthMessage icon={CheckCircle2} tone="success" title="Email address confirmed" action={<Button asChild><Link to={loginPath}>Sign in</Link></Button>}>
          <p>{info.email} is confirmed. You can sign in now.</p>
        </AuthMessage>
      </AuthLayout>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (info.needsPassword) {
      const next = checkNewPassword(password, confirm, info.email);
      setErrors(next);
      if (Object.keys(next).length) return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post<{ portal: 'company' | 'platform' }>('/auth/email/verify', { token, password: info.needsPassword ? password : undefined });
      setDone({ portal: data.portal });
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeading
        title={info.needsPassword ? 'Confirm your email and set a password' : 'Confirm your email address'}
        description={<>Hello {info.name} — this confirms <span className="font-medium text-foreground">{info.email}</span>.</>}
      />
      <FormError message={error} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {info.needsPassword && (
          <NewPasswordFields email={info.email} password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} errors={errors} />
        )}
        <SubmitButton busy={busy}>Confirm email address</SubmitButton>
      </form>
    </AuthLayout>
  );
}

function ResendVerification() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <p className="text-sm text-muted-foreground">If that account needs confirming, a new link is on its way.</p>;
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!EMAIL.test(email.trim())) return;
        await api.post('/auth/email/resend', { email: email.trim() }).catch(() => undefined);
        setSent(true);
      }}
    >
      <Input type="email" aria-label="Your email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Button type="submit">Send new link</Button>
    </form>
  );
}

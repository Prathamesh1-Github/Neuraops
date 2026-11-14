import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogOut, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailList, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { FormRow, PasswordInput, PasswordStrength, passwordProblem, useFieldId } from '@/components/auth/PasswordFields';
import { useMutation } from '@/components/admin/kit';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';

/** The signed-in user's own account: profile summary, password change, sign out. */
export function AccountPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const mutate = useMutation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const ids = { current: useFieldId('current'), next: useFieldId('next'), confirm: useFieldId('confirm') };
  const user = auth.session?.user;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!current) errs.currentPassword = 'Enter your current password';
    const p = passwordProblem(next, user?.email);
    if (p) errs.newPassword = p;
    if (confirm !== next) errs.confirm = 'The passwords don’t match';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const data = await mutate(
      () => api.post<{ accessToken: string }>('/auth/password/change', { currentPassword: current, newPassword: next }),
      { success: 'Password changed', description: 'Other devices were signed out.', error: 'Password not changed' },
      setErrors,
    );
    setBusy(false);
    if (data) {
      await auth.adoptToken(data.accessToken);
      setCurrent('');
      setNext('');
      setConfirm('');
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My account" description="Your profile and sign-in settings." icon={UserRound} />
      <div className="grid gap-6">
        <Panel title="Profile">
          <DetailList
            items={[
              ['Name', user?.name],
              ['Email', user?.email],
              ...(auth.company ? ([['Company', auth.company.company.name], ['Role', auth.company.role.name]] as [string, string][]) : []),
              ['Last sign-in', user?.lastLoginAt ? dateTime(user.lastLoginAt) : '—'],
            ]}
          />
        </Panel>
        <Panel title="Change password" description="Changing it signs out every other device.">
          <form onSubmit={submit} noValidate className="grid max-w-md gap-4">
            <FormRow label="Current password" htmlFor={ids.current} error={errors.currentPassword}>
              <PasswordInput id={ids.current} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} invalid={!!errors.currentPassword} />
            </FormRow>
            <FormRow label="New password" htmlFor={ids.next} error={errors.newPassword}>
              <PasswordInput id={ids.next} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!errors.newPassword} />
              <PasswordStrength password={next} email={user?.email} />
            </FormRow>
            <FormRow label="Confirm new password" htmlFor={ids.confirm} error={errors.confirm}>
              <PasswordInput id={ids.confirm} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} />
            </FormRow>
            <div>
              <Button type="submit" disabled={busy}>
                <KeyRound className="mr-2 h-4 w-4" />
                Change password
              </Button>
            </div>
          </form>
        </Panel>
        <Panel title="Sign out">
          <Button
            variant="outline"
            onClick={async () => {
              const platform = auth.session?.scope === 'platform';
              await auth.signOut();
              navigate(platform ? '/super-admin/login' : '/login', { replace: true });
            }}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out of this device
          </Button>
        </Panel>
      </div>
    </div>
  );
}

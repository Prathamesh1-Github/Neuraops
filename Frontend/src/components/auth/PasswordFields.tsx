import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ className, invalid, ...props }, ref) => {
    const [show, setShow] = useState(false);
    return (
      <div className="relative">
        <Input
          ref={ref}
          type={show ? 'text' : 'password'}
          aria-invalid={invalid || undefined}
          className={cn('pr-10', invalid && 'border-destructive focus-visible:ring-destructive', className)}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';

const COMMON = new Set(['password', 'password1', 'password123', '1234567890', 'qwertyuiop', 'qwerty12345', 'welcome123', 'admin12345', 'neuraops123', 'changeme123', 'passw0rd123']);

/** Same rules as the server (Backend/src/common/auth/secrets.ts → passwordProblem). */
export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters';
  if (password.length > 128) return 'Use at most 128 characters';
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (password.length < 16 && kinds < 3) return 'Mix three of: lower case, capitals, numbers, symbols — or use 16+ characters';
  if (COMMON.has(password.toLowerCase()) || /^(.)\1+$/.test(password)) return 'This password is too common';
  const name = email?.split('@')[0]?.toLowerCase();
  if (name && name.length >= 4 && password.toLowerCase().includes(name)) return 'Do not use your email address in the password';
  return null;
}

function strength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  let score = 0;
  if (password.length >= 10) score++;
  if (kinds >= 3 || password.length >= 16) score++;
  if (password.length >= 14) score++;
  if (password.length >= 18 || (kinds === 4 && password.length >= 12)) score++;
  return Math.max(1, score) as 1 | 2 | 3 | 4;
}

const LEVELS = [
  { label: '', bar: 'bg-muted' },
  { label: 'Weak', bar: 'bg-destructive' },
  { label: 'Fair', bar: 'bg-warning' },
  { label: 'Good', bar: 'bg-primary' },
  { label: 'Strong', bar: 'bg-success' },
];

/** Strength meter + checklist that mirrors the server policy, so users see why a password is refused. */
export function PasswordStrength({ password, email }: { password: string; email?: string }) {
  const s = strength(password);
  const problem = password ? passwordProblem(password, email) : null;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const checks = [
    { ok: password.length >= 10, label: 'At least 10 characters' },
    { ok: kinds >= 3 || password.length >= 16, label: 'Three kinds of character, or 16+ characters' },
    { ok: !!password && !problem?.includes('email') && !problem?.includes('common'), label: 'Not common, not your email' },
  ];
  return (
    <div className="mt-2 space-y-2" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cn('h-1.5 rounded-full transition-colors', i <= s && !problem ? LEVELS[s].bar : i <= s ? 'bg-destructive' : 'bg-muted')} />
          ))}
        </div>
        <span className={cn('w-12 text-right text-xs font-medium', problem ? 'text-destructive' : 'text-muted-foreground')}>
          {password ? (problem ? 'Weak' : LEVELS[s].label) : ''}
        </span>
      </div>
      <ul className="space-y-1 text-xs">
        {checks.map((c) => (
          <li key={c.label} className={cn('flex items-center gap-1.5', c.ok ? 'text-success' : 'text-muted-foreground')}>
            {c.ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Label + input + error text, with the error wired to the input for screen readers. */
export function FormRow({ label, error, children, htmlFor, hint, aside }: {
  label: string;
  error?: string;
  children: React.ReactNode;
  htmlFor: string;
  hint?: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {aside}
      </div>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${htmlFor}-error`} className="text-xs font-medium text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function useFieldId(name: string) {
  return `${useId()}-${name}`;
}

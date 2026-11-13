import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronsUpDown, X, AlertCircle, Calculator } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { DraftForm } from '@/hooks/useDraftForm';

/* ------------------------------------------------------------------ */
/* Field wrapper                                                       */
/* ------------------------------------------------------------------ */

interface FieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, required, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)} data-field-error={error ? 'true' : undefined}>
      <label htmlFor={htmlFor} className="flex items-baseline gap-1 text-sm font-medium text-foreground">
        {label}
        {required && <span className="text-destructive" aria-hidden>*</span>}
      </label>
      {children}
      {error ? (
        <p className="flex items-center gap-1 text-xs font-medium text-destructive" role="alert">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/* Common props for bound fields. */
interface Bound<T extends object> {
  form: DraftForm<T>;
  name: keyof T & string;
  label: string;
  required?: boolean;
  hint?: ReactNode;
  className?: string;
  disabled?: boolean;
}

const errorOf = <T extends object>(form: DraftForm<T>, name: string) =>
  form.touched[name] || form.errors[name] ? form.errors[name] : undefined;

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export function TextField<T extends object>({
  form, name, label, required, hint, className, disabled, placeholder, uppercase, type = 'text', autoFocus,
}: Bound<T> & { placeholder?: string; uppercase?: boolean; type?: 'text' | 'email' | 'tel'; autoFocus?: boolean }) {
  const id = useId();
  const err = errorOf(form, name);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <Input
        id={id}
        name={name}
        type={type}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        value={(form.values[name] as string | undefined) ?? ''}
        onChange={(e) => form.set(name, (uppercase ? e.target.value.toUpperCase() : e.target.value) as T[typeof name])}
        onBlur={() => form.touch(name)}
        aria-invalid={!!err}
        className={cn(err && 'border-destructive focus-visible:ring-destructive')}
      />
    </Field>
  );
}

export function TextAreaField<T extends object>({ form, name, label, required, hint, className, placeholder, rows = 3 }: Bound<T> & { placeholder?: string; rows?: number }) {
  const id = useId();
  const err = errorOf(form, name);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <Textarea
        id={id}
        rows={rows}
        placeholder={placeholder}
        value={(form.values[name] as string | undefined) ?? ''}
        onChange={(e) => form.set(name, e.target.value as T[typeof name])}
        onBlur={() => form.touch(name)}
        aria-invalid={!!err}
        className={cn(err && 'border-destructive')}
      />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

interface NumberInputProps {
  id?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  onBlur?: () => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  integer?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * Number input that never changes on mouse-wheel, accepts "1,20,000", keeps what you typed
 * while editing (so "0." works) and reports a number or null.
 */
export function NumberInput({ id, value, onChange, onBlur, prefix, suffix, placeholder, invalid, disabled, integer, className, ...rest }: NumberInputProps) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null || value === undefined || Number.isNaN(value) ? '' : String(value));
  return (
    <div className={cn('relative flex items-center', className)}>
      {prefix && <span className="pointer-events-none absolute left-3 text-sm text-muted-foreground">{prefix}</span>}
      <Input
        id={id}
        inputMode={integer ? 'numeric' : 'decimal'}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder ?? '0'}
        aria-label={rest['aria-label']}
        value={shown}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d.,-]/g, '');
          setText(raw);
          const cleaned = raw.replace(/,/g, '');
          if (cleaned === '' || cleaned === '-') return onChange(null);
          const n = Number(cleaned);
          if (Number.isFinite(n)) onChange(integer ? Math.trunc(n) : n);
        }}
        onBlur={() => {
          setText(null);
          onBlur?.();
        }}
        aria-invalid={invalid}
        className={cn('tabular-nums', prefix && 'pl-7', suffix && 'pr-14', invalid && 'border-destructive focus-visible:ring-destructive')}
      />
      {suffix && <span className="pointer-events-none absolute right-3 text-xs text-muted-foreground">{suffix}</span>}
    </div>
  );
}

export function NumberField<T extends object>({
  form, name, label, required, hint, className, disabled, prefix, suffix, placeholder, integer,
}: Bound<T> & { prefix?: string; suffix?: string; placeholder?: string; integer?: boolean }) {
  const id = useId();
  const err = errorOf(form, name);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <NumberInput
        id={id}
        value={form.values[name] as number | null}
        onChange={(v) => form.set(name, v as T[typeof name])}
        onBlur={() => form.touch(name)}
        prefix={prefix}
        suffix={suffix}
        placeholder={placeholder}
        integer={integer}
        disabled={disabled}
        invalid={!!err}
      />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

export function DateField<T extends object>({ form, name, label, required, hint, className, min, max }: Bound<T> & { min?: string; max?: string }) {
  const id = useId();
  const err = errorOf(form, name);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <Input
        id={id}
        type="date"
        min={min}
        max={max}
        value={(form.values[name] as string | undefined) ?? ''}
        onChange={(e) => form.set(name, e.target.value as T[typeof name])}
        onBlur={() => form.touch(name)}
        aria-invalid={!!err}
        className={cn('w-full', err && 'border-destructive')}
      />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Choice                                                              */
/* ------------------------------------------------------------------ */

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

export function SelectField<T extends object>({
  form, name, label, required, hint, className, options, placeholder = 'Select…', disabled,
}: Bound<T> & { options: (Option | string)[]; placeholder?: string }) {
  const err = errorOf(form, name);
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  return (
    <Field label={label} required={required} hint={hint} error={err} className={className}>
      <Select
        disabled={disabled}
        value={(form.values[name] as string) || undefined}
        onValueChange={(v) => {
          form.set(name, v as T[typeof name]);
          form.touch(name);
        }}
      >
        <SelectTrigger aria-invalid={!!err} className={cn(err && 'border-destructive')}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {opts.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Unbound select — for when choosing one value also updates others. */
export function PlainSelect({ value, onChange, options, placeholder = 'Select…', invalid, className, disabled }: {
  value: string | undefined;
  onChange: (v: string) => void;
  options: (Option | string)[];
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  disabled?: boolean;
}) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-invalid={invalid} className={cn(invalid && 'border-destructive', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {opts.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Searchable picker — for long lists (products, materials, customers). */
export function Combobox({
  value, onChange, options, placeholder = 'Select…', searchPlaceholder = 'Search…', invalid, disabled, emptyText = 'No matches', className, id,
}: {
  value: string | undefined | null;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  searchPlaceholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-sm transition-colors',
            'hover:bg-accent/40 disabled:cursor-not-allowed disabled:opacity-50',
            invalid && 'border-destructive',
            className
          )}
        >
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[260px] p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.hint ?? ''} ${o.value}`}
                  onSelect={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                >
                  <Check className={cn('mr-2 h-4 w-4', o.value === value ? 'opacity-100' : 'opacity-0')} />
                  <div className="min-w-0">
                    <div className="truncate">{o.label}</div>
                    {o.hint && <div className="truncate text-xs text-muted-foreground">{o.hint}</div>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function ComboField<T extends object>({
  form, name, label, required, hint, className, options, placeholder, searchPlaceholder, disabled, onPicked,
}: Bound<T> & { options: Option[]; placeholder?: string; searchPlaceholder?: string; onPicked?: (value: string) => void }) {
  const id = useId();
  const err = errorOf(form, name);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <Combobox
        id={id}
        value={form.values[name] as string}
        onChange={(v) => {
          form.set(name, v as T[typeof name]);
          form.touch(name);
          onPicked?.(v);
        }}
        options={options}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        invalid={!!err}
        disabled={disabled}
      />
    </Field>
  );
}

/** Yes/no as a labelled switch row. */
export function SwitchField<T extends object>({ form, name, label, hint, className }: Bound<T>) {
  const id = useId();
  return (
    <div className={cn('flex items-start justify-between gap-4 rounded-md border bg-muted/30 px-3 py-2.5', className)}>
      <div className="space-y-0.5">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={!!form.values[name]} onCheckedChange={(c) => form.set(name, c as T[typeof name])} />
    </div>
  );
}

/** Free-text list (tools, quality standards, preferred suppliers). Enter or comma adds an item. */
export function TagField<T extends object>({
  form, name, label, required, hint, className, placeholder = 'Type and press Enter', suggestions = [],
}: Bound<T> & { placeholder?: string; suggestions?: string[] }) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const list = ((form.values[name] as string[] | undefined) ?? []).filter(Boolean);
  const err = errorOf(form, name);
  const add = (v: string) => {
    const t = v.trim();
    if (!t || list.some((x) => x.toLowerCase() === t.toLowerCase())) return setDraft('');
    form.set(name, [...list, t] as T[typeof name]);
    setDraft('');
  };
  const remaining = suggestions.filter((s) => !list.includes(s));
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={err} className={className}>
      <div className={cn('flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring', err && 'border-destructive')}>
        {list.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => form.set(name, list.filter((x) => x !== t) as T[typeof name])} className="rounded hover:text-destructive">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={list.length ? '' : placeholder}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(',')) add(v.slice(0, -1));
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(draft);
            } else if (e.key === 'Backspace' && !draft && list.length) {
              form.set(name, list.slice(0, -1) as T[typeof name]);
            }
          }}
          onBlur={() => {
            add(draft);
            form.touch(name);
          }}
          className="min-w-[8rem] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {remaining.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {remaining.slice(0, 8).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary">
              + {s}
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Calculated values                                                   */
/* ------------------------------------------------------------------ */

/** Read-only calculated value with the formula shown, so users can trust the number. */
export function Computed({ label, value, formula, tone = 'default', className }: {
  label: string;
  value: ReactNode;
  formula?: string;
  tone?: 'default' | 'good' | 'warn' | 'bad';
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-dashed bg-muted/40 px-3 py-2', className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Calculator className="h-3.5 w-3.5" />
        {label}
      </div>
      <div
        className={cn(
          'figure mt-0.5 text-lg',
          tone === 'good' && 'text-success',
          tone === 'warn' && 'text-warning',
          tone === 'bad' && 'text-destructive'
        )}
      >
        {value}
      </div>
      {formula && <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{formula}</div>}
    </div>
  );
}

export function FieldGrid({ children, cols = 2, className }: { children: ReactNode; cols?: 1 | 2 | 3 | 4; className?: string }) {
  return (
    <div
      className={cn(
        'grid gap-x-5 gap-y-4',
        cols === 2 && 'sm:grid-cols-2',
        cols === 3 && 'sm:grid-cols-2 lg:grid-cols-3',
        cols === 4 && 'sm:grid-cols-2 lg:grid-cols-4',
        className
      )}
    >
      {children}
    </div>
  );
}

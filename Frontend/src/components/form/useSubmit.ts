import { useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { errorMessage, fieldErrors } from '@/lib/api';
import type { DraftForm } from '@/hooks/useDraftForm';

/**
 * Standard submit flow for every form:
 * validate → save → success toast + clear draft → onDone,
 * or show the server's message and highlight the fields it rejected.
 */
export function useSubmit<T extends object, R = unknown>(
  form: DraftForm<T>,
  {
    save,
    success,
    onDone,
  }: {
    save: (values: T) => Promise<R>;
    success: (result: R) => { title: string; description?: string };
    onDone?: (result: R) => void;
  }
) {
  const { toast } = useToast();

  return useCallback(async (): Promise<boolean> => {
    if (!form.validateAll()) {
      toast({ variant: 'destructive', title: 'Some fields need attention', description: 'Fix the highlighted fields and save again.' });
      return false;
    }
    form.setSubmitting(true);
    try {
      const result = await save(form.values);
      form.clearDraft();
      toast(success(result));
      onDone?.(result);
      return true;
    } catch (err) {
      const fields = fieldErrors(err);
      if (Object.keys(fields).length) form.setErrors(fields);
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(err) });
      return Object.keys(fields).length ? false : true;
    } finally {
      form.setSubmitting(false);
    }
  }, [form, save, success, onDone, toast]);
}

/** Section completion helper: complete when every key is filled; error when any key has an error. */
export function sectionState<T extends object>(form: DraftForm<T>, required: (keyof T & string)[], all: (keyof T & string)[] = required) {
  const filled = (v: unknown) => !(v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0));
  return {
    complete: required.every((k) => filled(form.values[k])),
    hasError: all.some((k) => !!form.errors[k]),
  };
}

/** Tiny validation helpers that read like the rules. */
export const rules = {
  required: (v: unknown, label: string) => (v === null || v === undefined || String(v).trim() === '' ? `${label} is required` : undefined),
  positive: (v: unknown, label: string) => (v === null || v === undefined || v === '' ? `${label} is required` : Number(v) <= 0 ? `${label} must be greater than 0` : undefined),
  nonNegative: (v: unknown, label: string) => (v === null || v === undefined || v === '' ? `${label} is required` : Number(v) < 0 ? `${label} cannot be negative` : undefined),
  optionalNonNegative: (v: unknown, label: string) => (v !== null && v !== undefined && v !== '' && Number(v) < 0 ? `${label} cannot be negative` : undefined),
  email: (v: unknown) => (!v ? 'Email is required' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v)) ? undefined : 'Enter a valid email address'),
  phone: (v: unknown) => (!v ? 'Phone number is required' : String(v).replace(/\D/g, '').length < 10 ? 'Enter at least 10 digits' : undefined),
  gst: (v: unknown) =>
    !v ? 'GST number is required' : /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(v).toUpperCase()) ? undefined : 'GSTIN must be 15 characters, e.g. 27AABCA1234F1Z5',
};

/** Merge rule results, dropping undefined. */
export const collect = (e: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Record<string, string>;

import type { EnumCodec } from '../enums';
import { FieldErrorCollector, type FieldErrorEntry, type FieldErrorKind } from '../errors/app-errors';
import { isValidDate } from './cast';

type Bound = number | [number, string];

interface NumberRules {
  min?: Bound;
  max?: Bound;
}

const boundValue = (b: Bound): number => (Array.isArray(b) ? b[0] : b);

/**
 * Validates a merged record (existing values + request changes) with the legacy rules and messages,
 * and returns typed values ready to store. Usage:
 *
 *   const v = new RecordValidator(draft);
 *   const data = { name: v.requiredString('name', 'Name is required'), … };
 *   v.invalidate('x', 'cross-field message');   // pre-validate hook equivalents
 *   v.finish();                                  // throws 400 { message, fields } if anything failed
 */
export class RecordValidator<D extends object> {
  private readonly errors = new FieldErrorCollector();

  constructor(
    private readonly draft: D,
    private readonly prefix = '',
  ) {}

  private path(key: string): string {
    return this.prefix ? `${this.prefix}.${key}` : key;
  }

  private raw(key: keyof D & string): unknown {
    return (this.draft as Record<string, unknown>)[key];
  }

  /** Cross-field business rule failure (legacy pre-validate `invalidate()`). */
  invalidate(path: string, message: string): void {
    this.errors.add(this.path(path), message, 'rule');
  }

  /** Report a field error of a given kind (for checks not covered by the typed helpers). */
  fail(path: string, message: string, kind: FieldErrorKind): void {
    this.errors.add(this.path(path), message, kind);
  }

  get hasErrors(): boolean {
    return this.errors.hasErrors;
  }

  /** Merge another validator's errors (nested arrays) into this one. */
  absorb(other: RecordValidator<object>): void {
    for (const e of other.entries()) this.errors.add(e.path, e.message, e.kind);
  }

  entries(): FieldErrorEntry[] {
    return this.errors.list();
  }

  finish(): void {
    this.errors.throwIfAny();
  }

  // ── strings ──
  requiredString(key: keyof D & string, message?: string): string {
    const v = this.raw(key);
    if (typeof v !== 'string' || v === '') {
      this.errors.add(this.path(key), message ?? `Path \`${this.path(key)}\` is required.`, 'required');
      return '';
    }
    return v;
  }

  optionalString(key: keyof D & string): string | null {
    const v = this.raw(key);
    return typeof v === 'string' ? v : null;
  }

  stringOrDefault(key: keyof D & string, fallback: string): string {
    const v = this.raw(key);
    return typeof v === 'string' ? v : fallback;
  }

  stringList(key: keyof D & string): string[] {
    const v = this.raw(key);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  }

  // ── numbers ──
  private checkRange(key: string, n: number, rules: NumberRules): void {
    const path = this.path(key);
    if (rules.min !== undefined && n < boundValue(rules.min)) {
      this.errors.add(
        path,
        Array.isArray(rules.min)
          ? rules.min[1]
          : `Path \`${path}\` (${n}) is less than minimum allowed value (${rules.min}).`,
        'value',
      );
    } else if (rules.max !== undefined && n > boundValue(rules.max)) {
      this.errors.add(
        path,
        Array.isArray(rules.max)
          ? rules.max[1]
          : `Path \`${path}\` (${n}) is more than maximum allowed value (${rules.max}).`,
        'value',
      );
    }
  }

  requiredNumber(key: keyof D & string, message?: string, rules: NumberRules = {}): number {
    const v = this.raw(key);
    if (typeof v !== 'number') {
      this.errors.add(this.path(key), message ?? `Path \`${this.path(key)}\` is required.`, 'required');
      return 0;
    }
    this.checkRange(key, v, rules);
    return v;
  }

  /**
   * Required number that also has a default (Mongoose `{ required, default }`): a missing value
   * takes the default, but an explicit `null` is a "required" error.
   */
  requiredNumberWithDefault(
    key: keyof D & string,
    fallback: number,
    message?: string,
    rules: NumberRules = {},
  ): number {
    return this.raw(key) === undefined ? this.number(key, fallback, rules) : this.requiredNumber(key, message, rules);
  }

  /** Number with a default (used when the value is not provided or cleared). */
  number(key: keyof D & string, fallback: number, rules: NumberRules = {}): number {
    const v = this.raw(key);
    const n = typeof v === 'number' ? v : fallback;
    if (typeof v === 'number') this.checkRange(key, n, rules);
    return n;
  }

  optionalNumber(key: keyof D & string, rules: NumberRules = {}): number | null {
    const v = this.raw(key);
    if (typeof v !== 'number') return null;
    this.checkRange(key, v, rules);
    return v;
  }

  // ── other types ──
  requiredDate(key: keyof D & string, message?: string): Date {
    const v = this.raw(key);
    if (!isValidDate(v)) {
      this.errors.add(this.path(key), message ?? `Path \`${this.path(key)}\` is required.`, 'required');
      return new Date(0);
    }
    return v;
  }

  optionalDate(key: keyof D & string): Date | null {
    const v = this.raw(key);
    return isValidDate(v) ? v : null;
  }

  boolean(key: keyof D & string, fallback: boolean): boolean {
    const v = this.raw(key);
    return typeof v === 'boolean' ? v : fallback;
  }

  requiredEnum<K extends string, L extends string>(key: keyof D & string, codec: EnumCodec<K, L>, message?: string): K {
    const v = this.raw(key);
    if (v === undefined || v === null || v === '') {
      this.errors.add(this.path(key), message ?? `Path \`${this.path(key)}\` is required.`, 'required');
      return codec.fromApi(codec.labels[0]) as K;
    }
    const k = typeof v === 'string' ? codec.fromApi(v) : undefined;
    if (!k) {
      this.errors.add(this.path(key), codec.choiceMessage, 'value');
      return codec.fromApi(codec.labels[0]) as K;
    }
    return k;
  }

  enumOrDefault<K extends string, L extends string>(key: keyof D & string, codec: EnumCodec<K, L>, fallback: K): K {
    const v = this.raw(key);
    if (v === undefined || v === null) return fallback;
    const k = typeof v === 'string' ? codec.fromApi(v) : undefined;
    if (!k) {
      this.errors.add(this.path(key), codec.choiceMessage, 'value');
      return fallback;
    }
    return k;
  }

  optionalEnum<K extends string, L extends string>(key: keyof D & string, codec: EnumCodec<K, L>): K | null {
    const v = this.raw(key);
    if (v === undefined || v === null || v === '') return null;
    const k = typeof v === 'string' ? codec.fromApi(v) : undefined;
    if (!k) this.errors.add(this.path(key), codec.choiceMessage, 'value');
    return k ?? null;
  }

  requiredId(key: keyof D & string, message?: string): string {
    const v = this.raw(key);
    if (typeof v !== 'string' || v === '') {
      this.errors.add(this.path(key), message ?? `Path \`${this.path(key)}\` is required.`, 'required');
      return '';
    }
    return v;
  }

  optionalId(key: keyof D & string): string | null {
    const v = this.raw(key);
    return typeof v === 'string' && v !== '' ? v : null;
  }
}

/**
 * Validate each element of an embedded list with its own validator, reporting errors under
 * `list.<index>.<field>` like Mongoose did.
 */
export function validateList<T extends object, R>(
  parent: RecordValidator<object>,
  listPath: string,
  items: readonly T[] | null | undefined,
  each: (v: RecordValidator<T>, item: T, index: number) => R,
): R[] {
  return (items ?? []).map((item, i) => {
    const v = new RecordValidator<T>(item ?? ({} as T), `${listPath}.${i}`);
    const out = each(v, item ?? ({} as T), i);
    parent.absorb(v);
    return out;
  });
}

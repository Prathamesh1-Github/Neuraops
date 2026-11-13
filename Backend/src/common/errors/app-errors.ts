import { HttpException, HttpStatus } from '@nestjs/common';

export type FieldErrors = Record<string, string>;

/** Error body used by every endpoint: `{ message, fields? }` (unchanged from the legacy API). */
export interface ApiErrorBody {
  message: string;
  fields?: FieldErrors;
}

/** Base class for expected business errors. The response body is always `{ message, fields? }`. */
export class AppException extends HttpException {
  constructor(status: HttpStatus, message: string, fields?: FieldErrors) {
    const body: ApiErrorBody = fields && Object.keys(fields).length ? { message, fields } : { message };
    super(body, status);
  }
}

export class BadRequestError extends AppException {
  constructor(message: string, fields?: FieldErrors) {
    super(HttpStatus.BAD_REQUEST, message, fields);
  }
}

export class NotFoundError extends AppException {
  constructor(message: string) {
    super(HttpStatus.NOT_FOUND, message);
  }
}

export class ConflictError extends AppException {
  constructor(message: string, fields?: FieldErrors) {
    super(HttpStatus.CONFLICT, message, fields);
  }
}

/** Field-level validation failure. `message` is the first field message (legacy behaviour). */
export class ValidationFailedError extends AppException {
  constructor(fields: FieldErrors) {
    super(HttpStatus.BAD_REQUEST, Object.values(fields)[0] ?? 'Validation failed', fields);
  }
}

/**
 * - `rule`: cross-field business rule (legacy pre-validate `invalidate()`)
 * - `required`: a required value is missing
 * - `value`: a value is out of range or not an allowed choice
 */
export type FieldErrorKind = 'rule' | 'required' | 'value';

export interface FieldErrorEntry {
  path: string;
  message: string;
  kind: FieldErrorKind;
}

/**
 * Collects field errors while validating a record, then throws them together. The order matches
 * what the legacy (Mongoose) API produced — the first one becomes the toast `message`:
 * business-rule errors in the order raised, then missing required fields in reverse field order,
 * then invalid values in field order.
 */
export class FieldErrorCollector {
  private readonly entries: FieldErrorEntry[] = [];

  add(path: string, message: string, kind: FieldErrorKind = 'rule'): void {
    if (!this.entries.some((e) => e.path === path)) this.entries.push({ path, message, kind });
  }

  get hasErrors(): boolean {
    return this.entries.length > 0;
  }

  /** Errors in the order they were added. */
  list(): FieldErrorEntry[] {
    return [...this.entries];
  }

  throwIfAny(): void {
    if (!this.entries.length) return;
    const of = (kind: FieldErrorKind) => this.entries.filter((e) => e.kind === kind);
    const ordered = [...of('rule'), ...of('required').reverse(), ...of('value')];
    const fields: FieldErrors = {};
    for (const e of ordered) fields[e.path] = e.message;
    throw new ValidationFailedError(fields);
  }
}

import { HttpException, HttpStatus } from '@nestjs/common';

export type FieldErrors = Record<string, string>;

/**
 * Error body used by every endpoint: `{ message, fields?, code? }`. `message` and `fields` are unchanged
 * from the legacy API; `code` (e.g. COMPANY_SUSPENDED) is set on authentication and access errors so the
 * frontend can react without parsing text.
 */
export interface ApiErrorBody {
  message: string;
  fields?: FieldErrors;
  code?: string;
}

/** Base class for expected business errors. The response body is always `{ message, fields?, code? }`. */
export class AppException extends HttpException {
  constructor(status: HttpStatus, message: string, fields?: FieldErrors, code?: string) {
    const body: ApiErrorBody = fields && Object.keys(fields).length ? { message, fields } : { message };
    if (code) body.code = code;
    super(body, status);
  }
}

/** 401: not signed in, or the session is no longer valid. */
export class UnauthorizedError extends AppException {
  constructor(message: string, code = 'UNAUTHENTICATED') {
    super(HttpStatus.UNAUTHORIZED, message, undefined, code);
  }
}

/** 403: signed in, but not allowed (suspended, module not enabled, missing permission…). */
export class ForbiddenError extends AppException {
  constructor(message: string, code = 'FORBIDDEN') {
    super(HttpStatus.FORBIDDEN, message, undefined, code);
  }
}

/** 400/404/409/410 with a code, for token and workflow errors. */
export class CodedError extends AppException {
  constructor(status: HttpStatus, message: string, code: string, fields?: FieldErrors) {
    super(status, message, fields, code);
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

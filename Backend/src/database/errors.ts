import { Prisma } from '../generated/prisma/client';

/**
 * A write broke a rule of the data model (append-only history, run links, status facts…). The services check these
 * rules first and answer with a clear message; this is the last line of defence, so it surfaces as a server error.
 */
export class DataIntegrityError extends Error {
  override readonly name = 'DataIntegrityError';
}

export class TenantContextMissingError extends Error {
  constructor(model: string) {
    super(`No company in the request context: refusing to query tenant model "${model}"`);
  }
}

/** Thrown inside a transaction to run it again from the start (see runTransaction). */
export class RetryTransactionError extends Error {
  override readonly name = 'RetryTransactionError';

  /** With `original`, the transaction runs again once; if it fails the same way, `original` is the error. */
  constructor(readonly original?: Error) {
    super('The transaction has to run again');
  }
}

/** A reference to a missing record, or a record still in use: the code Prisma uses for foreign keys (P2003). */
export const foreignKeyError = (message: string): Prisma.PrismaClientKnownRequestError =>
  new Prisma.PrismaClientKnownRequestError(`Foreign key constraint violated: ${message}`, {
    code: 'P2003',
    clientVersion: Prisma.prismaVersion.client,
  });

const codeOf = (e: unknown): string | undefined =>
  e instanceof Prisma.PrismaClientKnownRequestError ? e.code : undefined;

/** MongoDB aborted the transaction because another one changed the same document first; running it again is safe. */
export const isWriteConflict = (e: unknown): boolean =>
  e instanceof RetryTransactionError ||
  codeOf(e) === 'P2034' ||
  (e instanceof Error && /WriteConflict|TransientTransactionError|write conflict/i.test(e.message));

export const isUniqueViolation = (e: unknown): boolean => codeOf(e) === 'P2002';

/** P2014: deleting this record would leave required children without their parent. */
export const isRequiredRelationViolation = (e: unknown): boolean => codeOf(e) === 'P2014';

export const isValidationFailure = (e: unknown): boolean =>
  e instanceof Error && /Document failed validation|DocumentValidationFailure/i.test(e.message);

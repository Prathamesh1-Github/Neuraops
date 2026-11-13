import { Logger, NotFoundException, PayloadTooLargeException, type ArgumentsHost } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { BadRequestError, ValidationFailedError } from '../errors/app-errors';
import { AllExceptionsFilter } from './all-exceptions.filter';

function run(exception: unknown, opts: { isProduction?: boolean; route?: unknown; body?: unknown } = {}) {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(b: unknown) {
      this.body = b;
      return this;
    },
  };
  const req = { method: 'GET', originalUrl: '/api/v1/x', route: opts.route, body: opts.body };
  const host = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ArgumentsHost;
  new AllExceptionsFilter(opts.isProduction ?? false).catch(exception, host);
  return res;
}

const prismaError = (code: string, meta: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('db error', { code, clientVersion: 'test', meta });

describe('AllExceptionsFilter', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('keeps business errors as { message, fields }', () => {
    expect(run(new BadRequestError('Nope')).body).toEqual({ message: 'Nope' });
    const v = run(new ValidationFailedError({ a: 'A is required' }));
    expect(v.statusCode).toBe(400);
    expect(v.body).toEqual({ message: 'A is required', fields: { a: 'A is required' } });
  });

  it('formats unknown routes like the legacy 404 middleware', () => {
    expect(run(new NotFoundException()).body).toEqual({ message: 'Route GET /api/v1/x does not exist' });
    expect(run(new NotFoundException('Machine not found'), { route: {} }).body).toEqual({
      message: 'Machine not found',
    });
  });

  it('maps Prisma unique violations to the legacy 409 body', () => {
    const r = run(
      prismaError('P2002', {
        driverAdapterError: { cause: { table: 'suppliers', constraint: { index: 'suppliers_email_key' } } },
      }),
      { body: { email: 'a@b.example' } },
    );
    expect(r.statusCode).toBe(409);
    expect(r.body).toEqual({
      message: 'A record with email "a@b.example" already exists',
      fields: { email: 'Must be unique — this value is already used' },
    });
  });

  it('hides internal error messages in production', () => {
    expect(run(new Error('connection refused'), { isProduction: true }).body).toEqual({
      message: 'Something went wrong',
    });
    expect(run(new Error('connection refused')).body).toEqual({ message: 'connection refused' });
  });

  it('passes through other HTTP errors', () => {
    expect(run(new PayloadTooLargeException()).statusCode).toBe(413);
  });
});

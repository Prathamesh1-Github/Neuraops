import { requestContext } from '../context/request-context';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '../errors/app-errors';
import { duplicateError, isPrismaError, uniqueViolationFields } from '../errors/prisma-errors';

/**
 * Central error handler. Every error response is `{ message, fields? }` — the format the frontend
 * already understands (toast + field highlighting). Internal details are never sent in production.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const { status, body } = this.toResponse(exception, req);

    if (status >= 500) {
      const c = requestContext();
      const who = [
        c?.requestId && `req=${c.requestId}`,
        c?.userId && `user=${c.userId}`,
        c?.companyId && `company=${c.companyId}`,
      ]
        .filter(Boolean)
        .join(' ');
      this.logger.error(
        `${req.method} ${req.originalUrl} → ${status}${who ? ` [${who}]` : ''}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // Quote-able reference for support; no internal detail.
      if (c?.requestId) (body as ApiErrorBody & { requestId?: string }).requestId = c.requestId;
    }
    res.status(status).json(body);
  }

  private toResponse(exception: unknown, req: Request): { status: number; body: ApiErrorBody } {
    // Unknown route (no handler matched): same text as the legacy 404 middleware.
    if (exception instanceof NotFoundException && !(req as Request & { route?: unknown }).route) {
      return {
        status: HttpStatus.NOT_FOUND,
        body: { message: `Route ${req.method} ${req.originalUrl} does not exist` },
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      if (typeof payload === 'string') return { status, body: { message: payload } };
      const p = payload as { message?: unknown; fields?: Record<string, string>; code?: unknown };
      const message = Array.isArray(p.message)
        ? String(p.message[0])
        : typeof p.message === 'string'
          ? p.message
          : exception.message;
      if (exception instanceof ThrottlerException) {
        return { status, body: { message: 'Too many requests — please slow down and try again shortly.' } };
      }
      const body: ApiErrorBody = p.fields ? { message, fields: p.fields } : { message };
      if (typeof p.code === 'string') body.code = p.code;
      return { status, body };
    }

    // Body-parser errors (malformed JSON, payload too large) carry their own HTTP status.
    const parserError = exception as { type?: string; status?: number; message?: string };
    if (typeof parserError?.type === 'string' && parserError.type.startsWith('entity.') && parserError.status) {
      return { status: parserError.status, body: { message: parserError.message ?? 'Invalid request body' } };
    }

    if (isPrismaError(exception, 'P2002')) {
      const field = uniqueViolationFields(exception)[0] ?? 'value';
      const err = duplicateError(field, (req.body as Record<string, unknown> | undefined)?.[field]);
      return { status: err.getStatus(), body: err.getResponse() as ApiErrorBody };
    }
    if (isPrismaError(exception, 'P2003')) {
      return {
        status: HttpStatus.BAD_REQUEST,
        body: { message: 'A referenced record does not exist or is still in use' },
      };
    }
    if (isPrismaError(exception, 'P2025')) {
      return { status: HttpStatus.NOT_FOUND, body: { message: 'Record not found' } };
    }

    const message =
      !this.isProduction && exception instanceof Error && exception.message
        ? exception.message
        : 'Something went wrong';
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { message } };
  }
}

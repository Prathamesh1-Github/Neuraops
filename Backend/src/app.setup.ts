import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { runWithContext } from './common/context/request-context';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ERROR_SCHEMA } from './common/swagger';
import { createValidationPipe } from './common/validation/validation.pipe';
import type { AppConfig } from './config/configuration';

export const API_PREFIX = 'api/v1';

/** Everything except `listen()`: shared by main.ts and the e2e tests so both run the same app. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);

  // Every request runs in its own context; the access guard fills in the trusted user and company.
  // A request id (the caller's X-Request-Id if it looks safe, else a new one) is echoed in the response
  // header and in server-error logs and bodies, so a user's report can be matched to the log line.
  app.use(
    (
      req: { ip?: string; headers: Record<string, string | string[] | undefined> },
      res: { setHeader: (name: string, value: string) => void },
      next: () => void,
    ) => {
      const ua = req.headers['user-agent'];
      const given = req.headers['x-request-id'];
      const requestId = typeof given === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(given) ? given : randomUUID();
      res.setHeader('X-Request-Id', requestId);
      runWithContext({ ip: req.ip, userAgent: typeof ua === 'string' ? ua : undefined, requestId }, next);
    },
  );
  app.useBodyParser('json', { limit: '1mb' });
  app.use(cookieParser());
  app.setGlobalPrefix(API_PREFIX);
  // The API is called cross-origin by the frontend, so resources must be readable cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // Credentials (the refresh cookie) are only accepted from the configured frontend origins.
  app.enableCors({
    origin: config.get('corsOrigins', { infer: true }),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-NeuraOps-CSRF'],
  });
  app.set('trust proxy', 1);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter(config.get('isProduction', { infer: true })));
  app.enableShutdownHooks();

  if (config.get('swaggerEnabled', { infer: true })) {
    const doc = new DocumentBuilder()
      .setTitle('NeuraOps ERP API')
      .setDescription(
        'Plastics injection-moulding ERP: master data, production & OEE, stock, orders, ledgers, invoices, monthly finance. ' +
          'Multi-tenant: every company sees only its own data. All errors are returned as `{ message, fields?, code? }`.\n\n' +
          '**Authentication.** Sign in with `POST /auth/login` (company users) or `POST /auth/platform/login` (Super Admins). ' +
          'Send the returned `accessToken` as `Authorization: Bearer …` (valid 15 minutes); `POST /auth/refresh` (refresh cookie + ' +
          '`X-NeuraOps-CSRF: 1`) issues a new one.\n\n' +
          '**Authorization.** ERP routes need: an ACTIVE company, the route’s module active and APPROVED for the company (with its ' +
          'dependencies), and the user’s role holding the permission (`module.action`, e.g. `sales.create`). Each route documents it. ' +
          '401 codes: UNAUTHENTICATED, TOKEN_EXPIRED, SESSION_REVOKED. 403 codes: MODULE_NOT_ENABLED, PERMISSION_DENIED, ' +
          'COMPANY_SUSPENDED, ACCOUNT_DEACTIVATED, PLATFORM_ONLY.',
      )
      .setVersion('3.0.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
      .addServer(`/`)
      .build();
    const document = SwaggerModule.createDocument(app, doc);
    document.components = {
      ...document.components,
      schemas: { ...document.components?.schemas, ErrorBody: ERROR_SCHEMA },
    };
    SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/docs-json' });
  }
  return app;
}

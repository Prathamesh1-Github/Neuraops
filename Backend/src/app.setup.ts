import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ERROR_SCHEMA } from './common/swagger';
import { createValidationPipe } from './common/validation/validation.pipe';
import type { AppConfig } from './config/configuration';

export const API_PREFIX = 'api/v1';

/** Everything except `listen()`: shared by main.ts and the e2e tests so both run the same app. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);

  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix(API_PREFIX);
  // The API is called cross-origin by the frontend, so resources must be readable cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({ origin: config.get('corsOrigins', { infer: true }) });
  app.set('trust proxy', 1);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter(config.get('isProduction', { infer: true })));
  app.enableShutdownHooks();

  if (config.get('swaggerEnabled', { infer: true })) {
    const doc = new DocumentBuilder()
      .setTitle('NeuraOps ERP API')
      .setDescription(
        'Plastics injection-moulding ERP: master data, production & OEE, stock, orders, ledgers, invoices, monthly finance. ' +
          'All errors are returned as `{ message, fields? }`. The API has no authentication (unchanged from the previous backend).',
      )
      .setVersion('2.0.0')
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

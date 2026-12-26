import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { currentCompanyId } from '../common/context/request-context';
import type { AppConfig } from '../config/configuration';
import { PrismaClient } from '../generated/prisma/client';
import { guardModel, modelOf, runTransaction, type TransactionOptions, type Tx } from './guarded-client';
import { SCHEMA_VERSION } from './schema-version';

export type { Tx } from './guarded-client';
export { TenantContextMissingError } from './errors';

/** Anything that can run queries: the root client or a transaction client. */
export type Db = PrismaClient | Tx;

const access = () => ({ kind: 'request', companyId: currentCompanyId() }) as const;

/**
 * The API's database client (MongoDB). Tenant isolation:
 *
 * - every ERP model access needs a company in the request context, or it throws;
 * - `companyId` is added to the filter of every read, update and delete, and to every new document;
 * - references may only point at records of the same company;
 * - a collection validator refuses documents without a company.
 *
 * Services keep using `this.prisma.<model>` and `this.prisma.transaction(fn)`; this class returns a Proxy that
 * routes those calls through guarded-client.ts. MongoDB has no row-level security, so never query ERP collections
 * around it: raw commands are not scoped.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService<AppConfig, true>) {
    super({ datasourceUrl: config.get('databaseUrl', { infer: true }) });
    return new Proxy(this, {
      get(target, property) {
        const model = modelOf(property);
        if (model) return guardModel(target, model, access());
        if (property === '$transaction')
          return (fn: (tx: Tx) => Promise<unknown>, options?: TransactionOptions) =>
            runTransaction(target, access(), fn, options);
        const value = Reflect.get(target, property, target) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.assertDatabaseReady();
    this.logger.log('Connected to MongoDB');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Run `fn` atomically. Every multi-step write in the API goes through here. With a company in the request context,
   * the transaction is scoped to it. `fn` may run more than once (see runTransaction).
   */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return runTransaction(this, access(), fn);
  }

  /** The database answers. */
  async ping(): Promise<void> {
    await this.$runCommandRaw({ ping: 1 });
  }

  /** Refuse to run without transactions, or without the unique indexes and validators that protect the data. */
  private async assertDatabaseReady(): Promise<void> {
    const hello = await this.$runCommandRaw({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid')
      throw new Error(
        'MongoDB must run as a replica set (a single node is enough): the API needs transactions. See docs/MONGODB.md.',
      );
    const applied = await this.databaseSchemaState.findUnique({ where: { id: 'schema' } });
    if (applied?.version !== SCHEMA_VERSION)
      throw new Error(
        `The database is not set up for this release (${applied ? `version ${applied.version}` : 'no setup'}, ` +
          `needs ${SCHEMA_VERSION}). Run: npm run db:setup`,
      );
  }
}

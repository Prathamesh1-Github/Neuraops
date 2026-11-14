import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { currentCompanyId } from '../common/context/request-context';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import type { AppConfig } from '../config/configuration';
import { TENANT_MODEL_DELEGATES } from './tenant-models';

/** Client used inside an interactive transaction. */
export type Tx = Prisma.TransactionClient;

/** Anything that can run queries: the root client or a transaction client. */
export type Db = PrismaClient | Tx;

const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;

/** Operations whose `where` gets `companyId` added (application-level tenant filter). */
const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
]);
/** Operations that only insert: company_id comes from the column default (current_company_id()). */
const INSERT_OPS = new Set(['create', 'createMany', 'createManyAndReturn']);

export class TenantContextMissingError extends Error {
  constructor(model: string) {
    super(`No company in the request context: refusing to query tenant model "${model}"`);
  }
}

type Delegate = Record<string, (args?: Record<string, unknown>) => unknown>;

function scopedArgs(op: string, args: Record<string, unknown> | undefined, companyId: string) {
  if (!WHERE_OPS.has(op)) return args;
  const a = { ...(args ?? {}) };
  a.where = { ...(a.where ?? {}), companyId };
  return a;
}

/**
 * Tenant isolation, layer 2 of 4 (see MULTI_TENANCY_PLAN.md §4):
 *
 * - Every ERP model access needs a company in the request context, or it throws.
 * - `companyId` is added to the `where` of every read, update and delete.
 * - Each query runs in a transaction that first sets `app.company_id`, which PostgreSQL row-level
 *   security (layer 4) checks on every row, and which fills company_id on insert. The setting is
 *   transaction-local, so it never outlives the query on a pooled connection.
 *
 * Services keep using `this.prisma.<model>` and `this.prisma.transaction(fn)` unchanged; this class
 * returns a Proxy that routes those calls.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly appRole: string;

  constructor(config: ConfigService<AppConfig, true>) {
    const appRole = config.get('databaseAppRole', { infer: true }) ?? '';
    super({
      adapter: new PrismaPg({
        connectionString: config.get('databaseUrl', { infer: true }),
        // Switch every pooled connection to the restricted application role (no BYPASSRLS).
        ...(appRole ? { options: `-c role=${appRole}` } : {}),
      }),
    });
    this.appRole = appRole;
    const base = this as PrismaService;
    return new Proxy(this, {
      get(target, prop) {
        if (typeof prop === 'string' && TENANT_MODEL_DELEGATES.has(prop)) return base.tenantDelegate(prop);
        const value = Reflect.get(target, prop, target) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.assertRowLevelSecurityApplies();
    this.logger.log('Connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Run `fn` atomically. Every multi-step write in the API goes through here. With a company in the
   * request context, the transaction is scoped to it before `fn` runs.
   */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const companyId = currentCompanyId();
    if (!companyId) return this.$transaction(fn, TX_OPTIONS);
    return this.$transaction(async (tx) => {
      await setCompany(tx, companyId);
      return fn(scopeTransaction(tx, companyId));
    }, TX_OPTIONS);
  }

  /** The database role queries run as, e.g. for health checks. */
  get applicationRole(): string {
    return this.appRole;
  }

  private tenantDelegate(model: string): Delegate {
    const raw = Reflect.get(this, model, this) as Delegate;
    const companyId = currentCompanyId();
    return new Proxy(raw, {
      get: (target, op) => {
        const fn = Reflect.get(target, op, target) as unknown;
        if (typeof op !== 'string' || typeof fn !== 'function') return fn;
        return (args?: Record<string, unknown>) => {
          if (!companyId) return Promise.reject(new TenantContextMissingError(model));
          if (!WHERE_OPS.has(op) && !INSERT_OPS.has(op)) return (fn as Delegate[string]).call(target, args);
          // One short transaction: set the tenant, then the query (batch transaction = same connection).
          return this.$transaction([
            setCompany(this, companyId),
            (fn as Delegate[string]).call(target, scopedArgs(op, args, companyId)) as Prisma.PrismaPromise<unknown>,
          ]).then(([, result]) => result);
        };
      },
    });
  }

  /** Refuse to run with a role that bypasses row-level security, outside development. */
  private async assertRowLevelSecurityApplies(): Promise<void> {
    const [role] = await this.$queryRaw<Array<{ name: string; bypass: boolean }>>`
      SELECT current_user::text AS name, (rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname = current_user`;
    if (!role?.bypass) return;
    const message = `Database role "${role?.name}" bypasses row-level security. Set DATABASE_APP_ROLE (default neuraops_app) or connect as a restricted role.`;
    if (process.env.NODE_ENV === 'production') throw new Error(message);
    this.logger.warn(message);
  }
}

function setCompany(db: { $executeRaw: PrismaClient['$executeRaw'] }, companyId: string): Prisma.PrismaPromise<number> {
  return db.$executeRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
}

/** Inside a tenant transaction: same application-level `where` filter on every tenant model. */
function scopeTransaction(tx: Tx, companyId: string): Tx {
  return new Proxy(tx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof prop !== 'string' || !TENANT_MODEL_DELEGATES.has(prop)) return value;
      const delegate = value as Delegate;
      return new Proxy(delegate, {
        get(d, op) {
          const fn = Reflect.get(d, op, d) as unknown;
          if (typeof op !== 'string' || typeof fn !== 'function') return fn;
          return (args?: Record<string, unknown>) => (fn as Delegate[string]).call(d, scopedArgs(op, args, companyId));
        },
      });
    },
  });
}

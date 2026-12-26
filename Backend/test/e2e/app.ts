import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { API_PREFIX, configureApp } from '../../src/app.setup';
import { hashPassword } from '../../src/common/auth/secrets';
import { PrismaService } from '../../src/database/prisma.service';
import { createOwnerClient } from '../../src/database/owner-client';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { MODELS } from '../../src/generated/prisma-metadata';
import { MODULES, type ModuleKey, type SystemRoleKey } from '../../src/modules/access/catalog';
import { ensureSystemRoles } from '../../src/modules/access/roles';
import { EMAIL_TRANSPORT, type MemoryTransport } from '../../src/modules/email/email.transport';
import { TEST_DATABASE_URL } from './env';

type Agent = Pick<ReturnType<typeof request>, 'get' | 'post' | 'put' | 'patch' | 'delete' | 'options'>;

export interface TestApp {
  app: INestApplication;
  /** The API's own client (scoped to the company of the request context). */
  prisma: PrismaService;
  /** Owner client for test setup and assertions: every write rule, but no company filter. */
  owner: PrismaClient;
  /** Emails sent during the test. */
  mail: MemoryTransport;
  /** Access token used by `api()` (set by `resetDatabase` / `signIn`). */
  token?: string;
  /** Requests authenticated with `token` (or the given token; pass null for anonymous). */
  api: (token?: string | null) => Agent;
  close: () => Promise<void>;
}

/** Boot the real application (same configuration as production) against the test database. */
export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    rawBody: true,
    logger: false,
  });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  const owner = createOwnerClient(TEST_DATABASE_URL);
  const server = app.getHttpServer();
  const t: TestApp = {
    app,
    prisma,
    owner,
    mail: app.get<MemoryTransport>(EMAIL_TRANSPORT),
    api: (token?: string | null) => {
      const bearer = token === undefined ? t.token : token;
      const agent = request(server);
      const wrap = (m: keyof Agent) => (path: string) => {
        const req = agent[m](path);
        return bearer ? req.set('Authorization', `Bearer ${bearer}`) : req;
      };
      return {
        get: wrap('get'),
        post: wrap('post'),
        put: wrap('put'),
        patch: wrap('patch'),
        delete: wrap('delete'),
        options: wrap('options'),
      };
    },
    close: async () => {
      await owner.$disconnect();
      await app.close();
    },
  };
  return t;
}

export const url = (path: string) => `/${API_PREFIX}${path}`;

/** The module catalogue (written when the API starts) and the setup state are kept across resets. */
const KEEP = ['modules', 'module_dependencies', 'permissions', 'schema_state'];

/**
 * Empty every application collection (the test database only), then create the default test company with
 * every module approved and sign in as its Company Admin, so ERP tests run like a real user.
 */
export async function resetDatabase(t: TestApp): Promise<TenantFixture> {
  // Raw deletes: append-only history has to go too, which the database layer refuses.
  const wipe = [...Object.values(MODELS).map((m) => m.collection), 'locks'].filter((n) => !KEEP.includes(n));
  await Promise.all(wipe.map((name) => t.owner.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
  t.mail.clear();
  const tenant = await createCompany(t, { name: 'Test Plant' });
  t.token = tenant.adminToken;
  return tenant;
}

export interface TenantFixture {
  companyId: string;
  roles: Record<SystemRoleKey, string>;
  adminEmail: string;
  adminToken: string;
}

let seq = 0;
export const PASSWORD = 'Plastics-Plant-2026!';

/** A company created directly in the database (ACTIVE, onboarded), with its Company Admin signed in. */
export async function createCompany(
  t: TestApp,
  opts: { name: string; modules?: ModuleKey[] | 'all'; status?: 'ACTIVE' | 'ONBOARDING' | 'SUSPENDED' },
): Promise<TenantFixture> {
  const n = ++seq;
  const company = await t.owner.company.create({
    data: {
      name: opts.name,
      email: `office${n}@plant${n}.test`,
      status: opts.status ?? 'ACTIVE',
      legalName: `${opts.name} Pvt Ltd`,
      phone: '+91 20 0000 0000',
      address: 'Plot 1, MIDC',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411019',
      onboardingCompletedAt: opts.status === 'ONBOARDING' ? null : new Date(),
      activatedAt: new Date(),
    },
  });
  const roles = await t.owner.$transaction((tx) => ensureSystemRoles(tx as never, company.id));
  const modules =
    opts.modules === undefined || opts.modules === 'all'
      ? MODULES.filter((m) => !m.core).map((m) => m.key)
      : opts.modules;
  if (modules.length) {
    await t.owner.companyModule.createMany({
      data: modules.map((moduleKey) => ({
        companyId: company.id,
        moduleKey,
        status: 'APPROVED' as const,
        approvedAt: new Date(),
      })),
    });
  }
  const adminEmail = `admin${n}@plant${n}.test`;
  await createUser(t, { companyId: company.id, roleId: roles.COMPANY_ADMIN, email: adminEmail, name: `Admin ${n}` });
  const adminToken = opts.status === 'SUSPENDED' ? '' : await signIn(t, adminEmail);
  return { companyId: company.id, roles, adminEmail, adminToken };
}

let passwordHash: Promise<string> | null = null;

/** A verified, active user; with `companyId` + `roleId` a member of that company, otherwise a Super Admin. */
export async function createUser(
  t: TestApp,
  opts: { email: string; name: string; companyId?: string; roleId?: string; superAdmin?: boolean },
): Promise<string> {
  passwordHash ??= hashPassword(PASSWORD);
  const user = await t.owner.user.create({
    data: {
      email: opts.email,
      name: opts.name,
      passwordHash: await passwordHash,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      isSuperAdmin: opts.superAdmin ?? false,
    },
  });
  if (opts.companyId && opts.roleId) {
    await t.owner.companyMembership.create({
      data: { companyId: opts.companyId, userId: user.id, roleId: opts.roleId },
    });
  }
  return user.id;
}

export async function signIn(t: TestApp, email: string, portal: 'company' | 'platform' = 'company'): Promise<string> {
  const res = await t
    .api(null)
    .post(url(portal === 'platform' ? '/auth/platform/login' : '/auth/login'))
    .send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`Sign-in of ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

import { AppModule } from '../../src/app.module';
import { API_PREFIX } from '../../src/app.setup';
import { routeInventory, type InventoryRoute } from '../../src/common/auth/route-inventory';
import { MODULES } from '../../src/modules/access/catalog';
import { createCompany, createTestApp, createUser, resetDatabase, signIn, url, type TestApp } from './app';

/**
 * Every registered route, checked against the running application:
 * - the router serves exactly the routes of the metadata inventory (so the unit route-coverage test sees
 *   every route the server answers);
 * - every non-public route refuses an anonymous caller, a company user without permissions, a company
 *   without the module, and the Super Admin on company routes, at the guard, before any handler runs.
 * Requests that would pass the guard are never sent, so this suite writes nothing.
 */

interface Layer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
}

const ID = '0'.repeat(24);
/** A concrete path for a route pattern: every parameter gets an id-shaped value. */
const concrete = (path: string) => url(path.replace(/:[A-Za-z_]+/g, ID));

describe('Route access (every registered route)', () => {
  let t: TestApp;
  let routes: InventoryRoute[];
  let noPermissionToken: string;
  let superAdminToken: string;
  let noModulesAdminToken: string;

  beforeAll(async () => {
    t = await createTestApp();
    const tenant = await resetDatabase(t); // every module approved
    const role = await t.owner.role.create({ data: { companyId: tenant.companyId, name: 'No permissions' } });
    await createUser(t, {
      email: 'nobody@plant.test',
      name: 'Nobody',
      companyId: tenant.companyId,
      roleId: role.id,
    });
    noPermissionToken = await signIn(t, 'nobody@plant.test');
    await createUser(t, { email: 'root@neuraops.test', name: 'Root', superAdmin: true });
    superAdminToken = await signIn(t, 'root@neuraops.test', 'platform');
    noModulesAdminToken = (await createCompany(t, { name: 'Core Only Plant', modules: [] })).adminToken;
    routes = await routeInventory(AppModule);
  });

  afterAll(async () => {
    await t.close();
  });

  /** Sends each route with the token and returns those whose answer differs from the expected one. */
  async function refusals(list: InventoryRoute[], token: string | null, status: number, code: string) {
    const wrong: string[] = [];
    for (const r of list) {
      const res = await t.api(token)[r.method.toLowerCase() as 'get'](concrete(r.path));
      if (res.status !== status || res.body?.code !== code) wrong.push(`${r.route} → ${res.status} ${res.body?.code}`);
    }
    return wrong;
  }

  it('the router serves exactly the routes of the inventory, plus the Swagger docs when enabled', () => {
    const stack = (t.app.getHttpAdapter().getInstance() as { router: { stack: Layer[] } }).router.stack;
    const api: string[] = [];
    const outside: string[] = [];
    const prefix = `/${API_PREFIX}`;
    for (const layer of stack) {
      if (!layer.route) continue;
      for (const p of Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]) {
        for (const [m, on] of Object.entries(layer.route.methods)) {
          if (!on || m === '_all') continue;
          if (p === prefix || p.startsWith(`${prefix}/`))
            api.push(`${m.toUpperCase()} ${p.slice(prefix.length) || '/'}`);
          else outside.push(`${m.toUpperCase()} ${p}`);
        }
      }
    }
    const inventory = routes.map((r) => r.route);
    expect(new Set(inventory).size).toBe(inventory.length);
    expect(api.filter((r) => !inventory.includes(r))).toEqual([]);
    expect(inventory.filter((r) => !api.includes(r))).toEqual([]);
    expect(api.length).toBeGreaterThan(250);
    // Outside the API prefix (and the guard) only the OpenAPI docs are served: SwaggerModule.setup in
    // app.setup.ts, enabled here by SWAGGER_ENABLED=true and off by default in production.
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.filter((r) => !/^GET \/api\/docs(-json|-yaml|\/.*)?$/.test(r))).toEqual([]);
  });

  it('every route has a policy; public ones are only authentication, webhooks and health', () => {
    expect(routes.filter((r) => !r.policy).map((r) => r.route)).toEqual([]);
    for (const r of routes.filter((x) => x.policy === 'public'))
      expect(r.route).toMatch(/^(GET|POST) \/(auth|webhooks|health)(\/|$)/);
  });

  it('refuses every non-public route without a session (401), before any handler runs', async () => {
    const protectedRoutes = routes.filter((r) => r.policy !== 'public');
    expect(protectedRoutes.length).toBeGreaterThan(240);
    expect(await refusals(protectedRoutes, null, 401, 'UNAUTHENTICATED')).toEqual([]);
    expect(await refusals(protectedRoutes, 'not-a-token', 401, 'INVALID_TOKEN')).toEqual([]);
  });

  it('refuses a company user without permissions on every company route (403) and every platform route', async () => {
    const company = routes.filter((r) => r.policy === 'company');
    expect(company.length).toBeGreaterThan(200);
    expect(await refusals(company, noPermissionToken, 403, 'PERMISSION_DENIED')).toEqual([]);
    const platform = routes.filter((r) => r.policy === 'platform');
    expect(platform.length).toBeGreaterThan(20);
    expect(await refusals(platform, noPermissionToken, 403, 'PLATFORM_ONLY')).toEqual([]);
  });

  it('refuses even a Company Admin on routes of modules the company has not been granted', async () => {
    const coreModules = new Set<string>(MODULES.filter((m) => m.core).map((m) => m.key));
    const gated = routes.filter(
      (r) => r.policy === 'company' && r.permission && !coreModules.has(r.permission.split('.')[0]),
    );
    expect(gated.length).toBeGreaterThan(150);
    expect(await refusals(gated, noModulesAdminToken, 403, 'MODULE_NOT_ENABLED')).toEqual([]);
  });

  it('refuses the Super Admin on every company route (no access to company data)', async () => {
    const company = routes.filter((r) => r.policy === 'company');
    expect(await refusals(company, superAdminToken, 403, 'COMPANY_ONLY')).toEqual([]);
  });
});

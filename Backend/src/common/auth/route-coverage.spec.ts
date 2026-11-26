import { Controller, Get, HttpException, type ExecutionContext, type Type } from '@nestjs/common';
import { CONTROLLER_WATERMARK } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule } from '../../app.module';
import { PERMISSION_KEYS } from '../../modules/access/catalog';
import { AccessGuard } from './access.guard';
import { discoverControllers, routesOf, type InventoryRoute } from './route-inventory';

/**
 * Route access policies, checked over every controller registered in the application (discovered from
 * AppModule's metadata, not a hand-kept list), so a new controller or route is covered automatically.
 * The e2e suite `route-access.e2e-spec.ts` checks the same inventory against the running router and
 * calls every route without the required access.
 */

/** Every class in src/ decorated with @Controller (a cross-check that discovery is complete). */
async function controllersInSource(): Promise<Type[]> {
  const root = join(__dirname, '..', '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'generated' && e.name !== 'node_modules') walk(p);
      } else if (p.endsWith('.ts') && !p.endsWith('.spec.ts') && readFileSync(p, 'utf8').includes('@Controller(')) {
        files.push(p);
      }
    }
  };
  walk(root);
  const found: Type[] = [];
  for (const f of files) {
    for (const exp of Object.values((await import(f)) as Record<string, unknown>)) {
      if (typeof exp === 'function' && Reflect.getMetadata(CONTROLLER_WATERMARK, exp)) found.push(exp as Type);
    }
  }
  return found;
}

describe('route access policies', () => {
  let controllers: Type[];
  let all: InventoryRoute[];

  beforeAll(async () => {
    controllers = await discoverControllers(AppModule);
    all = routesOf(controllers);
  });

  it('discovers every controller declared in the source', async () => {
    const missing = (await controllersInSource()).filter((c) => !controllers.includes(c)).map((c) => c.name);
    expect(missing).toEqual([]);
    // Including the controllers added after the original fixed list (OI, maintenance, D8, inventory).
    for (const name of ['OperationsController', 'MaintenanceController', 'ProductionOrderController'])
      expect(controllers.map((c) => c.name)).toContain(name);
  });

  it('finds the API routes, each once', () => {
    expect(all.length).toBeGreaterThan(250);
    const dupes = all.map((r) => r.route).filter((r, i, a) => a.indexOf(r) !== i);
    expect(dupes).toEqual([]);
  });

  it('every route declares who may call it (deny by default)', () => {
    expect(all.filter((r) => !r.policy).map((r) => r.route)).toEqual([]);
  });

  it('every company route maps to a permission that exists', () => {
    const bad = all
      .filter((r) => r.policy === 'company' && !PERMISSION_KEYS.has(r.permission ?? ''))
      .map((r) => `${r.route} → ${r.permission}`);
    expect(bad).toEqual([]);
  });

  it('only authentication, webhooks and health are public', () => {
    const publicRoutes = all.filter((r) => r.policy === 'public').map((r) => r.route);
    expect(publicRoutes.length).toBeGreaterThan(0);
    for (const r of publicRoutes) expect(r).toMatch(/^(GET|POST) \/(auth|webhooks|health)(\/|$)/);
  });

  it('platform routes are Super Admin only; company admin routes need a company session', () => {
    for (const r of all.filter((x) => x.path.startsWith('/platform'))) expect(r.policy).toBe('platform');
    for (const r of all.filter((x) => x.path.startsWith('/company'))) expect(r.policy).toBe('company');
  });

  it('ERP data routes use the expected modules', () => {
    const perm = (route: string) => all.find((r) => r.route === route)?.permission;
    expect(perm('GET /finance')).toBe('finance.view');
    expect(perm('DELETE /finance/:id')).toBe('finance.delete');
    expect(perm('GET /financial/invoice/:id')).toBe('invoicing.view');
    expect(perm('PUT /orders/cancel/:id')).toBe('sales.cancel');
    expect(perm('POST /orders/:id/payments')).toBe('sales.edit');
    expect(perm('POST /rawmaterialstock')).toBe('grn.create');
    expect(perm('POST /product/cost-preview')).toBe('products.view');
    expect(perm('GET /dashboard/inventory')).toBe('inventory.view');
    // Controllers outside the original fixed list.
    expect(perm('POST /production/:id/corrections')).toBe('production.correct');
    expect(perm('POST /production-readiness/signoff')).toBe('production.signoff');
    expect(perm('POST /inventory/adjustments')).toBe('inventory.edit');
  });

  it('flags a controller whose route has no policy (the check is not vacuous)', () => {
    @Controller('undecorated')
    class UndecoratedController {
      @Get()
      list() {
        return [];
      }
    }
    expect(
      routesOf([UndecoratedController])
        .filter((r) => !r.policy)
        .map((r) => r.route),
    ).toEqual(['GET /undecorated']);
  });

  it('the guard refuses a route without a policy before reading any credential', async () => {
    @Controller('undecorated')
    class UndecoratedController {
      @Get()
      list() {
        return [];
      }
    }
    const guard = new AccessGuard(new Reflector(), {} as never, {} as never, {} as never);
    const request = { method: 'GET', headers: {} };
    const context = {
      getType: () => 'http',
      getHandler: () => Object.getOwnPropertyDescriptor(UndecoratedController.prototype, 'list')!.value as object,
      getClass: () => UndecoratedController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const error = (await guard.canActivate(context).catch((e: unknown) => e)) as HttpException;
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({ code: 'NO_ACCESS_POLICY' });
  });
});

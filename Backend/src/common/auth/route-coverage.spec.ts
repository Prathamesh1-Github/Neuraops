import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { AuthController } from '../../modules/auth/auth.controller';
import { CompanyAdminController } from '../../modules/company-admin/company-admin.controller';
import { CustomersController } from '../../modules/customers/customers.controller';
import { DashboardController } from '../../modules/dashboard/dashboard.controller';
import { EmailWebhookController } from '../../modules/email/email-webhook.controller';
import { FinanceController } from '../../modules/finance/finance.controller';
import { HealthController } from '../../modules/health/health.controller';
import { LedgersController } from '../../modules/ledgers/ledgers.controller';
import { MachinesController } from '../../modules/machines/machines.controller';
import { ManualJobsController } from '../../modules/manual-jobs/manual-jobs.controller';
import { PackagingMaterialsController, RawMaterialsController } from '../../modules/materials/materials.controllers';
import { CustomerInsightsController, OrdersController } from '../../modules/orders/orders.controller';
import { PlatformController } from '../../modules/platform/platform.controller';
import { ProductProductionController } from '../../modules/product-production/product-production.controller';
import { ProductionController } from '../../modules/production/production.controller';
import { ProductsController } from '../../modules/products/products.controller';
import { StockIntakeController } from '../../modules/stock-intake/stock-intake.controller';
import { SuppliersController } from '../../modules/suppliers/suppliers.controller';
import { PERMISSION_KEYS } from '../../modules/access/catalog';
import { resolveRoutePolicy } from './access.guard';

const CONTROLLERS = [
  AuthController,
  CompanyAdminController,
  PlatformController,
  EmailWebhookController,
  HealthController,
  DashboardController,
  MachinesController,
  RawMaterialsController,
  PackagingMaterialsController,
  SuppliersController,
  CustomersController,
  ManualJobsController,
  ProductsController,
  ProductionController,
  ProductProductionController,
  StockIntakeController,
  OrdersController,
  CustomerInsightsController,
  LedgersController,
  FinanceController,
];

interface Route {
  route: string;
  policy: string | undefined;
  permission: string | undefined;
}

function routes(): Route[] {
  const reflector = new Reflector();
  const out: Route[] = [];
  for (const ctrl of CONTROLLERS) {
    const base = Reflect.getMetadata(PATH_METADATA, ctrl) as string;
    // Walk the prototype chain: CRUD routes are declared on a generated base class.
    const names = new Set<string>();
    for (
      let p = ctrl.prototype as object | null;
      p && p !== Object.prototype;
      p = Object.getPrototypeOf(p) as object | null
    ) {
      for (const n of Object.getOwnPropertyNames(p)) names.add(n);
    }
    for (const name of names) {
      const handler = (ctrl.prototype as unknown as Record<string, unknown>)[name];
      if (typeof handler !== 'function' || name === 'constructor') continue;
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      if (path === undefined) continue;
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
      const { policy, permission } = resolveRoutePolicy(reflector, handler, ctrl, method);
      out.push({ route: `${method} /${base}/${path}`.replace(/\/+/g, '/').replace(/\/$/, ''), policy, permission });
    }
  }
  return out;
}

describe('route access policies', () => {
  const all = routes();

  it('finds the API routes', () => {
    expect(all.length).toBeGreaterThan(150);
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
    for (const r of publicRoutes) expect(r).toMatch(/^(GET|POST) \/(auth|webhooks|health)/);
  });

  it('platform routes are Super Admin only; company admin routes need a company session', () => {
    for (const r of all.filter((x) => x.route.includes(' /platform'))) expect(r.policy).toBe('platform');
    for (const r of all.filter((x) => x.route.includes(' /company'))) expect(r.policy).toBe('company');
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
  });
});

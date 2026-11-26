import { RequestMethod, type DynamicModule, type Type } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { resolveRoutePolicy, type RoutePolicy } from './access.guard';

/**
 * The application's route inventory, read from the same Nest metadata the framework uses to register
 * routes: the controllers reachable from the root module (static and dynamic imports, forwardRef,
 * async modules) and each handler's method, path and access policy. Used by the route-coverage tests so
 * that a new controller or route is checked automatically; never used at runtime.
 */
export interface InventoryRoute extends RoutePolicy {
  method: string;
  /** Path without the global prefix, e.g. `/production-orders/:id`. */
  path: string;
  /** `METHOD /path`, e.g. `GET /production-orders/:id`. */
  route: string;
  controller: string;
  handler: string;
}

type ModuleRef = Type | DynamicModule | Promise<DynamicModule> | { forwardRef: () => unknown } | undefined;

/** Every controller class registered under `root`, in discovery order. */
export async function discoverControllers(root: Type): Promise<Type[]> {
  const seen = new Set<unknown>();
  const controllers = new Set<Type>();
  const visit = async (ref: ModuleRef): Promise<void> => {
    if (!ref) return;
    if (ref instanceof Promise) return visit(await ref);
    if (typeof ref === 'object' && 'forwardRef' in ref) return visit(ref.forwardRef() as ModuleRef);
    if (seen.has(ref)) return;
    seen.add(ref);
    const dynamic = typeof ref === 'object' && 'module' in ref ? ref : undefined;
    const cls = dynamic ? dynamic.module : (ref as Type);
    const own = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, cls) ?? []) as Type[];
    for (const c of [...own, ...(dynamic?.controllers ?? [])]) controllers.add(c);
    const imports = (Reflect.getMetadata(MODULE_METADATA.IMPORTS, cls) ?? []) as ModuleRef[];
    for (const i of [...imports, ...((dynamic?.imports ?? []) as ModuleRef[])]) await visit(i);
  };
  await visit(root);
  return [...controllers];
}

const join = (...parts: string[]) => `/${parts.join('/')}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
const paths = (p: unknown): string[] => (Array.isArray(p) ? (p as string[]) : [typeof p === 'string' ? p : '']);

/** Every route of the given controllers with its access policy (handlers on generated base classes included). */
export function routesOf(controllers: Type[]): InventoryRoute[] {
  const reflector = new Reflector();
  const out: InventoryRoute[] = [];
  for (const ctrl of controllers) {
    const names = new Set<string>();
    for (let p = ctrl.prototype as object | null; p && p !== Object.prototype; p = Object.getPrototypeOf(p) as object) {
      for (const n of Object.getOwnPropertyNames(p)) names.add(n);
    }
    for (const name of names) {
      if (name === 'constructor') continue;
      const handler = (ctrl.prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') continue;
      const sub = Reflect.getMetadata(PATH_METADATA, handler) as unknown;
      if (sub === undefined) continue;
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
      const policy = resolveRoutePolicy(reflector, handler, ctrl, method);
      for (const base of paths(Reflect.getMetadata(PATH_METADATA, ctrl))) {
        for (const p of paths(sub)) {
          const path = join(base, p);
          out.push({ ...policy, method, path, route: `${method} ${path}`, controller: ctrl.name, handler: name });
        }
      }
    }
  }
  return out;
}

/** The full inventory of the application rooted at `root`. */
export async function routeInventory(root: Type): Promise<InventoryRoute[]> {
  return routesOf(await discoverControllers(root));
}

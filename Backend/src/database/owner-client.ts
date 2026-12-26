import { PrismaClient } from '../generated/prisma/client';
import { guardModel, modelOf, runTransaction, type TransactionOptions, type Tx } from './guarded-client';

/**
 * A client for scripts and tests that work across companies. It has every write rule of PrismaService but no company
 * filter, and ERP records need an explicit companyId. The API never uses it.
 */
export function createOwnerClient(url: string): PrismaClient {
  const client = new PrismaClient({ datasourceUrl: url });
  const access = { kind: 'owner' } as const;
  return new Proxy(client, {
    get(target, property) {
      const model = modelOf(property);
      if (model) return guardModel(target, model, access);
      if (property === '$transaction')
        return (fn: (tx: Tx) => Promise<unknown>, options?: TransactionOptions) =>
          runTransaction(target, access, fn, options);
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

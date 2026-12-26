import { indexesOf, validatorOf } from '../../prisma/setup/set-up-database';
import { MODELS } from '../generated/prisma-metadata';
import { COLLECTION_CHECKS } from './collection-checks';
import { assertOperationAllowed } from './integrity-rules';
import { normalizeArgs, normalizeWhere } from './query-args';
import { prepareCreate, prepareUpdate, WritePlan } from './write-data';

const A = 'a'.repeat(24);
const B = 'b'.repeat(24);

describe('query filters keep SQL semantics', () => {
  it('comparisons never match a null', () => {
    const now = new Date();
    expect(normalizeWhere('User', { lockedUntil: { lt: now } })).toEqual({
      lockedUntil: { lt: now },
      AND: [{ lockedUntil: { not: null } }],
    });
    expect(normalizeWhere('User', { phone: { not: 'x' } })).toEqual({
      phone: { not: 'x' },
      AND: [{ phone: { not: null } }],
    });
    // Required fields, "is null" and "is not null" stay as they are.
    for (const where of [{ createdAt: { lt: now } }, { lockedUntil: null }, { lockedUntil: { not: null } }])
      expect(normalizeWhere('User', where)).toEqual(where);
  });

  it('keeps an existing AND', () => {
    expect(normalizeWhere('User', { AND: { name: 'x' }, phone: { not: 'y' } })).toEqual({
      AND: [{ name: 'x' }, { phone: { not: null } }],
      phone: { not: 'y' },
    });
  });

  it('text that is not an id matches nothing, at any depth', () => {
    expect(normalizeWhere('Order', { id: 'nope' })).toEqual({ id: 'f'.repeat(24) });
    expect(normalizeWhere('Order', { id: { in: [A, 'nope'] } })).toEqual({ id: { in: [A] } });
    expect(normalizeWhere('Order', { OR: [{ customer: { id: 'x' } }] })).toEqual({
      OR: [{ customer: { id: 'f'.repeat(24) } }],
    });
    expect(normalizeWhere('CompanyModule', { companyId_moduleKey: { companyId: 'x', moduleKey: 'm' } })).toEqual({
      companyId_moduleKey: { companyId: 'f'.repeat(24), moduleKey: 'm' },
    });
  });

  it('searches for the text as typed', () => {
    expect(normalizeWhere('User', { name: { contains: 'a.b (c)', mode: 'insensitive' } })).toEqual({
      name: { contains: 'a\\.b \\(c\\)', mode: 'insensitive' },
    });
    expect(normalizeWhere('User', { name: 'a.b' })).toEqual({ name: 'a.b' });
  });

  it('normalises the filters of included relations', () => {
    expect(normalizeArgs('Order', { include: { deliveries: { where: { invoiceId: 'x' } } } })).toEqual({
      include: { deliveries: { where: { invoiceId: 'f'.repeat(24) } } },
    });
  });
});

describe('new documents are complete', () => {
  const order = {
    customerId: A,
    productId: B,
    quantityOrdered: 1,
    deliveryDate: new Date(),
    sellingPrice: 1,
  };

  it('fills id, company, timestamps and explicit nulls', () => {
    const plan = new WritePlan(A);
    const data = prepareCreate('Order', order, plan);
    expect(data).toMatchObject({
      companyId: A,
      orderNumber: null,
      notes: null,
      createdAt: plan.now,
      updatedAt: plan.now,
    });
    expect(data.id).toMatch(/^[0-9a-f]{24}$/);
    expect(plan.created).toEqual([{ model: 'Order', id: data.id }]);
  });

  it('checks references within the company', () => {
    const plan = new WritePlan(A);
    prepareCreate('Order', order, plan);
    expect(plan.references.map((r) => [r.target, r.key])).toEqual([
      ['BusinessCustomer', { companyId: A, id: A }],
      ['Product', { companyId: A, id: B }],
    ]);
    // An optional reference carries only the id; the company is still checked.
    const update = new WritePlan(A);
    prepareUpdate('Production', { productId: B }, update, A);
    expect(update.references.map((r) => r.key)).toEqual([{ id: B, companyId: A }]);
  });

  it('nested children take the company and the parent reference from their parent', () => {
    const plan = new WritePlan(A);
    const data = prepareCreate(
      'Role',
      { companyId: A, name: 'x', permissions: { create: [{ permissionKey: 'p' }] } },
      plan,
    );
    const [child] = (data.permissions as { create: Array<Record<string, unknown>> }).create;
    expect(child).not.toHaveProperty('roleId');
    expect(plan.created.map((c) => c.model)).toEqual(['Role', 'RolePermission']);
  });

  it('refuses ERP data without a company, for another company, or moved to one', () => {
    expect(() => prepareCreate('Order', order, new WritePlan(undefined))).toThrow(/No company/);
    expect(() => prepareCreate('Order', { ...order, companyId: B }, new WritePlan(A))).toThrow(/another company/);
    expect(() => prepareUpdate('Order', { companyId: B }, new WritePlan(A), A)).toThrow(/another company/);
  });
});

describe('database setup', () => {
  it('makes unique indexes on optional fields ignore documents without a value', () => {
    const byName = Object.fromEntries(indexesOf(MODELS.BusinessCustomer).map((i) => [i.name, i]));
    expect(byName.business_customers_fssai_number_key).toMatchObject({
      unique: true,
      partialFilterExpression: { fssai_number: { $type: 'string' } },
    });
    expect(byName.business_customers_email_key).not.toHaveProperty('partialFilterExpression');
  });

  it('gives every index of a collection its own name', () => {
    for (const meta of Object.values(MODELS)) {
      const names = indexesOf(meta).map((i) => i.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('every collection check belongs to a collection and uses its fields', () => {
    const byCollection = new Map(Object.entries(MODELS).map(([name, m]) => [m.collection, { name, m }]));
    for (const [collection, checks] of Object.entries(COLLECTION_CHECKS)) {
      const entry = byCollection.get(collection);
      expect(entry).toBeDefined();
      const columns = new Set(Object.values(entry!.m.fields).map((f) => f.column));
      const used = JSON.stringify(checks).match(/"\$[a-z]+(_[a-z]+)+"/g) ?? [];
      for (const field of used) expect(columns).toContain(field.slice(2, -1));
      expect(JSON.stringify(validatorOf(entry!.name, entry!.m))).toContain('$expr');
    }
  });
});

describe('history', () => {
  it('is append-only', () => {
    expect(() => assertOperationAllowed('StockMovement', 'update')).toThrow(/append-only/);
    expect(() => assertOperationAllowed('AuditLog', 'delete')).toThrow(/append-only/);
    expect(() => assertOperationAllowed('ProductionOrder', 'delete')).toThrow(/not permitted/);
    expect(() => assertOperationAllowed('ProductionOrder', 'update')).not.toThrow();
  });
});

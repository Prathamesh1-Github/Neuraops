import { diffJson, type Difference } from './diff';
import { call, type ApiResponse } from './http';
import { IGNORE_KEYS, type CaseResult } from './run';

type Side = 'legacy' | 'next';
type Ids = Record<string, string>;
type PathArg = string | ((ids: Ids) => string);
/** A request body, or a function of the side's ids that returns one. */
type BodyArg = unknown;

const HEX24 = /^[0-9a-f]{24}$/;

/**
 * Documented difference: the legacy API regenerated the _id of every BOM line (rawMaterials,
 * components) whenever a product was re-costed; the new API keeps line ids stable. Nothing
 * references BOM line ids, so they are not compared.
 */
const BOM_LINE_IDS = ['products.*', 'product'].flatMap((p) =>
  ['rawMaterials', 'components'].flatMap((l) => ['_id', 'id'].map((k) => `$.${p}.${l}.*.${k}`)),
);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Replays the same writes on both servers and compares every response.
 * Records created during the scenario get different ids on each side; the harness learns the
 * pairing (next id → legacy id) from the responses and maps it before comparing. Timestamps set
 * to "now" by either server are compared with a small tolerance.
 */
class Scenario {
  readonly results: CaseResult[] = [];
  private readonly ids: Record<Side, Ids> = { legacy: {}, next: {} };
  private readonly idMap = new Map<string, string>();

  constructor(
    private readonly bases: Record<Side, string>,
    private readonly known: Set<string>,
  ) {}

  private learn(l: unknown, n: unknown): void {
    if (typeof l === 'string' && typeof n === 'string') {
      if (HEX24.test(l) && HEX24.test(n) && l !== n && !this.known.has(n) && !this.idMap.has(n)) this.idMap.set(n, l);
      return;
    }
    if (Array.isArray(l) && Array.isArray(n)) {
      l.forEach((x, i) => this.learn(x, n[i]));
      return;
    }
    if (l && n && typeof l === 'object' && typeof n === 'object') {
      for (const k of Object.keys(l))
        if (k in n) this.learn((l as Record<string, unknown>)[k], (n as Record<string, unknown>)[k]);
    }
  }

  private mapIds(v: unknown): unknown {
    if (typeof v === 'string') {
      if (this.idMap.has(v)) return this.idMap.get(v);
      // ids inside messages/links, e.g. "/orders/<id>"
      return v.replace(/[0-9a-f]{24}/g, (m) => this.idMap.get(m) ?? m);
    }
    if (Array.isArray(v)) return v.map((x) => this.mapIds(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.mapIds(x)]));
    return v;
  }

  /** Record an id discovered separately on each side (e.g. picked from a list). */
  set(key: string, legacy: string, next: string): void {
    this.ids.legacy[key] = legacy;
    this.ids.next[key] = next;
  }

  /** Run one request on both servers. `save(body)` may record created ids per side under a name. */
  async step(
    name: string,
    method: string,
    path: PathArg,
    body?: BodyArg,
    save?: (body: unknown) => Ids,
  ): Promise<{ legacy: ApiResponse; next: ApiResponse }> {
    const run = (side: Side) => {
      const p = typeof path === 'function' ? path(this.ids[side]) : path;
      const b = typeof body === 'function' ? (body as (ids: Ids) => unknown)(this.ids[side]) : body;
      return call(this.bases[side], method, p, b);
    };
    const legacy = await run('legacy');
    const next = await run('next');
    this.learn(legacy.body, next.body);
    if (save) {
      Object.assign(this.ids.legacy, save(legacy.body));
      Object.assign(this.ids.next, save(next.body));
    }
    const differences: Difference[] = diffJson(legacy.body, this.mapIds(next.body), {
      ignoreKeys: new Set([...IGNORE_KEYS, 'createdAt', 'updatedAt']),
      ignorePaths: BOM_LINE_IDS,
    }).filter(
      (d) =>
        !(
          typeof d.legacy === 'string' &&
          typeof d.next === 'string' &&
          ISO.test(d.legacy) &&
          ISO.test(d.next) &&
          Math.abs(Date.parse(d.legacy) - Date.parse(d.next)) < 15_000
        ),
    );
    if (legacy.status !== next.status)
      differences.unshift({ path: 'HTTP status', legacy: legacy.status, next: next.status });
    this.results.push({ name: `${method} ${name}`, status: [legacy.status, next.status], differences });
    return { legacy, next };
  }
}

const pick = (body: unknown, path: string): string => {
  const v = path
    .split('.')
    .reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), body);
  return typeof v === 'string' ? v : '';
};
const iso = (offsetDays: number, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

export async function runWriteScenario(legacyBase: string, nextBase: string): Promise<CaseResult[]> {
  // Ids that exist on both sides before the scenario (migrated data) are never remapped.
  const known = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === 'string' && HEX24.test(v)) known.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  for (const p of [
    '/product',
    '/rawmaterial',
    '/packaging-materials',
    '/machine',
    '/manualjob',
    '/businessCustomer',
    '/suppliers',
    '/orders',
    '/financial/invoice',
    '/financial/purchase-ledger',
    '/finance',
    '/production',
    '/productproduction',
    '/rawmaterialstock',
  ]) {
    collect((await call(nextBase, 'GET', p)).body);
  }
  const s = new Scenario({ legacy: legacyBase, next: nextBase }, known);
  const products = (await call(legacyBase, 'GET', '/product')).body as {
    products: Array<{ _id: string; productId: string }>;
  };
  const pid = (code: string) => products.products.find((p) => p.productId === code)!._id;
  const customers = (await call(legacyBase, 'GET', '/businessCustomer')).body as {
    customers: Array<{ _id: string; customerName: string }>;
  };
  const cust = (prefix: string) => customers.customers.find((c) => c.customerName.startsWith(prefix))!._id;
  const jobs = (await call(legacyBase, 'GET', '/manualjob')).body as { jobs: Array<{ _id: string }> };
  const raws = (await call(legacyBase, 'GET', '/rawmaterial')).body as {
    rawMaterials: Array<{ _id: string; rawMaterialCode: string }>;
  };
  const rawId = (code: string) => raws.rawMaterials.find((r) => r.rawMaterialCode === code)!._id;
  const suppliers = (await call(legacyBase, 'GET', '/suppliers')).body as {
    suppliers: Array<{ _id: string; supplierName: string }>;
  };
  const supplierId = (prefix: string) => suppliers.suppliers.find((x) => x.supplierName.startsWith(prefix))!._id;

  // ── Machines ──
  const machine = {
    machineId: 'imm-09 ',
    machineName: 'Test Press',
    machineType: 'Injection moulding',
    manufacturer: 'Acme',
    modelNumber: 'X1',
    yearOfManufacture: 2022,
    machineLocation: 'Hall Z',
    powerRequirement: 90,
    voltagePhase: '415 V',
    numberOfCavities: 8,
    idealCycleTime: 0.5,
    availableMachineTime: 20,
    coolingSystemType: 'Chilled water',
    lastMaintenanceDate: iso(-10),
    nextScheduledMaintenanceDate: iso(5),
    maintenanceFrequency: 'Monthly',
    supplierContact: 'Acme service',
    oee: 80,
    predictiveMaintenanceSystem: 'true',
    additionalNotes: '  trimmed  ',
  };
  await s.step('/machine (create)', 'POST', '/machine', machine, (b) => ({ machine: pick(b, 'machine._id') }));
  await s.step('/machine (missing fields)', 'POST', '/machine', { machineId: 'X', numberOfCavities: 0 });
  await s.step('/machine (duplicate code)', 'POST', '/machine', machine);
  await s.step('/machine/:id (update)', 'PUT', (i) => `/machine/${i.machine}`, {
    availableMachineTime: 22,
    status: 'Idle',
    mtbf: '300',
  });
  await s.step('/machine/:id (bad dates)', 'PATCH', (i) => `/machine/${i.machine}`, {
    nextScheduledMaintenanceDate: iso(-30),
  });
  await s.step('/machine/:id (bad enum)', 'PUT', (i) => `/machine/${i.machine}`, { status: 'Broken' });
  await s.step('/machine/:id (get)', 'GET', (i) => `/machine/${i.machine}`);
  await s.step(
    '/machine/:id (delete blocked)',
    'DELETE',
    '/machine/' +
      ((await call(legacyBase, 'GET', '/machine')).body as { machines: Array<{ _id: string }> }).machines[0]._id,
  );

  // ── Suppliers & customers & manual jobs ──
  const supplier = {
    supplierName: 'Test Polymers',
    contactPerson: 'A',
    phoneNumber: '1',
    email: 'TEST@POLY.example',
    address: 'X',
    gstNumber: '27aaaaa0000a1z5',
    paymentTerms: 'Net 45',
    materialsSupplied: 'PET; HDPE, PP',
  };
  await s.step('/suppliers (create)', 'POST', '/suppliers', supplier, (b) => ({ supplier: pick(b, 'supplier._id') }));
  // Collide on exactly one unique field: with several, which one a database reports is unspecified.
  await s.step('/suppliers (duplicate)', 'POST', '/suppliers', {
    ...supplier,
    supplierName: 'Other',
    gstNumber: '27ccccc0000c1z5',
  });
  await s.step('/suppliers/:id (update)', 'PUT', (i) => `/suppliers/${i.supplier}`, {
    paymentTerms: 'COD',
    materialsSupplied: ['Resin'],
  });
  const customer = {
    customerName: 'Test Bottlers',
    contactPerson: 'B',
    phoneNumber: '+91 1',
    email: 'buy@test.example',
    companyAddress: 'Y',
    gstNumber: '27bbbbb0000b1z5',
    fssaiNumber: '',
    cinNumber: 'u123',
    preferredPaymentTerms: 'Net 15',
    creditOfPayment: 'Within 15 Days',
    orderFrequency: 'Monthly',
    productsOrdered: [{ productId: pid('BTL-1000-CLR'), productName: 'Bottle', averageQuantity: 1000 }],
  };
  await s.step('/businessCustomer (create)', 'POST', '/businessCustomer', customer, (b) => ({
    customer: pick(b, 'customer._id'),
  }));
  await s.step('/businessCustomer (bad enums)', 'POST', '/businessCustomer', {
    ...customer,
    phoneNumber: '2',
    email: 'x@y',
    gstNumber: 'g2',
    orderFrequency: 'Daily',
  });
  await s.step('/businessCustomer/:id (update)', 'PUT', (i) => `/businessCustomer/${i.customer}`, {
    preferredPaymentTerms: 'Net 60',
  });
  await s.step(
    '/manualjob (create)',
    'POST',
    '/manualjob',
    {
      jobName: 'Test QC',
      department: 'Quality',
      jobType: 'Quality Check',
      expectedTimePerUnit: 0.01,
      costType: 'Hourly',
      costRate: 100,
      rawMaterials: [{ rawMaterialId: rawId('RM-PET-001'), rawMaterialName: 'PET' }],
      toolRequirement: ['Gauge'],
    },
    (b) => ({ job: pick(b, 'job._id') }),
  );
  await s.step('/manualjob (invalid)', 'POST', '/manualjob', {
    jobName: 'x',
    jobType: 'Nope',
    expectedTimePerUnit: -1,
  });

  // ── Materials ──
  await s.step(
    '/rawmaterial (create)',
    'POST',
    '/rawmaterial',
    {
      rawMaterialName: 'Test Resin',
      rawMaterialCode: 'rm-tst-001',
      category: 'Resin',
      purchaseUOM: 'Kg',
      leadTime: 3,
      minimumOrderQuantity: 100,
      pricePerUnit: 50,
      currentStockLevel: 1000,
      reorderPoint: 200,
      safetyStockLevel: 100,
      preferredSuppliers: 'Test Polymers, Sahyadri',
      qualityStandards: ['IS 1'],
    },
    (b) => ({ raw: pick(b, 'rawMaterial._id') }),
  );
  await s.step('/rawmaterial (safety > reorder)', 'POST', '/rawmaterial', {
    rawMaterialName: 'Bad',
    rawMaterialCode: 'rm-bad',
    category: 'X',
    purchaseUOM: 'Kg',
    reorderPoint: 10,
    safetyStockLevel: 50,
    leadTime: null,
  });
  // Price change on a BOM material re-costs products (and products built from them).
  await s.step('/rawmaterial/:id (price change)', 'PUT', `/rawmaterial/${rawId('RM-PET-001')}`, { pricePerUnit: 125 });
  await s.step('/product (re-costed)', 'GET', '/product');
  await s.step('/rawmaterial/:id (delete blocked)', 'DELETE', `/rawmaterial/${rawId('RM-PET-001')}`);
  await s.step(
    '/packaging-materials (create)',
    'POST',
    '/packaging-materials',
    {
      rawMaterialName: 'Test Box',
      rawMaterialCode: 'pk-tst',
      category: 'Box',
      purchaseUOM: 'Pieces',
      leadTime: 2,
      minimumOrderQuantity: 10,
      pricePerUnit: 5,
      currentStockLevel: 500,
      productsUsedFor: [
        { productId: { _id: pid('CAP-28-BLU') }, unitsPerPackage: 1000 },
        { productId: '', unitsPerPackage: 5 },
      ],
    },
    (b) => ({ pack: pick(b, 'material._id') }),
  );
  await s.step('/packaging-materials/:id (get)', 'GET', (i) => `/packaging-materials/${i.pack}`);

  // ── Products ──
  const product = {
    productId: 'tst-btl',
    productName: 'Test bottle',
    productCategory: 'Bottle',
    productSKU: 'tst-sku',
    sellingPrice: 6,
    batchSize: 1000,
    productWeight: 30,
    rawMaterials: [{ rawMaterialId: 'rm-pet-001', quantity: 0.001 }],
    components: [
      { productId: pid('PF-25-CLR'), quantity: 1 },
      { productId: pid('CAP-28-WHT'), quantity: 1 },
    ],
    machines: [{ machineId: 'sbm-01', cycleTime: 0.5 }],
    manualJobs: [{ jobId: jobs.jobs[0]._id }],
    productionWorkflow: [
      { type: 'machine', refId: 'SBM-01', stepName: 'Blow', order: 7 },
      { type: 'manual', refId: jobs.jobs[0]._id, stepName: 'QC', order: 3 },
    ],
    laborCost: 0.1,
    machineCost: 0.2,
    overheadCost: 0.05,
    profitMargin: 15,
    minimumStockLevel: 100,
    reorderPoint: 200,
    leadTime: 2,
    currentStock: 50,
  };
  await s.step('/product/cost-preview', 'POST', '/product/cost-preview', product);
  await s.step('/product/cost-preview (unknown code)', 'POST', '/product/cost-preview', {
    rawMaterials: [{ rawMaterialId: 'NOPE', quantity: 1 }],
  });
  await s.step('/product (create)', 'POST', '/product', product, (b) => ({ product: pick(b, 'product._id') }));
  await s.step('/product (min > reorder)', 'POST', '/product', {
    ...product,
    productId: 'x2',
    productSKU: 'x2',
    minimumStockLevel: 500,
    reorderPoint: 100,
  });
  await s.step('/product/:id (update)', 'PUT', (i) => `/product/${i.product}`, { profitMargin: 25, laborCost: 0.2 });
  await s.step(
    '/product/:id (self component)',
    'PUT',
    (i) => `/product/${i.product}`,
    (i: Ids) => ({ components: [{ productId: i.product, quantity: 1 }] }),
  );
  await s.step('/product/:id (get populated)', 'GET', (i) => `/product/${i.product}`);
  await s.step('/product/:id (component delete blocked)', 'DELETE', `/product/${pid('PF-25-CLR')}`);

  // ── Machine production ──
  const prod = {
    machineId: 'imm-01',
    productId: pid('PF-25-CLR'),
    productionDate: iso(0, 8),
    shift: 'Night',
    operatorName: 'T',
    availableMachineTime: 720,
    plannedProductionTime: 690,
    totalDowntime: 30,
    changeoverTime: 10,
    idealCycleTime: 0.275,
    totalUnitsProduced: 120000,
    scrapUnits: 900,
    reworkUnits: 100,
  };
  await s.step('/production (create)', 'POST', '/production', prod, (b) => ({
    production: pick(b, 'productionData._id'),
  }));
  await s.step('/production (unknown machine)', 'POST', '/production', { ...prod, machineId: 'NOPE' });
  await s.step('/production (cross-field)', 'POST', '/production', {
    ...prod,
    plannedProductionTime: 800,
    scrapUnits: 200000,
  });
  await s.step('/production/batch', 'POST', '/production/batch', {
    entries: [
      prod,
      { ...prod, machineId: 'IMM-03', productId: pid('CAP-28-WHT'), idealCycleTime: 0.2, totalUnitsProduced: 150000 },
    ],
  });
  await s.step('/production/batch (one invalid)', 'POST', '/production/batch', {
    entries: [prod, { ...prod, totalDowntime: 700 }],
  });
  await s.step('/production/:id (update)', 'PUT', (i) => `/production/${i.production}`, { totalDowntime: 45 });
  await s.step('/production/:id (delete)', 'DELETE', (i) => `/production/${i.production}`);
  await s.step('/production/summary', 'GET', '/production/summary');

  // ── Product production (stock movements) ──
  await s.step('/productproduction/estimated', 'POST', '/productproduction/estimated', [
    { productId: pid('BTL-1000-CLR'), totalUnitsProduced: 1000 },
    { productId: pid('PF-18-BLU'), goodUnitsProduced: 500, scrapUnits: 5 },
  ]);
  await s.step('/productproduction/actual', 'POST', '/productproduction/actual', [
    { actualMaterialUsed: { 'RM-PET-001': 2, X: '1.5' } },
    { actualMaterialUsed: { 'RM-PET-001': 3 } },
  ]);
  await s.step(
    '/productproduction (create)',
    'POST',
    '/productproduction',
    {
      productId: pid('PF-25-CLR'),
      machineId: 'imm-01',
      productionDate: iso(0, 9),
      shift: 'Day',
      totalUnitsProduced: 20000,
      scrapUnits: 150,
      reworkUnits: 20,
      actualMaterialUsed: { 'RM-PET-001': 515.5 },
      notes: 'regression',
    },
    (b) => ({ pp: pick(b, 'productionData._id') }),
  );
  await s.step('/productproduction (shortage)', 'POST', '/productproduction', {
    productId: pid('BTL-500-BLU'),
    totalUnitsProduced: 99_000_000,
  });
  await s.step('/productproduction (invalid units)', 'POST', '/productproduction', {
    productId: pid('PF-25-CLR'),
    totalUnitsProduced: 10,
    scrapUnits: 20,
  });
  await s.step('/productproduction/batch', 'POST', '/productproduction/batch', {
    entries: [
      { productId: pid('BTL-1000-CLR'), totalUnitsProduced: 3000, scrapUnits: 30 },
      { productId: pid('CAP-28-BLU'), totalUnitsProduced: 0 },
    ],
  });
  await s.step('/rawmaterial (after production)', 'GET', '/rawmaterial');
  await s.step('/productproduction/:id (delete reverses stock)', 'DELETE', (i) => `/productproduction/${i.pp}`);
  await s.step('/product (after reversal)', 'GET', '/product');

  // ── Stock intake ──
  const grn = {
    materialType: 'raw',
    rawMaterialId: 'rm-hdpe-001',
    batchNumber: 'B-T1',
    dateReceived: iso(0, 7),
    expiryDate: iso(400),
    quantityReceived: 1500,
    pricePerUnit: 107,
    gstRate: 18,
    stockLocation: 'Bay',
    supplierName: 'Konkan Petrochem Traders',
    supplierInvoiceNumber: 'SI/T/1',
  };
  await s.step('/rawmaterialstock (raw)', 'POST', '/rawmaterialstock', grn, (b) => ({
    payable: pick(b, 'purchaseLedger._id'),
  }));
  await s.step('/rawmaterialstock (packaging)', 'POST', '/rawmaterialstock', {
    ...grn,
    materialType: 'packaging',
    rawMaterialId: 'PK-CTN-PF',
    quantityReceived: 100,
    pricePerUnit: 63,
    unitOfMeasurement: undefined,
    supplierName: 'Shree Packaging Solutions',
  });
  await s.step('/rawmaterialstock (unknown supplier)', 'POST', '/rawmaterialstock', { ...grn, supplierName: 'Nobody' });
  await s.step('/rawmaterialstock (expiry before receipt)', 'POST', '/rawmaterialstock', {
    ...grn,
    expiryDate: iso(-5),
  });
  await s.step('/rawmaterialstock (list)', 'GET', '/rawmaterialstock');

  // ── Orders ──
  await s.step(
    '/orders (create, advance)',
    'POST',
    '/orders',
    {
      customerId: cust('Crystal'),
      productId: pid('CAP-28-BLU'),
      quantityOrdered: 50000,
      sellingPrice: 0.6,
      gstRate: 18,
      deliveryCost: 500,
      orderDate: iso(0, 11),
      deliveryDate: iso(7, 17),
      paymentTerms: { advanceRequired: true, advancePercentage: 50 },
      advancePayment: { amount: 17950, mode: 'NEFT', transactionId: 'ADV-T1' },
    },
    (b) => ({ order1: pick(b, 'order._id') }),
  );
  await s.step(
    '/orders (create, default credit)',
    'POST',
    '/orders',
    {
      customerId: cust('Nirmal'),
      productId: pid('PF-25-CLR'),
      quantityOrdered: 30000,
      sellingPrice: 4.5,
      deliveryCost: 1000,
      deliveryDate: iso(5, 17),
      notes: 'test',
    },
    (b) => ({ order2: pick(b, 'order._id') }),
  );
  await s.step('/orders (validation)', 'POST', '/orders', {
    customerId: cust('Nirmal'),
    productId: pid('PF-25-CLR'),
    quantityOrdered: 0,
    sellingPrice: 0,
  });
  await s.step('/orders (advance > value)', 'POST', '/orders', {
    customerId: cust('Nirmal'),
    productId: pid('PF-25-CLR'),
    quantityOrdered: 10,
    sellingPrice: 1,
    deliveryDate: iso(3),
    advancePayment: { amount: 100000, mode: 'Cash' },
  });
  await s.step('/orders (unknown customer)', 'POST', '/orders', {
    customerId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    productId: pid('PF-25-CLR'),
    quantityOrdered: 1,
    sellingPrice: 1,
    deliveryDate: iso(3),
  });
  await s.step('/orders/deliver/:id (partial)', 'PUT', (i) => `/orders/deliver/${i.order1}`, {
    quantityDelivered: 20000,
  });
  await s.step('/orders/deliver/:id (too many)', 'PUT', (i) => `/orders/deliver/${i.order1}`, { quantity: 999999 });
  await s.step('/orders/:id/payments', 'POST', (i) => `/orders/${i.order1}/payments`, {
    amount: 5000,
    mode: 'UPI',
    transactionId: 'UTR-T1',
  });
  await s.step('/orders/:id/payments (overpay)', 'POST', (i) => `/orders/${i.order1}/payments`, {
    amount: 10_000_000,
    mode: 'UPI',
  });
  await s.step('/orders/:id/payments (no mode)', 'POST', (i) => `/orders/${i.order1}/payments`, { amount: 10 });
  await s.step('/orders/:id/credit-notes', 'POST', (i) => `/orders/${i.order1}/credit-notes`, {
    amount: 300,
    reason: 'Rate Difference',
    notes: 'rate',
  });
  await s.step('/orders/complete/:id', 'PUT', (i) => `/orders/complete/${i.order1}`);
  await s.step('/orders/deliver/:id (completed)', 'PUT', (i) => `/orders/deliver/${i.order1}`, {
    quantityDelivered: 1,
  });
  await s.step('/orders/:id (after complete)', 'GET', (i) => `/orders/${i.order1}`);
  await s.step('/orders/bulk-deliver', 'PUT', '/orders/bulk-deliver', (i: Ids) => ({
    updates: [
      {
        id: i.order2,
        quantityDelivered: 10000,
        payment: { amount: 2000, mode: 'Cash' },
        creditNote: { amount: 100, reason: 'Quality Issue' },
      },
    ],
  }));
  await s.step('/orders/bulk-deliver (fails atomically)', 'PUT', '/orders/bulk-deliver', (i: Ids) => ({
    updates: [
      { id: i.order2, quantityDelivered: 1000 },
      { id: i.order2, payment: { amount: 99_999_999, mode: 'Cash' } },
    ],
  }));
  await s.step('/orders/:id (after failed bulk)', 'GET', (i) => `/orders/${i.order2}`);
  await s.step('/orders/cancel/:id', 'PUT', (i) => `/orders/cancel/${i.order2}`, { notes: 'customer cancelled' });
  await s.step('/orders/cancel/:id (again)', 'PUT', (i) => `/orders/cancel/${i.order2}`, {});

  // ── Ledgers & invoices ──
  const sl = await s.step('/financial/sales-ledger (list)', 'GET', '/financial/sales-ledger');
  const ledgerOf = (body: unknown, orderNumber: string) =>
    (
      (body as { ledgers: Array<{ _id: string; orderInfo?: { orderNumber: string } }> }).ledgers.find(
        (l) => l.orderInfo?.orderNumber === orderNumber,
      ) ?? { _id: '' }
    )._id;
  const openLegacy = ledgerOf(sl.legacy.body, 'SO-2026-0019');
  const openNext = ledgerOf(sl.next.body, 'SO-2026-0019');
  s.set('openLedger', openLegacy, openNext);
  await s.step('/financial/sales-ledger/:id (payment)', 'PUT', (i) => `/financial/sales-ledger/${i.openLedger}`, {
    payment: { amount: 1000, mode: 'RTGS', transactionId: 'R1' },
  });
  await s.step('/financial/sales-ledger (create)', 'POST', '/financial/sales-ledger', {});
  await s.step('/financial/purchase-ledger/:id (payment)', 'PUT', (i) => `/financial/purchase-ledger/${i.payable}`, {
    amount: 50000,
    mode: 'NEFT',
    transactionId: 'P1',
  });
  await s.step('/financial/purchase-ledger/:id (overpay)', 'PUT', (i) => `/financial/purchase-ledger/${i.payable}`, {
    payment: { amount: 99_999_999, mode: 'NEFT' },
  });
  await s.step('/financial/purchase-ledger/:id (get)', 'GET', (i) => `/financial/purchase-ledger/${i.payable}`);
  await s.step('/financial/purchase-ledger (manual)', 'POST', '/financial/purchase-ledger', {
    purchaseRef: 'SRV-T1',
    supplier: { name: 'Electrician' },
    totalAmount: 1200,
    dueDate: iso(10),
    items: [{ materialName: 'Service', quantity: 1, unitPrice: 1200, totalPrice: 1200 }],
  });
  await s.step('/financial/purchase-ledger (manual invalid)', 'POST', '/financial/purchase-ledger', {
    totalAmount: -1,
  });
  const inv = await s.step('/financial/invoice/order/:id', 'GET', (i) => `/financial/invoice/order/${i.order1}`);
  const invLegacy = (inv.legacy.body as { invoices: Array<{ _id: string }> }).invoices[0]?._id ?? '';
  const invNext = (inv.next.body as { invoices: Array<{ _id: string }> }).invoices[0]?._id ?? '';
  s.set('invoice', invLegacy, invNext);
  await s.step('/financial/invoice/:id/status', 'PUT', (i) => `/financial/invoice/${i.invoice}/status`, {
    status: 'Cancelled',
  });
  await s.step('/financial/invoice/:id/status (bad)', 'PUT', (i) => `/financial/invoice/${i.invoice}/status`, {
    status: 'Lost',
  });
  await s.step('/financial/invoice (create)', 'POST', '/financial/invoice', {});

  // ── Finance ──
  const fin = {
    period: '2026-08',
    rawMaterialCost: 100000,
    packagingCost: 5000,
    laborCost: 20000,
    utilityCost: 8000,
    shippingLogisticsCost: 3000,
    overheadCosts: 7000,
    machineMaintenanceCost: 2000,
    machineDepreciationCost: 4000,
    marketingAdvertisingExpense: 1000,
    warehousingStorageCost: 1500,
    otherFixedCost: 500,
    totalRevenue: 250000,
    totalProductionVolume: 50000,
    unitsSold: 48000,
    openingInventoryValue: 30000,
    closingInventoryValue: 35000,
    monthlyInflow: 200000,
    monthlyOutflow: 150000,
    upcomingPayments: [{ name: 'Rent', amount: 10000, dueInDays: 5 }],
    costReductionSuggestions: [{ area: 'Energy', savingPerUnit: 0.01, impact: 'Low', description: 'LED' }],
  };
  await s.step('/finance (create)', 'POST', '/finance', fin, (b) => ({ finance: pick(b, 'record._id') }));
  await s.step('/finance (upsert same period)', 'POST', '/finance', { period: '2026-08', laborCost: 25000 });
  await s.step('/finance (bad period)', 'POST', '/finance', { period: '2026-8', rawMaterialCost: -5 });
  await s.step('/finance (no period)', 'POST', '/finance', { rawMaterialCost: 5 });
  await s.step('/finance/:id (update)', 'PUT', (i) => `/finance/${i.finance}`, { totalRevenue: 260000 });
  await s.step('/finance/latest', 'GET', '/finance/latest');
  await s.step('/finance/:id (delete)', 'DELETE', (i) => `/finance/${i.finance}`);
  await s.step('/finance/:id (deleted)', 'GET', (i) => `/finance/${i.finance}`);

  // ── Deletes & final state ──
  await s.step('/product/:id (delete)', 'DELETE', (i) => `/product/${i.product}`);
  await s.step('/machine/:id (delete)', 'DELETE', (i) => `/machine/${i.machine}`);
  await s.step('/businessCustomer/:id (delete)', 'DELETE', (i) => `/businessCustomer/${i.customer}`);
  await s.step('/businessCustomer/:id (delete blocked)', 'DELETE', `/businessCustomer/${cust('Nirmal')}`);
  await s.step('/packaging-materials/:id (update)', 'PUT', (i) => `/packaging-materials/${i.pack}`, {
    pricePerUnit: 6,
    productsUsedFor: [],
  });
  await s.step('/packaging-materials/:id (delete)', 'DELETE', (i) => `/packaging-materials/${i.pack}`);
  await s.step('/manualjob/:id (update)', 'PATCH', (i) => `/manualjob/${i.job}`, {
    costRate: 120,
    toolRequirement: ['Gauge', 'Scale'],
  });
  await s.step('/manualjob/:id (delete)', 'DELETE', (i) => `/manualjob/${i.job}`);
  await s.step('/suppliers/:id (patch)', 'PATCH', (i) => `/suppliers/${i.supplier}`, { contactPerson: 'C' });
  await s.step('/suppliers/:id (delete)', 'DELETE', (i) => `/suppliers/${i.supplier}`);
  await s.step('/suppliers/:id (delete blocked)', 'DELETE', `/suppliers/${supplierId('Konkan')}`);
  await s.step('/rawmaterial/:id (delete)', 'DELETE', (i) => `/rawmaterial/${i.raw}`);
  await s.step('/manualjob/:id (deleted)', 'GET', (i) => `/manualjob/${i.job}`);
  for (const p of [
    '/orders',
    '/financial/overview',
    '/financial/sales-ledger/active',
    '/financial/invoice',
    '/finance/suggest',
    '/dashboard/summary',
    '/dashboard/inventory',
    '/orders/customer-insights',
    '/orders/sales-pipeline',
    '/productproduction/productproductionusage',
    '/rawmaterial',
    '/packaging-materials',
    '/product',
  ]) {
    await s.step(`${p} (final state)`, 'GET', p);
  }
  return s.results;
}

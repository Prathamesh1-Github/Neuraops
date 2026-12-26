import { BSON, type Db as MongoDb } from 'mongodb';
import {
  CostTypes,
  CreditOfPayments,
  FinancialStatuses,
  InvoiceStatuses,
  InvoiceTypes,
  JobTypes,
  LedgerStatuses,
  MachineStatuses,
  MaterialTypes,
  OrderFrequencies,
  OrderStatuses,
  PaymentModes,
  PaymentTerms,
  Shifts,
  Uoms,
  type EnumCodec,
} from '../../src/common/enums';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Doc } from './convert';
import type { Failure, Warning } from './migrate';
import { STEPS } from './steps';

type Row = Record<string, unknown> & { id: string; _count?: Record<string, number> };
type AnyCodec = EnumCodec<string, string>;

interface CheckSpec {
  collection: string;
  load: (p: PrismaClient) => Promise<Row[]>;
  enums?: Record<string, AnyCodec>;
  /** Prisma field → path in the Mongo document, when the names differ. */
  renames?: Record<string, string>;
  /** Prisma relation-count key → key returned by the step's sourceChildren(). */
  children?: Record<string, string>;
  /** Prisma fields not compared (derived ids, positions…). */
  skip?: string[];
}

const c = (x: unknown) => x as AnyCodec;

const SPECS: CheckSpec[] = [
  {
    collection: 'suppliers',
    load: (p) => p.supplier.findMany(),
    enums: { paymentTerms: c(PaymentTerms) },
  },
  {
    collection: 'rawmaterials',
    load: (p) => p.rawMaterial.findMany(),
    enums: { purchaseUOM: c(Uoms) },
  },
  {
    collection: 'packagingrawmaterials',
    load: (p) => p.packagingMaterial.findMany({ include: { _count: { select: { productsUsedFor: true } } } }),
    enums: { purchaseUOM: c(Uoms) },
    children: { productsUsedFor: 'productsUsedFor' },
  },
  {
    collection: 'machines',
    load: (p) => p.machine.findMany(),
    enums: { status: c(MachineStatuses) },
  },
  {
    collection: 'manualjobs',
    load: (p) => p.manualJob.findMany({ include: { _count: { select: { rawMaterials: true } } } }),
    enums: { jobType: c(JobTypes), costType: c(CostTypes) },
    children: { rawMaterials: 'rawMaterials' },
  },
  {
    collection: 'products',
    load: (p) =>
      p.product.findMany({
        include: {
          _count: {
            select: {
              rawMaterials: true,
              components: true,
              machines: true,
              manualJobs: true,
              productionWorkflow: true,
            },
          },
        },
      }),
    children: {
      rawMaterials: 'rawMaterials',
      components: 'components',
      machines: 'machines',
      manualJobs: 'manualJobs',
      productionWorkflow: 'productionWorkflow',
    },
  },
  {
    collection: 'businesscustomers',
    load: (p) => p.businessCustomer.findMany({ include: { _count: { select: { productsOrdered: true } } } }),
    enums: {
      preferredPaymentTerms: c(PaymentTerms),
      creditOfPayment: c(CreditOfPayments),
      orderFrequency: c(OrderFrequencies),
    },
    children: { productsOrdered: 'productsOrdered' },
  },
  { collection: 'productions', load: (p) => p.production.findMany(), enums: { shift: c(Shifts) } },
  {
    collection: 'productproductions',
    load: (p) =>
      p.productProduction.findMany({
        include: { _count: { select: { materials: true, components: true } } },
      }),
    enums: { shift: c(Shifts) },
    children: { materials: 'materials', components: 'componentsConsumed' },
  },
  {
    collection: 'rawmaterialstocks',
    load: (p) => p.stockIntake.findMany(),
    enums: { materialType: c(MaterialTypes), unitOfMeasurement: c(Uoms) },
  },
  {
    collection: 'purchaseledgers',
    load: (p) => p.purchaseLedger.findMany({ include: { _count: { select: { paidPayments: true, items: true } } } }),
    enums: { status: c(LedgerStatuses) },
    renames: {
      supplierName: 'supplier.name',
      supplierContactPerson: 'supplier.contactPerson',
      supplierPhone: 'supplier.phone',
      supplierEmail: 'supplier.email',
      supplierGstNumber: 'supplier.gstNumber',
      grnId: 'grn',
    },
    children: { paidPayments: 'paidPayments', items: 'items' },
  },
  {
    collection: 'orders',
    load: (p) =>
      p.order.findMany({
        include: { _count: { select: { deliveries: true, payments: true, creditNotes: true } } },
      }),
    enums: { status: c(OrderStatuses), financialStatus: c(FinancialStatuses), advanceMode: c(PaymentModes) },
    renames: {
      advanceAmount: 'advancePayment.amount',
      advanceDate: 'advancePayment.date',
      advanceTransactionId: 'advancePayment.transactionId',
      advanceMode: 'advancePayment.mode',
      creditPeriod: 'paymentTerms.creditPeriod',
      advanceRequired: 'paymentTerms.advanceRequired',
      advancePercentage: 'paymentTerms.advancePercentage',
    },
    children: { deliveries: 'deliveries', payments: 'payments', creditNotes: 'creditNotes' },
  },
  {
    collection: 'salesledgers',
    load: (p) =>
      p.salesLedger.findMany({
        include: { _count: { select: { receivedPayments: true, adjustments: true } } },
      }),
    enums: { status: c(LedgerStatuses) },
    renames: { orderId: 'order', customerId: 'customer' },
    children: { receivedPayments: 'receivedPayments', adjustments: 'adjustments' },
  },
  {
    collection: 'invoices',
    load: (p) => p.invoice.findMany({ include: { _count: { select: { items: true } } } }),
    enums: { type: c(InvoiceTypes), status: c(InvoiceStatuses) },
    renames: { orderId: 'order', salesLedgerId: 'salesLedger', customerId: 'customer' },
    children: { items: 'items' },
  },
  {
    collection: 'finances',
    load: (p) =>
      p.finance.findMany({
        include: { _count: { select: { upcomingPayments: true, costReductionSuggestions: true } } },
      }),
    children: { upcomingPayments: 'upcomingPayments', costReductionSuggestions: 'costReductionSuggestions' },
  },
];

export interface CollectionVerification {
  collection: string;
  source: number;
  target: number;
  failedRecorded: number;
  missing: string[];
  extraInTarget: number;
  fieldMismatches: Array<{ id: string; field: string; source: unknown; target: unknown }>;
  childMismatches: Array<{ id: string; child: string; source: number; target: number; explained: boolean }>;
}

export interface VerificationResult {
  collections: CollectionVerification[];
  relationships: Array<{ check: string; checked: number; problems: string[] }>;
  totals: Array<{ metric: string; source: number; target: number; ok: boolean }>;
  legacyArchive: Array<{ collection: string; source: number; target: number }>;
  passed: boolean;
}

const getPath = (doc: Doc, path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Doc)[k] : undefined), doc);

function normalize(v: unknown): unknown {
  if (v instanceof BSON.ObjectId) return v.toHexString();
  if (v instanceof Date) return v.toISOString();
  if (v instanceof BSON.Long) return v.toNumber();
  if (v instanceof BSON.Decimal128) return Number(v.toString());
  if (Array.isArray(v)) return JSON.stringify(v.map(normalize));
  if (typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v)) return v.toLowerCase();
  return v;
}

const idOf = (d: Doc) => normalize(d._id) as string;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const sum = <T>(xs: T[], f: (x: T) => unknown) => round(xs.reduce((s, x) => s + (Number(f(x)) || 0), 0));

export async function verify(
  mongo: MongoDb,
  prisma: PrismaClient,
  failures: Failure[],
  warnings: Warning[],
): Promise<VerificationResult> {
  const collections: CollectionVerification[] = [];
  const failedIds = new Set(failures.map((f) => `${f.collection}:${f.legacyId}`));
  const warned = new Set(warnings.map((w) => `${w.collection}:${w.legacyId}`));
  const childCounters = new Map<string, (d: Doc) => Record<string, number>>();
  for (const s of STEPS)
    if (s.sourceChildren) {
      const prev = childCounters.get(s.collection);
      const fn = s.sourceChildren.bind(s);
      childCounters.set(s.collection, prev ? (d) => ({ ...prev(d), ...fn(d) }) : fn);
    }

  for (const spec of SPECS) {
    const docs = (await mongo.collection(spec.collection).find({}).toArray()) as Doc[];
    const rows = await spec.load(prisma);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const sourceIds = new Set(docs.map(idOf));
    const v: CollectionVerification = {
      collection: spec.collection,
      source: docs.length,
      target: rows.filter((r) => sourceIds.has(r.id)).length,
      failedRecorded: failures.filter((f) => f.collection === spec.collection).length,
      missing: [],
      extraInTarget: rows.filter((r) => !sourceIds.has(r.id)).length,
      fieldMismatches: [],
      childMismatches: [],
    };
    for (const doc of docs) {
      const id = idOf(doc);
      const row = byId.get(id);
      if (!row) {
        if (!failedIds.has(`${spec.collection}:${id}`)) v.missing.push(id);
        continue;
      }
      for (const [field, value] of Object.entries(row)) {
        if (field === 'id' || field === '_count' || spec.skip?.includes(field)) continue;
        const sourceValue = getPath(doc, spec.renames?.[field] ?? field);
        if (sourceValue === undefined || sourceValue === null) continue; // default applied
        const codec = spec.enums?.[field];
        const target = codec && typeof value === 'string' ? codec.toApi(value) : value;
        let src = normalize(sourceValue);
        let tgt = normalize(target);
        if (typeof src === 'string' && typeof tgt === 'string' && /code|Id$|SKU$/i.test(field)) {
          src = src.toUpperCase();
          tgt = tgt.toUpperCase();
        }
        if (src === '' && tgt === null) continue; // blank optional identifiers are stored as "not set"
        if (src !== tgt) v.fieldMismatches.push({ id, field, source: src, target: tgt });
      }
      const counter = childCounters.get(spec.collection);
      if (spec.children && counter) {
        const sourceCounts = counter(doc);
        for (const [rel, key] of Object.entries(spec.children)) {
          const s = sourceCounts[key] ?? 0;
          const t = row._count?.[rel] ?? 0;
          if (s !== t)
            v.childMismatches.push({
              id,
              child: key,
              source: s,
              target: t,
              explained: warned.has(`${spec.collection}:${id}`),
            });
        }
      }
    }
    collections.push(v);
  }

  // ── Cross-references stored on one side only in the new database ──
  const relationships: VerificationResult['relationships'] = [];
  {
    const grns = (await mongo
      .collection('rawmaterialstocks')
      .find({ purchaseLedger: { $exists: true } })
      .toArray()) as Doc[];
    const ledgers = await prisma.purchaseLedger.findMany({ select: { id: true, grnId: true } });
    const ledgerById = new Map(ledgers.map((l) => [l.id, l]));
    const problems = grns
      .filter((g) => ledgerById.get(normalize(g.purchaseLedger) as string)?.grnId !== idOf(g))
      .map((g) => `GRN ${idOf(g)} → purchase ledger ${String(normalize(g.purchaseLedger))} does not point back`);
    relationships.push({ check: 'GRN ↔ purchase ledger (1:1)', checked: grns.length, problems });
  }
  {
    const orders = (await mongo
      .collection('orders')
      .find({ salesLedger: { $exists: true } })
      .toArray()) as Doc[];
    const ledgers = await prisma.salesLedger.findMany({ select: { id: true, orderId: true } });
    const ledgerById = new Map(ledgers.map((l) => [l.id, l]));
    const problems = orders
      .filter((o) => ledgerById.get(normalize(o.salesLedger) as string)?.orderId !== idOf(o))
      .map((o) => `Order ${idOf(o)} → sales ledger ${String(normalize(o.salesLedger))} does not point back`);
    relationships.push({ check: 'Order ↔ sales ledger (1:1)', checked: orders.length, problems });
  }
  {
    const orders = (await mongo.collection('orders').find({}).toArray()) as Doc[];
    const deliveries = orders.flatMap((o) =>
      ((o.deliveries as Doc[] | undefined) ?? []).filter((d) => d.invoice).map((d) => normalize(d.invoice) as string),
    );
    const invoiceIds = new Set((await prisma.invoice.findMany({ select: { id: true } })).map((i) => i.id));
    const problems = deliveries
      .filter((i) => !invoiceIds.has(i))
      .map((i) => `Delivery references missing invoice ${i}`);
    relationships.push({ check: 'Order deliveries → invoices', checked: deliveries.length, problems });
  }

  // ── Business totals computed independently from each database ──
  const m = async (col: string) => (await mongo.collection(col).find({}).toArray()) as Doc[];
  const [mRaw, mPack, mProd, mOrders, mInv, mSL, mPL, mPP] = await Promise.all(
    [
      'rawmaterials',
      'packagingrawmaterials',
      'products',
      'orders',
      'invoices',
      'salesledgers',
      'purchaseledgers',
      'productproductions',
    ].map(m),
  );
  const flat = (docs: Doc[], key: string) => docs.flatMap((d) => (d[key] as Doc[] | undefined) ?? []);
  const [pRaw, pPack, pProd, pOrders, pInv, pSLP, pSLA, pPL, pPLP, pOP, pOCN, pPPM] = await Promise.all([
    prisma.rawMaterial.findMany(),
    prisma.packagingMaterial.findMany(),
    prisma.product.findMany(),
    prisma.order.findMany(),
    prisma.invoice.findMany(),
    prisma.salesLedgerPayment.findMany(),
    prisma.salesLedgerAdjustment.findMany(),
    prisma.purchaseLedger.findMany(),
    prisma.purchasePayment.findMany(),
    prisma.orderPayment.findMany(),
    prisma.orderCreditNote.findMany(),
    prisma.productProductionMaterial.findMany(),
  ]);
  const totals: VerificationResult['totals'] = [
    [
      'Raw material stock (Σ currentStockLevel)',
      sum(mRaw, (d) => d.currentStockLevel),
      sum(pRaw, (r) => r.currentStockLevel),
    ],
    [
      'Packaging stock (Σ currentStockLevel)',
      sum(mPack, (d) => d.currentStockLevel),
      sum(pPack, (r) => r.currentStockLevel),
    ],
    ['Finished goods stock (Σ currentStock)', sum(mProd, (d) => d.currentStock), sum(pProd, (r) => r.currentStock)],
    [
      'Ordered quantity (Σ quantityOrdered)',
      sum(mOrders, (d) => d.quantityOrdered),
      sum(pOrders, (r) => r.quantityOrdered),
    ],
    [
      'Delivered quantity (Σ quantityDelivered)',
      sum(mOrders, (d) => d.quantityDelivered),
      sum(pOrders, (r) => r.quantityDelivered),
    ],
    [
      'Advance payments (Σ advancePayment.amount)',
      sum(mOrders, (d) => getPath(d, 'advancePayment.amount')),
      sum(pOrders, (r) => r.advanceAmount),
    ],
    ['Order payments (Σ payments.amount)', sum(flat(mOrders, 'payments'), (p) => p.amount), sum(pOP, (r) => r.amount)],
    [
      'Order credit notes (Σ creditNotes.amount)',
      sum(flat(mOrders, 'creditNotes'), (p) => p.amount),
      sum(pOCN, (r) => r.amount),
    ],
    ['Invoiced (Σ invoices.totalAmount)', sum(mInv, (d) => d.totalAmount), sum(pInv, (r) => r.totalAmount)],
    [
      'Customer receipts (Σ salesledger.receivedPayments)',
      sum(flat(mSL, 'receivedPayments'), (p) => p.amount),
      sum(pSLP, (r) => r.amount),
    ],
    [
      'Customer adjustments (Σ salesledger.adjustments)',
      sum(flat(mSL, 'adjustments'), (p) => p.amount),
      sum(pSLA, (r) => r.amount),
    ],
    ['Payables (Σ purchaseledger.totalAmount)', sum(mPL, (d) => d.totalAmount), sum(pPL, (r) => r.totalAmount)],
    [
      'Supplier payments (Σ paidPayments.amount)',
      sum(flat(mPL, 'paidPayments'), (p) => p.amount),
      sum(pPLP, (r) => r.amount),
    ],
    [
      'Material consumed (Σ actualMaterialUsed)',
      sum(
        mPP.flatMap((d) => Object.values((d.actualMaterialUsed as Doc | undefined) ?? {})),
        (x) => x,
      ),
      sum(pPPM, (r) => r.actualQuantity),
    ],
  ].map(([metric, source, target]) => ({
    metric: metric as string,
    source: source as number,
    target: target as number,
    ok: source === target,
  }));

  // ── Archived (unused) collections ──
  const legacyArchive: VerificationResult['legacyArchive'] = [];
  const grouped = await prisma.legacyDocument.groupBy({ by: ['collection'], _count: { _all: true } });
  for (const g of grouped) {
    legacyArchive.push({
      collection: g.collection,
      source: await mongo.collection(g.collection).countDocuments(),
      target: g._count._all,
    });
  }

  const passed =
    collections.every(
      (v) => v.missing.length === 0 && v.fieldMismatches.length === 0 && v.childMismatches.every((cm) => cm.explained),
    ) &&
    relationships.every((r) => r.problems.length === 0) &&
    totals.every((t) => t.ok) &&
    legacyArchive.every((l) => l.source === l.target) &&
    failures.length === 0;

  return { collections, relationships, totals, legacyArchive, passed };
}

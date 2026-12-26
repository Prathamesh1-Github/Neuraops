import {
  CostTypes,
  CreditNoteReasons,
  CreditNoteStatuses,
  CreditOfPayments,
  FinancialStatuses,
  Impacts,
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
  WorkflowStepTypes,
} from '../../src/common/enums';
import type { Prisma } from '../../src/generated/prisma/client';
import type { Tx } from '../../src/database/prisma.service';
import {
  arr,
  boolOr,
  childId,
  date,
  derivedId,
  enumKey,
  enumOr,
  num,
  numOr,
  obj,
  oid,
  optDate,
  optEnum,
  optNum,
  optOid,
  optStr,
  str,
  strList,
  strOr,
  timestamps,
  TransformError,
  type Doc,
} from './convert';

/** Lookup of ids/codes already present in the new database, used to resolve references. */
export interface RefIndex {
  products: Set<string>;
  rawMaterialIds: Set<string>;
  rawMaterialCodes: Set<string>;
  machineCodes: Set<string>;
  manualJobs: Set<string>;
  suppliers: Set<string>;
  grns: Set<string>;
  orders: Set<string>;
  invoices: Set<string>;
  customers: Set<string>;
  salesLedgers: Set<string>;
}

export interface StepContext {
  refs: RefIndex;
  /** Record a non-fatal data issue (reference cleared or line dropped). */
  warn(collection: string, legacyId: string, message: string, data?: unknown): void;
}

export interface Step<T> {
  key: string;
  collection: string;
  /** Target table(s), for the report. */
  target: string;
  /** Map one source document; throw TransformError to fail it. */
  transform(doc: Doc, ctx: StepContext): T;
  /** Write one transformed document (upsert + replace children). Must be idempotent. */
  write(tx: Tx, item: T): Promise<void>;
  /** Count embedded elements in the source document (for verification). */
  sourceChildren?(doc: Doc): Record<string, number>;
}

const step = <T>(s: Step<T>): Step<T> => s;

/** Drop an embedded line whose required reference is missing, with a warning that keeps its data. */
function keepIf(
  ctx: StepContext,
  ok: boolean,
  collection: string,
  id: string,
  message: string,
  line: unknown,
): boolean {
  if (!ok) ctx.warn(collection, id, message, line);
  return ok;
}

/** Clear an optional reference that points to a missing record, with a warning. */
function refOrNull(
  ctx: StepContext,
  set: Set<string>,
  value: string | null,
  collection: string,
  id: string,
  field: string,
): string | null {
  if (value && !set.has(value)) {
    ctx.warn(collection, id, `${field} ${value} does not exist — reference cleared`);
    return null;
  }
  return value;
}

function material(doc: Doc, path: string) {
  return {
    rawMaterialName: str(doc.rawMaterialName, `${path}.rawMaterialName`),
    rawMaterialCode: str(doc.rawMaterialCode, `${path}.rawMaterialCode`).toUpperCase(),
    category: str(doc.category, `${path}.category`),
    preferredSuppliers: strList(doc.preferredSuppliers),
    supplierPartNumber: optStr(doc.supplierPartNumber),
    purchaseUOM: enumKey(Uoms, doc.purchaseUOM, `${path}.purchaseUOM`),
    leadTime: numOr(doc.leadTime, 0),
    minimumOrderQuantity: numOr(doc.minimumOrderQuantity, 0),
    pricePerUnit: numOr(doc.pricePerUnit, 0),
    lastPurchasePrice: numOr(doc.lastPurchasePrice, 0),
    stockLocation: optStr(doc.stockLocation),
    currentStockLevel: numOr(doc.currentStockLevel, 0),
    reorderPoint: numOr(doc.reorderPoint, 0),
    safetyStockLevel: numOr(doc.safetyStockLevel, 0),
    shelfLife: optStr(doc.shelfLife),
    storageConditions: optStr(doc.storageConditions),
    scrapWastageRate: numOr(doc.scrapWastageRate, 0),
    qualityStandards: strList(doc.qualityStandards),
    testingRequirements: boolOr(doc.testingRequirements, false),
    msds: optStr(doc.msds),
    ...timestamps(doc),
  };
}

/** Embedded payment; a missing date falls back to the parent's creation time (Mongoose default was "now"). */
const payment = (p: Doc, path: string, parent: Doc) => ({
  amount: num(p.amount, `${path}.amount`),
  date: optDate(p.date) ?? timestamps(parent).createdAt,
  mode: enumKey(PaymentModes, p.mode, `${path}.mode`),
  notes: optStr(p.notes),
});

// ───────────────────────────── Master data ─────────────────────────────

export const suppliers = step({
  key: 'suppliers',
  collection: 'suppliers',
  target: 'suppliers',
  transform: (d): Prisma.SupplierUncheckedCreateInput => ({
    id: oid(d._id, '_id'),
    supplierName: str(d.supplierName, 'supplierName'),
    contactPerson: str(d.contactPerson, 'contactPerson'),
    phoneNumber: str(d.phoneNumber, 'phoneNumber'),
    email: str(d.email, 'email'),
    address: str(d.address, 'address'),
    gstNumber: str(d.gstNumber, 'gstNumber'),
    paymentTerms: enumKey(PaymentTerms, d.paymentTerms, 'paymentTerms'),
    creditDays: numOr(d.creditDays, 30),
    materialsSupplied: strList(d.materialsSupplied),
    ...timestamps(d),
  }),
  write: async (tx, data) => {
    await tx.supplier.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const rawMaterials = step({
  key: 'rawmaterials',
  collection: 'rawmaterials',
  target: 'raw_materials',
  transform: (d): Prisma.RawMaterialUncheckedCreateInput => ({ id: oid(d._id, '_id'), ...material(d, '') }),
  write: async (tx, data) => {
    await tx.rawMaterial.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const packagingMaterials = step({
  key: 'packagingrawmaterials',
  collection: 'packagingrawmaterials',
  target: 'packaging_materials',
  transform: (d): Prisma.PackagingMaterialUncheckedCreateInput => ({ id: oid(d._id, '_id'), ...material(d, '') }),
  write: async (tx, data) => {
    await tx.packagingMaterial.upsert({ where: { id: data.id! }, create: data, update: data });
  },
  sourceChildren: (d) => ({ productsUsedFor: arr(d.productsUsedFor).length }),
});

export const machines = step({
  key: 'machines',
  collection: 'machines',
  target: 'machines',
  transform: (d): Prisma.MachineUncheckedCreateInput => ({
    id: oid(d._id, '_id'),
    machineId: str(d.machineId, 'machineId').toUpperCase(),
    machineName: str(d.machineName, 'machineName'),
    machineType: str(d.machineType, 'machineType'),
    manufacturer: str(d.manufacturer, 'manufacturer'),
    modelNumber: str(d.modelNumber, 'modelNumber'),
    yearOfManufacture: optNum(d.yearOfManufacture),
    machineLocation: str(d.machineLocation, 'machineLocation'),
    status: enumOr(MachineStatuses, d.status, 'status', 'RUNNING'),
    powerRequirement: optNum(d.powerRequirement),
    voltagePhase: str(d.voltagePhase, 'voltagePhase'),
    operatingPressure: optNum(d.operatingPressure),
    numberOfCavities: numOr(d.numberOfCavities, 1),
    idealCycleTime: optNum(d.idealCycleTime),
    maxProductionCapacity: optNum(d.maxProductionCapacity),
    availableMachineTime: optNum(d.availableMachineTime),
    chillerRequirement: optNum(d.chillerRequirement),
    compressedAirRequirement: optNum(d.compressedAirRequirement),
    coolingSystemType: str(d.coolingSystemType, 'coolingSystemType'),
    lastMaintenanceDate: date(d.lastMaintenanceDate, 'lastMaintenanceDate'),
    nextScheduledMaintenanceDate: date(d.nextScheduledMaintenanceDate, 'nextScheduledMaintenanceDate'),
    maintenanceFrequency: str(d.maintenanceFrequency, 'maintenanceFrequency'),
    mtbf: optNum(d.mtbf),
    mttr: optNum(d.mttr),
    supplierContact: str(d.supplierContact, 'supplierContact'),
    oee: optNum(d.oee),
    machineDowntime: optNum(d.machineDowntime),
    unplannedDowntime: optNum(d.unplannedDowntime),
    predictiveMaintenanceSystem: boolOr(d.predictiveMaintenanceSystem, false),
    initialMachineCost: optNum(d.initialMachineCost),
    annualMaintenanceCost: optNum(d.annualMaintenanceCost),
    energyConsumptionPerUnit: optNum(d.energyConsumptionPerUnit),
    totalEnergyCostPerMonth: optNum(d.totalEnergyCostPerMonth),
    materialCostPerUnit: optNum(d.materialCostPerUnit),
    additionalNotes: optStr(d.additionalNotes),
    ...timestamps(d),
  }),
  write: async (tx, data) => {
    await tx.machine.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const manualJobs = step({
  key: 'manualjobs',
  collection: 'manualjobs',
  target: 'manual_jobs, manual_job_raw_materials',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const lines = arr(d.rawMaterials)
      .map((l, i) => ({ l, i }))
      .filter(({ l }) =>
        keepIf(
          ctx,
          !!optOid(l.rawMaterialId, 'rawMaterialId') &&
            ctx.refs.rawMaterialIds.has(optOid(l.rawMaterialId, 'rawMaterialId')!),
          'manualjobs',
          id,
          'rawMaterials line references a raw material that does not exist — line dropped',
          l,
        ),
      )
      .map(({ l, i }, position) => ({
        id: childId(l, id, i, 'rawMaterials'),
        rawMaterialId: oid(l.rawMaterialId, `rawMaterials.${i}.rawMaterialId`),
        rawMaterialName: str(l.rawMaterialName, `rawMaterials.${i}.rawMaterialName`),
        position,
      }));
    const job: Prisma.ManualJobUncheckedCreateInput = {
      id,
      jobName: str(d.jobName, 'jobName'),
      department: str(d.department, 'department'),
      jobType: enumKey(JobTypes, d.jobType, 'jobType'),
      jobDescription: optStr(d.jobDescription),
      expectedTimePerUnit: num(d.expectedTimePerUnit, 'expectedTimePerUnit'),
      toolRequirement: strList(d.toolRequirement),
      costType: enumKey(CostTypes, d.costType, 'costType'),
      costRate: numOr(d.costRate, 0),
      ...timestamps(d),
    };
    return { job, lines };
  },
  write: async (tx, { job, lines }) => {
    await tx.manualJob.upsert({ where: { id: job.id! }, create: job, update: job });
    await tx.manualJobRawMaterial.deleteMany({ where: { manualJobId: job.id! } });
    if (lines.length)
      await tx.manualJobRawMaterial.createMany({ data: lines.map((l) => ({ ...l, manualJobId: job.id! })) });
  },
  sourceChildren: (d) => ({ rawMaterials: arr(d.rawMaterials).length }),
});

export const products = step({
  key: 'products',
  collection: 'products',
  target: 'products',
  transform: (d): Prisma.ProductUncheckedCreateInput => ({
    id: oid(d._id, '_id'),
    productId: str(d.productId, 'productId').toUpperCase(),
    productName: str(d.productName, 'productName'),
    productCategory: str(d.productCategory, 'productCategory'),
    productSKU: str(d.productSKU, 'productSKU').toUpperCase(),
    productVariant: optStr(d.productVariant),
    sellingPrice: numOr(d.sellingPrice, 0),
    batchSize: numOr(d.batchSize, 0),
    productWeight: numOr(d.productWeight, 0),
    cycleTime: numOr(d.cycleTime, 0),
    totalMaterialCost: numOr(d.totalMaterialCost, 0),
    laborCost: numOr(d.laborCost, 0),
    machineCost: numOr(d.machineCost, 0),
    overheadCost: numOr(d.overheadCost, 0),
    totalProductionCost: numOr(d.totalProductionCost, 0),
    profitMargin: numOr(d.profitMargin, 0),
    finalSellingPrice: numOr(d.finalSellingPrice, 0),
    currentStock: numOr(d.currentStock, 0),
    minimumStockLevel: numOr(d.minimumStockLevel, 0),
    reorderPoint: numOr(d.reorderPoint, 0),
    leadTime: numOr(d.leadTime, 0),
    qualityCheckRequired: boolOr(d.qualityCheckRequired, false),
    inspectionCriteria: optStr(d.inspectionCriteria),
    defectTolerance: numOr(d.defectTolerance, 0),
    ...timestamps(d),
  }),
  write: async (tx, data) => {
    await tx.product.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

/** BOM, routing and workflow lines — after all products exist (components reference other products). */
export const productLines = step({
  key: 'product-lines',
  collection: 'products',
  target: 'product_raw_materials, product_components, product_machines, product_manual_jobs, product_workflow_steps',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const C = 'products';
    const raw = arr(d.rawMaterials)
      .map((l, i) => ({ l, i, code: strOr(l.rawMaterialId, '').toUpperCase() }))
      .filter(({ l, code }) =>
        keepIf(
          ctx,
          ctx.refs.rawMaterialCodes.has(code),
          C,
          id,
          `BOM line uses unknown raw material code "${code}" — line dropped`,
          l,
        ),
      )
      .map(({ l, i, code }, position) => ({
        id: childId(l, id, i, 'rawMaterials'),
        rawMaterialId: code,
        quantity: num(l.quantity, `rawMaterials.${i}.quantity`),
        position,
      }));
    const components = arr(d.components)
      .map((l, i) => ({ l, i, ref: optOid(l.productId, `components.${i}.productId`) }))
      .filter(({ l, ref }) =>
        keepIf(ctx, !!ref && ctx.refs.products.has(ref), C, id, 'component product does not exist — line dropped', l),
      )
      .map(({ l, i, ref }, position) => ({
        id: childId(l, id, i, 'components'),
        componentProductId: ref!,
        quantity: num(l.quantity, `components.${i}.quantity`),
        position,
      }));
    const machineLines = arr(d.machines)
      .map((l, i) => ({ l, i, code: strOr(l.machineId, '').toUpperCase() }))
      .filter(({ l, code }) =>
        keepIf(ctx, ctx.refs.machineCodes.has(code), C, id, `routing uses unknown machine "${code}" — line dropped`, l),
      )
      .map(({ l, i, code }, position) => ({
        id: childId(l, id, i, 'machines'),
        machineId: code,
        cycleTime: num(l.cycleTime, `machines.${i}.cycleTime`),
        position,
      }));
    const jobs = arr(d.manualJobs)
      .map((l, i) => ({ l, i, ref: optOid(l.jobId, `manualJobs.${i}.jobId`) }))
      .filter(({ l, ref }) =>
        keepIf(ctx, !!ref && ctx.refs.manualJobs.has(ref), C, id, 'manual job does not exist — line dropped', l),
      )
      .map(({ l, i, ref }, position) => ({
        id: childId(l, id, i, 'manualJobs'),
        jobId: ref!,
        expectedTimePerUnit: optNum(l.expectedTimePerUnit),
        position,
      }));
    const workflow = arr(d.productionWorkflow).map((s, i) => ({
      id: childId(s, id, i, 'productionWorkflow'),
      type: enumKey(WorkflowStepTypes, s.type, `productionWorkflow.${i}.type`),
      refId: str(s.refId, `productionWorkflow.${i}.refId`),
      stepName: optStr(s.stepName),
      order: num(s.order, `productionWorkflow.${i}.order`),
      position: i,
    }));
    return { id, raw, components, machineLines, jobs, workflow };
  },
  write: async (tx, p) => {
    const productId = p.id;
    await tx.productRawMaterial.deleteMany({ where: { productId } });
    await tx.productComponent.deleteMany({ where: { productId } });
    await tx.productMachine.deleteMany({ where: { productId } });
    await tx.productManualJob.deleteMany({ where: { productId } });
    await tx.productWorkflowStep.deleteMany({ where: { productId } });
    const add = <T>(rows: T[]) => rows.map((r) => ({ ...r, productId }));
    if (p.raw.length) await tx.productRawMaterial.createMany({ data: add(p.raw) });
    if (p.components.length) await tx.productComponent.createMany({ data: add(p.components) });
    if (p.machineLines.length) await tx.productMachine.createMany({ data: add(p.machineLines) });
    if (p.jobs.length) await tx.productManualJob.createMany({ data: add(p.jobs) });
    if (p.workflow.length) await tx.productWorkflowStep.createMany({ data: add(p.workflow) });
  },
  sourceChildren: (d) => ({
    rawMaterials: arr(d.rawMaterials).length,
    components: arr(d.components).length,
    machines: arr(d.machines).length,
    manualJobs: arr(d.manualJobs).length,
    productionWorkflow: arr(d.productionWorkflow).length,
  }),
});

export const packagingUsages = step({
  key: 'packaging-usages',
  collection: 'packagingrawmaterials',
  target: 'packaging_product_usages',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const usages = arr(d.productsUsedFor)
      .map((u, i) => ({ u, i, ref: optOid(u.productId, `productsUsedFor.${i}.productId`) }))
      .filter(({ u, ref }) =>
        keepIf(
          ctx,
          !!ref && ctx.refs.products.has(ref),
          'packagingrawmaterials',
          id,
          'productsUsedFor references a product that does not exist — line dropped',
          u,
        ),
      )
      .map(({ u, i, ref }, position) => ({
        id: childId(u, id, i, 'productsUsedFor'),
        productId: ref!,
        unitsPerPackage: num(u.unitsPerPackage, `productsUsedFor.${i}.unitsPerPackage`),
        position,
      }));
    return { id, usages };
  },
  write: async (tx, { id, usages }) => {
    await tx.packagingProductUsage.deleteMany({ where: { packagingMaterialId: id } });
    if (usages.length)
      await tx.packagingProductUsage.createMany({ data: usages.map((u) => ({ ...u, packagingMaterialId: id })) });
  },
});

export const customers = step({
  key: 'businesscustomers',
  collection: 'businesscustomers',
  target: 'business_customers, customer_products',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const customer: Prisma.BusinessCustomerUncheckedCreateInput = {
      id,
      customerName: str(d.customerName, 'customerName'),
      contactPerson: str(d.contactPerson, 'contactPerson'),
      phoneNumber: str(d.phoneNumber, 'phoneNumber'),
      email: str(d.email, 'email'),
      companyAddress: str(d.companyAddress, 'companyAddress'),
      gstNumber: str(d.gstNumber, 'gstNumber'),
      fssaiNumber: optStr(d.fssaiNumber) || null,
      cinNumber: optStr(d.cinNumber) || null,
      preferredPaymentTerms: enumKey(PaymentTerms, d.preferredPaymentTerms, 'preferredPaymentTerms'),
      creditOfPayment: enumKey(CreditOfPayments, d.creditOfPayment, 'creditOfPayment'),
      creditDays: numOr(d.creditDays, 30),
      orderFrequency: enumKey(OrderFrequencies, d.orderFrequency, 'orderFrequency'),
      ...timestamps(d),
    };
    const lines = arr(d.productsOrdered).map((l, i) => ({
      id: childId(l, id, i, 'productsOrdered'),
      productId: refOrNull(
        ctx,
        ctx.refs.products,
        optOid(l.productId, `productsOrdered.${i}.productId`),
        'businesscustomers',
        id,
        `productsOrdered.${i}.productId`,
      ),
      productName: optStr(l.productName),
      averageQuantity: optNum(l.averageQuantity),
      position: i,
    }));
    return { customer, lines };
  },
  write: async (tx, { customer, lines }) => {
    await tx.businessCustomer.upsert({ where: { id: customer.id! }, create: customer, update: customer });
    await tx.customerProduct.deleteMany({ where: { customerId: customer.id! } });
    if (lines.length)
      await tx.customerProduct.createMany({ data: lines.map((l) => ({ ...l, customerId: customer.id! })) });
  },
  sourceChildren: (d) => ({ productsOrdered: arr(d.productsOrdered).length }),
});

// ───────────────────────────── Production ─────────────────────────────

export const productions = step({
  key: 'productions',
  collection: 'productions',
  target: 'productions',
  transform: (d, ctx): Prisma.ProductionUncheckedCreateInput => {
    const id = oid(d._id, '_id');
    const machineId = str(d.machineId, 'machineId').toUpperCase();
    if (!ctx.refs.machineCodes.has(machineId))
      throw new TransformError(`machineId: machine "${machineId}" does not exist`);
    return {
      id,
      machineId,
      productId: refOrNull(ctx, ctx.refs.products, optOid(d.productId, 'productId'), 'productions', id, 'productId'),
      productionDate: optDate(d.productionDate) ?? timestamps(d).createdAt,
      shift: enumOr(Shifts, d.shift, 'shift', 'GENERAL'),
      operatorName: optStr(d.operatorName),
      availableMachineTime: num(d.availableMachineTime, 'availableMachineTime'),
      plannedProductionTime: num(d.plannedProductionTime, 'plannedProductionTime'),
      totalDowntime: num(d.totalDowntime, 'totalDowntime'),
      changeoverTime: num(d.changeoverTime, 'changeoverTime'),
      idealCycleTime: num(d.idealCycleTime, 'idealCycleTime'),
      totalUnitsProduced: num(d.totalUnitsProduced, 'totalUnitsProduced'),
      scrapUnits: num(d.scrapUnits, 'scrapUnits'),
      reworkUnits: numOr(d.reworkUnits, 0),
      actualMachineRunTime: numOr(d.actualMachineRunTime, 0),
      actualProductionTime: numOr(d.actualProductionTime, 0),
      totalTimeTaken: numOr(d.totalTimeTaken, 0),
      goodUnitsProduced: numOr(d.goodUnitsProduced, 0),
      goodUnitsWithoutRework: numOr(d.goodUnitsWithoutRework, 0),
      maxProductionCapacity: numOr(d.maxProductionCapacity, 0),
      availability: numOr(d.availability, 0),
      performance: numOr(d.performance, 0),
      quality: numOr(d.quality, 0),
      oee: numOr(d.oee, 0),
      ...timestamps(d),
    };
  },
  write: async (tx, data) => {
    await tx.production.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const productProductions = step({
  key: 'productproductions',
  collection: 'productproductions',
  target: 'product_productions, product_production_materials, product_production_components',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const productId = oid(d.productId, 'productId');
    if (!ctx.refs.products.has(productId)) throw new TransformError(`productId: product ${productId} does not exist`);
    const est = obj(d.estimatedMaterialUsed);
    const act = obj(d.actualMaterialUsed);
    const codes = [...new Set([...Object.keys(est), ...Object.keys(act)])];
    const materials = codes.map((code, position) => ({
      id: derivedId(id, `material:${code}`),
      materialCode: code,
      estimatedQuantity: code in est ? num(est[code], `estimatedMaterialUsed.${code}`) : null,
      actualQuantity: code in act ? num(act[code], `actualMaterialUsed.${code}`) : null,
      position,
    }));
    const components = Object.entries(obj(d.componentsConsumed)).map(([ref, qty], position) => ({
      id: derivedId(id, `component:${ref}`),
      componentProductId: oid(ref, `componentsConsumed key`),
      quantity: num(qty, `componentsConsumed.${ref}`),
      position,
    }));
    const entry: Prisma.ProductProductionUncheckedCreateInput = {
      id,
      productId,
      machineId: optStr(d.machineId)?.toUpperCase() ?? null,
      productionDate: optDate(d.productionDate) ?? timestamps(d).createdAt,
      shift: enumOr(Shifts, d.shift, 'shift', 'GENERAL'),
      totalUnitsProduced: num(d.totalUnitsProduced, 'totalUnitsProduced'),
      scrapUnits: numOr(d.scrapUnits, 0),
      reworkUnits: numOr(d.reworkUnits, 0),
      goodUnitsProduced: numOr(d.goodUnitsProduced, 0),
      goodUnitsWithoutRework: numOr(d.goodUnitsWithoutRework, 0),
      materialCost: numOr(d.materialCost, 0),
      notes: optStr(d.notes),
      ...timestamps(d),
    };
    return { entry, materials, components };
  },
  write: async (tx, { entry, materials, components }) => {
    await tx.productProduction.upsert({ where: { id: entry.id! }, create: entry, update: entry });
    await tx.productProductionMaterial.deleteMany({ where: { productProductionId: entry.id! } });
    await tx.productProductionComponent.deleteMany({ where: { productProductionId: entry.id! } });
    if (materials.length)
      await tx.productProductionMaterial.createMany({
        data: materials.map((m) => ({ ...m, productProductionId: entry.id! })),
      });
    if (components.length)
      await tx.productProductionComponent.createMany({
        data: components.map((c) => ({ ...c, productProductionId: entry.id! })),
      });
  },
  sourceChildren: (d) => ({
    materials: new Set([...Object.keys(obj(d.estimatedMaterialUsed)), ...Object.keys(obj(d.actualMaterialUsed))]).size,
    componentsConsumed: Object.keys(obj(d.componentsConsumed)).length,
  }),
});

// ───────────────────────────── Purchasing ─────────────────────────────

export const stockIntakes = step({
  key: 'rawmaterialstocks',
  collection: 'rawmaterialstocks',
  target: 'stock_intakes',
  transform: (d): Prisma.StockIntakeUncheckedCreateInput => ({
    id: oid(d._id, '_id'),
    grnNumber: optStr(d.grnNumber),
    materialType: enumOr(MaterialTypes, d.materialType, 'materialType', 'RAW'),
    rawMaterialId: str(d.rawMaterialId, 'rawMaterialId').toUpperCase(),
    materialName: optStr(d.materialName),
    batchNumber: str(d.batchNumber, 'batchNumber'),
    dateReceived: date(d.dateReceived, 'dateReceived'),
    expiryDate: optDate(d.expiryDate),
    quantityReceived: num(d.quantityReceived, 'quantityReceived'),
    unitOfMeasurement: enumKey(Uoms, d.unitOfMeasurement, 'unitOfMeasurement'),
    pricePerUnit: num(d.pricePerUnit, 'pricePerUnit'),
    gstRate: numOr(d.gstRate, 18),
    totalCost: numOr(d.totalCost, 0),
    taxAmount: numOr(d.taxAmount, 0),
    grandTotal: numOr(d.grandTotal, 0),
    stockLocation: str(d.stockLocation, 'stockLocation'),
    supplierName: str(d.supplierName, 'supplierName'),
    supplierInvoiceNumber: optStr(d.supplierInvoiceNumber),
    ...timestamps(d),
  }),
  write: async (tx, data) => {
    await tx.stockIntake.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const purchaseLedgers = step({
  key: 'purchaseledgers',
  collection: 'purchaseledgers',
  target: 'purchase_ledgers, purchase_payments, purchase_ledger_items',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const supplier = obj(d.supplier);
    const ledger: Prisma.PurchaseLedgerUncheckedCreateInput = {
      id,
      purchaseRef: str(d.purchaseRef, 'purchaseRef'),
      supplierId: refOrNull(
        ctx,
        ctx.refs.suppliers,
        optOid(d.supplierId, 'supplierId'),
        'purchaseledgers',
        id,
        'supplierId',
      ),
      supplierName: str(supplier.name, 'supplier.name'),
      supplierContactPerson: optStr(supplier.contactPerson),
      supplierPhone: optStr(supplier.phone),
      supplierEmail: optStr(supplier.email),
      supplierGstNumber: optStr(supplier.gstNumber),
      grnId: refOrNull(ctx, ctx.refs.grns, optOid(d.grn, 'grn'), 'purchaseledgers', id, 'grn'),
      supplierInvoiceNumber: optStr(d.supplierInvoiceNumber),
      totalAmount: num(d.totalAmount, 'totalAmount'),
      status: enumOr(LedgerStatuses, d.status, 'status', 'PENDING'),
      purchaseDate: optDate(d.purchaseDate) ?? timestamps(d).createdAt,
      dueDate: date(d.dueDate, 'dueDate'),
      ...timestamps(d),
    };
    const payments = arr(d.paidPayments).map((p, i) => ({
      id: childId(p, id, i, 'paidPayments'),
      ...payment(p, `paidPayments.${i}`, d),
      transactionId: strOr(p.transactionId, ''),
      position: i,
    }));
    const items = arr(d.items).map((it, i) => ({
      id: childId(it, id, i, 'items'),
      materialCode: optStr(it.materialCode),
      materialName: optStr(it.materialName),
      quantity: optNum(it.quantity),
      unitPrice: optNum(it.unitPrice),
      totalPrice: optNum(it.totalPrice),
      position: i,
    }));
    return { ledger, payments, items };
  },
  write: async (tx, { ledger, payments, items }) => {
    await tx.purchaseLedger.upsert({ where: { id: ledger.id! }, create: ledger, update: ledger });
    await tx.purchasePayment.deleteMany({ where: { purchaseLedgerId: ledger.id! } });
    await tx.purchaseLedgerItem.deleteMany({ where: { purchaseLedgerId: ledger.id! } });
    if (payments.length)
      await tx.purchasePayment.createMany({ data: payments.map((p) => ({ ...p, purchaseLedgerId: ledger.id! })) });
    if (items.length)
      await tx.purchaseLedgerItem.createMany({ data: items.map((p) => ({ ...p, purchaseLedgerId: ledger.id! })) });
  },
  sourceChildren: (d) => ({ paidPayments: arr(d.paidPayments).length, items: arr(d.items).length }),
});

// ───────────────────────────── Sales ─────────────────────────────

export const orders = step({
  key: 'orders',
  collection: 'orders',
  target: 'orders',
  transform: (d, ctx): Prisma.OrderUncheckedCreateInput => {
    const id = oid(d._id, '_id');
    const customerId = oid(d.customerId, 'customerId');
    const productId = oid(d.productId, 'productId');
    if (!ctx.refs.customers.has(customerId))
      throw new TransformError(`customerId: customer ${customerId} does not exist`);
    if (!ctx.refs.products.has(productId)) throw new TransformError(`productId: product ${productId} does not exist`);
    const adv = obj(d.advancePayment);
    const terms = obj(d.paymentTerms);
    return {
      id,
      orderNumber: optStr(d.orderNumber),
      customerId,
      productId,
      quantityOrdered: num(d.quantityOrdered, 'quantityOrdered'),
      quantityDelivered: numOr(d.quantityDelivered, 0),
      remainingQuantity: numOr(d.remainingQuantity, 0),
      orderDate: optDate(d.orderDate) ?? timestamps(d).createdAt,
      deliveryDate: date(d.deliveryDate, 'deliveryDate'),
      sellingPrice: num(d.sellingPrice, 'sellingPrice'),
      gstRate: numOr(d.gstRate, 18),
      deliveryCost: numOr(d.deliveryCost, 0),
      orderCompletionDate: optDate(d.orderCompletionDate),
      status: enumOr(OrderStatuses, d.status, 'status', 'IN_PROGRESS'),
      advanceAmount: numOr(adv.amount, 0),
      advanceDate: optDate(adv.date),
      advanceTransactionId: optStr(adv.transactionId),
      advanceMode: optEnum(PaymentModes, adv.mode, 'advancePayment.mode'),
      financialStatus: enumOr(FinancialStatuses, d.financialStatus, 'financialStatus', 'PENDING'),
      creditPeriod: numOr(terms.creditPeriod, 0),
      advanceRequired: boolOr(terms.advanceRequired, false),
      advancePercentage: numOr(terms.advancePercentage, 0),
      notes: optStr(d.notes),
      ...timestamps(d),
    };
  },
  write: async (tx, data) => {
    await tx.order.upsert({ where: { id: data.id! }, create: data, update: data });
  },
});

export const salesLedgers = step({
  key: 'salesledgers',
  collection: 'salesledgers',
  target: 'sales_ledgers, sales_ledger_payments, sales_ledger_adjustments',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const orderId = oid(d.order, 'order');
    const customerId = oid(d.customer, 'customer');
    if (!ctx.refs.orders.has(orderId)) throw new TransformError(`order: order ${orderId} does not exist`);
    if (!ctx.refs.customers.has(customerId))
      throw new TransformError(`customer: customer ${customerId} does not exist`);
    const ledger: Prisma.SalesLedgerUncheckedCreateInput = {
      id,
      orderId,
      customerId,
      totalAmount: num(d.totalAmount, 'totalAmount'),
      status: enumOr(LedgerStatuses, d.status, 'status', 'PENDING'),
      dueDate: date(d.dueDate, 'dueDate'),
      ...timestamps(d),
    };
    const payments = arr(d.receivedPayments).map((p, i) => ({
      id: childId(p, id, i, 'receivedPayments'),
      ...payment(p, `receivedPayments.${i}`, d),
      transactionId: strOr(p.transactionId, ''),
      position: i,
    }));
    const adjustments = arr(d.adjustments).map((a, i) => ({
      id: childId(a, id, i, 'adjustments'),
      amount: num(a.amount, `adjustments.${i}.amount`),
      reason: optStr(a.reason),
      date: optDate(a.date) ?? timestamps(d).createdAt,
      notes: optStr(a.notes),
      position: i,
    }));
    return { ledger, payments, adjustments };
  },
  write: async (tx, { ledger, payments, adjustments }) => {
    await tx.salesLedger.upsert({ where: { id: ledger.id! }, create: ledger, update: ledger });
    await tx.salesLedgerPayment.deleteMany({ where: { salesLedgerId: ledger.id! } });
    await tx.salesLedgerAdjustment.deleteMany({ where: { salesLedgerId: ledger.id! } });
    if (payments.length)
      await tx.salesLedgerPayment.createMany({ data: payments.map((p) => ({ ...p, salesLedgerId: ledger.id! })) });
    if (adjustments.length)
      await tx.salesLedgerAdjustment.createMany({
        data: adjustments.map((a) => ({ ...a, salesLedgerId: ledger.id! })),
      });
  },
  sourceChildren: (d) => ({ receivedPayments: arr(d.receivedPayments).length, adjustments: arr(d.adjustments).length }),
});

export const invoices = step({
  key: 'invoices',
  collection: 'invoices',
  target: 'invoices, invoice_items',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const orderId = oid(d.order, 'order');
    const salesLedgerId = oid(d.salesLedger, 'salesLedger');
    const customerId = oid(d.customer, 'customer');
    if (!ctx.refs.orders.has(orderId)) throw new TransformError(`order: order ${orderId} does not exist`);
    if (!ctx.refs.salesLedgers.has(salesLedgerId))
      throw new TransformError(`salesLedger: ledger ${salesLedgerId} does not exist`);
    if (!ctx.refs.customers.has(customerId))
      throw new TransformError(`customer: customer ${customerId} does not exist`);
    const invoice: Prisma.InvoiceUncheckedCreateInput = {
      id,
      invoiceNumber: str(d.invoiceNumber, 'invoiceNumber'),
      orderId,
      salesLedgerId,
      customerId,
      type: enumKey(InvoiceTypes, d.type, 'type'),
      subtotal: num(d.subtotal, 'subtotal'),
      taxRate: numOr(d.taxRate, 18),
      tax: num(d.tax, 'tax'),
      deliveryCost: numOr(d.deliveryCost, 0),
      totalAmount: num(d.totalAmount, 'totalAmount'),
      status: enumOr(InvoiceStatuses, d.status, 'status', 'ISSUED'),
      issueDate: optDate(d.issueDate) ?? timestamps(d).createdAt,
      dueDate: date(d.dueDate, 'dueDate'),
      notes: optStr(d.notes),
      termsAndConditions: optStr(d.termsAndConditions),
      ...timestamps(d),
    };
    const items = arr(d.items).map((it, i) => {
      const productId = oid(it.product, `items.${i}.product`);
      if (!ctx.refs.products.has(productId))
        throw new TransformError(`items.${i}.product: product ${productId} does not exist`);
      return {
        id: childId(it, id, i, 'items'),
        productId,
        quantity: num(it.quantity, `items.${i}.quantity`),
        unitPrice: num(it.unitPrice, `items.${i}.unitPrice`),
        totalPrice: num(it.totalPrice, `items.${i}.totalPrice`),
        position: i,
      };
    });
    return { invoice, items };
  },
  write: async (tx, { invoice, items }) => {
    await tx.invoice.upsert({ where: { id: invoice.id! }, create: invoice, update: invoice });
    await tx.invoiceItem.deleteMany({ where: { invoiceId: invoice.id! } });
    if (items.length) await tx.invoiceItem.createMany({ data: items.map((it) => ({ ...it, invoiceId: invoice.id! })) });
  },
  sourceChildren: (d) => ({ items: arr(d.items).length }),
});

/** Order deliveries, payments and credit notes — after invoices exist (deliveries reference them). */
export const orderLines = step({
  key: 'order-lines',
  collection: 'orders',
  target: 'order_deliveries, order_payments, order_credit_notes',
  transform: (d, ctx) => {
    const id = oid(d._id, '_id');
    const C = 'orders';
    const deliveries = arr(d.deliveries).map((l, i) => ({
      id: childId(l, id, i, 'deliveries'),
      date: optDate(l.date) ?? timestamps(d).createdAt,
      quantity: num(l.quantity, `deliveries.${i}.quantity`),
      invoiceId: refOrNull(
        ctx,
        ctx.refs.invoices,
        optOid(l.invoice, `deliveries.${i}.invoice`),
        C,
        id,
        `deliveries.${i}.invoice`,
      ),
      position: i,
    }));
    const payments = arr(d.payments).map((p, i) => ({
      id: childId(p, id, i, 'payments'),
      ...payment(p, `payments.${i}`, d),
      transactionId: optStr(p.transactionId),
      position: i,
    }));
    const creditNotes = arr(d.creditNotes).map((n, i) => ({
      id: childId(n, id, i, 'creditNotes'),
      amount: num(n.amount, `creditNotes.${i}.amount`),
      reason: enumKey(CreditNoteReasons, n.reason, `creditNotes.${i}.reason`),
      adjustmentOrderId: refOrNull(
        ctx,
        ctx.refs.orders,
        optOid(n.adjustmentOrderId, `creditNotes.${i}.adjustmentOrderId`),
        C,
        id,
        `creditNotes.${i}.adjustmentOrderId`,
      ),
      date: optDate(n.date) ?? timestamps(d).createdAt,
      status: enumOr(CreditNoteStatuses, n.status, `creditNotes.${i}.status`, 'ADJUSTED'),
      notes: optStr(n.notes),
      position: i,
    }));
    return { id, deliveries, payments, creditNotes };
  },
  write: async (tx, { id, deliveries, payments, creditNotes }) => {
    await tx.orderDelivery.deleteMany({ where: { orderId: id } });
    await tx.orderPayment.deleteMany({ where: { orderId: id } });
    await tx.orderCreditNote.deleteMany({ where: { orderId: id } });
    if (deliveries.length) await tx.orderDelivery.createMany({ data: deliveries.map((x) => ({ ...x, orderId: id })) });
    if (payments.length) await tx.orderPayment.createMany({ data: payments.map((x) => ({ ...x, orderId: id })) });
    if (creditNotes.length)
      await tx.orderCreditNote.createMany({ data: creditNotes.map((x) => ({ ...x, orderId: id })) });
  },
  sourceChildren: (d) => ({
    deliveries: arr(d.deliveries).length,
    payments: arr(d.payments).length,
    creditNotes: arr(d.creditNotes).length,
  }),
});

// ───────────────────────────── Finance ─────────────────────────────

const FINANCE_MONEY = [
  'rawMaterialCost',
  'packagingCost',
  'laborCost',
  'utilityCost',
  'shippingLogisticsCost',
  'overheadCosts',
  'machineMaintenanceCost',
  'machineDepreciationCost',
  'marketingAdvertisingExpense',
  'warehousingStorageCost',
  'otherFixedCost',
  'totalRevenue',
  'totalProductionVolume',
  'unitsSold',
  'openingInventoryValue',
  'closingInventoryValue',
  'leadTimeForMaterialProcurement',
  'monthlyInflow',
  'monthlyOutflow',
  'totalVariableCost',
  'totalFixedCost',
  'productionCost',
  'costOfGoodsSold',
  'operatingExpenses',
  'grossProfit',
  'netProfit',
  'grossProfitMargin',
  'netProfitMargin',
  'variableCostPerUnit',
  'sellingPricePerUnit',
  'costPerUnit',
  'breakevenPoint',
  'breakevenRevenue',
  'averageInventoryValue',
  'inventoryTurnover',
  'netCashFlow',
] as const;

export const finances = step({
  key: 'finances',
  collection: 'finances',
  target: 'finances, finance_upcoming_payments, finance_cost_reductions',
  transform: (d) => {
    const id = oid(d._id, '_id');
    const amounts = Object.fromEntries(FINANCE_MONEY.map((k) => [k, numOr(d[k], 0)])) as Record<
      (typeof FINANCE_MONEY)[number],
      number
    >;
    const finance: Prisma.FinanceUncheckedCreateInput = {
      id,
      period: str(d.period, 'period'),
      ...amounts,
      ...timestamps(d),
    };
    const upcoming = arr(d.upcomingPayments).map((p, i) => ({
      id: childId(p, id, i, 'upcomingPayments'),
      name: str(p.name, `upcomingPayments.${i}.name`),
      amount: num(p.amount, `upcomingPayments.${i}.amount`),
      dueInDays: num(p.dueInDays, `upcomingPayments.${i}.dueInDays`),
      position: i,
    }));
    const reductions = arr(d.costReductionSuggestions).map((s, i) => ({
      id: childId(s, id, i, 'costReductionSuggestions'),
      area: str(s.area, `costReductionSuggestions.${i}.area`),
      savingPerUnit: num(s.savingPerUnit, `costReductionSuggestions.${i}.savingPerUnit`),
      impact: enumKey(Impacts, s.impact, `costReductionSuggestions.${i}.impact`),
      description: str(s.description, `costReductionSuggestions.${i}.description`),
      position: i,
    }));
    return { finance, upcoming, reductions };
  },
  write: async (tx, { finance, upcoming, reductions }) => {
    await tx.finance.upsert({ where: { id: finance.id! }, create: finance, update: finance });
    await tx.financeUpcomingPayment.deleteMany({ where: { financeId: finance.id! } });
    await tx.financeCostReduction.deleteMany({ where: { financeId: finance.id! } });
    if (upcoming.length)
      await tx.financeUpcomingPayment.createMany({ data: upcoming.map((x) => ({ ...x, financeId: finance.id! })) });
    if (reductions.length)
      await tx.financeCostReduction.createMany({ data: reductions.map((x) => ({ ...x, financeId: finance.id! })) });
  },
  sourceChildren: (d) => ({
    upcomingPayments: arr(d.upcomingPayments).length,
    costReductionSuggestions: arr(d.costReductionSuggestions).length,
  }),
});

/** Every application collection, in foreign-key dependency order. */
export const STEPS: ReadonlyArray<Step<unknown>> = [
  suppliers,
  rawMaterials,
  packagingMaterials,
  machines,
  manualJobs,
  products,
  productLines,
  packagingUsages,
  customers,
  productions,
  productProductions,
  stockIntakes,
  purchaseLedgers,
  orders,
  salesLedgers,
  invoices,
  orderLines,
  finances,
] as ReadonlyArray<Step<unknown>>;

/** Collections the application reads. Anything else in the source database is archived as JSON. */
export const APP_COLLECTIONS = new Set(STEPS.map((s) => s.collection));

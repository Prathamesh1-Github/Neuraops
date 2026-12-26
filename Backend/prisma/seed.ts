/**
 * Demo data for a PET / HDPE injection-moulding plant that makes preforms, caps and bottles.
 *
 *   npm run seed -- --yes                    demo company "NeuraOps Demo Plastics" (created if missing)
 *   npm run seed -- --yes --company <id>     another company: ITS ERP data is deleted and replaced
 *
 * Multi-tenant: only the target company's ERP rows are deleted and created, under the same row-level
 * security and tenant context as the API. Other companies are never touched.
 *
 * Replays ~45 days of plant activity through the SAME services the API uses (stock intake,
 * production, orders, deliveries, payments), so every stock level, invoice, ledger balance and OEE
 * figure is produced by the real business logic. Dates are relative to today. Deterministic: the
 * random sequence (and the order it is consumed in) matches the previous seed script exactly.
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { round2 } from '../src/common/utils/math';
import { addDays, periodOf, startOfDay } from '../src/common/utils/dates';
import { runAsCompany } from '../src/common/context/request-context';
import { PrismaService, type Tx } from '../src/database/prisma.service';
import { MODULES } from '../src/modules/access/catalog';
import { ensureSystemRoles } from '../src/modules/access/roles';
import type { CreateOrderDto } from '../src/modules/orders/order.dto';
import { OrderFinanceService } from '../src/modules/orders/order-finance.service';
import { totalsOf } from '../src/modules/orders/order.model';
import { purchaseLedgerTotals } from '../src/modules/ledgers/purchase-ledger.rules';
import { CustomersService } from '../src/modules/customers/customers.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { MachinesService } from '../src/modules/machines/machines.service';
import { ManualJobsService } from '../src/modules/manual-jobs/manual-jobs.service';
import { PackagingMaterialsService } from '../src/modules/materials/packaging-materials.service';
import { RawMaterialsService } from '../src/modules/materials/raw-materials.service';
import { ProductProductionService } from '../src/modules/product-production/product-production.service';
import { estimateUsage } from '../src/modules/product-production/product-production.rules';
import { validateProduction } from '../src/modules/production/production.rules';
import { ProductCostService } from '../src/modules/products/product-cost.service';
import { ProductsService } from '../src/modules/products/products.service';
import { StockIntakeService } from '../src/modules/stock-intake/stock-intake.service';
import { SuppliersService } from '../src/modules/suppliers/suppliers.service';

const log = (line: string) => process.stdout.write(`${line}\n`);

// Deterministic randomness so every run produces the same story (same generator as before).
let seed = 20261113;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + (b - a) * rand();
const at = (offset: number, hour = 10) => {
  const d = addDays(startOfDay(), offset);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const START = -44; // first simulated day (offset from today)

// ── wiring (explicit; no DI container needed) ──
const prisma = new PrismaService(new ConfigService({ databaseUrl: process.env.DATABASE_URL }));
const costs = new ProductCostService();
const svc = {
  suppliers: new SuppliersService(prisma),
  raws: new RawMaterialsService(prisma, costs),
  packaging: new PackagingMaterialsService(prisma),
  machines: new MachinesService(prisma),
  jobs: new ManualJobsService(prisma),
  products: new ProductsService(prisma, costs),
  customers: new CustomersService(prisma),
  stock: new StockIntakeService(prisma),
  productProduction: new ProductProductionService(prisma),
  orders: new OrderFinanceService(),
  finance: new FinanceService(prisma),
};
const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.transaction(fn);
const idOf = (res: Record<string, unknown>, key: string) => (res[key] as { _id: string })._id;

/** Delete the target company's ERP records only (children first). Request-scoped, so no other company is touched. */
async function wipe(): Promise<void> {
  await tx(async (t) => {
    await t.financeCostReduction.deleteMany();
    await t.financeUpcomingPayment.deleteMany();
    await t.finance.deleteMany();
    await t.invoiceItem.deleteMany();
    await t.orderDelivery.deleteMany();
    await t.invoice.deleteMany();
    await t.salesLedgerAdjustment.deleteMany();
    await t.salesLedgerPayment.deleteMany();
    await t.salesLedger.deleteMany();
    await t.orderCreditNote.deleteMany();
    await t.orderPayment.deleteMany();
    await t.order.deleteMany();
    await t.purchaseLedgerItem.deleteMany();
    await t.purchasePayment.deleteMany();
    await t.purchaseLedger.deleteMany();
    await t.stockIntake.deleteMany();
    await t.productProductionComponent.deleteMany();
    await t.productProductionMaterial.deleteMany();
    await t.productProduction.deleteMany();
    await t.production.deleteMany();
    await t.customerProduct.deleteMany();
    await t.businessCustomer.deleteMany();
    await t.packagingProductUsage.deleteMany();
    await t.productWorkflowStep.deleteMany();
    await t.productManualJob.deleteMany();
    await t.productMachine.deleteMany();
    await t.productComponent.deleteMany();
    await t.productRawMaterial.deleteMany();
    await t.product.deleteMany();
    await t.manualJobRawMaterial.deleteMany();
    await t.manualJob.deleteMany();
    await t.machine.deleteMany();
    await t.packagingMaterial.deleteMany();
    await t.rawMaterial.deleteMany();
    await t.supplier.deleteMany();
  });
}

const DEMO_COMPANY = 'NeuraOps Demo Plastics';

/** The company to seed: `--company <id>`, or the demo company (created, onboarded and fully entitled if missing). */
async function targetCompany(): Promise<{ id: string; name: string }> {
  const i = process.argv.indexOf('--company');
  if (i > 0) {
    const id = process.argv[i + 1];
    const c = await prisma.company.findUnique({ where: { id: id ?? '' } });
    if (!c) throw new Error(`Company ${id} does not exist`);
    return c;
  }
  const existing = await prisma.company.findFirst({ where: { name: DEMO_COMPANY } });
  const company =
    existing ??
    (await prisma.company.create({
      data: {
        name: DEMO_COMPANY,
        legalName: `${DEMO_COMPANY} Pvt Ltd`,
        email: 'office@demo-plastics.example',
        phone: '+91 20 4000 1000',
        gstin: '27AAACN1234F1Z5',
        address: 'Plot 21, Chakan MIDC Phase II',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '410501',
        industry: 'PET preforms, closures and bottles',
        status: 'ACTIVE',
        onboardingCompletedAt: new Date(),
        activatedAt: new Date(),
      },
    }));
  await prisma.$transaction((t) => ensureSystemRoles(t, company.id));
  for (const m of MODULES.filter((x) => !x.core)) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId: company.id, moduleKey: m.key } },
      create: {
        companyId: company.id,
        moduleKey: m.key,
        status: 'APPROVED',
        approvedAt: new Date(),
        statusReason: 'Demo data',
      },
      update: {},
    });
  }
  return company;
}

interface Masters {
  suppliers: string[];
  machines: Array<{ machineId: string; idealCycleTime: number }>;
  products: Record<'pf25' | 'pf18' | 'capW' | 'capB' | 'b1000' | 'b500', string>;
  customers: Array<{ id: string; creditDays: number }>;
}

async function masters(): Promise<Masters> {
  // ---------- Suppliers ----------
  const supplierData = [
    {
      supplierName: 'Sahyadri Polymers Pvt Ltd',
      contactPerson: 'Rakesh Deshmukh',
      phoneNumber: '+91 98220 41567',
      email: 'sales@sahyadripolymers.example',
      address: 'Plot 14, MIDC Taloja, Navi Mumbai 410208',
      gstNumber: '27AAHCS4821K1Z3',
      paymentTerms: 'Net 30',
      materialsSupplied: ['PET Resin', 'HDPE Resin'],
    },
    {
      supplierName: 'Konkan Petrochem Traders',
      contactPerson: 'Farhan Shaikh',
      phoneNumber: '+91 99300 18842',
      email: 'orders@konkanpetrochem.example',
      address: 'Gala 7, Vasai East Industrial Estate, Palghar 401208',
      gstNumber: '27AAKFK7713M1ZP',
      paymentTerms: 'Net 45',
      materialsSupplied: ['PP Homopolymer', 'HDPE Resin'],
    },
    {
      supplierName: 'Vardhman Masterbatch Industries',
      contactPerson: 'Neha Jain',
      phoneNumber: '+91 97690 55210',
      email: 'neha.jain@vardhmanmb.example',
      address: '22 GIDC Phase II, Vapi, Gujarat 396195',
      gstNumber: '24AAFCV2290B1ZQ',
      paymentTerms: 'Net 15',
      materialsSupplied: ['Blue Masterbatch', 'White Masterbatch'],
    },
    {
      supplierName: 'Shree Packaging Solutions',
      contactPerson: 'Amit Kulkarni',
      phoneNumber: '+91 98811 73305',
      email: 'amit@shreepack.example',
      address: 'S. No. 41, Chakan Industrial Area, Pune 410501',
      gstNumber: '27ABCFS9087Q1ZK',
      paymentTerms: 'Net 30',
      materialsSupplied: ['Preform Cartons', 'Jumbo Bottle Bags'],
    },
    {
      supplierName: 'Deccan Flexibles',
      contactPerson: 'Sunita Pawar',
      phoneNumber: '+91 90960 22418',
      email: 'dispatch@deccanflex.example',
      address: 'Unit 3, Kurkumbh MIDC, Daund 413802',
      gstNumber: '27AAGFD5532H1Z9',
      paymentTerms: 'COD',
      materialsSupplied: ['Cap Packing Bags'],
    },
  ];
  const suppliers: string[] = [];
  for (const s of supplierData) {
    await svc.suppliers.create(s);
    suppliers.push(s.supplierName);
  }

  // ---------- Raw materials (opening stock before the simulated period) ----------
  const rawData = [
    {
      rawMaterialName: 'PET Resin — bottle grade (IV 0.80)',
      rawMaterialCode: 'RM-PET-001',
      category: 'Polymer resin',
      preferredSuppliers: ['Sahyadri Polymers Pvt Ltd'],
      supplierPartNumber: 'SP-PET-080',
      purchaseUOM: 'Kg',
      leadTime: 7,
      minimumOrderQuantity: 5000,
      pricePerUnit: 118,
      lastPurchasePrice: 118,
      stockLocation: 'Silo A1',
      currentStockLevel: 16000,
      reorderPoint: 12000,
      safetyStockLevel: 6000,
      shelfLife: '24 months',
      storageConditions: 'Dry silo, below 35 °C, dried before use',
      scrapWastageRate: 1.5,
      qualityStandards: ['IS 12252', 'FDA 21 CFR 177.1630'],
      testingRequirements: true,
      msds: 'MSDS-PET-080 rev 4',
    },
    {
      rawMaterialName: 'HDPE Resin — injection grade (MFI 8)',
      rawMaterialCode: 'RM-HDPE-001',
      category: 'Polymer resin',
      preferredSuppliers: ['Sahyadri Polymers Pvt Ltd', 'Konkan Petrochem Traders'],
      supplierPartNumber: 'SP-HD-I08',
      purchaseUOM: 'Kg',
      leadTime: 5,
      minimumOrderQuantity: 1000,
      pricePerUnit: 104,
      lastPurchasePrice: 104,
      stockLocation: 'Bay B2',
      currentStockLevel: 2400,
      reorderPoint: 1500,
      safetyStockLevel: 700,
      shelfLife: '24 months',
      storageConditions: 'Covered bay, away from sunlight',
      scrapWastageRate: 1,
      qualityStandards: ['IS 10146'],
      testingRequirements: true,
      msds: 'MSDS-HDPE-I08',
    },
    {
      rawMaterialName: 'PP Homopolymer (MFI 12)',
      rawMaterialCode: 'RM-PP-001',
      category: 'Polymer resin',
      preferredSuppliers: ['Konkan Petrochem Traders'],
      supplierPartNumber: 'KP-PPH-12',
      purchaseUOM: 'Kg',
      leadTime: 6,
      minimumOrderQuantity: 1000,
      pricePerUnit: 98,
      lastPurchasePrice: 98,
      stockLocation: 'Bay B3',
      currentStockLevel: 1400,
      reorderPoint: 1200,
      safetyStockLevel: 500,
      shelfLife: '24 months',
      storageConditions: 'Covered bay, away from sunlight',
      scrapWastageRate: 1,
      qualityStandards: ['IS 10910'],
      testingRequirements: true,
      msds: 'MSDS-PPH-12',
    },
    {
      rawMaterialName: 'Blue Masterbatch (PET/PP compatible)',
      rawMaterialCode: 'RM-MB-BLU',
      category: 'Colourant',
      preferredSuppliers: ['Vardhman Masterbatch Industries'],
      supplierPartNumber: 'VM-B220',
      purchaseUOM: 'Kg',
      leadTime: 10,
      minimumOrderQuantity: 50,
      pricePerUnit: 420,
      lastPurchasePrice: 420,
      stockLocation: 'Store C1',
      currentStockLevel: 140,
      reorderPoint: 80,
      safetyStockLevel: 40,
      shelfLife: '18 months',
      storageConditions: 'Sealed bags, dry store',
      scrapWastageRate: 0.5,
      qualityStandards: ['EU 10/2011'],
      testingRequirements: false,
      msds: 'MSDS-VM-B220',
    },
    {
      rawMaterialName: 'White Masterbatch (TiO₂ 60%)',
      rawMaterialCode: 'RM-MB-WHT',
      category: 'Colourant',
      preferredSuppliers: ['Vardhman Masterbatch Industries'],
      supplierPartNumber: 'VM-W600',
      purchaseUOM: 'Kg',
      leadTime: 10,
      minimumOrderQuantity: 50,
      pricePerUnit: 380,
      lastPurchasePrice: 380,
      stockLocation: 'Store C1',
      currentStockLevel: 70,
      reorderPoint: 60,
      safetyStockLevel: 30,
      shelfLife: '18 months',
      storageConditions: 'Sealed bags, dry store',
      scrapWastageRate: 0.5,
      qualityStandards: ['EU 10/2011'],
      testingRequirements: false,
      msds: 'MSDS-VM-W600',
    },
  ];
  for (const r of rawData) await svc.raws.create(r);

  const packagingData = [
    {
      rawMaterialName: 'Preform carton, 5-ply (2,000 pcs)',
      rawMaterialCode: 'PK-CTN-PF',
      category: 'Corrugated carton',
      preferredSuppliers: ['Shree Packaging Solutions'],
      purchaseUOM: 'Pieces',
      leadTime: 4,
      minimumOrderQuantity: 200,
      pricePerUnit: 62,
      lastPurchasePrice: 62,
      stockLocation: 'Packing store',
      currentStockLevel: 260,
      reorderPoint: 150,
      safetyStockLevel: 60,
      shelfLife: '12 months',
      storageConditions: 'Dry, stacked max 10 high',
      qualityStandards: ['BCT ≥ 450 kgf'],
      testingRequirements: false,
    },
    {
      rawMaterialName: 'Cap packing bag, LDPE (5,000 pcs)',
      rawMaterialCode: 'PK-BAG-CAP',
      category: 'Poly bag',
      preferredSuppliers: ['Deccan Flexibles'],
      purchaseUOM: 'Pieces',
      leadTime: 3,
      minimumOrderQuantity: 100,
      pricePerUnit: 18,
      lastPurchasePrice: 18,
      stockLocation: 'Packing store',
      currentStockLevel: 120,
      reorderPoint: 80,
      safetyStockLevel: 30,
      shelfLife: '12 months',
      storageConditions: 'Dry store',
      qualityStandards: ['Food-grade LDPE'],
      testingRequirements: false,
    },
    {
      rawMaterialName: 'Jumbo bottle bag, LDPE',
      rawMaterialCode: 'PK-BAG-BTL',
      category: 'Poly bag',
      preferredSuppliers: ['Shree Packaging Solutions'],
      purchaseUOM: 'Pieces',
      leadTime: 4,
      minimumOrderQuantity: 500,
      pricePerUnit: 14,
      lastPurchasePrice: 14,
      stockLocation: 'Packing store',
      currentStockLevel: 1800,
      reorderPoint: 1200,
      safetyStockLevel: 400,
      shelfLife: '12 months',
      storageConditions: 'Dry store',
      qualityStandards: ['Food-grade LDPE'],
      testingRequirements: false,
    },
  ];
  const packaging: string[] = [];
  for (const p of packagingData) packaging.push(idOf(await svc.packaging.create(p), 'material'));

  // ---------- Machines ----------
  const machineData = [
    {
      machineId: 'IMM-01',
      machineName: 'Preform Injection Line 1',
      machineType: 'Injection moulding — preform',
      manufacturer: 'Polymech Systems',
      modelNumber: 'PX-300 / 48 cav',
      yearOfManufacture: 2019,
      machineLocation: 'Hall A, Bay 1',
      status: 'Running',
      powerRequirement: 250,
      voltagePhase: '415 V / 3-phase',
      operatingPressure: 140,
      numberOfCavities: 48,
      idealCycleTime: 0.275,
      availableMachineTime: 22,
      chillerRequirement: 60,
      compressedAirRequirement: 120,
      coolingSystemType: 'Chilled water (8 °C)',
      lastMaintenanceDate: at(-86),
      nextScheduledMaintenanceDate: at(4),
      maintenanceFrequency: 'Every 90 days',
      mtbf: 410,
      mttr: 3.5,
      supplierContact: 'Polymech service, +91 22 4012 8800',
      oee: 82,
      machineDowntime: 14,
      unplannedDowntime: 9,
      predictiveMaintenanceSystem: true,
      initialMachineCost: 42000000,
      annualMaintenanceCost: 1200000,
      energyConsumptionPerUnit: 0.012,
      totalEnergyCostPerMonth: 410000,
      materialCostPerUnit: 3.0,
      additionalNotes: 'Hot-runner mould PCO 1881, 25 g. Dryer dew point checked every shift.',
    },
    {
      machineId: 'IMM-02',
      machineName: 'Preform Injection Line 2',
      machineType: 'Injection moulding — preform',
      manufacturer: 'Polymech Systems',
      modelNumber: 'PX-225 / 32 cav',
      yearOfManufacture: 2016,
      machineLocation: 'Hall A, Bay 2',
      status: 'Idle',
      powerRequirement: 190,
      voltagePhase: '415 V / 3-phase',
      operatingPressure: 135,
      numberOfCavities: 32,
      idealCycleTime: 0.375,
      availableMachineTime: 22,
      chillerRequirement: 45,
      compressedAirRequirement: 90,
      coolingSystemType: 'Chilled water (8 °C)',
      lastMaintenanceDate: at(-40),
      nextScheduledMaintenanceDate: at(50),
      maintenanceFrequency: 'Every 90 days',
      mtbf: 320,
      mttr: 4.5,
      supplierContact: 'Polymech service, +91 22 4012 8800',
      oee: 78,
      machineDowntime: 18,
      unplannedDowntime: 12,
      predictiveMaintenanceSystem: false,
      initialMachineCost: 28000000,
      annualMaintenanceCost: 950000,
      energyConsumptionPerUnit: 0.011,
      totalEnergyCostPerMonth: 210000,
      materialCostPerUnit: 2.2,
      additionalNotes: 'Runs the 18 g blue preform mould. Idle between campaigns.',
    },
    {
      machineId: 'IMM-03',
      machineName: 'Closure Injection Machine',
      machineType: 'Injection moulding — closures',
      manufacturer: 'Toshniwal Plastomech',
      modelNumber: 'TPC-180 / 32 cav',
      yearOfManufacture: 2021,
      machineLocation: 'Hall B, Bay 1',
      status: 'Running',
      powerRequirement: 110,
      voltagePhase: '415 V / 3-phase',
      operatingPressure: 120,
      numberOfCavities: 32,
      idealCycleTime: 0.2,
      availableMachineTime: 22,
      chillerRequirement: 30,
      compressedAirRequirement: 60,
      coolingSystemType: 'Chilled water (12 °C)',
      lastMaintenanceDate: at(-20),
      nextScheduledMaintenanceDate: at(70),
      maintenanceFrequency: 'Every 90 days',
      mtbf: 520,
      mttr: 2,
      supplierContact: 'TPM service desk, +91 20 6610 4500',
      oee: 85,
      machineDowntime: 8,
      unplannedDowntime: 5,
      predictiveMaintenanceSystem: true,
      initialMachineCost: 16500000,
      annualMaintenanceCost: 480000,
      energyConsumptionPerUnit: 0.004,
      totalEnergyCostPerMonth: 120000,
      materialCostPerUnit: 0.25,
      additionalNotes: 'Colour change white ↔ blue takes ~40 min purge.',
    },
    {
      machineId: 'SBM-01',
      machineName: 'Stretch Blow Moulder',
      machineType: 'Stretch blow moulding',
      manufacturer: 'Blowtech Engineers',
      modelNumber: 'RB-6 rotary',
      yearOfManufacture: 2020,
      machineLocation: 'Hall C',
      status: 'Running',
      powerRequirement: 160,
      voltagePhase: '415 V / 3-phase',
      operatingPressure: 38,
      numberOfCavities: 6,
      idealCycleTime: 0.5,
      availableMachineTime: 22,
      chillerRequirement: 20,
      compressedAirRequirement: 400,
      coolingSystemType: 'Chilled water + HP air',
      lastMaintenanceDate: at(-55),
      nextScheduledMaintenanceDate: at(35),
      maintenanceFrequency: 'Every 90 days',
      mtbf: 380,
      mttr: 3,
      supplierContact: 'Blowtech support, +91 79 2589 3300',
      oee: 80,
      machineDowntime: 12,
      unplannedDowntime: 7,
      predictiveMaintenanceSystem: false,
      initialMachineCost: 23500000,
      annualMaintenanceCost: 700000,
      energyConsumptionPerUnit: 0.009,
      totalEnergyCostPerMonth: 260000,
      materialCostPerUnit: 3.4,
      additionalNotes: '7,200 bottles/hour rated. Mould change 1 L ↔ 500 ml takes ~45 min.',
    },
  ];
  for (const m of machineData) await svc.machines.create(m);

  const jobData = [
    {
      jobName: 'Preform visual inspection & sorting',
      department: 'Quality',
      jobType: 'Quality Check',
      jobDescription: 'Check for gate defects, haze and short shots; pull samples for weight check every hour.',
      expectedTimePerUnit: 0.002,
      rawMaterials: [],
      toolRequirement: ['Polariscope', 'Weighing scale'],
      costType: 'Hourly',
      costRate: 180,
    },
    {
      jobName: 'Bottle leak test & visual QC',
      department: 'Quality',
      jobType: 'Quality Check',
      jobDescription: 'Pressure-leak test sample bottles; check base and wall distribution.',
      expectedTimePerUnit: 0.003,
      rawMaterials: [],
      toolRequirement: ['Leak tester', 'Wall thickness gauge'],
      costType: 'Hourly',
      costRate: 180,
    },
    {
      jobName: 'Capping & bagging',
      department: 'Packing',
      jobType: 'Packaging',
      jobDescription: 'Fit caps on bottles and pack into jumbo bags with label.',
      expectedTimePerUnit: 0.004,
      rawMaterials: [],
      toolRequirement: ['Bag sealer'],
      costType: 'Per Unit',
      costRate: 0.04,
    },
  ];
  const jobs: string[] = [];
  for (const j of jobData) jobs.push(idOf(await svc.jobs.create(j), 'job'));

  // ---------- Products (intermediates first so bottles can use them as components) ----------
  const makeProduct = async (data: Record<string, unknown>) => idOf(await svc.products.create(data), 'product');
  const pf25 = await makeProduct({
    productId: 'PF-25-CLR',
    productName: 'Preform 25 g PCO 1881 — clear',
    productCategory: 'Preform',
    productSKU: 'NX-PF25-1881-C',
    productVariant: '28 mm neck, clear',
    sellingPrice: 4.4,
    batchSize: 100000,
    productWeight: 25,
    rawMaterials: [{ rawMaterialId: 'RM-PET-001', quantity: 0.0255 }],
    machines: [{ machineId: 'IMM-01', cycleTime: 0.275 }],
    manualJobs: [{ jobId: jobs[0], expectedTimePerUnit: 0.002 }],
    productionWorkflow: [
      { type: 'machine', refId: 'IMM-01', stepName: 'Preform Injection Line 1', order: 1 },
      { type: 'manual', refId: jobs[0], stepName: 'Preform visual inspection & sorting', order: 2 },
    ],
    laborCost: 0.12,
    machineCost: 0.35,
    overheadCost: 0.15,
    profitMargin: 20,
    currentStock: 140000,
    minimumStockLevel: 60000,
    reorderPoint: 120000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Weight 25.0 ± 0.3 g; no haze, no gate stringing; neck finish per PCO 1881 gauge',
    defectTolerance: 1.5,
  });
  const pf18 = await makeProduct({
    productId: 'PF-18-BLU',
    productName: 'Preform 18 g PCO 1881 — blue',
    productCategory: 'Preform',
    productSKU: 'NX-PF18-1881-B',
    productVariant: '28 mm neck, aqua blue',
    sellingPrice: 3.25,
    batchSize: 80000,
    productWeight: 18,
    rawMaterials: [
      { rawMaterialId: 'RM-PET-001', quantity: 0.018 },
      { rawMaterialId: 'RM-MB-BLU', quantity: 0.0002 },
    ],
    machines: [{ machineId: 'IMM-02', cycleTime: 0.375 }],
    manualJobs: [{ jobId: jobs[0], expectedTimePerUnit: 0.002 }],
    productionWorkflow: [
      { type: 'machine', refId: 'IMM-02', stepName: 'Preform Injection Line 2', order: 1 },
      { type: 'manual', refId: jobs[0], stepName: 'Preform visual inspection & sorting', order: 2 },
    ],
    laborCost: 0.1,
    machineCost: 0.3,
    overheadCost: 0.12,
    profitMargin: 20,
    currentStock: 90000,
    minimumStockLevel: 40000,
    reorderPoint: 80000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Weight 18.0 ± 0.25 g; uniform colour; no black specks',
    defectTolerance: 1.5,
  });
  const capW = await makeProduct({
    productId: 'CAP-28-WHT',
    productName: 'Cap 28 mm PCO 1881 HDPE — white',
    productCategory: 'Closure / cap',
    productSKU: 'NX-CAP28-H-W',
    productVariant: 'Tamper-evident band, white',
    sellingPrice: 0.55,
    batchSize: 200000,
    productWeight: 2.3,
    rawMaterials: [
      { rawMaterialId: 'RM-HDPE-001', quantity: 0.00225 },
      { rawMaterialId: 'RM-MB-WHT', quantity: 0.00005 },
    ],
    machines: [{ machineId: 'IMM-03', cycleTime: 0.2 }],
    laborCost: 0.03,
    machineCost: 0.08,
    overheadCost: 0.04,
    profitMargin: 25,
    currentStock: 220000,
    minimumStockLevel: 100000,
    reorderPoint: 180000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Torque 12–18 in-lb on PCO 1881 neck; TE band intact',
    defectTolerance: 1,
  });
  const capB = await makeProduct({
    productId: 'CAP-28-BLU',
    productName: 'Cap 28 mm PCO 1881 PP — blue',
    productCategory: 'Closure / cap',
    productSKU: 'NX-CAP28-P-B',
    productVariant: 'Tamper-evident band, blue',
    sellingPrice: 0.58,
    batchSize: 200000,
    productWeight: 2.4,
    rawMaterials: [
      { rawMaterialId: 'RM-PP-001', quantity: 0.0024 },
      { rawMaterialId: 'RM-MB-BLU', quantity: 0.00006 },
    ],
    machines: [{ machineId: 'IMM-03', cycleTime: 0.2 }],
    laborCost: 0.03,
    machineCost: 0.08,
    overheadCost: 0.04,
    profitMargin: 25,
    currentStock: 130000,
    minimumStockLevel: 60000,
    reorderPoint: 110000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Torque 12–18 in-lb; colour matches master sample',
    defectTolerance: 1,
  });
  const b1000 = await makeProduct({
    productId: 'BTL-1000-CLR',
    productName: 'PET bottle 1 L with cap — clear',
    productCategory: 'Bottle',
    productSKU: 'NX-BTL1000-C',
    productVariant: '1,000 ml round, white cap',
    sellingPrice: 5.6,
    batchSize: 60000,
    productWeight: 27.3,
    components: [
      { productId: pf25, quantity: 1 },
      { productId: capW, quantity: 1 },
    ],
    machines: [{ machineId: 'SBM-01', cycleTime: 0.5 }],
    manualJobs: [
      { jobId: jobs[1], expectedTimePerUnit: 0.003 },
      { jobId: jobs[2], expectedTimePerUnit: 0.004 },
    ],
    productionWorkflow: [
      { type: 'machine', refId: 'SBM-01', stepName: 'Stretch Blow Moulder', order: 1 },
      { type: 'manual', refId: jobs[1], stepName: 'Bottle leak test & visual QC', order: 2 },
      { type: 'manual', refId: jobs[2], stepName: 'Capping & bagging', order: 3 },
    ],
    laborCost: 0.15,
    machineCost: 0.4,
    overheadCost: 0.12,
    profitMargin: 18,
    currentStock: 45000,
    minimumStockLevel: 20000,
    reorderPoint: 40000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Top load ≥ 18 kgf; no rocker bottom; leak-free at 0.3 bar',
    defectTolerance: 2,
  });
  const b500 = await makeProduct({
    productId: 'BTL-500-BLU',
    productName: 'PET bottle 500 ml with cap — blue',
    productCategory: 'Bottle',
    productSKU: 'NX-BTL500-B',
    productVariant: '500 ml round, blue cap',
    sellingPrice: 4.4,
    batchSize: 60000,
    productWeight: 20.4,
    components: [
      { productId: pf18, quantity: 1 },
      { productId: capB, quantity: 1 },
    ],
    machines: [{ machineId: 'SBM-01', cycleTime: 0.5 }],
    manualJobs: [
      { jobId: jobs[1], expectedTimePerUnit: 0.003 },
      { jobId: jobs[2], expectedTimePerUnit: 0.004 },
    ],
    productionWorkflow: [
      { type: 'machine', refId: 'SBM-01', stepName: 'Stretch Blow Moulder', order: 1 },
      { type: 'manual', refId: jobs[1], stepName: 'Bottle leak test & visual QC', order: 2 },
      { type: 'manual', refId: jobs[2], stepName: 'Capping & bagging', order: 3 },
    ],
    laborCost: 0.12,
    machineCost: 0.32,
    overheadCost: 0.1,
    profitMargin: 18,
    currentStock: 30000,
    minimumStockLevel: 15000,
    reorderPoint: 30000,
    leadTime: 2,
    qualityCheckRequired: true,
    inspectionCriteria: 'Top load ≥ 14 kgf; leak-free at 0.3 bar',
    defectTolerance: 2,
  });

  // Packaging ↔ product mapping
  await svc.packaging.update(packaging[0], {
    productsUsedFor: [
      { productId: pf25, unitsPerPackage: 2000 },
      { productId: pf18, unitsPerPackage: 2500 },
    ],
  });
  await svc.packaging.update(packaging[1], {
    productsUsedFor: [
      { productId: capW, unitsPerPackage: 5000 },
      { productId: capB, unitsPerPackage: 5000 },
    ],
  });
  await svc.packaging.update(packaging[2], {
    productsUsedFor: [
      { productId: b1000, unitsPerPackage: 250 },
      { productId: b500, unitsPerPackage: 500 },
    ],
  });

  // ---------- Customers ----------
  const name = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).productName;
  const customerData = [
    {
      customerName: 'AquaPure Beverages Pvt Ltd',
      contactPerson: 'Sanjay Mehta',
      phoneNumber: '+91 98200 33190',
      email: 'purchase@aquapurebev.example',
      companyAddress: 'Gat No. 112, Ranjangaon MIDC, Pune 412220',
      gstNumber: '27AAECA5521R1ZD',
      fssaiNumber: '11521998000412',
      cinNumber: 'U15549MH2014PTC253318',
      preferredPaymentTerms: 'Net 30',
      creditOfPayment: 'Within 30 Days',
      orderFrequency: 'Weekly',
      productsOrdered: [{ productId: b1000, productName: await name(b1000), averageQuantity: 180000 }],
    },
    {
      customerName: 'Himalayan Springs Bottling Co.',
      contactPerson: 'Priya Rawat',
      phoneNumber: '+91 94120 77501',
      email: 'scm@himalayansprings.example',
      companyAddress: 'Plot 9, SIDCUL Industrial Area, Haridwar 249403',
      gstNumber: '05AADCH8834L1ZF',
      fssaiNumber: '10019012000873',
      cinNumber: 'U11040UR2011PTC034771',
      preferredPaymentTerms: 'Net 45',
      creditOfPayment: 'Within 45 Days',
      orderFrequency: 'Fortnightly',
      productsOrdered: [{ productId: b500, productName: await name(b500), averageQuantity: 220000 }],
    },
    {
      customerName: 'Sahyog Edible Oils Ltd',
      contactPerson: 'Vikram Patil',
      phoneNumber: '+91 98509 61244',
      email: 'procurement@sahyogoils.example',
      companyAddress: 'MIDC Area, Latur 413531',
      gstNumber: '27AAGCS6618N1Z2',
      fssaiNumber: '11519034000267',
      cinNumber: 'L15142MH1998PLC115020',
      preferredPaymentTerms: 'Net 30',
      creditOfPayment: 'Within 30 Days',
      orderFrequency: 'Monthly',
      productsOrdered: [{ productId: b1000, productName: await name(b1000), averageQuantity: 250000 }],
    },
    {
      customerName: 'Crystal Clear Water Solutions',
      contactPerson: 'Imran Qureshi',
      phoneNumber: '+91 99230 40877',
      email: 'imran@crystalclearwater.example',
      companyAddress: 'Survey 56, Shirwal, Satara 412801',
      gstNumber: '27AAKFC3307E1ZB',
      preferredPaymentTerms: 'Advance Payment',
      creditOfPayment: 'In Advance',
      orderFrequency: 'Monthly',
      productsOrdered: [
        { productId: pf18, productName: await name(pf18), averageQuantity: 280000 },
        { productId: capB, productName: await name(capB), averageQuantity: 300000 },
      ],
    },
    {
      customerName: 'Nirmal Agro Foods Pvt Ltd',
      contactPerson: 'Kavita Shinde',
      phoneNumber: '+91 97300 18452',
      email: 'stores@nirmalagro.example',
      companyAddress: 'Plot B-21, Kagal-Hatkanangale MIDC, Kolhapur 416216',
      gstNumber: '27AACCN9045J1ZW',
      fssaiNumber: '11518033000901',
      cinNumber: 'U15122PN2009PTC134902',
      preferredPaymentTerms: 'Net 15',
      creditOfPayment: 'Within 15 Days',
      orderFrequency: 'Monthly',
      productsOrdered: [
        { productId: pf25, productName: await name(pf25), averageQuantity: 380000 },
        { productId: capW, productName: await name(capW), averageQuantity: 450000 },
      ],
    },
  ];
  const customers: Masters['customers'] = [];
  for (const c of customerData) {
    const res = await svc.customers.create(c);
    customers.push({ id: idOf(res, 'customer'), creditDays: (res.customer as { creditDays: number }).creditDays });
  }

  return {
    suppliers,
    machines: machineData.map((m) => ({ machineId: m.machineId, idealCycleTime: m.idealCycleTime })),
    products: { pf25, pf18, capW, capB, b1000, b500 },
    customers,
  };
}

async function simulate(m: Masters): Promise<void> {
  const { pf25, pf18, capW, capB, b1000, b500 } = m.products;
  const [aqua, himalayan, sahyog, crystal, nirmal] = m.customers;
  const sup = Object.fromEntries(m.suppliers.map((s) => [s.split(' ')[0], s]));

  // Goods received: [day offset, material, qty, price, supplier, type]
  const grns: Array<[number, string, number, number, string, string?]> = [
    [-43, 'RM-PET-001', 14000, 118, sup.Sahyadri],
    [-36, 'RM-PET-001', 14000, 119.5, sup.Sahyadri],
    [-29, 'RM-PET-001', 14000, 119.5, sup.Sahyadri],
    [-22, 'RM-PET-001', 12000, 121, sup.Sahyadri],
    [-15, 'RM-PET-001', 12000, 121, sup.Sahyadri],
    [-8, 'RM-PET-001', 12000, 122.5, sup.Sahyadri],
    [-4, 'RM-PET-001', 12000, 122.5, sup.Sahyadri],
    [-1, 'RM-PET-001', 10000, 122.5, sup.Sahyadri],
    [-40, 'RM-HDPE-001', 2000, 104, sup.Konkan],
    [-26, 'RM-HDPE-001', 2000, 105, sup.Sahyadri],
    [-12, 'RM-HDPE-001', 2000, 106, sup.Konkan],
    [-38, 'RM-PP-001', 1500, 98, sup.Konkan],
    [-24, 'RM-PP-001', 1500, 99, sup.Konkan],
    [-10, 'RM-PP-001', 1000, 99, sup.Konkan],
    [-34, 'RM-MB-BLU', 150, 420, sup.Vardhman],
    [-22, 'RM-MB-BLU', 150, 425, sup.Vardhman],
    [-9, 'RM-MB-BLU', 100, 425, sup.Vardhman],
    [-30, 'RM-MB-WHT', 60, 380, sup.Vardhman],
    [-11, 'RM-MB-WHT', 60, 385, sup.Vardhman],
    [-35, 'PK-CTN-PF', 400, 62, sup.Shree, 'packaging'],
    [-16, 'PK-CTN-PF', 400, 63, sup.Shree, 'packaging'],
    [-33, 'PK-BAG-CAP', 200, 18, sup.Deccan, 'packaging'],
    [-9, 'PK-BAG-CAP', 150, 18, sup.Deccan, 'packaging'],
    [-37, 'PK-BAG-BTL', 3000, 14, sup.Shree, 'packaging'],
    [-19, 'PK-BAG-BTL', 3000, 14, sup.Shree, 'packaging'],
    [-6, 'PK-BAG-BTL', 3000, 14.5, sup.Shree, 'packaging'],
  ];

  // Orders: [day, customer, product, qty, price, deliveryCost, deliveryInDays, advance%]
  type Cust = Masters['customers'][number];
  const orders: Array<[number, Cust, string, number, number, number, number, number]> = [
    [-42, aqua, b1000, 150000, 5.55, 4500, 6, 0],
    [-41, nirmal, pf25, 400000, 4.45, 6000, 10, 0],
    [-40, himalayan, b500, 220000, 4.35, 9000, 10, 0],
    [-38, sahyog, b1000, 200000, 5.65, 7000, 12, 0],
    [-36, crystal, pf18, 300000, 3.3, 3500, 8, 50],
    [-35, aqua, b1000, 150000, 5.55, 4500, 6, 0],
    [-33, nirmal, capW, 500000, 0.56, 2500, 7, 0],
    [-30, crystal, capB, 300000, 0.6, 2000, 7, 50],
    [-28, aqua, b1000, 150000, 5.55, 4500, 6, 0],
    [-26, himalayan, b500, 220000, 4.35, 9000, 10, 0],
    [-21, aqua, b1000, 150000, 5.5, 4500, 6, 0],
    [-15, nirmal, pf25, 350000, 4.45, 6000, 10, 0],
    [-14, aqua, b1000, 160000, 5.5, 4500, 6, 0],
    [-12, himalayan, b500, 240000, 4.35, 9000, 12, 0],
    [-10, crystal, pf18, 250000, 3.3, 3500, 8, 50],
    [-8, sahyog, b1000, 200000, 5.65, 7000, 12, 0],
    [-7, aqua, b1000, 160000, 5.5, 4500, 6, 0],
    [-5, nirmal, capW, 400000, 0.56, 2500, 7, 0],
    [-2, crystal, capB, 280000, 0.6, 2000, 7, 50],
    [0, aqua, b1000, 160000, 5.5, 4500, 6, 0],
  ];
  // Days late (+) / early (−) each customer pays relative to the invoice due date.
  const lateness: Record<string, number> = { [aqua.id]: 0, [himalayan.id]: 14, [sahyog.id]: -4, [nirmal.id]: 3 };
  const modeFor: Record<string, string> = {
    [aqua.id]: 'NEFT',
    [himalayan.id]: 'RTGS',
    [sahyog.id]: 'RTGS',
    [nirmal.id]: 'UPI',
    [crystal.id]: 'NEFT',
  };

  let capRuns = 0;
  let lastCap: string | null = null;
  let txnSeq = 4001;
  const txn = (prefix: string) => `${prefix}${txnSeq++}`;
  const product = (id: string) =>
    prisma.product.findUniqueOrThrow({
      where: { id },
      include: { rawMaterials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
    });
  const loadOrder = async (id: string) => (await tx((t) => svc.orders.loadOrder(t, id)))!;

  for (let d = START; d <= 0; d++) {
    const dow = at(d).getDay(); // 0 = Sunday

    // 1) Goods received
    for (const g of grns.filter((x) => x[0] === d)) {
      await tx((t) =>
        svc.stock.record(t, {
          materialType: g[5] || 'raw',
          rawMaterialId: g[1],
          batchNumber: `B${String(1000 + Math.abs(d)).slice(-3)}-${g[1].split('-')[1]}`,
          dateReceived: at(d, 9),
          expiryDate: g[5] ? undefined : addDays(at(d), 540),
          quantityReceived: g[2],
          pricePerUnit: g[3],
          gstRate: 18,
          stockLocation: g[5] ? 'Packing store' : 'Raw material store',
          supplierName: g[4],
          supplierInvoiceNumber: `SI/${26}/${String(700 + d + 44).padStart(4, '0')}`,
        }),
      );
      // Keep master price in step with the latest purchase price (direct update — no re-costing, as before).
      if (g[5])
        await prisma.packagingMaterial.updateMany({ where: { rawMaterialCode: g[1] }, data: { pricePerUnit: g[3] } });
      else await prisma.rawMaterial.updateMany({ where: { rawMaterialCode: g[1] }, data: { pricePerUnit: g[3] } });
    }

    // 2) Production plan for the day (Sundays off)
    if (dow !== 0) {
      const plan: Array<[string, string]> = [];
      const a = Math.abs(d);
      if (a % 3 !== 1) plan.push(['IMM-01', pf25]);
      if (a % 2 === 0 && d !== 0) plan.push(['IMM-02', pf18]); // IMM-02 is idle today
      if (a % 3 !== 1) {
        capRuns += 1;
        plan.push(['IMM-03', capRuns % 3 === 0 ? capB : capW]);
      }
      plan.push(['SBM-01', a % 3 === 0 ? b500 : b1000]);

      // Planner: don't build stock beyond a target level for each product.
      const target: Record<string, number> = {
        [pf25]: 450000,
        [pf18]: 300000,
        [capW]: 550000,
        [capB]: 450000,
        [b1000]: 220000,
        [b500]: 160000,
      };
      for (const [machineId, productId] of plan) {
        const mach = m.machines.find((x) => x.machineId === machineId)!;
        const fresh = await product(productId);
        if (fresh.currentStock >= target[productId]) continue;
        const available = 720;
        const planned = 690;
        let downtime = Math.round(between(8, 55));
        const colourChange = machineId === 'IMM-03' && lastCap && lastCap !== productId;
        if (machineId === 'IMM-03') lastCap = productId;
        const changeover = colourChange || (machineId === 'SBM-01' && Math.abs(d) % 3 === 0) ? 40 : 0;
        const run = planned - downtime - changeover;
        const speed = between(0.86, 0.95);
        const capacity = Math.floor(((run * 60) / mach.idealCycleTime) * speed);
        let total = capacity;

        // Material-starved? Limit to what components and raw materials allow.
        const est = estimateUsage(fresh, 1);
        for (const [id, perUnit] of Object.entries(est.components)) {
          const comp = await prisma.product.findUniqueOrThrow({ where: { id } });
          total = Math.min(total, Math.floor(comp.currentStock / perUnit));
        }
        for (const [code, perUnit] of Object.entries(est.materials)) {
          const rm = await prisma.rawMaterial.findFirstOrThrow({ where: { rawMaterialCode: code } });
          total = Math.min(total, Math.floor(rm.currentStockLevel / (perUnit * 1.03)));
        }
        if (total < 1000) continue;
        if (total < capacity) {
          // Line stopped when material ran out: the lost time is recorded as downtime.
          const runNeeded = Math.ceil((total * mach.idealCycleTime) / 60 / speed);
          downtime += run - runNeeded;
        }
        const scrap = Math.round(total * between(0.004, 0.016));
        const rework = Math.round((total - scrap) * between(0.002, 0.007));
        const shift = 'Day';

        await prisma.production.create({
          data: validateProduction({
            machineId,
            productId,
            productionDate: at(d, 20),
            shift,
            operatorName: ['Ganesh K.', 'Rahul M.', 'Suresh P.', 'Anil T.'][Math.floor(rand() * 4)],
            availableMachineTime: available,
            plannedProductionTime: planned,
            totalDowntime: downtime,
            changeoverTime: changeover,
            idealCycleTime: mach.idealCycleTime,
            totalUnitsProduced: total,
            scrapUnits: scrap,
            reworkUnits: rework,
          }),
        });
        const variance = between(1.0, 1.02);
        const actual = Object.fromEntries(
          Object.entries(estimateUsage(fresh, total).materials).map(([k, v]) => [k, round2(v * variance)]),
        );
        await tx((t) =>
          svc.productProduction.record(t, {
            productId,
            machineId,
            productionDate: at(d, 20),
            shift,
            totalUnitsProduced: total,
            scrapUnits: scrap,
            reworkUnits: rework,
            actualMaterialUsed: actual,
          }),
        );
      }
    }

    // 3) New orders
    for (const o of orders.filter((x) => x[0] === d)) {
      const [, cust, prod, qty, price, delivery, inDays, advPct] = o;
      const value = qty * price * 1.18 + delivery;
      const body: CreateOrderDto = {
        customerId: cust.id,
        productId: prod,
        quantityOrdered: qty,
        sellingPrice: price,
        gstRate: 18,
        deliveryCost: delivery,
        orderDate: at(d, 11),
        deliveryDate: at(d + inDays, 17),
        paymentTerms: { creditPeriod: cust.creditDays, advanceRequired: advPct > 0, advancePercentage: advPct },
        advancePayment:
          advPct > 0
            ? {
                amount: round2((value * advPct) / 100),
                mode: modeFor[cust.id],
                transactionId: txn('ADV'),
                date: at(d, 12),
              }
            : undefined,
      };
      await tx((t) => svc.orders.createOrder(t, body));
    }

    // 4) Dispatches (Mon–Sat): deliver what stock allows, in truck-sized lots, oldest orders first
    if (dow !== 0) {
      const open = await prisma.order.findMany({
        where: { status: 'IN_PROGRESS', orderDate: { lte: addDays(at(d), -2) } },
        orderBy: [{ orderDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const o of open) {
        const prod = await prisma.product.findUniqueOrThrow({ where: { id: o.productId } });
        const lot = prod.productCategory === 'Bottle' ? 60000 : prod.productCategory === 'Preform' ? 150000 : 250000;
        const fresh = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
        const qty = Math.min(fresh.remainingQuantity, lot, prod.currentStock);
        if (qty < Math.min(10000, fresh.remainingQuantity)) continue;
        try {
          await tx((t) => svc.orders.deliver(t, o.id, qty, at(d, 15)));
        } catch (e) {
          log(`  skip delivery ${o.orderNumber}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      // Partial cancellation: Crystal Clear cuts its second preform order after the first lot.
      const cancelTarget = await prisma.order.findFirst({
        where: {
          customerId: crystal.id,
          productId: pf18,
          status: 'IN_PROGRESS',
          quantityDelivered: { gt: 0 },
          orderDate: { gte: at(-11) },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (cancelTarget && d >= -4) {
        await tx((t) =>
          svc.orders.cancel(t, cancelTarget.id, 'Customer reduced quantity — change in their bottling plan'),
        );
      }
    }

    // 5) Customer payments against invoices that have fallen due
    const invoices = await prisma.invoice.findMany({
      where: { status: 'ISSUED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const inv of invoices) {
      const o = await loadOrder(inv.orderId); // fresh — an earlier invoice may have just been paid
      if (o.customerId === crystal.id) {
        // Advance customer: pays the balance when the order is fully delivered.
        const pending = totalsOf(o).pendingAmount;
        if (o.status !== 'IN_PROGRESS' && pending > 0.5) {
          await tx((t) =>
            svc.orders.recordPayment(t, o.id, {
              amount: pending,
              mode: 'NEFT',
              transactionId: txn('NEFT'),
              date: at(d, 13),
              notes: 'Balance after delivery',
            }),
          );
        }
        continue;
      }
      const payOn = addDays(inv.dueDate, lateness[o.customerId] || 0);
      if (payOn <= at(d, 23)) {
        const fresh = await loadOrder(o.id);
        const amount = Math.min(inv.totalAmount, totalsOf(fresh).pendingAmount);
        if (amount > 0.5) {
          await tx((t) =>
            svc.orders.recordPayment(t, o.id, {
              amount: round2(amount),
              mode: modeFor[o.customerId] || 'NEFT',
              transactionId: txn('UTR'),
              date: at(d, 13),
              notes: `Against ${inv.invoiceNumber}`,
            }),
          );
        }
        await prisma.invoice.update({ where: { id: inv.id }, data: { status: 'PAID' } });
      }
    }

    // 6) Supplier payments on due date (Konkan is paid in two halves)
    const payables = await prisma.purchaseLedger.findMany({
      where: { status: { not: 'PAID' }, dueDate: { lte: at(d, 23) } },
      include: { paidPayments: { orderBy: { position: 'asc' } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const pl of payables) {
      const half = pl.supplierName.startsWith('Konkan') && pl.paidPayments.length === 0;
      const { balance } = purchaseLedgerTotals(pl.totalAmount, pl.paidPayments);
      const amount = half ? round2(balance / 2) : balance;
      await prisma.purchaseLedger.update({
        where: { id: pl.id },
        data: {
          status: purchaseLedgerTotals(pl.totalAmount, [...pl.paidPayments, { amount }]).status,
          paidPayments: {
            create: {
              amount,
              mode: 'NEFT',
              transactionId: txn('PAY'),
              date: at(d, 16),
              notes: half ? 'First instalment' : 'Full settlement',
              position: pl.paidPayments.length,
            },
          },
        },
      });
    }
  }

  // A quality-related credit note on Himalayan's first order (deformed bases in one lot).
  const him = await prisma.order.findFirst({
    where: { customerId: himalayan.id },
    orderBy: [{ orderDate: 'asc' }, { createdAt: 'asc' }],
  });
  if (him) {
    const pending = totalsOf(await loadOrder(him.id)).pendingAmount;
    if (pending > 0) {
      await tx((t) =>
        svc.orders.addCreditNote(t, him.id, {
          amount: Math.min(18000, pending),
          reason: 'Quality Issue',
          notes: '3,500 bottles with rocker bottoms returned from lot 2',
        }),
      );
    }
  }

  // Machine IMM-02 sits idle today; everything else running.
  await prisma.machine.updateMany({ where: { machineId: 'IMM-02' }, data: { status: 'IDLE' } });
}

async function finances(): Promise<void> {
  const now = new Date();
  const prevMonth = periodOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const twoBack = periodOf(new Date(now.getFullYear(), now.getMonth() - 2, 1));
  const monthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth(), 1);

  // Last month: revenue, volumes, material cost, inventory and cash flow come from system data.
  const { suggestion, sources } = (await svc.finance.suggest(prevMonth)) as {
    suggestion: Record<string, number> & {
      upcomingPayments: Array<{ name: string; amount: number; dueInDays: number }>;
    };
    sources: { invoices: number; productionEntries: number };
  };

  // Conversion cost actually incurred = Σ good units × (labour + machine + overhead per unit) on each product,
  // split into the cost heads the finance form uses. Keeps the P&L consistent with product costing.
  const prods = await prisma.productProduction.findMany({
    where: { productionDate: { gte: monthStart, lt: monthEnd } },
    include: { product: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const conversion = prods.reduce(
    (s, p) =>
      s +
      p.goodUnitsProduced * ((p.product.laborCost || 0) + (p.product.machineCost || 0) + (p.product.overheadCost || 0)),
    0,
  );
  const invoices = await prisma.invoice.findMany({
    where: { issueDate: { gte: monthStart, lt: monthEnd } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const shipping = invoices.reduce((s, i) => s + (i.deliveryCost || 0), 0);
  const r0 = (n: number) => Math.round(n);
  const oct = {
    laborCost: r0(conversion * 0.36),
    utilityCost: r0(conversion * 0.3),
    overheadCosts: r0(conversion * 0.14),
    machineMaintenanceCost: r0(conversion * 0.06),
    machineDepreciationCost: r0(conversion * 0.14),
    shippingLogisticsCost: r0(shipping),
    marketingAdvertisingExpense: 55000,
    warehousingStorageCost: 98000,
    otherFixedCost: 40000,
  };
  const cashExpenses =
    oct.laborCost +
    oct.utilityCost +
    oct.overheadCosts +
    oct.machineMaintenanceCost +
    oct.shippingLogisticsCost +
    oct.marketingAdvertisingExpense +
    oct.warehousingStorageCost +
    oct.otherFixedCost;

  // The month before go-live, entered by hand from the old books: ~7% lower sales and production
  // matched to sales (no stock build-up), so variable costs scale with volume and fixed costs stay put.
  const k = 0.93;
  const sepSold = Math.round(suggestion.unitsSold * k);
  const sepVolume = Math.round(sepSold * 1.02);
  const q = sepVolume / (suggestion.totalProductionVolume || 1);
  await svc.finance.upsert({
    period: twoBack,
    rawMaterialCost: r0(suggestion.rawMaterialCost * q * 1.015),
    packagingCost: r0(suggestion.packagingCost * k),
    laborCost: r0(oct.laborCost * q),
    utilityCost: r0(oct.utilityCost * q * 1.03),
    shippingLogisticsCost: r0(oct.shippingLogisticsCost * k),
    overheadCosts: oct.overheadCosts,
    machineMaintenanceCost: r0(oct.machineMaintenanceCost * 1.4),
    machineDepreciationCost: oct.machineDepreciationCost,
    marketingAdvertisingExpense: 60000,
    warehousingStorageCost: 95000,
    otherFixedCost: 45000,
    totalRevenue: r0(suggestion.totalRevenue * k),
    unitsSold: sepSold,
    totalProductionVolume: sepVolume,
    openingInventoryValue: r0(suggestion.openingInventoryValue * 0.97),
    closingInventoryValue: suggestion.openingInventoryValue,
    leadTimeForMaterialProcurement: 8,
    monthlyInflow: r0(suggestion.totalRevenue * k * 1.04),
    monthlyOutflow: r0(suggestion.totalRevenue * k * 0.95),
    costReductionSuggestions: [
      {
        area: 'Preform weight',
        savingPerUnit: 0.12,
        impact: 'High',
        description: 'Light-weight the 25 g preform to 24 g with the new neck design (≈ 4% PET saving).',
      },
    ],
  });
  await svc.finance.upsert({
    period: prevMonth,
    ...suggestion,
    ...oct,
    monthlyOutflow: Math.round((suggestion.monthlyOutflow || 0) + cashExpenses),
    costReductionSuggestions: [
      {
        area: 'Preform weight',
        savingPerUnit: 0.12,
        impact: 'High',
        description: 'Move AquaPure 1 L to a 24 g preform after their line trial (≈ 4% PET saving).',
      },
      {
        area: 'Compressed air',
        savingPerUnit: 0.03,
        impact: 'Medium',
        description: 'Fit an HP-air recovery kit on SBM-01 — cuts blow-moulding energy by about a quarter.',
      },
      {
        area: 'Cap colour changes',
        savingPerUnit: 0.01,
        impact: 'Low',
        description: 'Run blue caps in weekly campaigns to avoid repeated purges on IMM-03.',
      },
    ],
  });
  log(
    `Finance: ${twoBack} (manual) and ${prevMonth} (from ${sources.invoices} invoices, ${sources.productionEntries} production entries)`,
  );
}

async function main(): Promise<void> {
  if (!process.argv.includes('--yes')) {
    log(
      'This deletes the ERP data of ONE company (the demo company, or --company <id>) and loads demo data.\nRe-run with --yes to continue:  npm run seed -- --yes',
    );
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  await prisma.$connect();
  log(`Connected to ${process.env.DATABASE_URL.replace(/\/\/([^@/]+)@/, '//***@').replace(/\?.*$/, '')}`);
  const company = await targetCompany();
  log(`Company: ${company.name} (${company.id})`);
  await runAsCompany(company.id, () => load());
}

async function load(): Promise<void> {
  await wipe();
  log('Cleared the company’s ERP data');
  const m = await masters();
  log(
    'Created masters: 5 suppliers, 5 raw materials, 3 packaging materials, 4 machines, 3 manual jobs, 6 products, 5 customers',
  );
  await simulate(m);
  await finances();

  const counts = {
    suppliers: await prisma.supplier.count(),
    rawMaterials: await prisma.rawMaterial.count(),
    packagingMaterials: await prisma.packagingMaterial.count(),
    machines: await prisma.machine.count(),
    manualJobs: await prisma.manualJob.count(),
    products: await prisma.product.count(),
    customers: await prisma.businessCustomer.count(),
    productions: await prisma.production.count(),
    productProductions: await prisma.productProduction.count(),
    stockIntakes: await prisma.stockIntake.count(),
    purchaseLedgers: await prisma.purchaseLedger.count(),
    salesLedgers: await prisma.salesLedger.count(),
    orders: await prisma.order.count(),
    invoices: await prisma.invoice.count(),
    finances: await prisma.finance.count(),
  };
  console.table(counts); // eslint-disable-line no-console
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

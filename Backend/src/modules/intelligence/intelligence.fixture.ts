import { addDays } from '../../common/utils/dates';
import {
  resolvePeriod,
  type Dataset,
  type MachineEntry,
  type ProductEntry,
  type ReportContext,
} from './engine/dataset';

/**
 * A tiny plant with numbers that can be checked by hand:
 * - machine M1 makes preform P1 (ideal 1 s/unit), M2 makes P1 and cap P2.
 * - bottle P3 = 1 × P1 + 1 × P2 (components), P1 uses 0.025 kg resin R1 per unit.
 * Dates are relative to TODAY so the default 30-day period always covers them.
 */
export const TODAY = new Date(2026, 10, 16, 12, 0, 0);
export const day = (offset: number) => addDays(new Date(2026, 10, 16, 0, 0, 0), offset);

export function machineEntry(p: Partial<MachineEntry> & { date: Date; machine: string }): MachineEntry {
  const planned = p.planned ?? 600;
  const downtime = p.downtime ?? 0;
  const changeover = p.changeover ?? 0;
  const total = p.total ?? 0;
  const scrap = p.scrap ?? 0;
  const idealCycle = p.idealCycle ?? 1;
  return {
    id: `${p.machine}-${p.date.getTime()}-${p.shift ?? 'Day'}`,
    shift: 'Day',
    productId: 'P1',
    operator: null,
    available: 720,
    planned,
    downtime,
    changeover,
    idealCycle,
    total,
    scrap,
    rework: 0,
    run: planned - downtime - changeover,
    good: total - scrap,
    capacity: Math.floor((planned * 60) / idealCycle),
    performance: 0,
    ...p,
    defects: p.defects ?? [],
    stops: p.stops ?? [],
    changeoverLines: p.changeoverLines ?? [],
    linked: p.linked ?? false,
  };
}

export function productEntry(
  p: Partial<ProductEntry> & { date: Date; productId: string; total: number },
): ProductEntry {
  const scrap = p.scrap ?? 0;
  return {
    id: `${p.productId}-${p.date.getTime()}`,
    shift: 'Day',
    machine: 'M1',
    scrap,
    rework: 0,
    good: p.total - scrap,
    materialCost: 0,
    productionId: null,
    materials: [],
    components: [],
    ...p,
  };
}

export function fixture(): Dataset {
  return {
    today: TODAY,
    machines: [
      {
        code: 'M1',
        name: 'Preform press',
        type: 'IMM',
        status: 'Running',
        cavities: 1,
        idealCycleTime: 1,
        availableHoursPerDay: 12,
        powerKw: 100,
        energyPerUnitKwh: null,
        energyCostPerMonth: null,
        purchaseCost: null,
        annualMaintenanceCost: null,
        mtbf: 400,
        mttr: 4,
        lastMaintenance: day(-40),
        nextMaintenance: day(-2),
      },
      {
        code: 'M2',
        name: 'Second press',
        type: 'IMM',
        status: 'Running',
        cavities: 1,
        idealCycleTime: 1,
        availableHoursPerDay: 12,
        powerKw: null,
        energyPerUnitKwh: null,
        energyCostPerMonth: null,
        purchaseCost: null,
        annualMaintenanceCost: null,
        mtbf: null,
        mttr: null,
        lastMaintenance: day(-10),
        nextMaintenance: day(50),
      },
    ],
    products: [
      {
        id: 'P1',
        code: 'PF',
        name: 'Preform',
        category: 'Preform',
        sellingPrice: 4,
        materialCost: 2.5,
        laborCost: 0.1,
        machineCost: 0.3,
        overheadCost: 0.1,
        standardCost: 3,
        cycleTime: 1,
        weightGrams: 25,
        stock: 1000,
        reorderPoint: 0,
        minimumStock: 0,
        leadTimeDays: 2,
        defectTolerance: 1,
        bom: [{ materialCode: 'R1', qty: 0.025 }],
        components: [],
        routing: [
          { machine: 'M1', cycleTime: 1 },
          { machine: 'M2', cycleTime: 1 },
        ],
      },
      {
        id: 'P2',
        code: 'CAP',
        name: 'Cap',
        category: 'Cap',
        sellingPrice: 1,
        materialCost: 0.4,
        laborCost: 0,
        machineCost: 0.1,
        overheadCost: 0,
        standardCost: 0.5,
        cycleTime: 1,
        weightGrams: 2,
        stock: 0,
        reorderPoint: 0,
        minimumStock: 0,
        leadTimeDays: 1,
        defectTolerance: 0,
        bom: [],
        components: [],
        routing: [{ machine: 'M2', cycleTime: 1 }],
      },
      {
        id: 'P3',
        code: 'BTL',
        name: 'Bottle',
        category: 'Bottle',
        sellingPrice: 6,
        materialCost: 3.5,
        laborCost: 0.5,
        machineCost: 0.5,
        overheadCost: 0.5,
        standardCost: 5,
        cycleTime: 2,
        weightGrams: 27,
        stock: 0,
        reorderPoint: 0,
        minimumStock: 0,
        leadTimeDays: 1,
        defectTolerance: 0,
        bom: [],
        components: [
          { productId: 'P1', qty: 1 },
          { productId: 'P2', qty: 1 },
        ],
        routing: [],
      },
    ],
    materials: [
      {
        id: 'r1',
        type: 'raw',
        code: 'R1',
        name: 'PET resin',
        category: 'Resin',
        uom: 'Kg',
        price: 100,
        lastPurchasePrice: 110,
        stock: 50,
        reorderPoint: 40,
        safetyStock: 10,
        moq: 25,
        leadTimeDays: 5,
        wastageRate: 1,
        location: 'Store',
        preferredSuppliers: ['S1'],
        packs: [],
      },
    ],
    suppliers: [
      { id: 's1', name: 'S1', creditDays: 30 },
      { id: 's2', name: 'S2', creditDays: 15 },
    ],
    customers: [
      { id: 'C1', name: 'Customer One' },
      { id: 'C2', name: 'Customer Two' },
    ],
    defectTypes: [],
    downtimeReasons: [],
    machineEntries: [
      // M1, period: 600 planned, 60 downtime → run 540; 30,000 units at 1 s = 500 min ideal; 300 scrap.
      machineEntry({ date: day(-3), machine: 'M1', downtime: 60, total: 30_000, scrap: 300 }),
      // M1, comparison period.
      machineEntry({ date: day(-35), machine: 'M1', downtime: 30, total: 31_000, scrap: 100 }),
      // M2 makes P1 slower and with more scrap.
      machineEntry({ date: day(-4), machine: 'M2', downtime: 0, total: 25_000, scrap: 750 }),
      machineEntry({ date: day(-5), machine: 'M2', downtime: 0, total: 25_000, scrap: 750 }),
      machineEntry({ date: day(-6), machine: 'M2', downtime: 0, total: 25_000, scrap: 750 }),
      machineEntry({ date: day(-7), machine: 'M1', downtime: 0, total: 32_000, scrap: 100 }),
      machineEntry({ date: day(-8), machine: 'M1', downtime: 0, total: 32_000, scrap: 100 }),
    ],
    productEntries: [
      productEntry({
        date: day(-3),
        productId: 'P1',
        total: 30_000,
        scrap: 300,
        materialCost: 78_000,
        materials: [{ code: 'R1', estimated: 750, actual: 780 }],
      }),
      productEntry({
        date: day(-35),
        productId: 'P1',
        total: 31_000,
        scrap: 100,
        materialCost: 77_500,
        materials: [{ code: 'R1', estimated: 775, actual: 775 }],
      }),
    ],
    receipts: [
      {
        id: 'g1',
        grn: 'GRN-1',
        type: 'raw',
        materialCode: 'R1',
        materialName: 'PET resin',
        batch: 'B1',
        date: day(-200),
        expiry: day(-20),
        qty: 30,
        price: 100,
        value: 3000,
        tax: 540,
        supplier: 'S1',
        location: 'Store',
      },
      {
        id: 'g2',
        grn: 'GRN-2',
        type: 'raw',
        materialCode: 'R1',
        materialName: 'PET resin',
        batch: 'B2',
        date: day(-10),
        expiry: null,
        qty: 40,
        price: 110,
        value: 4400,
        tax: 792,
        supplier: 'S1',
        location: 'Store',
      },
    ],
    orders: [
      // On time: 1,000 due day −5, delivered day −6.
      {
        id: 'O1',
        number: 'SO-1',
        customerId: 'C1',
        productId: 'P1',
        qty: 1000,
        delivered: 1000,
        remaining: 0,
        orderDate: day(-20),
        dueDate: day(-5),
        completedAt: day(-6),
        price: 4,
        status: 'Completed',
        deliveries: [{ date: day(-6), qty: 1000 }],
        creditNotes: [],
      },
      // Late: 2,000 due day −4, 500 delivered day −2, 1,500 still open.
      {
        id: 'O2',
        number: 'SO-2',
        customerId: 'C2',
        productId: 'P1',
        qty: 2000,
        delivered: 500,
        remaining: 1500,
        orderDate: day(-15),
        dueDate: day(-4),
        completedAt: null,
        price: 3.5,
        status: 'In Progress',
        deliveries: [{ date: day(-2), qty: 500 }],
        creditNotes: [{ date: day(-1), amount: 100, reason: 'Quality Issue' }],
      },
      // Future, at risk: 5,000 bottles due in 3 days, no bottle stock or output.
      {
        id: 'O3',
        number: 'SO-3',
        customerId: 'C1',
        productId: 'P3',
        qty: 5000,
        delivered: 0,
        remaining: 5000,
        orderDate: day(-1),
        dueDate: day(3),
        completedAt: null,
        price: 6,
        status: 'In Progress',
        deliveries: [],
        creditNotes: [],
      },
    ],
    invoices: [
      {
        id: 'I1',
        number: 'INV-1',
        orderId: 'O1',
        customerId: 'C1',
        date: day(-6),
        subtotal: 4000,
        status: 'Issued',
        items: [{ productId: 'P1', qty: 1000, value: 4000 }],
      },
      {
        id: 'I2',
        number: 'INV-2',
        orderId: 'O2',
        customerId: 'C2',
        date: day(-2),
        subtotal: 1750,
        status: 'Issued',
        items: [{ productId: 'P1', qty: 500, value: 1750 }],
      },
      {
        id: 'I3',
        number: 'INV-3',
        orderId: 'O2',
        customerId: 'C2',
        date: day(-2),
        subtotal: 999,
        status: 'Cancelled',
        items: [{ productId: 'P1', qty: 999, value: 999 }],
      },
    ],
    finances: [],
  };
}

export function context(over: Partial<ReportContext> = {}, perms?: Set<string>): ReportContext {
  const p = resolvePeriod({}, TODAY);
  const can = perms ? (x: string) => perms.has(x) : () => true;
  return {
    ...p,
    compareLabel: p.compareLabel,
    filters: {},
    options: {},
    financial: over.financial ?? can('reports.financial'),
    can,
    ...over,
  };
}

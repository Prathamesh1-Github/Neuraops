/**
 * Replays a plant's day-to-day work through the same services the API uses, one day at a time, as the
 * employee who would do it, with the clock set to the moment it happens:
 *
 *   09:15 goods received (orders placed earlier by the purchase manager arrive after the lead time)
 *   10:30 dispatches (truck loads from 3 days before the requested date, limited by stock and packaging)
 *   11:15 new customer orders (each customer's own rhythm, quantities follow the season)
 *   11:45 credit notes and part-cancellations
 *   12:30 month-end stock counts · standard price updates
 *   14:30 customer payments (each customer pays late/early in their own way; some in parts)
 *   16:00 supplier payments (on or after the due date; some in two instalments)
 *   17:30 monthly finance entry (5th of the month)
 *   18:00 purchase planning: cover the lead time at the recent rate of use and the open order book
 *   20:15 Day-shift machine + product entries · 07:45 next morning Night-shift entries
 *
 * The planner runs a machine only while the product is below its stock target, so stock, OEE, receivables
 * and payables all come out of the business logic rather than being typed in.
 */
import { round2 } from '../../src/common/utils/math';
import { runAsCompany } from '../../src/common/context/request-context';
import type { PrismaService, Tx } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CustomersService } from '../../src/modules/customers/customers.service';
import { FinanceService } from '../../src/modules/finance/finance.service';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { PurchaseLedgersService } from '../../src/modules/ledgers/purchase-ledgers.service';
import { purchaseLedgerTotals } from '../../src/modules/ledgers/purchase-ledger.rules';
import { MachinesService } from '../../src/modules/machines/machines.service';
import { ManualJobsService } from '../../src/modules/manual-jobs/manual-jobs.service';
import { PackagingMaterialsService } from '../../src/modules/materials/packaging-materials.service';
import { RawMaterialsService } from '../../src/modules/materials/raw-materials.service';
import type { CreateOrderDto } from '../../src/modules/orders/order.dto';
import { OrderFinanceService } from '../../src/modules/orders/order-finance.service';
import { totalsOf } from '../../src/modules/orders/order.model';
import { ProductProductionService } from '../../src/modules/product-production/product-production.service';
import { estimateUsage } from '../../src/modules/product-production/product-production.rules';
import { ProductionService } from '../../src/modules/production/production.service';
import { DefectTypesService } from '../../src/modules/production/defect-types.service';
import { ensureStandardDowntimeReasons } from '../../src/modules/production/downtime-reasons.service';
import { MaintenanceService, type Caller } from '../../src/modules/maintenance/maintenance.service';
import { SYSTEM_ROLES } from '../../src/modules/access/catalog';
import type { ProductionDefectDto } from '../../src/modules/production/production.dto';
import { ProductCostService } from '../../src/modules/products/product-cost.service';
import { ProductsService } from '../../src/modules/products/products.service';
import { StockIntakeService } from '../../src/modules/stock-intake/stock-intake.service';
import { SuppliersService } from '../../src/modules/suppliers/suppliers.service';
import { day, offsetOf, rng } from './calendar';
import { isPast, setClock } from './clock';
import type { OnboardedCompany } from './platform';
import type { Actors, CustomerLine, CustomerSpec, MaterialSpec, Profile } from './profile';

type Log = (line: string) => void;

const firstId = (res: Record<string, unknown>): string => {
  for (const v of Object.values(res)) {
    if (v && typeof v === 'object' && '_id' in v) return (v as { _id: string })._id;
  }
  throw new Error(`No id in ${JSON.stringify(res).slice(0, 200)}`);
};

const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function simulate(
  prisma: PrismaService,
  p: Profile,
  c: OnboardedCompany,
  start: number,
  log: Log,
  /** Runs each working morning at 08:50, before goods are received (Operations Intelligence). */
  morning?: (d: number) => Promise<void>,
): Promise<void> {
  const r = rng(p.seed);
  const audit = new AuditService(prisma);
  const costs = new ProductCostService();
  const svc = {
    suppliers: new SuppliersService(prisma),
    raws: new RawMaterialsService(prisma, costs, audit),
    packaging: new PackagingMaterialsService(prisma, audit),
    machines: new MachinesService(prisma),
    jobs: new ManualJobsService(prisma),
    products: new ProductsService(prisma, costs, audit),
    customers: new CustomersService(prisma),
    stock: new StockIntakeService(prisma),
    production: new ProductionService(prisma, audit),
    defectTypes: new DefectTypesService(prisma),
    productProduction: new ProductProductionService(prisma, audit),
    orders: new OrderFinanceService(audit),
    purchases: new PurchaseLedgersService(prisma),
    inventory: new InventoryService(prisma, audit),
    finance: new FinanceService(prisma),
  };
  const act = <T>(who: keyof Actors, fn: () => Promise<T>) => c.as(p.actors[who], fn);
  const tx = <T>(fn: (t: Tx) => Promise<T>) => prisma.transaction(fn);
  /** Set the clock to day d hh:mm; false if that moment is still in the future. */
  const at = (d: number, h: number, m = 0): boolean => {
    const t = day(d, h, m);
    if (!isPast(t)) return false;
    setClock(t);
    return true;
  };

  // ───────────── Masters (set up the week before go-live) ─────────────
  const actorDays = p.employees.filter((e) => Object.values(p.actors).includes(e.email)).map((e) => e.joinedDay);
  const md = Math.max(...actorDays);

  at(md, 14, 0);
  for (const s of p.suppliers) await act('purchase', () => svc.suppliers.create(s));

  const mats = new Map<string, { spec: MaterialSpec; id: string }>();
  at(md, 14, 40);
  for (const m of p.materials) {
    const res =
      m.kind === 'raw'
        ? await act('stores', () => svc.raws.create(m.data))
        : await act('stores', () => svc.packaging.create(m.data));
    mats.set(m.data.rawMaterialCode as string, { spec: m, id: firstId(res) });
  }

  at(md, 15, 30);
  for (const m of p.machines) await act('production', () => svc.machines.create(m.data));
  const jobs: string[] = [];
  for (const j of p.jobs) jobs.push(firstId(await act('production', () => svc.jobs.create(j))));

  at(md, 16, 0);
  const ids: Record<string, string> = {};
  const codeOfKey: Record<string, string> = {};
  for (const prod of p.products) {
    const body = prod.build({ jobs, ids });
    ids[prod.key] = firstId(await act('production', () => svc.products.create(body)));
    codeOfKey[prod.key] = body.productId as string;
  }
  const keyOfId = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));

  at(md, 16, 40);
  for (const u of p.packagingUse) {
    await act('stores', () =>
      svc.packaging.update(mats.get(u.material)!.id, {
        productsUsedFor: u.products.map(([key, unitsPerPackage]) => ({ productId: ids[key], unitsPerPackage })),
      }),
    );
  }

  at(md, 17, 10);
  const customers = new Map<string, { spec: CustomerSpec; id: string; creditDays: number }>();
  for (const cu of p.customers) {
    const productsOrdered: Array<{ productId: string; productName: string; averageQuantity: number }> = [];
    for (const l of cu.lines) {
      const prod = await prisma.product.findUniqueOrThrow({ where: { id: ids[l.product] } });
      productsOrdered.push({ productId: prod.id, productName: prod.productName, averageQuantity: l.qty });
    }
    const res = await act('sales', () => svc.customers.create({ ...cu.data, productsOrdered }));
    customers.set(cu.key, {
      spec: cu,
      id: firstId(res),
      creditDays: ((res as Record<string, { creditDays?: number }>).customer?.creditDays as number) ?? 30,
    });
  }
  const customerById = new Map([...customers.values()].map((x) => [x.id, x]));
  log(
    `  masters: ${p.suppliers.length} suppliers, ${p.materials.length} materials, ${p.machines.length} machines, ` +
      `${p.products.length} products, ${p.customers.length} customers`,
  );

  // ───────────── Plans that unfold over the period ─────────────
  const holidays = new Set(p.holidays);
  const working = (d: number) => day(d).getDay() !== 0 && !holidays.has(isoOf(day(d)));

  const orderPlan: Array<{ day: number; cust: string; line: CustomerLine }> = [];
  for (const cu of p.customers) {
    for (const l of cu.lines) {
      for (let t = l.first; t <= 0; t += l.every + (l.every >= 14 ? r.int(-2, 2) : r.int(-1, 1))) {
        orderPlan.push({ day: t, cust: cu.key, line: l });
      }
    }
  }
  orderPlan.sort((a, b) => a.day - b.day);
  let nextOrder = 0;

  const pos: Array<{ code: string; qty: number; arrive: number; supplier: string }> = [];
  const supplierSeq = new Map<string, number>();
  const batchSeq = new Map<string, number>();
  const customerOrders = new Map<string, string[]>();
  const firstDelivery = new Map<string, number>();
  const payPlans = new Map<string, { payDay: number; paid: number; stage: number; done: boolean }>();
  const advanceSettled = new Set<string>();
  const supplierNext = new Map<string, number>();
  const lastProduct = new Map<string, string>();
  const done = {
    credit: new Set<number>(),
    cancel: new Set<number>(),
    counts: new Set<number>(),
    prices: new Set<number>(),
  };
  const financeDone = new Set<string>();
  let txn = 100000 + (p.seed % 89999);
  const stats = { grn: 0, orders: 0, deliveries: 0, entries: 0, payments: 0, supplierPayments: 0, skipped: 0 };

  const txnId = (mode: string) => {
    txn += r.int(3, 41);
    if (mode === 'Cheque') return String(txn % 1000000).padStart(6, '0');
    if (mode === 'UPI') return `6${String(txn).padStart(11, '0')}`;
    return `${r.pick(['HDFC', 'ICIC', 'SBIN', 'UTIB', 'BARB'])}${mode === 'RTGS' ? 'R' : 'N'}5${isoOf(new Date()).replace(/-/g, '').slice(2)}${String(txn).padStart(8, '0')}`;
  };
  const activeEvent = (machine: string, d: number) =>
    p.machineEvents.find((e) => e.machine === machine && d >= e.from && d <= e.to);
  const seasonOf = (d: number) => p.seasonality[day(d).getMonth()] ?? 1;

  // ───────────── Defect capture (optional lines on machine entries) ─────────────
  // A separate random stream, so adding defects does not change the rest of the story.
  const dr = rng(p.seed + 101);
  const defectIds = new Map<string, string>();
  /** The lines an operator records for one entry: most, not always all, of the scrap; rework sometimes. */
  function defectLines(d: number, machine: string, productKey: string, scrap: number, rework: number) {
    const dp = p.defects;
    if (!dp || !defectIds.size || d < dp.startDay || dr.next() >= dp.coverage) return undefined;
    const weights = { ...(dp.mix[productKey] ?? {}) };
    for (const e of dp.episodes ?? [])
      if (e.machine === machine && d >= e.from && d <= e.to) weights[e.code] = (weights[e.code] ?? 0) + e.weight;
    const draw = (exclude: Set<string>) => {
      const opts = Object.entries(weights).filter(([c]) => !exclude.has(c) && defectIds.has(c));
      const total = opts.reduce((s, [, w]) => s + w, 0);
      let x = dr.next() * total;
      for (const [c, w] of opts) if ((x -= w) <= 0) return c;
      return opts[opts.length - 1]?.[0];
    };
    const lines: ProductionDefectDto[] = [];
    const classified = Math.floor(scrap * (dr.next() < 0.6 ? 1 : dr.between(0.6, 0.95)));
    const k = 1 + (dr.next() < 0.6 ? 1 : 0) + (dr.next() < 0.3 ? 1 : 0);
    const picked = new Set<string>();
    for (let i = 0; i < k; i++) {
      const c = draw(picked);
      if (c) picked.add(c);
    }
    const shares = [...picked].map((c) => weights[c] * dr.between(0.5, 1.5));
    const sumShares = shares.reduce((a, b) => a + b, 0);
    [...picked].forEach((c, i) => {
      const qty = Math.floor((classified * shares[i]) / sumShares);
      if (qty > 0) lines.push({ defectTypeId: defectIds.get(c)!, disposition: 'Scrap', quantity: qty });
    });
    if (rework > 0 && dr.next() < 0.5) {
      const c = draw(new Set());
      if (c) lines.push({ defectTypeId: defectIds.get(c)!, disposition: 'Rework', quantity: rework });
    }
    return lines.length ? lines : undefined;
  }

  // ───────────── Downtime reasons (optional lines on machine entries, D9) ─────────────
  const sr = rng(p.seed + 202);
  const reasonIds = new Map<string, string>();
  /** Reasons for the parts of a shift's stop time the operator knows; short start-up stops stay unclassified. */
  function stopLines(d: number, parts: { long: number; slow: number; material: number; changeover: number }) {
    const dp = p.downtimeReasons;
    if (!dp || !reasonIds.size || d < dp.startDay || sr.next() >= dp.coverage) return undefined;
    const minutes = new Map<string, number>();
    const add = (code: string, m: number) => m > 0 && minutes.set(code, (minutes.get(code) ?? 0) + m);
    add('MOULD_CHANGE', parts.changeover);
    if (parts.long) add(sr.pick(['BREAKDOWN', 'POWER', 'QUALITY_HOLD', 'BREAKDOWN']), parts.long);
    add('BREAKDOWN', parts.slow);
    add('MATERIAL', parts.material);
    const lines = [...minutes.entries()].map(([code, m]) => ({ reasonId: reasonIds.get(code)!, minutes: m }));
    return lines.length ? lines : undefined;
  }

  // ───────────── Maintenance jobs (D10) ─────────────
  const maintenance = new MaintenanceService(prisma, audit);
  /** The actor's permissions as their system role grants them (the service checks each step). */
  const callerOf = (email: string): Caller => {
    const person = c.people.get(email)!;
    const perms = new Set<string>(SYSTEM_ROLES.find((r) => r.key === person.roleKey)?.permissions ?? []);
    return { can: (x) => perms.has(x), userId: person.userId, email };
  };
  const jobOf = new Map<string, string>();
  const viaJobs = (from: number) => !!p.maintenanceJobs && from >= p.maintenanceJobs.startDay;
  const tech = p.maintenanceJobs?.tech ?? p.actors.production;
  const as = <T>(email: string, fn: (caller: Caller) => Promise<T>) => c.as(email, () => fn(callerOf(email)));
  /** Event day `from` 08:30: report (breakdown / slowdown) or plan (maintenance), then start the work. */
  async function openJob(e: (typeof p.machineEvents)[number]) {
    const key = `${e.machine}:${e.from}`;
    const reporter = e.kind === 'maintenance' ? tech : p.actors.operator;
    const res = await as(reporter, (caller) =>
      maintenance.create(
        {
          machineId: e.machine,
          type: e.kind === 'maintenance' ? 'preventive' : e.kind === 'breakdown' ? 'breakdown' : 'request',
          title: e.note,
        },
        caller,
      ),
    );
    jobOf.set(key, res.id);
    await as(tech, (caller) => maintenance.act(res.id, 'start', {}, caller));
  }
  /** Last event day 17:30: maintenance completes the work. */
  async function completeJob(e: (typeof p.machineEvents)[number]) {
    const id = jobOf.get(`${e.machine}:${e.from}`);
    if (!id) return;
    const work =
      e.kind === 'maintenance'
        ? `Done: ${e.note.toLowerCase()}`
        : `Repaired: ${e.note.split(/[;—]/)[0].trim().toLowerCase()}`;
    await as(tech, (caller) => maintenance.act(id, 'complete', { workDone: work }, caller));
  }
  /** Next morning 08:30: the production manager approves and, after the trial run, releases the machine. */
  async function approveAndRelease(e: (typeof p.machineEvents)[number]) {
    const id = jobOf.get(`${e.machine}:${e.from}`);
    if (!id) return;
    const pm = p.actors.production;
    await as(pm, (caller) => maintenance.act(id, 'approve', { note: 'Checked at the machine' }, caller));
    if (e.kind !== 'slowdown')
      await as(pm, (caller) =>
        maintenance.release(id, { inspection: 'Trial run of 20 shots; parts and cycle within limits' }, caller),
      );
  }

  // ───────────── Changeover detail (optional, D11) ─────────────
  const cr = rng(p.seed + 303);
  /** What the operator records for a changeover: internal = the stopped minutes; external prep done while running. */
  function changeoverDetail(d: number, fromKey: string | undefined, toKey: string, internal: number) {
    const cd = p.changeoverDetail;
    if (!cd || !fromKey || internal <= 0 || d < cd.startDay || cr.next() >= cd.coverage) return undefined;
    const external = cr.int(10, 35);
    const swap = Math.round(internal * cr.between(0.55, 0.75));
    const detailed = cr.next() < 0.6;
    return [
      {
        fromProductId: ids[fromKey],
        toProductId: ids[toKey],
        internalMinutes: internal,
        externalMinutes: external,
        totalMinutes: internal + external,
        activities: detailed
          ? [
              { description: 'Unclamp, swap and clamp mould', minutes: swap, kind: 'internal' },
              { description: 'Purge, adjust and first-off approval', minutes: internal - swap, kind: 'internal' },
              { description: 'Pre-heat next mould and stage tools', minutes: external, kind: 'external' },
            ]
          : [],
      },
    ];
  }

  // ───────────── Production for one shift ─────────────
  async function shift(d: number, kind: 'Day' | 'Night'): Promise<void> {
    if (kind === 'Day' ? !at(d, 20, 15) : !at(d + 1, 7, 45)) return;
    for (const ms of p.machines) {
      const code = ms.data.machineId as string;
      if (kind === 'Night' && !ms.nightShift) continue;
      const ev = activeEvent(code, d);
      if (ev && ev.kind !== 'slowdown') continue;
      const ideal = ms.data.idealCycleTime as number;
      const candidates = p.products.filter((x) => x.makesOn[0] === code);
      if (!candidates.length) continue;
      const stockOf = async (key: string) =>
        (await prisma.product.findUniqueOrThrow({ where: { id: ids[key] } })).currentStock;
      const ratios = new Map<string, number>();
      for (const x of candidates) ratios.set(x.key, (await stockOf(x.key)) / x.target);
      let pick = candidates.reduce((a, b) => (ratios.get(a.key)! <= ratios.get(b.key)! ? a : b));
      const last = lastProduct.get(code);
      if (last && last !== pick.key && ratios.get(last)! < 1 && ratios.get(last)! <= ratios.get(pick.key)! + 0.35) {
        pick = candidates.find((x) => x.key === last)!;
      }
      const ratio = ratios.get(pick.key)!;
      if (ratio >= 1 || (kind === 'Night' && ratio > 0.65)) continue;

      const planned = 690;
      // Start-up and minor stops every shift; now and then a longer one (power trip, mould cleaning, dryer alarm).
      // Same random calls in the same order as before, kept apart so reasons can be given to each part.
      const minorStops = r.int(35, 110);
      const longStop = r.next() < 0.15 ? r.int(60, 220) : 0;
      const slowdown = ev?.kind === 'slowdown' ? (ev.downtime ?? 0) : 0;
      let downtime = minorStops + longStop + slowdown;
      let materialStop = 0;
      const changeover = last && last !== pick.key ? r.int(35, 70) : 0;
      const changedFrom = last && last !== pick.key ? last : undefined;
      lastProduct.set(code, pick.key);
      const run = planned - downtime - changeover;
      const speed = kind === 'Day' ? r.between(0.8, 0.92) : r.between(0.76, 0.9);
      const capacity = Math.floor(((run * 60) / ideal) * speed);
      let total = capacity;

      const fresh = await prisma.product.findUniqueOrThrow({
        where: { id: ids[pick.key] },
        include: { rawMaterials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
      });
      const est = estimateUsage(fresh, 1);
      for (const [id, perUnit] of Object.entries(est.components)) {
        const comp = await prisma.product.findUniqueOrThrow({ where: { id } });
        total = Math.min(total, Math.floor(comp.currentStock / perUnit));
      }
      for (const [mcode, perUnit] of Object.entries(est.materials)) {
        const rm = await prisma.rawMaterial.findFirstOrThrow({ where: { rawMaterialCode: mcode } });
        total = Math.min(total, Math.floor(rm.currentStockLevel / (perUnit * 1.03)));
      }
      if (total < 500) continue;
      if (total < capacity) {
        materialStop = run - Math.ceil((total * ideal) / 60 / speed); // line stopped: no material
        downtime += materialStop;
      }
      const scrap = Math.round(total * r.between(pick.scrap[0], pick.scrap[1]));
      const rework = Math.round((total - scrap) * r.between(0.002, 0.007));
      const productionDate = day(d, kind === 'Day' ? 8 : 20);
      const operatorName = r.pick(kind === 'Day' ? p.operators.day : p.operators.night);

      await act('operator', () =>
        svc.production.create({
          machineId: code,
          productId: ids[pick.key],
          productionDate,
          shift: kind,
          operatorName,
          availableMachineTime: 720,
          plannedProductionTime: planned,
          totalDowntime: downtime,
          changeoverTime: changeover,
          idealCycleTime: ideal,
          totalUnitsProduced: total,
          scrapUnits: scrap,
          reworkUnits: rework,
          defects: defectLines(d, code, pick.key, scrap, rework),
          downtimes: stopLines(d, { long: longStop, slow: slowdown, material: materialStop, changeover }),
          changeovers: changeoverDetail(d, changedFrom, pick.key, changeover),
        }),
      );
      const variance = r.between(1.0, 1.02);
      const actual = Object.fromEntries(
        Object.entries(estimateUsage(fresh, total).materials).map(([k, v]) => {
          const pieces = mats.get(k)?.spec.data.purchaseUOM === 'Pieces';
          return [k, pieces ? Math.ceil(v * variance) : round2(v * variance)];
        }),
      );
      await act('operator', () =>
        tx((t) =>
          svc.productProduction.record(t, {
            productId: ids[pick.key],
            machineId: code,
            productionDate,
            shift: kind,
            totalUnitsProduced: total,
            scrapUnits: scrap,
            reworkUnits: rework,
            actualMaterialUsed: actual,
          }),
        ),
      );
      stats.entries += 1;
    }
  }

  // ───────────── The days ─────────────
  for (let d = start; d <= 0; d++) {
    // Machine status follows breakdowns and maintenance.
    if (at(d, 8, 30)) {
      for (const e of p.machineEvents) {
        if (viaJobs(e.from)) {
          // Jobs: status set at the start as before; dates by approval, running only by release.
          if (e.from === d && e.kind !== 'slowdown')
            await prisma.machine.updateMany({
              where: { machineId: e.machine },
              data: { status: e.kind === 'breakdown' ? 'BREAKDOWN' : 'UNDER_MAINTENANCE' },
            });
          if (e.from === d) await openJob(e);
          if (e.to === d - 1) await approveAndRelease(e);
          continue;
        }
        if (e.kind === 'slowdown') continue;
        if (e.from === d) {
          await prisma.machine.updateMany({
            where: { machineId: e.machine },
            data: { status: e.kind === 'breakdown' ? 'BREAKDOWN' : 'UNDER_MAINTENANCE' },
          });
        }
        if (e.to === d - 1) {
          await prisma.machine.updateMany({
            where: { machineId: e.machine },
            data:
              e.kind === 'maintenance'
                ? {
                    status: 'RUNNING',
                    lastMaintenanceDate: day(e.to, 17),
                    nextScheduledMaintenanceDate: day(e.to + 90, 9),
                  }
                : { status: 'RUNNING' },
          });
        }
      }
    }
    // 17:30 maintenance completes the work on the last day of an event (any day: maintenance works holidays).
    for (const e of p.machineEvents) if (viaJobs(e.from) && e.to === d && at(d, 17, 30)) await completeJob(e);
    if (!working(d)) continue;
    if (morning) await morning(d);

    // On the go-live day for downtime reasons the standard list is in place (as the app creates it).
    if (p.downtimeReasons && d >= p.downtimeReasons.startDay && !reasonIds.size && at(d, 9, 4)) {
      await act('production', async () => {
        await ensureStandardDowntimeReasons(prisma);
        for (const r of await prisma.downtimeReason.findMany()) reasonIds.set(r.code, r.id);
      });
    }
    // 09:05 on the go-live day for defect capture, the production manager sets up the defect list.
    if (p.defects && d >= p.defects.startDay && !defectIds.size && at(d, 9, 5)) {
      for (const t of p.defects.types) {
        const res = await act('production', () => svc.defectTypes.create(t));
        defectIds.set(t.code, firstId(res));
      }
      log(`  defect capture starts: ${defectIds.size} defect types`);
    }

    // 09:15 goods received
    if (at(d, 9, 15)) {
      for (const po of pos.filter((x) => x.arrive <= d)) {
        pos.splice(pos.indexOf(po), 1);
        const m = mats.get(po.code)!;
        const base = m.spec.data.pricePerUnit as number;
        const raw = base * (1 + m.spec.drift * ((d - start) / 30)) * r.between(0.996, 1.004);
        const price = raw >= 50 ? Math.round(raw * 4) / 4 : round2(raw);
        const ym = isoOf(day(d)).slice(2, 7).replace('-', '');
        const bs = (batchSeq.get(m.spec.batch) ?? r.int(110, 480)) + 1;
        batchSeq.set(m.spec.batch, bs);
        const initials = po.supplier
          .split(/\s+/)
          .filter((w) => /^[A-Z]/.test(w))
          .map((w) => w[0])
          .join('')
          .slice(0, 4);
        const ss = (supplierSeq.get(po.supplier) ?? r.int(700, 2400)) + r.int(4, 30);
        supplierSeq.set(po.supplier, ss);
        await act('stores', () =>
          tx((t) =>
            svc.stock.record(t, {
              materialType: m.spec.kind,
              rawMaterialId: po.code,
              batchNumber: `${m.spec.batch}/${ym}/${bs}`,
              dateReceived: new Date(),
              expiryDate: m.spec.kind === 'raw' && m.spec.data.purchaseUOM === 'Kg' ? day(d + 540) : undefined,
              quantityReceived: po.qty,
              pricePerUnit: price,
              gstRate: 18,
              stockLocation: m.spec.data.stockLocation as string,
              supplierName: po.supplier,
              supplierInvoiceNumber: `${initials}/26-27/${ss}`,
            }),
          ),
        );
        stats.grn += 1;
        setClock(new Date(Date.now() + 4 * 60_000));
      }
    }

    // 10:30 dispatches
    if (at(d, 10, 30)) {
      const open = await prisma.order.findMany({
        where: { status: 'IN_PROGRESS', orderDate: { lte: day(d - 1, 23) }, deliveryDate: { lte: day(d + 3, 23) } },
        orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      let trucks = 0;
      for (const o of open) {
        if (trucks >= 5) break;
        const prod = await prisma.product.findUniqueOrThrow({ where: { id: o.productId } });
        const lot = p.dispatchLot[keyOfId[o.productId]] ?? 50000;
        const qty = Math.min(o.remainingQuantity, lot, prod.currentStock);
        if (qty < Math.min(lot * 0.25, o.remainingQuantity)) continue;
        try {
          await act('sales', () => tx((t) => svc.orders.deliver(t, o.id, qty, new Date())));
          if (!firstDelivery.has(o.id)) firstDelivery.set(o.id, d);
          stats.deliveries += 1;
          trucks += 1;
          setClock(new Date(Date.now() + r.int(6, 25) * 60_000));
        } catch (e) {
          stats.skipped += 1;
          log(`  ${isoOf(day(d))} skip delivery ${o.orderNumber}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }

    // 11:15 new orders
    if (at(d, 11, 15)) {
      while (nextOrder < orderPlan.length && orderPlan[nextOrder].day <= d) {
        const { cust, line } = orderPlan[nextOrder++];
        const cu = customers.get(cust)!;
        const qty = Math.max(
          line.roundTo,
          Math.round((line.qty * seasonOf(d) * r.between(0.85, 1.15)) / line.roundTo) * line.roundTo,
        );
        const price = d >= p.priceRevisionDay && line.revisedPrice ? line.revisedPrice : line.price;
        const delivery = cu.spec.deliveryCost;
        const value = qty * price * 1.18 + delivery;
        const adv = cu.spec.advancePct;
        const body: CreateOrderDto = {
          customerId: cu.id,
          productId: ids[line.product],
          quantityOrdered: qty,
          sellingPrice: price,
          gstRate: 18,
          deliveryCost: delivery,
          orderDate: new Date(),
          deliveryDate: day(d + line.leadDays, 17),
          paymentTerms: { creditPeriod: cu.creditDays, advanceRequired: adv > 0, advancePercentage: adv },
          advancePayment:
            adv > 0
              ? {
                  amount: round2((value * adv) / 100),
                  mode: cu.spec.mode,
                  transactionId: txnId(cu.spec.mode),
                  date: new Date(),
                }
              : undefined,
        };
        const { order } = await act('sales', () => tx((t) => svc.orders.createOrder(t, body)));
        customerOrders.set(cust, [...(customerOrders.get(cust) ?? []), order.id]);
        stats.orders += 1;
        setClock(new Date(Date.now() + r.int(3, 12) * 60_000));
      }
    }

    // 11:45 credit notes and part-cancellations
    if (at(d, 11, 45)) {
      for (const [i, cn] of p.creditNotes.entries()) {
        const id = customerOrders.get(cn.customer)?.[cn.nth];
        const first = id ? firstDelivery.get(id) : undefined;
        if (done.credit.has(i) || !id || first === undefined || d < first + cn.after) continue;
        done.credit.add(i);
        const pending = totalsOf((await tx((t) => svc.orders.loadOrder(t, id)))!).pendingAmount;
        if (pending <= 1) continue;
        await act('accounts', () =>
          tx((t) =>
            svc.orders.addCreditNote(t, id, {
              amount: Math.min(cn.amount, pending),
              reason: cn.reason,
              notes: cn.notes,
              date: new Date(),
            }),
          ),
        );
      }
      for (const [i, cx] of p.cancellations.entries()) {
        const id = customerOrders.get(cx.customer)?.[cx.nth];
        const first = id ? firstDelivery.get(id) : undefined;
        if (done.cancel.has(i) || !id || first === undefined || d < first + cx.after) continue;
        done.cancel.add(i);
        const o = await prisma.order.findUniqueOrThrow({ where: { id } });
        if (o.status !== 'IN_PROGRESS') continue;
        await act('sales', () => tx((t) => svc.orders.cancel(t, id, cx.note)));
      }
    }

    // 12:30 month-end counts · 12:50 standard prices
    if (at(d, 12, 30)) {
      for (const [i, sc] of p.stockCounts.entries()) {
        if (done.counts.has(i) || d < sc.day) continue;
        done.counts.add(i);
        const item =
          sc.kind === 'product'
            ? await prisma.product.findFirstOrThrow({ where: { productId: sc.code } })
            : sc.kind === 'raw'
              ? await prisma.rawMaterial.findFirstOrThrow({ where: { rawMaterialCode: sc.code } })
              : await prisma.packagingMaterial.findFirstOrThrow({ where: { rawMaterialCode: sc.code } });
        const book = 'currentStock' in item ? item.currentStock : item.currentStockLevel;
        const pieces = sc.kind !== 'raw' || ('purchaseUOM' in item && item.purchaseUOM === 'PIECES');
        const counted = pieces ? Math.round(book * sc.factor) : Math.round(book * sc.factor * 2) / 2;
        await act('stores', () =>
          svc.inventory.adjust({ itemType: sc.kind, itemId: item.id, countedQuantity: counted, reason: sc.reason }),
        );
      }
    }
    if (at(d, 12, 50)) {
      for (const [i, up] of p.standardPriceUpdates.entries()) {
        if (done.prices.has(i) || d < up.day) continue;
        done.prices.add(i);
        for (const code of up.codes) {
          const m = await prisma.rawMaterial.findFirstOrThrow({ where: { rawMaterialCode: code } });
          if (m.lastPurchasePrice && m.lastPurchasePrice !== m.pricePerUnit) {
            await act('purchase', () => svc.raws.update(m.id, { pricePerUnit: m.lastPurchasePrice }));
          }
        }
      }
    }

    // 14:30 customer payments
    if (at(d, 14, 30)) {
      const invoices = await prisma.invoice.findMany({
        where: { status: 'ISSUED' },
        include: { order: { select: { customerId: true, status: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const inv of invoices) {
        const cu = customerById.get(inv.order.customerId)!;
        if (cu.spec.advancePct > 0) {
          if (inv.order.status === 'IN_PROGRESS' || advanceSettled.has(inv.orderId)) continue;
          if (r.next() < 0.5) continue; // pays within a couple of days of the last delivery
          advanceSettled.add(inv.orderId);
          const pending = totalsOf((await tx((t) => svc.orders.loadOrder(t, inv.orderId)))!).pendingAmount;
          if (pending > 0.5) {
            await act('accounts', () =>
              tx((t) =>
                svc.orders.recordPayment(t, inv.orderId, {
                  amount: pending,
                  mode: cu.spec.mode,
                  transactionId: txnId(cu.spec.mode),
                  date: new Date(),
                  notes: 'Balance after final delivery',
                }),
              ),
            );
            stats.payments += 1;
          }
          continue;
        }
        let plan = payPlans.get(inv.id);
        if (!plan) {
          plan = {
            payDay: offsetOf(isoOf(inv.dueDate)) + cu.spec.lateness + r.int(-2, 3),
            paid: 0,
            stage: 0,
            done: false,
          };
          payPlans.set(inv.id, plan);
        }
        if (plan.done || d < plan.payDay) continue;
        const pending = totalsOf((await tx((t) => svc.orders.loadOrder(t, inv.orderId)))!).pendingAmount;
        let amount = inv.totalAmount - plan.paid;
        if (cu.spec.partPayer && plan.stage === 0) {
          amount = Math.round((amount * r.between(0.5, 0.7)) / 1000) * 1000;
          plan.stage = 1;
          plan.payDay = d + r.int(12, 21);
        } else {
          plan.done = true;
        }
        amount = round2(Math.min(amount, pending));
        if (amount <= 0.5) {
          plan.done = true;
          continue;
        }
        await act('accounts', () =>
          tx((t) =>
            svc.orders.recordPayment(t, inv.orderId, {
              amount,
              mode: cu.spec.mode,
              transactionId: txnId(cu.spec.mode),
              date: new Date(),
              notes: plan.done ? `Against ${inv.invoiceNumber}` : `Part payment against ${inv.invoiceNumber}`,
            }),
          ),
        );
        plan.paid += amount;
        stats.payments += 1;
        setClock(new Date(Date.now() + r.int(2, 9) * 60_000));
      }
    }

    // 16:00 supplier payments
    if (at(d, 16, 0)) {
      const payables = await prisma.purchaseLedger.findMany({
        where: { status: { not: 'PAID' }, dueDate: { lte: day(d - p.supplierPayDelay, 23) } },
        include: { paidPayments: true },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const pl of payables) {
        if ((supplierNext.get(pl.id) ?? -Infinity) > d) continue;
        const { balance } = purchaseLedgerTotals(pl.totalAmount, pl.paidPayments);
        if (balance <= 0.5) continue;
        const half = p.halfPaySuppliers.includes(pl.supplierName) && pl.paidPayments.length === 0 && balance > 50000;
        const amount = half ? round2(balance / 2) : balance;
        if (half) supplierNext.set(pl.id, d + r.int(10, 18));
        const mode = amount >= 200000 ? 'RTGS' : 'NEFT';
        await act('accounts', () =>
          svc.purchases.addPayment(pl.id, {
            amount,
            mode,
            transactionId: txnId(mode),
            date: new Date(),
            notes: half ? 'First instalment' : pl.paidPayments.length ? 'Balance payment' : 'Full settlement',
          }),
        );
        stats.supplierPayments += 1;
        setClock(new Date(Date.now() + r.int(2, 6) * 60_000));
      }
    }

    // 17:30 monthly finance (first working day from the 5th) for the month before. The go-live month only
    // partly ran on NeuraOps: the accountant enters it from the old books together with the next month.
    const today = day(d);
    if (p.finance && today.getDate() >= 5 && at(d, 17, 30)) {
      const period = isoOf(new Date(today.getFullYear(), today.getMonth() - 1, 1)).slice(0, 7);
      const startMonth = isoOf(day(start)).slice(0, 7);
      if (period > startMonth && !financeDone.has(period)) {
        if (!financeDone.has(startMonth)) {
          financeDone.add(startMonth);
          await act('accounts', () => financeEntry(startMonth, period));
          setClock(new Date(Date.now() + 25 * 60_000));
        }
        financeDone.add(period);
        await act('accounts', () => financeEntry(period));
      }
    }

    // 18:00 purchase planning: cover the lead time at the recent rate of use (and, for packaging, the
    // open order book), in whole lots.
    if (at(d, 18, 0)) {
      const open = await prisma.order.findMany({ where: { status: 'IN_PROGRESS' } });
      for (const [code, m] of mats) {
        const row =
          m.spec.kind === 'raw'
            ? await prisma.rawMaterial.findUniqueOrThrow({ where: { id: m.id } })
            : await prisma.packagingMaterial.findUniqueOrThrow({ where: { id: m.id } });
        const onOrder = pos.filter((x) => x.code === code).reduce((s, x) => s + x.qty, 0);
        const used = await prisma.stockMovement.aggregate({
          where: { itemId: m.id, quantity: { lt: 0 }, occurredAt: { gte: day(d - 14, 0) } },
          _sum: { quantity: true },
        });
        const lead = m.spec.data.leadTime as number;
        const daily = -(used._sum.quantity ?? 0) / 14;
        let need = Math.max(m.spec.data.reorderPoint as number, daily * (lead + 3));
        const use = p.packagingUse.find((u) => u.material === code);
        if (use) {
          const book = open.reduce((s, o) => {
            const per = use.products.find(([key]) => ids[key] === o.productId)?.[1];
            return per ? s + Math.ceil(o.remainingQuantity / per) : s;
          }, 0);
          need = Math.max(need, book + (m.spec.data.safetyStockLevel as number));
        }
        const short = need - row.currentStockLevel - onOrder;
        if (short <= 0) continue;
        const qty = Math.ceil(short / m.spec.lot) * m.spec.lot;
        const supplier = m.spec.suppliers[1] && r.next() < 0.2 ? m.spec.suppliers[1] : m.spec.suppliers[0];
        pos.push({ code, qty, arrive: d + Math.max(2, lead + r.int(-1, 1)), supplier });
      }
    }

    // Shifts
    await shift(d, 'Day');
    await shift(d, 'Night');
  }

  // Machine status today.
  if (at(0, 8, 40)) {
    for (const [code, status] of Object.entries(p.finalStatus)) {
      await prisma.machine.updateMany({ where: { machineId: code }, data: { status } });
    }
  }

  log(
    `  ${stats.orders} orders, ${stats.deliveries} dispatches, ${stats.grn} goods receipts, ${stats.entries} shift entries, ` +
      `${stats.payments} customer payments, ${stats.supplierPayments} supplier payments` +
      (stats.skipped ? `, ${stats.skipped} dispatches skipped` : ''),
  );

  // ───────────── Monthly finance ─────────────
  /**
   * One month of finance: revenue, volumes, material cost, inventory and cash flow from system data ("Fill
   * from system data"), cost heads from the conversion cost of what was produced. With `flowsFrom`, the
   * month is entered from the old books: its flows are taken as ~94% of that later month.
   */
  async function financeEntry(period: string, flowsFrom?: string): Promise<void> {
    const f = p.finance!;
    type Suggestion = Record<string, number> & { upcomingPayments: unknown[] };
    const suggest = async (x: string) =>
      ((await svc.finance.suggest(x)) as unknown as { suggestion: Suggestion }).suggestion;
    const own = await suggest(period);
    const flows = flowsFrom ? await suggest(flowsFrom) : own;
    const k = flowsFrom ? 0.94 : 1;
    const [y, m] = (flowsFrom ?? period).split('-').map(Number);
    const monthStart = new Date(y, m - 1, 1);
    const monthEnd = new Date(y, m, 1);
    const prods = await prisma.productProduction.findMany({
      where: { productionDate: { gte: monthStart, lt: monthEnd } },
      include: { product: true },
    });
    const conversion = prods.reduce(
      (s, x) =>
        s +
        x.goodUnitsProduced *
          ((x.product.laborCost || 0) + (x.product.machineCost || 0) + (x.product.overheadCost || 0)),
      0,
    );
    const invoices = await prisma.invoice.findMany({ where: { issueDate: { gte: monthStart, lt: monthEnd } } });
    const shipping = invoices.reduce((s, i) => s + (i.deliveryCost || 0), 0);
    const r0 = (n: number) => Math.round(n);
    const heads = {
      laborCost: r0(conversion * k * 0.36),
      utilityCost: r0(conversion * k * 0.3),
      overheadCosts: r0(conversion * k * 0.14),
      machineMaintenanceCost: r0(conversion * k * 0.06),
      machineDepreciationCost: r0(conversion * 0.14),
      shippingLogisticsCost: r0(shipping * k),
      marketingAdvertisingExpense: f.marketing,
      warehousingStorageCost: f.warehousing,
      otherFixedCost: f.otherFixed,
    };
    const cash =
      heads.laborCost +
      heads.utilityCost +
      heads.overheadCosts +
      heads.machineMaintenanceCost +
      heads.shippingLogisticsCost +
      heads.marketingAdvertisingExpense +
      heads.warehousingStorageCost +
      heads.otherFixedCost;
    const body = flowsFrom
      ? {
          period,
          ...heads,
          rawMaterialCost: r0(flows.rawMaterialCost * k),
          packagingCost: r0(flows.packagingCost * k),
          totalRevenue: r0(flows.totalRevenue * k),
          unitsSold: r0(flows.unitsSold * k),
          totalProductionVolume: r0(flows.totalProductionVolume * k),
          openingInventoryValue: r0(own.closingInventoryValue * 0.98),
          closingInventoryValue: r0(own.closingInventoryValue),
          leadTimeForMaterialProcurement: own.leadTimeForMaterialProcurement,
          monthlyInflow: r0(flows.totalRevenue * k * 1.08),
          monthlyOutflow: r0(flows.rawMaterialCost * k * 1.04 + cash),
          costReductionSuggestions: f.costReductions.slice(0, 1),
        }
      : {
          ...own,
          period,
          ...heads,
          monthlyOutflow: r0((own.monthlyOutflow || 0) + cash),
          costReductionSuggestions: f.costReductions,
        };
    await svc.finance.upsert(body as never);
  }

  // Inventory must reconcile with the movement ledger.
  const rec = (await runAsCompany(c.companyId, () => svc.inventory.reconciliation())) as {
    items: number;
    mismatches: unknown[];
  };
  log(`  stock ledger: ${rec.items} items, ${rec.mismatches.length} mismatches`);
  if (rec.mismatches.length) throw new Error(`Stock does not reconcile: ${JSON.stringify(rec.mismatches)}`);
}

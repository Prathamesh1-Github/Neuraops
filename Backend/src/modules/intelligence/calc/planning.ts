import { addDays, startOfDay } from '../../../common/utils/dates';
import type { Dataset, OrderRec, ProductRec } from '../engine/dataset';
import { round, sum } from '../engine/stats';

/**
 * Capacity and material planning on existing data (no production plan or purchase orders exist yet).
 * Pure functions shared by the capacity and MRP reports and by Operations Intelligence detection, so a
 * report and a detected problem always show the same numbers.
 *
 * Three capacity bases, never mixed up:
 *   theoretical  — routing cycle time at 100% (seconds per unit from the product's machine routing)
 *   practical    — theoretical ÷ the machine's demonstrated OEE over the history window
 *   demonstrated — good units per planned hour actually achieved for that product on that machine
 * Required hours use the most specific basis available (demonstrated → practical → theoretical).
 */

export interface CapacityOptions {
  /** Days ahead whose open orders (plus overdue ones) are loaded. */
  horizonDays: number;
  /** Working days per week used to turn hours/day into hours in the horizon (no shift calendar exists). */
  workingDaysPerWeek: number;
  /** Look-back for demonstrated rates and OEE. */
  historyDays: number;
}

export const CAPACITY_DEFAULTS: CapacityOptions = { horizonDays: 28, workingDaysPerWeek: 6, historyDays: 60 };

export type CapacityBasis = 'demonstrated' | 'practical' | 'theoretical';

export interface MachineLoad {
  machine: string;
  name: string;
  status: string;
  hoursPerDay: number | null;
  availableHours: number | null;
  theoreticalHours: number;
  requiredHours: number;
  /** Basis of most of the required hours. */
  basis: CapacityBasis;
  utilisation: number | null;
  state: 'overloaded' | 'tight' | 'ok' | 'under-used' | 'no-demand' | 'no-hours';
  demonstratedOee: number | null;
  products: Array<{ productId: string; qty: number; hours: number; basis: CapacityBasis }>;
}

export interface OrderFeasibility {
  orderId: string;
  number: string;
  customerId: string;
  productId: string;
  due: Date;
  remaining: number;
  fromStock: number;
  toMake: number;
  machine: string | null;
  hours: number | null;
  cumulativeHours: number | null;
  availableBeforeDue: number | null;
  state: 'from-stock' | 'feasible' | 'at-risk' | 'late' | 'no-routing';
}

export interface CapacityPlan {
  options: CapacityOptions;
  horizonEnd: Date;
  machines: MachineLoad[];
  orders: OrderFeasibility[];
  unrouted: Array<{ productId: string; qty: number }>;
  openOrders: number;
}

const HOUR = 3600;

interface Load {
  qty: number;
  hours: number;
  theoretical: number;
  basis: CapacityBasis;
}

/** Orders still to deliver, due before the end of the horizon (overdue ones included). */
export function openOrdersDue(ds: Dataset, horizonEnd: Date): OrderRec[] {
  return ds.orders
    .filter((o) => o.status === 'In Progress' && o.remaining > 0 && o.dueDate < horizonEnd)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || (a.number ?? a.id).localeCompare(b.number ?? b.id));
}

/** Explode one product quantity through components, netting product stock from `stock` as it goes. */
function explodeOne(
  byId: Map<string, ProductRec>,
  stock: Map<string, number>,
  productId: string,
  qty: number,
  onMake: (p: ProductRec, qty: number, depth: number) => void,
): void {
  let level = new Map([[productId, qty]]);
  for (let depth = 0; depth < 10 && level.size; depth++) {
    const next = new Map<string, number>();
    for (const [id, q] of level) {
      const p = byId.get(id);
      if (!p || q <= 0) continue;
      const free = stock.get(id) ?? 0;
      const used = Math.min(free, q);
      stock.set(id, free - used);
      const make = q - used;
      if (make <= 0) continue;
      onMake(p, make, depth);
      for (const c of p.components) next.set(c.productId, (next.get(c.productId) ?? 0) + c.qty * make);
    }
    level = next;
  }
}

export function capacityPlan(ds: Dataset, opts: CapacityOptions = CAPACITY_DEFAULTS): CapacityPlan {
  const today = startOfDay(ds.today);
  const horizonEnd = addDays(today, opts.horizonDays + 1);
  const historyFrom = addDays(today, -opts.historyDays);
  const byId = new Map(ds.products.map((p) => [p.id, p]));
  const workFraction = opts.workingDaysPerWeek / 7;

  // History: good units and planned hours per machine+product, and machine OEE inputs.
  const pair = new Map<string, { good: number; plannedH: number }>();
  const mach = new Map<string, { run: number; planned: number; ideal: number; good: number; total: number }>();
  const outputShare = new Map<string, Map<string, number>>();
  for (const e of ds.machineEntries) {
    if (e.date < historyFrom || e.date >= addDays(today, 1)) continue;
    const m = mach.get(e.machine) ?? { run: 0, planned: 0, ideal: 0, good: 0, total: 0 };
    m.run += e.run;
    m.planned += e.planned;
    m.ideal += e.idealCycle * e.total;
    m.good += e.good;
    m.total += e.total;
    mach.set(e.machine, m);
    if (!e.productId) continue;
    const k = `${e.machine}|${e.productId}`;
    const pr = pair.get(k) ?? { good: 0, plannedH: 0 };
    pr.good += e.good;
    pr.plannedH += e.planned / 60;
    pair.set(k, pr);
    const sh = outputShare.get(e.productId) ?? new Map<string, number>();
    sh.set(e.machine, (sh.get(e.machine) ?? 0) + e.good);
    outputShare.set(e.productId, sh);
  }
  const oeeOf = (code: string): number | null => {
    const m = mach.get(code);
    if (!m || !m.planned || !m.run || !m.total) return null;
    const a = m.run / m.planned;
    const p = Math.min(m.ideal / (m.run * 60), 1);
    const q = m.good / m.total;
    return a * p * q;
  };

  /** Hours to make `qty` of a product on a machine, on the most specific basis available. */
  const hoursFor = (machine: string, productId: string, cycle: number, qty: number) => {
    const theoretical = (qty * cycle) / HOUR;
    const pr = pair.get(`${machine}|${productId}`);
    if (pr && pr.good > 0 && pr.plannedH > 0)
      return { theoretical, hours: qty / (pr.good / pr.plannedH), basis: 'demonstrated' as const };
    const oee = oeeOf(machine);
    if (oee && oee > 0) return { theoretical, hours: theoretical / oee, basis: 'practical' as const };
    return { theoretical, hours: theoretical, basis: 'theoretical' as const };
  };

  /** Split of a product across its routing machines: by recent output, else the first routing machine. */
  const split = (p: ProductRec): Array<{ machine: string; cycle: number; share: number }> => {
    if (!p.routing.length) return [];
    const sh = outputShare.get(p.id);
    const routed = p.routing.map((r) => ({ ...r, good: sh?.get(r.machine) ?? 0 }));
    const total = sum(routed.map((r) => r.good));
    if (!total) return [{ machine: p.routing[0].machine, cycle: p.routing[0].cycleTime, share: 1 }];
    return routed
      .filter((r) => r.good > 0)
      .map((r) => ({ machine: r.machine, cycle: r.cycleTime, share: r.good / total }));
  };

  const orders = openOrdersDue(ds, horizonEnd);
  const stock = new Map(ds.products.map((p) => [p.id, Math.max(p.stock, 0)]));
  const loads = new Map<string, Map<string, Load>>();
  const unrouted = new Map<string, number>();
  const feasibility: OrderFeasibility[] = [];
  const cumulative = new Map<string, number>();

  for (const o of orders) {
    const p = byId.get(o.productId);
    const freeBefore = stock.get(o.productId) ?? 0;
    const own: { machine: string | null; hours: number | null } = { machine: null, hours: null };
    explodeOne(byId, stock, o.productId, o.remaining, (prod, make, depth) => {
      const parts = split(prod);
      if (!parts.length) {
        unrouted.set(prod.id, (unrouted.get(prod.id) ?? 0) + make);
        return;
      }
      for (const part of parts) {
        const qty = make * part.share;
        const h = hoursFor(part.machine, prod.id, part.cycle, qty);
        const m = loads.get(part.machine) ?? new Map<string, Load>();
        const cur: Load = m.get(prod.id) ?? { qty: 0, hours: 0, theoretical: 0, basis: h.basis };
        cur.qty += qty;
        cur.hours += h.hours;
        cur.theoretical += h.theoretical;
        m.set(prod.id, cur);
        loads.set(part.machine, m);
        if (depth === 0) {
          // The order's own machine is the one taking the largest share.
          if (!own.machine || part.share > 0.5) own.machine = part.machine;
          own.hours = (own.hours ?? 0) + h.hours;
          cumulative.set(part.machine, (cumulative.get(part.machine) ?? 0) + h.hours);
        }
      }
    });
    const fromStock = Math.min(freeBefore, o.remaining);
    const toMake = o.remaining - fromStock;
    const machine = own.machine;
    const hoursPerDay = machine ? (ds.machines.find((m) => m.code === machine)?.availableHoursPerDay ?? null) : null;
    const daysToDue = Math.max(Math.round((startOfDay(o.dueDate).getTime() - today.getTime()) / 86_400_000), 0);
    const availableBeforeDue = hoursPerDay !== null ? hoursPerDay * daysToDue * workFraction : null;
    const cum = machine ? (cumulative.get(machine) ?? 0) : null;
    const state: OrderFeasibility['state'] =
      toMake <= 0
        ? 'from-stock'
        : o.dueDate < today
          ? 'late'
          : !machine || !p?.routing.length
            ? 'no-routing'
            : availableBeforeDue !== null && cum !== null && cum <= availableBeforeDue
              ? 'feasible'
              : 'at-risk';
    feasibility.push({
      orderId: o.id,
      number: o.number ?? o.id,
      customerId: o.customerId,
      productId: o.productId,
      due: o.dueDate,
      remaining: o.remaining,
      fromStock,
      toMake,
      machine,
      hours: own.hours === null ? null : round(own.hours, 1),
      cumulativeHours: cum === null ? null : round(cum, 1),
      availableBeforeDue: availableBeforeDue === null ? null : round(availableBeforeDue, 1),
      state,
    });
  }

  const machines: MachineLoad[] = ds.machines.map((m) => {
    const products = [...(loads.get(m.code) ?? new Map<string, Load>()).entries()].map(([productId, v]) => ({
      productId,
      qty: Math.round(v.qty),
      hours: round(v.hours, 1)!,
      theoretical: v.theoretical,
      basis: v.basis,
    }));
    const required = sum(products.map((x) => x.hours));
    const theoreticalHours = sum(products.map((x) => x.theoretical));
    const available = m.availableHoursPerDay ? m.availableHoursPerDay * opts.horizonDays * workFraction : null;
    const utilisation = available ? round((required / available) * 100, 1) : null;
    const byBasis = new Map<CapacityBasis, number>();
    for (const x of products) byBasis.set(x.basis, (byBasis.get(x.basis) ?? 0) + x.hours);
    const basis = [...byBasis.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'theoretical';
    const state: MachineLoad['state'] = !products.length
      ? 'no-demand'
      : utilisation === null
        ? 'no-hours'
        : utilisation > 100
          ? 'overloaded'
          : utilisation >= 85
            ? 'tight'
            : utilisation < 40
              ? 'under-used'
              : 'ok';
    const oee = oeeOf(m.code);
    return {
      machine: m.code,
      name: m.name,
      status: m.status,
      hoursPerDay: m.availableHoursPerDay,
      availableHours: available === null ? null : round(available, 1),
      theoreticalHours: round(theoreticalHours, 1)!,
      requiredHours: round(required, 1)!,
      basis,
      utilisation,
      state,
      demonstratedOee: oee === null ? null : round(oee * 100, 1),
      products: products.map(({ theoretical: _t, ...x }) => x),
    };
  });

  return {
    options: opts,
    horizonEnd,
    machines,
    orders: feasibility,
    unrouted: [...unrouted.entries()].map(([productId, qty]) => ({ productId, qty: Math.round(qty) })),
    openOrders: orders.length,
  };
}

// ───────────── Material requirements (MRP) ─────────────

export interface MaterialRequirement {
  code: string;
  name: string;
  type: 'raw' | 'packaging';
  uom: string;
  price: number;
  stock: number;
  safetyStock: number;
  leadTimeDays: number;
  gross: number;
  /** Requirement beyond stock, keeping the safety stock. */
  net: number;
  firstNeed: Date | null;
  /** First need date at which the projected balance falls below zero / below safety stock. */
  shortageDate: Date | null;
  belowSafetyDate: Date | null;
  /** Latest order date to receive before the shortage (shortage − lead time). */
  orderBy: Date | null;
  state: 'short' | 'below-safety' | 'covered' | 'no-demand';
  /** BOM quantity of what was produced in the consumption window (planned) vs recorded use (actual). */
  plannedUse: number;
  actualUse: number;
}

export interface MaterialPlan {
  rows: MaterialRequirement[];
  orders: number;
  /** Products whose BOM has several materials in the same unit (blends: resin + masterbatch …). */
  composition: Array<{
    productId: string;
    lines: Array<{ code: string; qtyPerUnit: number; uom: string; share: number | null }>;
  }>;
}

export function materialPlan(ds: Dataset, opts: { usageDays: number } = { usageDays: 30 }): MaterialPlan {
  const today = startOfDay(ds.today);
  const byId = new Map(ds.products.map((p) => [p.id, p]));
  const stock = new Map(ds.products.map((p) => [p.id, Math.max(p.stock, 0)]));
  const needs = new Map<string, Array<{ date: Date; qty: number }>>();
  const add = (code: string, date: Date, qty: number) => {
    if (qty <= 0) return;
    const list = needs.get(code) ?? [];
    list.push({ date, qty });
    needs.set(code, list);
  };
  const orders = ds.orders
    .filter((o) => o.status === 'In Progress' && o.remaining > 0)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  const packaging = ds.materials.filter((m) => m.type === 'packaging');
  for (const o of orders) {
    const due = startOfDay(o.dueDate);
    explodeOne(byId, stock, o.productId, o.remaining, (p, make) => {
      // Material is needed when production of this product starts: due date − its production lead time.
      const need = addDays(due, -Math.max(p.leadTimeDays, 0));
      for (const l of p.bom) add(l.materialCode, need < today ? today : need, l.qty * make);
    });
    // Packaging goes with the delivery, in whole packages.
    for (const m of packaging)
      for (const pk of m.packs)
        if (pk.productId === o.productId && pk.unitsPerPackage > 0)
          add(m.code, due < today ? today : due, Math.ceil(o.remaining / pk.unitsPerPackage));
  }

  const from = addDays(today, -opts.usageDays + 1);
  const planned = new Map<string, number>();
  const actual = new Map<string, number>();
  for (const e of ds.productEntries)
    if (e.date >= from && e.date < addDays(today, 1))
      for (const l of e.materials) {
        planned.set(l.code, (planned.get(l.code) ?? 0) + (l.estimated ?? 0));
        actual.set(l.code, (actual.get(l.code) ?? 0) + (l.actual ?? 0));
      }

  const rows: MaterialRequirement[] = ds.materials.map((m) => {
    const list = (needs.get(m.code) ?? []).sort((a, b) => a.date.getTime() - b.date.getTime());
    let balance = Math.max(m.stock, 0);
    let shortageDate: Date | null = null;
    let belowSafetyDate: Date | null = null;
    for (const n of list) {
      balance -= n.qty;
      if (!belowSafetyDate && balance < m.safetyStock) belowSafetyDate = n.date;
      if (!shortageDate && balance < 0) shortageDate = n.date;
    }
    const gross = sum(list.map((n) => n.qty));
    const net = Math.max(gross + m.safetyStock - Math.max(m.stock, 0), 0);
    const trigger = shortageDate ?? belowSafetyDate;
    return {
      code: m.code,
      name: m.name,
      type: m.type,
      uom: m.uom,
      price: m.price,
      stock: m.stock,
      safetyStock: m.safetyStock,
      leadTimeDays: m.leadTimeDays,
      gross: round(gross, 3)!,
      net: round(net, 3)!,
      firstNeed: list[0]?.date ?? null,
      shortageDate,
      belowSafetyDate,
      orderBy: trigger ? addDays(trigger, -m.leadTimeDays) : null,
      state: !list.length ? 'no-demand' : shortageDate ? 'short' : belowSafetyDate ? 'below-safety' : 'covered',
      plannedUse: round(planned.get(m.code) ?? 0, 3)!,
      actualUse: round(actual.get(m.code) ?? 0, 3)!,
    };
  });

  const uomOf = new Map(ds.materials.map((m) => [m.code, m.uom]));
  const composition = ds.products
    .filter((p) => p.bom.length > 1)
    .map((p) => {
      const byUom = new Map<string, number>();
      for (const l of p.bom)
        byUom.set(uomOf.get(l.materialCode) ?? '?', (byUom.get(uomOf.get(l.materialCode) ?? '?') ?? 0) + l.qty);
      return {
        productId: p.id,
        lines: p.bom.map((l) => {
          const uom = uomOf.get(l.materialCode) ?? '?';
          const tot = byUom.get(uom) ?? 0;
          return { code: l.materialCode, qtyPerUnit: l.qty, uom, share: tot ? round((l.qty / tot) * 100, 2) : null };
        }),
      };
    });

  return { rows, orders: orders.length, composition };
}

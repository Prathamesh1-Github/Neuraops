import { dayKey } from '../../../common/utils/dates';
import {
  inPeriod,
  inPrevious,
  matchesEntry,
  periodDays,
  type Dataset,
  type MachineEntry,
  type ProductEntry,
  type ReportContext,
} from '../engine/dataset';
import { groupBy } from '../engine/stats';

/** Name lookups shared by the builders. */
export function lookups(ds: Dataset) {
  const products = new Map(ds.products.map((p) => [p.id, p]));
  const machines = new Map(ds.machines.map((m) => [m.code, m]));
  const materials = new Map(ds.materials.map((m) => [m.code, m]));
  const customers = new Map(ds.customers.map((c) => [c.id, c]));
  return {
    products,
    machines,
    materials,
    customers,
    productName: (id: string | null | undefined) =>
      id ? (products.get(id)?.name ?? 'Deleted product') : 'No product recorded',
    productCode: (id: string | null | undefined) => (id ? (products.get(id)?.code ?? '—') : '—'),
    machineName: (code: string | null | undefined) =>
      code ? (machines.get(code)?.name ?? code) : 'No machine recorded',
    materialName: (code: string) => materials.get(code)?.name ?? code,
    customerName: (id: string) => customers.get(id)?.name ?? 'Deleted customer',
    /** Selling price − standard cost; null when either is missing. */
    contributionPerUnit: (id: string | null | undefined) => {
      const p = id ? products.get(id) : undefined;
      return p && p.sellingPrice > 0 && p.standardCost > 0 ? p.sellingPrice - p.standardCost : null;
    },
  };
}
export type Lookups = ReturnType<typeof lookups>;

export function machineEntries(ds: Dataset, ctx: ReportContext, previous = false): MachineEntry[] {
  return ds.machineEntries.filter(
    (e) => (previous ? inPrevious(e.date, ctx) : inPeriod(e.date, ctx)) && matchesEntry(e, ctx.filters),
  );
}

export function productEntries(ds: Dataset, ctx: ReportContext, previous = false): ProductEntry[] {
  const f = ctx.filters;
  return ds.productEntries.filter(
    (e) =>
      (previous ? inPrevious(e.date, ctx) : inPeriod(e.date, ctx)) &&
      matchesEntry(e, f) &&
      (!f.material || e.materials.some((m) => m.code === f.material)),
  );
}

/** Daily series over every day of the period (zero-filled), keyed by `date`. */
export function dailySeries<T extends { date: Date }>(
  items: readonly T[],
  ctx: ReportContext,
  fields: (list: T[]) => Record<string, number | null>,
): Array<Record<string, string | number | null>> {
  const byDay = groupBy(items, (x) => dayKey(x.date));
  return periodDays(ctx).map((date) => ({ date, ...fields(byDay.get(date) ?? []) }));
}

/** `value` when the comparison period has data, otherwise null (no misleading −100% changes). */
export const prevOrNull = <T>(hasPrevious: boolean, value: T): T | null => (hasPrevious ? value : null);

export const fmt = {
  n: (x: number | null, d = 0) => (x === null ? '—' : x.toLocaleString('en-IN', { maximumFractionDigits: d })),
  inr: (x: number | null) => (x === null ? '—' : `₹${Math.round(x).toLocaleString('en-IN')}`),
  pct: (x: number | null, d = 1) => (x === null ? '—' : `${x.toFixed(d)}%`),
};

/**
 * D8 slice 1 — link historical product entries (stock) to machine entries (time/OEE) of the same run.
 *
 * Owner decision D8, condition 3: link **only exact one-to-one matches**; never merge, recalculate or
 * change quantities; list everything else for review. A match is exact when, for one (day, shift, product,
 * machine) key, there is exactly one unlinked machine entry and exactly one unlinked product entry, and
 * their total, scrap and rework units are equal.
 */

export interface MachineRow {
  id: string;
  day: string;
  shift: string;
  machine: string;
  productId: string | null;
  total: number;
  scrap: number;
  rework: number;
  /** Already linked to a product entry. */
  linked: boolean;
}

export interface ProductRow {
  id: string;
  day: string;
  shift: string;
  machine: string | null;
  productId: string;
  total: number;
  scrap: number;
  rework: number;
  /** Already linked machine entry, if any. */
  productionId: string | null;
}

export type UnmatchedReason =
  | 'product-entry-without-machine'
  | 'no-machine-entry'
  | 'several-machine-entries'
  | 'several-product-entries'
  | 'units-differ'
  | 'machine-entry-without-product'
  | 'no-product-entry';

export const REASON_LABELS: Record<UnmatchedReason, string> = {
  'product-entry-without-machine': 'Product entry has no machine (e.g. manual or assembly work)',
  'no-machine-entry': 'No machine entry for the same day, shift, product and machine',
  'several-machine-entries': 'More than one machine entry for the same day, shift, product and machine',
  'several-product-entries': 'More than one product entry for the same day, shift, product and machine',
  'units-differ': 'One entry on each side, but total, scrap or rework units differ',
  'machine-entry-without-product': 'Machine entry has no product',
  'no-product-entry': 'No product entry for the same day, shift, product and machine',
};

export interface Unmatched {
  side: 'product' | 'machine';
  id: string;
  day: string;
  shift: string;
  machine: string | null;
  productId: string | null;
  reason: UnmatchedReason;
  /** For units-differ: machine vs product figures. */
  detail?: {
    machine: { total: number; scrap: number; rework: number };
    product: { total: number; scrap: number; rework: number };
  };
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function matchHistory(machines: readonly MachineRow[], products: readonly ProductRow[]) {
  const key = (day: string, shift: string, productId: string | null, machine: string | null) =>
    `${day}|${shift}|${productId}|${machine}`;
  const freeMachines = machines.filter((m) => !m.linked);
  const freeProducts = products.filter((p) => !p.productionId);
  const mByKey = new Map<string, MachineRow[]>();
  for (const m of freeMachines) {
    if (!m.productId) continue;
    const k = key(m.day, m.shift, m.productId, m.machine);
    mByKey.set(k, [...(mByKey.get(k) ?? []), m]);
  }
  const pByKey = new Map<string, ProductRow[]>();
  for (const p of freeProducts) {
    if (!p.machine) continue;
    const k = key(p.day, p.shift, p.productId, p.machine);
    pByKey.set(k, [...(pByKey.get(k) ?? []), p]);
  }

  const links: Array<{ productEntryId: string; productionId: string }> = [];
  const unmatched: Unmatched[] = [];
  const asProduct = (p: ProductRow, reason: UnmatchedReason, detail?: Unmatched['detail']): Unmatched => ({
    side: 'product',
    id: p.id,
    day: p.day,
    shift: p.shift,
    machine: p.machine,
    productId: p.productId,
    reason,
    ...(detail ? { detail } : {}),
  });
  const asMachine = (m: MachineRow, reason: UnmatchedReason): Unmatched => ({
    side: 'machine',
    id: m.id,
    day: m.day,
    shift: m.shift,
    machine: m.machine,
    productId: m.productId,
    reason,
  });

  for (const p of freeProducts) if (!p.machine) unmatched.push(asProduct(p, 'product-entry-without-machine'));
  for (const m of freeMachines) if (!m.productId) unmatched.push(asMachine(m, 'machine-entry-without-product'));

  for (const [k, ps] of pByKey) {
    const ms = mByKey.get(k) ?? [];
    if (ps.length > 1) {
      for (const p of ps) unmatched.push(asProduct(p, 'several-product-entries'));
      for (const m of ms) unmatched.push(asMachine(m, 'several-product-entries'));
      continue;
    }
    const p = ps[0];
    if (!ms.length) {
      unmatched.push(asProduct(p, 'no-machine-entry'));
      continue;
    }
    if (ms.length > 1) {
      unmatched.push(asProduct(p, 'several-machine-entries'));
      for (const m of ms) unmatched.push(asMachine(m, 'several-machine-entries'));
      continue;
    }
    const m = ms[0];
    if (same(m.total, p.total) && same(m.scrap, p.scrap) && same(m.rework, p.rework)) {
      links.push({ productEntryId: p.id, productionId: m.id });
    } else {
      unmatched.push(
        asProduct(p, 'units-differ', {
          machine: { total: m.total, scrap: m.scrap, rework: m.rework },
          product: { total: p.total, scrap: p.scrap, rework: p.rework },
        }),
      );
      unmatched.push(asMachine(m, 'units-differ'));
    }
  }
  for (const [k, ms] of mByKey)
    if (!pByKey.has(k)) for (const m of ms) unmatched.push(asMachine(m, 'no-product-entry'));

  const byReason = Object.fromEntries(
    (Object.keys(REASON_LABELS) as UnmatchedReason[]).map((r) => [r, unmatched.filter((u) => u.reason === r).length]),
  ) as Record<UnmatchedReason, number>;
  unmatched.sort((a, b) => a.day.localeCompare(b.day) || a.side.localeCompare(b.side) || a.id.localeCompare(b.id));
  return {
    machineEntries: machines.length,
    productEntries: products.length,
    alreadyLinked: products.filter((p) => p.productionId).length,
    links,
    unmatched,
    byReason,
  };
}

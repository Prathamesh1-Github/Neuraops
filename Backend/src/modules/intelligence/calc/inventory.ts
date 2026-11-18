import type { Dataset, MaterialRec, ProductRec, ReceiptRec } from '../engine/dataset';

/** A dated stock movement: + into stock, − out of stock. */
export interface Movement {
  date: Date;
  qty: number;
}

/**
 * Stock movements per material code, rebuilt from transactions (there is no stock ledger):
 *   raw material  + GRN receipts, − actual usage on product entries
 *   packaging     + GRN receipts, − whole packages per delivery (as the delivery service consumes them)
 */
export function materialMovements(ds: Dataset): Map<string, { receipts: Movement[]; issues: Movement[] }> {
  const out = new Map<string, { receipts: Movement[]; issues: Movement[] }>();
  const get = (code: string) => {
    let m = out.get(code);
    if (!m) out.set(code, (m = { receipts: [], issues: [] }));
    return m;
  };
  for (const r of ds.receipts) get(r.materialCode).receipts.push({ date: r.date, qty: r.qty });
  for (const e of ds.productEntries) {
    for (const m of e.materials)
      if (m.actual !== null && m.actual > 0) get(m.code).issues.push({ date: e.date, qty: m.actual });
  }
  const packagingFor = new Map<string, MaterialRec[]>();
  for (const m of ds.materials.filter((x) => x.type === 'packaging')) {
    for (const p of m.packs) {
      const list = packagingFor.get(p.productId) ?? [];
      list.push(m);
      packagingFor.set(p.productId, list);
    }
  }
  for (const o of ds.orders) {
    for (const mat of packagingFor.get(o.productId) ?? []) {
      const per = mat.packs.find((p) => p.productId === o.productId)?.unitsPerPackage;
      if (!per) continue;
      for (const d of o.deliveries) get(mat.code).issues.push({ date: d.date, qty: Math.ceil(d.qty / per) });
    }
  }
  return out;
}

/** Product movements: + good units produced, − consumed as a component, − delivered. */
export function productMovements(ds: Dataset): Map<string, { receipts: Movement[]; issues: Movement[] }> {
  const out = new Map<string, { receipts: Movement[]; issues: Movement[] }>();
  const get = (id: string) => {
    let m = out.get(id);
    if (!m) out.set(id, (m = { receipts: [], issues: [] }));
    return m;
  };
  for (const e of ds.productEntries) {
    get(e.productId).receipts.push({ date: e.date, qty: e.good });
    for (const c of e.components) get(c.productId).issues.push({ date: e.date, qty: c.qty });
  }
  for (const o of ds.orders) for (const d of o.deliveries) get(o.productId).issues.push({ date: d.date, qty: d.qty });
  return out;
}

const sumAfter = (list: Movement[], date: Date) => list.reduce((s, m) => (m.date >= date ? s + m.qty : s), 0);
const sumBetween = (list: Movement[], from: Date, toExcl: Date) =>
  list.reduce((s, m) => (m.date >= from && m.date < toExcl ? s + m.qty : s), 0);

/** Stock at the start of `date`, rebuilt backwards from today's stock. */
export function stockAt(
  current: number,
  mv: { receipts: Movement[]; issues: Movement[] } | undefined,
  date: Date,
): number {
  if (!mv) return current;
  return current - sumAfter(mv.receipts, date) + sumAfter(mv.issues, date);
}

export function flowsBetween(mv: { receipts: Movement[]; issues: Movement[] } | undefined, from: Date, toExcl: Date) {
  return {
    received: mv ? sumBetween(mv.receipts, from, toExcl) : 0,
    issued: mv ? sumBetween(mv.issues, from, toExcl) : 0,
  };
}

export interface StockLayer {
  batch: string | null;
  receivedOn: Date | null;
  expiry: Date | null;
  supplier: string | null;
  qty: number;
}

/**
 * Assign current stock to receipts, newest first (stock is assumed to be issued first-in, first-out,
 * so what remains is the latest receipts). Stock not covered by any receipt has an unknown age.
 */
export function fifoLayers(stock: number, receipts: readonly ReceiptRec[]): StockLayer[] {
  let remaining = Math.max(stock, 0);
  const layers: StockLayer[] = [];
  const sorted = [...receipts].sort((a, b) => b.date.getTime() - a.date.getTime());
  for (const r of sorted) {
    if (remaining <= 1e-9) break;
    const take = Math.min(r.qty, remaining);
    layers.push({ batch: r.batch, receivedOn: r.date, expiry: r.expiry, supplier: r.supplier, qty: take });
    remaining -= take;
  }
  if (remaining > 1e-9) layers.push({ batch: null, receivedOn: null, expiry: null, supplier: null, qty: remaining });
  return layers;
}

/**
 * Material requirement of finished-product demand, exploding components level by level and netting
 * each product's stock once (stock already counted is not used twice).
 */
export function explodeDemand(
  products: readonly ProductRec[],
  demand: ReadonlyMap<string, number>,
): { materials: Map<string, number>; products: Map<string, { gross: number; net: number }> } {
  const byId = new Map(products.map((p) => [p.id, p]));
  const stock = new Map(products.map((p) => [p.id, Math.max(p.stock, 0)]));
  const materials = new Map<string, number>();
  const productNeeds = new Map<string, { gross: number; net: number }>();
  let level = new Map(demand);
  for (let depth = 0; depth < 10 && level.size; depth++) {
    const next = new Map<string, number>();
    for (const [id, qty] of level) {
      const p = byId.get(id);
      if (!p || qty <= 0) continue;
      const free = stock.get(id) ?? 0;
      const used = Math.min(free, qty);
      stock.set(id, free - used);
      const net = qty - used;
      const rec = productNeeds.get(id) ?? { gross: 0, net: 0 };
      rec.gross += qty;
      rec.net += net;
      productNeeds.set(id, rec);
      if (net <= 0) continue;
      for (const l of p.bom) materials.set(l.materialCode, (materials.get(l.materialCode) ?? 0) + l.qty * net);
      for (const c of p.components) next.set(c.productId, (next.get(c.productId) ?? 0) + c.qty * net);
    }
    level = next;
  }
  return { materials, products: productNeeds };
}

/** Economic order quantity √(2DS ÷ H), H = holding rate × unit cost. Null when undefined. */
export function eoq(
  annualDemand: number,
  orderingCost: number,
  unitCost: number,
  holdingRatePct: number,
): number | null {
  const H = (holdingRatePct / 100) * unitCost;
  return annualDemand > 0 && H > 0 && orderingCost > 0
    ? Math.round(Math.sqrt((2 * annualDemand * orderingCost) / H))
    : null;
}

/** Daily totals of movements over [from, toExcl), one value per day (zero-filled). */
export function dailyTotals(list: readonly Movement[], from: Date, days: number): number[] {
  const out = new Array<number>(days).fill(0);
  for (const m of list) {
    const i = Math.floor((m.date.getTime() - from.getTime()) / 86_400_000);
    if (i >= 0 && i < days) out[i] += m.qty;
  }
  return out;
}

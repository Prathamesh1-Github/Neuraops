import { round4 } from '../../common/utils/math';
import { estimateUsage, type BomLike } from '../product-production/product-production.rules';

/**
 * Depth of each product in the batch's component tree: 0 for products that use no other product of the batch,
 * otherwise 1 + the deepest component in the batch. Making products in ascending depth makes components first.
 * Memoised per product (siblings never hide each other's depth); a cycle counts as depth 0 rather than looping.
 */
export function componentLevels(products: Array<{ id: string; components: string[] }>): Map<string, number> {
  const byId = new Map(products.map((p) => [p.id, p]));
  const memo = new Map<string, number>();
  const visit = (id: string, path: Set<string>): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const p = byId.get(id);
    if (!p || path.has(id)) return 0;
    path.add(id);
    const inBatch = p.components.filter((c) => byId.has(c) && c !== id);
    const depth = inBatch.length ? 1 + Math.max(...inBatch.map((c) => visit(c, path))) : 0;
    path.delete(id);
    memo.set(id, depth);
    return depth;
  };
  for (const p of products) visit(p.id, new Set());
  return memo;
}

/** The order a batch is made in: components before the products that use them, otherwise as submitted. */
export function makeOrder(productIds: string[], boms: Array<{ id: string; components: string[] }>): number[] {
  const levels = componentLevels(boms);
  return productIds
    .map((_p, i) => i)
    .sort((a, b) => (levels.get(productIds[a]) ?? 0) - (levels.get(productIds[b]) ?? 0) || a - b);
}

export interface PreviewRun {
  productId: string;
  totalUnitsProduced?: number | null;
  scrapUnits?: number | null;
  actualMaterialUsed?: Record<string, unknown> | null;
}
export interface PreviewProduct extends BomLike {
  id: string;
  code: string;
  name: string;
  currentStock: number;
}
export interface PreviewMaterial {
  code: string;
  name: string;
  uom: string;
  currentStock: number;
}
export interface PreviewIssue {
  run: number;
  message: string;
}

/**
 * Stock impact of a batch of runs, before it is saved (D8 slice 3). Read-only and informational: it mirrors what
 * `ProductProductionService.record()` will do for each run — in the same order as the save (components first) —
 * so the screen can show raw materials and components consumed, finished goods added, resulting stock and
 * shortages. The save recalculates and validates all of it again inside its own transaction.
 *
 * - material issued = the actual usage given for a BOM code, otherwise the BOM estimate for the total units
 *   (scrap consumes material); codes not in the BOM are ignored, as the save ignores them;
 * - components issued = BOM quantity × total units, rounded up;
 * - finished goods added = total − scrap (rework counts as good);
 * - a shortage is a run needing more than is left after the runs made before it.
 */
export function simulateRuns(
  runs: PreviewRun[],
  products: ReadonlyMap<string, PreviewProduct>,
  materials: ReadonlyMap<string, PreviewMaterial>,
) {
  const made = [...new Set(runs.map((r) => r.productId))].filter((id) => products.has(id));
  const order = makeOrder(
    runs.map((r) => r.productId),
    made.map((id) => ({ id, components: products.get(id)!.components.map((c) => c.componentProductId) })),
  );

  const rawLeft = new Map([...materials.values()].map((m) => [m.code, m.currentStock]));
  const prodLeft = new Map([...products.values()].map((p) => [p.id, p.currentStock]));
  const rawUsed = new Map<string, number>();
  const prodUsed = new Map<string, number>();
  const prodMade = new Map<string, number>();
  const shortItems = new Set<string>();
  const shortages: PreviewIssue[] = [];
  const problems: PreviewIssue[] = [];
  /** Not refused by the save, but worth knowing (the save skips BOM codes that are not in the material master). */
  const notices: PreviewIssue[] = [];
  const perRun: Array<Record<string, unknown>> = [];

  for (const i of order) {
    const r = runs[i];
    const p = products.get(r.productId);
    if (!p) {
      problems.push({ run: i, message: 'The selected product does not exist' });
      continue;
    }
    const total = Number(r.totalUnitsProduced) || 0;
    const scrap = Number(r.scrapUnits) || 0;
    const { materials: estimated, components } = estimateUsage(p, total);

    const runMaterials: Array<Record<string, unknown>> = [];
    for (const code of Object.keys(estimated)) {
      const given = r.actualMaterialUsed?.[code];
      const used = round4(given === undefined || given === null || given === '' ? estimated[code] : Number(given));
      const m = materials.get(code);
      runMaterials.push({ code, name: m?.name ?? code, uom: m?.uom ?? '', estimated: estimated[code], used });
      if (!(used >= 0)) {
        problems.push({ run: i, message: `${p.name}: actual usage for ${code} must be a number of 0 or more` });
        continue;
      }
      if (!m) {
        notices.push({
          run: i,
          message: `${p.name}: raw material ${code} in the bill of materials is not in the material master, so no stock of it is issued`,
        });
        continue;
      }
      const have = rawLeft.get(code) ?? 0;
      if (have + 1e-9 < used) {
        shortItems.add(`raw:${code}`);
        shortages.push({ run: i, message: `${p.name}: ${m.name} — need ${used} ${m.uom}, have ${round4(have)}` });
      }
      rawLeft.set(code, round4(have - used));
      rawUsed.set(code, round4((rawUsed.get(code) ?? 0) + used));
    }

    const runComponents: Array<Record<string, unknown>> = [];
    for (const [cid, used] of Object.entries(components)) {
      const c = products.get(cid);
      runComponents.push({ productId: cid, name: c?.name ?? cid, used });
      if (!c) {
        notices.push({ run: i, message: `${p.name}: a component in the bill of materials was not found` });
        continue;
      }
      const have = prodLeft.get(cid) ?? 0;
      if (have < used) {
        shortItems.add(`product:${cid}`);
        shortages.push({ run: i, message: `${p.name}: ${c.name} — need ${used}, have ${have}` });
      }
      prodLeft.set(cid, have - used);
      prodUsed.set(cid, (prodUsed.get(cid) ?? 0) + used);
    }

    const good = Math.max(total - scrap, 0);
    prodLeft.set(p.id, (prodLeft.get(p.id) ?? 0) + good);
    prodMade.set(p.id, (prodMade.get(p.id) ?? 0) + good);
    perRun[i] = {
      run: i,
      productId: p.id,
      productName: p.name,
      totalUnitsProduced: total,
      scrapUnits: scrap,
      goodUnitsAdded: good,
      materials: runMaterials,
      components: runComponents,
    };
  }

  const materialRows = [...rawUsed].map(([code, consumed]) => {
    const m = materials.get(code)!;
    return {
      code,
      name: m.name,
      uom: m.uom,
      inStock: m.currentStock,
      consumed,
      after: round4(m.currentStock - consumed),
      short: shortItems.has(`raw:${code}`),
    };
  });
  const productRows = [...new Set([...prodMade.keys(), ...prodUsed.keys()])].map((id) => {
    const p = products.get(id)!;
    const added = prodMade.get(id) ?? 0;
    const consumed = prodUsed.get(id) ?? 0;
    return {
      productId: id,
      code: p.code,
      name: p.name,
      inStock: p.currentStock,
      added,
      consumed,
      after: p.currentStock + added - consumed,
      short: shortItems.has(`product:${id}`),
    };
  });
  return {
    runs: runs.map((_r, i) => perRun[i] ?? { run: i, productId: runs[i].productId }),
    materials: materialRows,
    products: productRows,
    shortages: shortages.sort((a, b) => a.run - b.run),
    problems: problems.sort((a, b) => a.run - b.run),
    notices: notices.sort((a, b) => a.run - b.run),
  };
}

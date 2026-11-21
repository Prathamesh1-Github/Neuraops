import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import type { PermissionKey } from '../access/catalog';
import { fifoLayers, materialMovements, productMovements, stockAt } from './calc/inventory';
import type { Dataset } from './engine/dataset';
import { groupBy, pctChange, sum } from './engine/stats';
import { matchHistory, REASON_LABELS } from '../production/history-link';

/**
 * Data quality checks over the data the reports use. Each check names the permission needed to see it,
 * what is wrong, why it matters for reporting and how to fix it, with sample records.
 */
export interface DataQualityIssue {
  id: string;
  title: string;
  module: string;
  severity: 'high' | 'medium' | 'low';
  count: number;
  checked: number;
  description: string;
  impact: string;
  fix: string;
  samples: string[];
  requires: PermissionKey[];
}

type Check = Omit<DataQualityIssue, 'count' | 'checked' | 'samples'> & {
  run: (ds: Dataset, from: Date) => { count: number; checked: number; samples: string[] };
};

const take = (xs: string[]) => xs.slice(0, 10);

const CHECKS: Check[] = [
  {
    id: 'production-unlinked-runs',
    title: 'Production runs that cannot be linked (D8)',
    module: 'Production',
    severity: 'medium',
    description:
      'Machine and product entries that are not linked to each other and do not match exactly one-to-one (same day, shift, product and machine, equal total, scrap and rework units). Exact matches waiting for the link tool are not counted.',
    impact:
      'Output, OEE and stock of these runs may tell different stories. They are never merged or recalculated automatically (owner decision D8).',
    fix: 'Review them in Production › Run links and correct the entries where needed. Exact matches are linked by the link tool after a backup.',
    requires: ['production.view'],
    run: (ds, from) => {
      const machines = ds.machineEntries
        .filter((e) => e.date >= from)
        .map((e) => ({
          id: e.id,
          day: dayKey(e.date),
          shift: e.shift,
          machine: e.machine,
          productId: e.productId,
          total: e.total,
          scrap: e.scrap,
          rework: e.rework,
          linked: e.linked,
        }));
      const products = ds.productEntries
        .filter((e) => e.date >= from)
        .map((e) => ({
          id: e.id,
          day: dayKey(e.date),
          shift: e.shift,
          machine: e.machine,
          productId: e.productId,
          total: e.total,
          scrap: e.scrap,
          rework: e.rework,
          productionId: e.productionId,
        }));
      const r = matchHistory(machines, products);
      const names = new Map(ds.products.map((x) => [x.id, x.name]));
      return {
        count: r.unmatched.length,
        checked: machines.length + products.length,
        samples: take(
          r.unmatched.map(
            (u) =>
              `${u.day} ${u.shift} ${u.machine ?? '—'} ${u.productId ? (names.get(u.productId) ?? u.productId) : '—'} (${u.side} entry): ${REASON_LABELS[u.reason]}`,
          ),
        ),
      };
    },
  },
  {
    id: 'production-entry-mismatch',
    title: 'Machine and product entries disagree',
    module: 'Production',
    severity: 'high',
    description:
      'For the same day and product, units on machine entries differ from units on product entries by more than 0.5%, or one side is missing.',
    impact:
      'Output, OEE and stock tell different stories; reports use machine entries for OEE and product entries for stock and cost.',
    fix: 'Correct the entries. Planned: link both forms to one production order so output is entered once.',
    requires: ['production.view'],
    run: (ds, from) => {
      const m = groupBy(
        ds.machineEntries.filter((e) => e.date >= from && e.productId),
        (e) => `${dayKey(e.date)}|${e.productId}`,
      );
      const p = groupBy(
        ds.productEntries.filter((e) => e.date >= from),
        (e) => `${dayKey(e.date)}|${e.productId}`,
      );
      const keys = new Set([...m.keys(), ...p.keys()]);
      const names = new Map(ds.products.map((x) => [x.id, x.name]));
      const bad: string[] = [];
      for (const k of keys) {
        const mt = sum((m.get(k) ?? []).map((e) => e.total));
        const pt = sum((p.get(k) ?? []).map((e) => e.total));
        const diff = pctChange(pt, mt);
        if (!mt || !pt || (diff !== null && Math.abs(diff) > 0.5)) {
          const [day, id] = k.split('|');
          bad.push(
            `${day} ${names.get(id) ?? id}: machine ${mt.toLocaleString('en-IN')}, product ${pt.toLocaleString('en-IN')}`,
          );
        }
      }
      return { count: bad.length, checked: keys.size, samples: take(bad) };
    },
  },
  {
    id: 'production-duplicate',
    title: 'Possible duplicate machine entries',
    module: 'Production',
    severity: 'medium',
    description: 'More than one entry for the same machine, day and shift.',
    impact: 'Output and time are counted twice.',
    fix: 'Delete the duplicate, or record different shifts if the machine ran more than one.',
    requires: ['production.view'],
    run: (ds, from) => {
      const g = groupBy(
        ds.machineEntries.filter((e) => e.date >= from),
        (e) => `${e.machine} ${dayKey(e.date)} ${e.shift}`,
      );
      const bad = [...g].filter(([, l]) => l.length > 1).map(([k, l]) => `${k}: ${l.length} entries`);
      return { count: bad.length, checked: g.size, samples: take(bad) };
    },
  },
  {
    id: 'production-missing-product',
    title: 'Machine entries without a product',
    module: 'Production',
    severity: 'medium',
    description: 'The "Product made" field is empty.',
    impact: 'These runs are missing from product-level output, cost and machine-versus-product comparisons.',
    fix: 'Edit the entries and select the product.',
    requires: ['production.view'],
    run: (ds, from) => {
      const list = ds.machineEntries.filter((e) => e.date >= from);
      const bad = list.filter((e) => !e.productId).map((e) => `${dayKey(e.date)} ${e.machine} (${e.shift})`);
      return { count: bad.length, checked: list.length, samples: take(bad) };
    },
  },
  {
    id: 'performance-capped',
    title: 'More units than the ideal cycle allows',
    module: 'Production',
    severity: 'medium',
    description: 'Units × ideal cycle exceed run time, so performance is capped at 100%.',
    impact: 'The ideal cycle time is probably too slow, which hides speed losses.',
    fix: 'Check shot cycle time and cavities on the machine master, or the downtime/changeover entered.',
    requires: ['production.view'],
    run: (ds, from) => {
      const list = ds.machineEntries.filter((e) => e.date >= from && e.total > 0);
      const bad = list
        .filter((e) => (e.idealCycle * e.total) / 60 > e.run + 1e-9)
        .map((e) => `${dayKey(e.date)} ${e.machine}: ${e.total} units in ${e.run} min at ${e.idealCycle} s`);
      return { count: bad.length, checked: list.length, samples: take(bad) };
    },
  },
  {
    id: 'impossible-measurement',
    title: 'Impossible production values',
    module: 'Production',
    severity: 'high',
    description: 'Units recorded with zero run time.',
    impact: 'Rates and OEE for these entries are meaningless.',
    fix: 'Correct planned time, downtime or changeover on the entry.',
    requires: ['production.view'],
    run: (ds, from) => {
      const list = ds.machineEntries.filter((e) => e.date >= from);
      const bad = list
        .filter((e) => e.total > 0 && e.run <= 0)
        .map((e) => `${dayKey(e.date)} ${e.machine}: ${e.total} units, run ${e.run} min`);
      return { count: bad.length, checked: list.length, samples: take(bad) };
    },
  },
  {
    id: 'production-missing-days',
    title: 'Days with only one kind of production entry',
    module: 'Production',
    severity: 'low',
    description: 'A day has product entries but no machine entries, or the reverse.',
    impact: 'OEE or stock movements are missing for that day.',
    fix: 'Add the missing entries.',
    requires: ['production.view'],
    run: (ds, from) => {
      const m = new Set(ds.machineEntries.filter((e) => e.date >= from).map((e) => dayKey(e.date)));
      const p = new Set(ds.productEntries.filter((e) => e.date >= from).map((e) => dayKey(e.date)));
      const days = new Set([...m, ...p]);
      const bad = [...days]
        .filter((d) => m.has(d) !== p.has(d))
        .sort()
        .map((d) => `${d}: ${m.has(d) ? 'machine entries only' : 'product entries only'}`);
      return { count: bad.length, checked: days.size, samples: take(bad) };
    },
  },
  {
    id: 'material-actual-equals-estimate',
    title: 'Actual material use probably not measured',
    module: 'Production',
    severity: 'medium',
    description:
      'Every material line of a product entry has actual = BOM estimate (what the form saves when actual is left blank).',
    impact: 'Material variance is understated.',
    fix: 'Weigh material issued per run and enter it as actual usage.',
    requires: ['production.view'],
    run: (ds, from) => {
      const list = ds.productEntries.filter((e) => e.date >= from && e.materials.length);
      const names = new Map(ds.products.map((x) => [x.id, x.name]));
      const bad = list
        .filter((e) => e.materials.every((m) => Math.abs((m.actual ?? 0) - (m.estimated ?? 0)) < 1e-9))
        .map((e) => `${dayKey(e.date)} ${names.get(e.productId) ?? e.productId}`);
      return { count: bad.length, checked: list.length, samples: take(bad) };
    },
  },
  {
    id: 'price-master-vs-last-purchase',
    title: 'Material master price differs from last purchase price',
    module: 'Inventory',
    severity: 'medium',
    description: 'The master price used for valuation and product cost is more than 2% away from the last GRN price.',
    impact: 'Stock value and product standard costs are based on a stale price.',
    fix: 'Update the master price, or adopt a valuation method (planned).',
    requires: ['inventory.view'],
    run: (ds) => {
      const bad = ds.materials
        .filter(
          (m) => m.lastPurchasePrice > 0 && m.price > 0 && Math.abs(m.lastPurchasePrice - m.price) / m.price > 0.02,
        )
        .map((m) => `${m.code}: master ₹${m.price}, last paid ₹${m.lastPurchasePrice}`);
      return { count: bad.length, checked: ds.materials.length, samples: take(bad) };
    },
  },
  {
    id: 'stock-unreconciled',
    title: 'Stock does not reconcile with transactions',
    module: 'Inventory',
    severity: 'high',
    description:
      'Reversing receipts, consumption and deliveries from today’s stock gives negative stock at an earlier date.',
    impact: 'Stock was changed outside transactions; opening/closing stock and valuation history are unreliable.',
    fix: 'Record stock adjustments with reasons (planned stock ledger) instead of editing stock levels.',
    requires: ['inventory.view'],
    run: (ds, from) => {
      const mm = materialMovements(ds);
      const pm = productMovements(ds);
      const bad: string[] = [];
      const dates: Date[] = [];
      for (let d = startOfDay(from); d <= ds.today; d = addDays(d, 7)) dates.push(d);
      for (const m of ds.materials) {
        const worst = Math.min(...dates.map((d) => stockAt(m.stock, mm.get(m.code), d)));
        if (worst < -1e-6) bad.push(`${m.code}: rebuilt stock reaches ${worst.toFixed(2)} ${m.uom}`);
      }
      for (const p of ds.products) {
        const worst = Math.min(...dates.map((d) => stockAt(p.stock, pm.get(p.id), d)));
        if (worst < -1e-6) bad.push(`${p.code}: rebuilt stock reaches ${Math.round(worst)} units`);
      }
      return { count: bad.length, checked: ds.materials.length + ds.products.length, samples: take(bad) };
    },
  },
  {
    id: 'batch-expired',
    title: 'Expired batches possibly in stock',
    module: 'Inventory',
    severity: 'high',
    description: 'A receipt batch past its expiry date is estimated to remain in stock (FIFO issue assumed).',
    impact: 'Material past expiry may be used in production.',
    fix: 'Check the batch physically; quarantine or re-test.',
    requires: ['inventory.view', 'grn.view'],
    run: (ds) => {
      const today = startOfDay(ds.today);
      const byCode = groupBy(ds.receipts, (r) => r.materialCode);
      const bad: string[] = [];
      for (const m of ds.materials) {
        for (const l of fifoLayers(m.stock, byCode.get(m.code) ?? [])) {
          if (l.expiry && l.expiry < today)
            bad.push(`${m.code} batch ${l.batch}: expired ${dayKey(l.expiry)}, ~${l.qty.toFixed(2)} ${m.uom}`);
        }
      }
      return { count: bad.length, checked: ds.receipts.length, samples: take(bad) };
    },
  },
  {
    id: 'receipt-zero-price',
    title: 'Goods receipts without a price',
    module: 'Purchasing',
    severity: 'medium',
    description: 'GRN with a price of 0.',
    impact: 'Spend, price variance and valuation are understated.',
    fix: 'Correct the receipt price.',
    requires: ['grn.view'],
    run: (ds, from) => {
      const list = ds.receipts.filter((r) => r.date >= from);
      const bad = list.filter((r) => r.price <= 0).map((r) => `${r.grn ?? r.id} ${r.materialCode}`);
      return { count: bad.length, checked: list.length, samples: take(bad) };
    },
  },
  {
    id: 'product-missing-cost',
    title: 'Products without price, cost or BOM',
    module: 'Products',
    severity: 'medium',
    description: 'Selling price or standard cost is 0, or the product has neither BOM lines nor components.',
    impact: 'Profitability, contribution at risk and stock value are incomplete for these products.',
    fix: 'Complete the product cost sheet and BOM.',
    requires: ['products.view'],
    run: (ds) => {
      const bad = ds.products
        .filter((p) => p.sellingPrice <= 0 || p.standardCost <= 0 || (!p.bom.length && !p.components.length))
        .map(
          (p) =>
            `${p.code}: ${[p.sellingPrice <= 0 && 'no price', p.standardCost <= 0 && 'no cost', !p.bom.length && !p.components.length && 'no BOM'].filter(Boolean).join(', ')}`,
        );
      return { count: bad.length, checked: ds.products.length, samples: take(bad) };
    },
  },
  {
    id: 'machine-master-incomplete',
    title: 'Machine master incomplete for analytics',
    module: 'Machines',
    severity: 'low',
    description: 'Ideal cycle time or connected load is missing, or next maintenance is before last maintenance.',
    impact: 'Capacity, energy estimates or maintenance status cannot be calculated for these machines.',
    fix: 'Complete the machine record.',
    requires: ['machines.view'],
    run: (ds) => {
      const bad = ds.machines
        .map((m) => {
          const issues = [
            !m.idealCycleTime && 'no ideal cycle time',
            !m.powerKw && 'no connected load',
            m.lastMaintenance &&
              m.nextMaintenance &&
              m.nextMaintenance < m.lastMaintenance &&
              'next maintenance before last',
          ].filter(Boolean);
          return issues.length ? `${m.code}: ${issues.join(', ')}` : null;
        })
        .filter((x): x is string => !!x);
      return { count: bad.length, checked: ds.machines.length, samples: take(bad) };
    },
  },
  {
    id: 'order-overdue',
    title: 'Open orders past promised date',
    module: 'Sales',
    severity: 'high',
    description: 'Orders still in progress after their delivery date.',
    impact: 'Customer delivery performance; the order may also need a revised date.',
    fix: 'Deliver, or agree and record a new delivery date.',
    requires: ['sales.view'],
    run: (ds) => {
      const today = startOfDay(ds.today);
      const open = ds.orders.filter((o) => o.status === 'In Progress');
      const bad = open
        .filter((o) => o.dueDate < today)
        .map((o) => `${o.number}: due ${dayKey(o.dueDate)}, ${o.remaining} remaining`);
      return { count: bad.length, checked: open.length, samples: take(bad) };
    },
  },
];

export function runDataQuality(ds: Dataset, from: Date, can: (p: string) => boolean): DataQualityIssue[] {
  return CHECKS.filter((c) => c.requires.every(can)).map(({ run, ...c }) => ({ ...c, ...run(ds, from) }));
}

export const DATA_QUALITY_CHECK_IDS = CHECKS.map((c) => c.id);

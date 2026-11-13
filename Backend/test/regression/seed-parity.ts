/**
 * Seed parity: after running the legacy seed (MongoDB) and the new seed (PostgreSQL) on empty
 * databases, both APIs must describe the same plant. Ids differ (each seed generates its own), so
 * every id is normalised; everything else — stock, costs, OEE, orders, invoices, ledgers, P&L — is
 * compared exactly.
 *
 *   npx tsx test/regression/seed-parity.ts --legacy http://localhost:3902/api/v1 --next http://localhost:3903/api/v1
 */
import { parseArgs } from 'node:util';
import { diffJson } from './diff';
import { call } from './http';
import { printResults, type CaseResult } from './run';

const PATHS = [
  '/machine',
  '/rawmaterial',
  '/packaging-materials',
  '/suppliers',
  '/businessCustomer',
  '/manualjob',
  '/product',
  '/production',
  '/production/summary?days=60',
  '/productproduction',
  '/productproduction/productproductionusage?days=60',
  '/rawmaterialstock',
  '/orders',
  '/orders/status-metrics',
  '/orders/in-progress-metrics',
  '/orders/customer-insights',
  '/orders/sales-pipeline',
  '/orders/orders-by-product',
  '/orders/orders-by-customer',
  '/customer-insights/churn',
  '/financial/overview',
  '/financial/sales-ledger',
  '/financial/purchase-ledger',
  '/financial/invoice',
  '/finance',
  '/finance/latest',
  '/finance/suggest',
  '/dashboard/summary',
  '/dashboard/inventory',
];

const ID = /[0-9a-f]{24}/g;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Replace ids everywhere — values and object keys (maps such as componentsConsumed are keyed by id). */
const normaliseIds = (v: unknown): unknown => {
  if (typeof v === 'string') return v.replace(ID, '<id>');
  if (Array.isArray(v)) return v.map(normaliseIds);
  if (v && typeof v === 'object') {
    const entries = Object.entries(v).map(([k, x]) => [k.replace(ID, '<id>'), normaliseIds(x)] as const);
    // Several id keys collapse into one; keep them as a sorted list of values.
    const keys = new Map<string, unknown[]>();
    for (const [k, x] of entries) keys.set(k, [...(keys.get(k) ?? []), x]);
    return Object.fromEntries(
      [...keys].map(([k, xs]) => [k, xs.length === 1 ? xs[0] : xs.map((x) => JSON.stringify(x)).sort()]),
    );
  }
  return v;
};

/** Lists sorted by a key that can tie: MongoDB's order for equal keys is unspecified. */
const TIES: Record<string, { list: string; key: string; tiebreak: string }> = {
  '/financial/purchase-ledger': { list: 'ledgers', key: 'dueDate', tiebreak: 'purchaseRef' },
};

/** Reorder only within runs of equal sort keys; the overall order must still match. */
function canonicalTies(path: string, body: unknown): unknown {
  const rule = TIES[path];
  const list = rule && body && typeof body === 'object' ? (body as Record<string, unknown>)[rule.list] : undefined;
  if (!rule || !Array.isArray(list)) return body;
  const out: unknown[] = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j < list.length && String(list[j][rule.key]) === String(list[i][rule.key])) j++;
    out.push(...list.slice(i, j).sort((a, b) => String(a[rule.tiebreak]).localeCompare(String(b[rule.tiebreak]))));
    i = j;
  }
  return { ...(body as object), [rule.list]: out };
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { legacy: { type: 'string' }, next: { type: 'string' } } });
  const results: CaseResult[] = [];
  for (const path of PATHS) {
    const [l, n] = await Promise.all([call(values.legacy!, 'GET', path), call(values.next!, 'GET', path)]);
    const differences = diffJson(normaliseIds(canonicalTies(path, l.body)), normaliseIds(canonicalTies(path, n.body)), {
      ignoreKeys: new Set(['__v', 'createdAt', 'updatedAt']),
      // Timestamps the seeds set to "now" differ by the time between the two runs.
    }).filter(
      (d) =>
        !(
          typeof d.legacy === 'string' &&
          typeof d.next === 'string' &&
          ISO.test(d.legacy) &&
          ISO.test(d.next) &&
          Math.abs(Date.parse(d.legacy) - Date.parse(d.next)) < 30 * 60_000
        ),
    );
    if (l.status !== n.status) differences.unshift({ path: 'HTTP status', legacy: l.status, next: n.status });
    results.push({ name: `GET ${path}`, status: [l.status, n.status], differences });
  }
  return printResults('Seeded state (legacy seed vs new seed)', results) ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.stack : String(e)}\n`);
    process.exit(1);
  });

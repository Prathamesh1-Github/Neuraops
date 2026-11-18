/**
 * Regression harness: compares the legacy Express + MongoDB API with the new NestJS + PostgreSQL API.
 *
 *   npm run test:regression -- --legacy http://localhost:3900/api/v1 --next http://localhost:3901/api/v1 [--writes]
 *
 * Preconditions (see test/regression/README.md): both servers hold the same data — the PostgreSQL
 * database was migrated from the same MongoDB copy the legacy server uses — and run in the same
 * time zone. `--writes` additionally replays the write scenario on both servers (it modifies both
 * databases, so use disposable copies).
 */
import { parseArgs } from 'node:util';
import { diffJson, type Difference } from './diff';
import { call } from './http';
import { readPaths } from './read-suite';
import { runWriteScenario } from './write-suite';

/** Known, documented, intentional differences (see MIGRATION.md §Compatibility). */
export const IGNORE_KEYS = new Set(['__v']);

/**
 * Endpoints whose answers now differ from the legacy API ON PURPOSE: the legacy behaviour was a defect
 * found in the production-readiness audit (AUDIT_REPORT.md, docs/REMEDIATION_LOG.md). Their differences
 * are still printed for review but not counted as failures. Anything not listed here must match.
 */
export const INTENTIONAL_DIFFERENCES: Array<{ name: RegExp; reason: string }> = [
  {
    name: /^PUT \/financial\/invoice\/:id\/status$/,
    reason: 'Audit #4: invoice status follows the money; Cancelled is refused (reverse with a credit note).',
  },
  {
    name: /^GET \/financial\/overview$/,
    reason:
      'Audit #1: receivable is invoiced-and-unpaid, not the open order book; adds customerAdvances and unbilledOrderValue; cancelled invoices excluded.',
  },
  {
    name: /^GET \/dashboard\/summary$/,
    reason:
      'Audit #1/#2/#12: invoiced-basis receivable, payment alerts only for overdue invoices, cancelled invoices excluded from revenue.',
  },
  {
    name: /^GET \/dashboard\/inventory/,
    reason: 'Audit #12: usage window is exactly `days` days (was days + 1, overstating daily usage).',
  },
];

export const intentionalReason = (name: string): string | undefined =>
  INTENTIONAL_DIFFERENCES.find((x) => x.name.test(name))?.reason;

export interface CaseResult {
  name: string;
  status: [number, number];
  differences: Difference[];
}

/**
 * Lists whose sort key can tie. MongoDB's order for equal keys is unspecified (its in-memory sort is
 * not stable); the new API breaks ties by creation time then id. Ties are compared as unordered.
 */
const TIE_SORTED: Array<{ path: RegExp; list: string; key: string }> = [
  { path: /^GET \/financial\/(sales|purchase)-ledger(\/active)?$/, list: 'ledgers', key: 'dueDate' },
];

function canonicalTies(name: string, body: unknown): unknown {
  const rule = TIE_SORTED.find((r) => r.path.test(name));
  if (!rule || !body || typeof body !== 'object') return body;
  const list = (body as Record<string, unknown>)[rule.list];
  if (!Array.isArray(list)) return body;
  // Only reorder within runs of equal keys; the overall order must still match.
  const out: unknown[] = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j < list.length && String(list[j][rule.key]) === String(list[i][rule.key])) j++;
    out.push(...list.slice(i, j).sort((a, b) => String(a._id).localeCompare(String(b._id))));
    i = j;
  }
  return { ...(body as Record<string, unknown>), [rule.list]: out };
}

export function compare(
  name: string,
  legacy: { status: number; body: unknown },
  next: { status: number; body: unknown },
  ignorePaths: string[] = [],
): CaseResult {
  const differences = diffJson(canonicalTies(name, legacy.body), canonicalTies(name, next.body), {
    ignoreKeys: IGNORE_KEYS,
    ignorePaths,
  });
  if (legacy.status !== next.status)
    differences.unshift({ path: 'HTTP status', legacy: legacy.status, next: next.status });
  return { name, status: [legacy.status, next.status], differences };
}

export function printResults(title: string, results: CaseResult[]): number {
  const differing = results.filter((r) => r.differences.length);
  const failed = differing.filter((r) => !intentionalReason(r.name));
  process.stdout.write(
    `\n=== ${title}: ${results.length - differing.length}/${results.length} identical, ${differing.length - failed.length} intentionally different ===\n`,
  );
  for (const r of results) {
    const why = r.differences.length ? intentionalReason(r.name) : undefined;
    const mark = !r.differences.length ? '✓' : why ? '≠' : '✗';
    process.stdout.write(
      `${mark} ${r.name}  [${r.status.join(' / ')}]${r.differences.length ? `  ${r.differences.length} difference(s)` : ''}${why ? `  (intentional — ${why})` : ''}\n`,
    );
    for (const d of r.differences.slice(0, 8)) {
      process.stdout.write(
        `    ${d.path}: legacy=${JSON.stringify(d.legacy)?.slice(0, 160)} next=${JSON.stringify(d.next)?.slice(0, 160)}\n`,
      );
    }
  }
  return failed.length;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      legacy: { type: 'string', default: 'http://localhost:3900/api/v1' },
      next: { type: 'string', default: 'http://localhost:3901/api/v1' },
      writes: { type: 'boolean', default: false },
      only: { type: 'string' },
    },
  });
  const legacy = values.legacy;
  const next = values.next;

  const paths = (await readPaths(legacy)).filter((p) => !values.only || p.includes(values.only));
  const reads: CaseResult[] = [];
  for (const path of paths) {
    const [l, n] = await Promise.all([call(legacy, 'GET', path), call(next, 'GET', path)]);
    reads.push(compare(`GET ${path}`, l, n));
  }
  let failures = printResults('Read endpoints', reads);

  if (values.writes) {
    const writes = await runWriteScenario(legacy, next);
    failures += printResults('Write scenario', writes);
  }
  return failures ? 1 : 0;
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((e: unknown) => {
      process.stderr.write(`${e instanceof Error ? e.stack : String(e)}\n`);
      process.exit(1);
    });
}

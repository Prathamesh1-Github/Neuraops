import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * D8 slice 4 (owner decision 6): a reader that forgets the superseded filter double counts a corrected run. Every
 * read of `productions` / `product_productions` must name the shared filter: `ACTIVE` / `activeUnless(...)` (records
 * in force) or `INCLUDING_CORRECTED` (explicit historical access). The integrity rules of the database layer check single
 * records, corrected or not, and total nothing, so they are not scanned.
 */
const SRC = join(__dirname, '..', '..');
const READ =
  /\b(production|productProduction)\.(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy)\(/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return ['generated', 'database'].includes(e.name) ? [] : sources(p);
    return e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [p] : [];
  });
}

/** The argument text of the call whose "(" is at `open`. */
function args(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

interface Read {
  file: string;
  line: number;
  call: string;
  active: boolean;
  historical: boolean;
}

function reads(): Read[] {
  return sources(SRC).flatMap((file) => {
    const src = readFileSync(file, 'utf8');
    return [...src.matchAll(READ)].map((m) => {
      const a = args(src, m.index + m[0].length - 1);
      return {
        file: relative(SRC, file).replaceAll('\\', '/'),
        line: src.slice(0, m.index).split('\n').length,
        call: m[0],
        active: /\bACTIVE\b|activeUnless\(/.test(a),
        historical: /\bINCLUDING_CORRECTED\b/.test(a),
      };
    });
  });
}

/**
 * Reads that must exclude corrected originals: the 15 analytic reads and the 6 write-path guards of the slice 4
 * scope note, plus the history linker (2) and the production-order reads of slice 5 (3). Per file, the number of reads using ACTIVE / activeUnless.
 */
const MUST_BE_ACTIVE: Record<string, number> = {
  'modules/production/production.service.ts': 6, // list, overlap/minutes guard, summary, latest ×2, machineAverage
  'modules/dashboard/dashboard.service.ts': 2,
  'modules/intelligence/intelligence.service.ts': 2,
  'modules/finance/finance.service.ts': 2, // inventoryValueAt, suggest
  'modules/operations/fmea.service.ts': 1,
  'modules/operations/pokayoke.service.ts': 1,
  'modules/product-production/product-production.service.ts': 3, // list, usage, legacy clash guard
  'modules/production/production-run.service.ts': 4, // save clash guard, preview ×3
  'modules/production/production-history.service.ts': 2, // history linker
  'modules/production-orders/order-runs.ts': 1, // order quantities (D8 slice 5)
  'modules/production-orders/production-order.service.ts': 2, // order runs and stock records (D8 slice 5)
  'modules/production/pilot-readiness.service.ts': 2, // pilot days, pilot-period runs (D8 slice 7)
};

describe('active production records (D8 slice 4)', () => {
  const all = reads();

  it('finds the production reads (sanity check of the scan)', () => {
    expect(all.length).toBeGreaterThanOrEqual(30);
  });

  it('every production and product-entry read names the shared filter', () => {
    const unmarked = all.filter((r) => !r.active && !r.historical).map((r) => `${r.file}:${r.line} ${r.call}`);
    expect(unmarked).toEqual([]);
  });

  it('no read is marked both active and historical', () => {
    expect(all.filter((r) => r.active && r.historical).map((r) => `${r.file}:${r.line}`)).toEqual([]);
  });

  it('the analytic reads, write-path guards and history linker use the active filter', () => {
    const counts = Object.fromEntries(
      Object.keys(MUST_BE_ACTIVE).map((f) => [f, all.filter((r) => r.file === f && r.active).length]),
    );
    expect(counts).toEqual(MUST_BE_ACTIVE);
  });

  it('delete-guard counts keep corrected originals', () => {
    const guards = all.filter(
      (r) =>
        (r.file === 'modules/machines/machines.service.ts' || r.file === 'modules/products/products.service.ts') &&
        r.call.endsWith('count('),
    );
    expect(guards.length).toBe(2);
    expect(guards.every((r) => r.historical)).toBe(true);
  });
});

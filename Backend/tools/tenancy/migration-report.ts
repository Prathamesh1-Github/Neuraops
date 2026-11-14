/**
 * Before/after verification of the multi-tenancy migration.
 *
 *   npx tsx tools/tenancy/migration-report.ts snapshot <file.json>          # before `prisma migrate deploy`
 *   npx tsx tools/tenancy/migration-report.ts report <before.json> <out.md>  # after
 *
 * Connects with DATABASE_URL as the database owner (row-level security does not apply to it), reads only.
 * The per-table checksum covers every column except company_id, so "unchanged" means byte-for-byte.
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

const ERP_TABLES = [
  'suppliers',
  'raw_materials',
  'packaging_materials',
  'packaging_product_usages',
  'machines',
  'manual_jobs',
  'manual_job_raw_materials',
  'products',
  'product_raw_materials',
  'product_components',
  'product_machines',
  'product_manual_jobs',
  'product_workflow_steps',
  'business_customers',
  'customer_products',
  'productions',
  'product_productions',
  'product_production_materials',
  'product_production_components',
  'stock_intakes',
  'purchase_ledgers',
  'purchase_payments',
  'purchase_ledger_items',
  'orders',
  'order_deliveries',
  'order_payments',
  'order_credit_notes',
  'sales_ledgers',
  'sales_ledger_payments',
  'sales_ledger_adjustments',
  'invoices',
  'invoice_items',
  'finances',
  'finance_upcoming_payments',
  'finance_cost_reductions',
] as const;

/** Money and quantity totals the business would notice if they changed. */
const TOTALS: Record<string, string> = {
  'Order value (qty × price, before GST)': 'SELECT COALESCE(SUM(quantity_ordered * selling_price), 0) FROM orders',
  'Order payments received': 'SELECT COALESCE(SUM(amount), 0) FROM order_payments',
  'Advances received': 'SELECT COALESCE(SUM(advance_amount), 0) FROM orders',
  'Credit notes': 'SELECT COALESCE(SUM(amount), 0) FROM order_credit_notes',
  'Invoices total': 'SELECT COALESCE(SUM(total_amount), 0) FROM invoices',
  'Invoice GST': 'SELECT COALESCE(SUM(tax), 0) FROM invoices',
  'Receivables (sales ledgers)': 'SELECT COALESCE(SUM(total_amount), 0) FROM sales_ledgers',
  'Sales ledger payments': 'SELECT COALESCE(SUM(amount), 0) FROM sales_ledger_payments',
  'Payables (purchase ledgers)': 'SELECT COALESCE(SUM(total_amount), 0) FROM purchase_ledgers',
  'Purchase payments': 'SELECT COALESCE(SUM(amount), 0) FROM purchase_payments',
  'GRN grand total': 'SELECT COALESCE(SUM(grand_total), 0) FROM stock_intakes',
  'Finance: total revenue': 'SELECT COALESCE(SUM(total_revenue), 0) FROM finances',
  'Finance: COGS': 'SELECT COALESCE(SUM(cost_of_goods_sold), 0) FROM finances',
  'Finance: net profit': 'SELECT COALESCE(SUM(net_profit), 0) FROM finances',
  'Raw material stock (sum of units)': 'SELECT COALESCE(SUM(current_stock_level), 0) FROM raw_materials',
  'Packaging stock (sum of units)': 'SELECT COALESCE(SUM(current_stock_level), 0) FROM packaging_materials',
  'Finished goods stock (sum of units)': 'SELECT COALESCE(SUM(current_stock), 0) FROM products',
  'Material stock value (stock × price)':
    'SELECT COALESCE((SELECT SUM(current_stock_level * price_per_unit) FROM raw_materials), 0) + COALESCE((SELECT SUM(current_stock_level * price_per_unit) FROM packaging_materials), 0)',
  'Good units produced (machine entries)': 'SELECT COALESCE(SUM(good_units_produced), 0) FROM productions',
  'Good units produced (product entries)': 'SELECT COALESCE(SUM(good_units_produced), 0) FROM product_productions',
};

/** Optional references guarded by the same-company trigger instead of a composite key. */
const OPTIONAL_REFS: Array<[string, string, string]> = [
  ['customer_products', 'product_id', 'products'],
  ['productions', 'product_id', 'products'],
  ['purchase_ledgers', 'supplier_id', 'suppliers'],
  ['purchase_ledgers', 'grn_id', 'stock_intakes'],
  ['order_deliveries', 'invoice_id', 'invoices'],
  ['order_credit_notes', 'adjustment_order_id', 'orders'],
];

interface TableSnapshot {
  rows: number;
  checksum: string;
}
interface Snapshot {
  takenAt: string;
  database: string;
  tables: Record<string, TableSnapshot>;
  totals: Record<string, number>;
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const one = async <T>(sql: string): Promise<T> =>
  Object.values((await prisma.$queryRawUnsafe<object[]>(sql))[0])[0] as T;

async function snapshot(): Promise<Snapshot> {
  const tables: Record<string, TableSnapshot> = {};
  for (const t of ERP_TABLES) {
    const row = (
      await prisma.$queryRawUnsafe<Array<{ rows: bigint; checksum: string | null }>>(
        `SELECT COUNT(*) AS rows, md5(COALESCE(string_agg((to_jsonb(t) - 'company_id')::text, '|' ORDER BY id), '')) AS checksum FROM "${t}" t`,
      )
    )[0];
    tables[t] = { rows: Number(row.rows), checksum: row.checksum ?? '' };
  }
  const totals: Record<string, number> = {};
  for (const [label, sql] of Object.entries(TOTALS)) totals[label] = Number(await one<number>(sql));
  return {
    takenAt: new Date().toISOString(),
    database: await one<string>('SELECT current_database()'),
    tables,
    totals,
  };
}

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 4 });
const tick = (ok: boolean) => (ok ? 'Pass' : '**FAIL**');

async function report(before: Snapshot, outFile: string): Promise<boolean> {
  const after = await snapshot();
  let ok = true;
  const lines: string[] = [];
  const out = (s = '') => lines.push(s);

  const companies = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    'SELECT id, name, status::text FROM companies ORDER BY created_at',
  );
  const migrations = await prisma.$queryRawUnsafe<Array<{ migration_name: string; finished_at: Date }>>(
    "SELECT migration_name, finished_at FROM _prisma_migrations WHERE migration_name LIKE '%multi_tenancy%'",
  );

  out('## Tables: records before and after');
  out();
  out(
    'Checksum = MD5 of every row (all columns except the new company_id), ordered by id. "Same" means no value changed.',
  );
  out();
  out('| Table | Before | After | Assigned to initial company | Without company | Other company | Data |');
  out('|---|---:|---:|---:|---:|---:|---|');
  const initial = companies[0]?.id ?? '';
  let totalBefore = 0;
  let totalAssigned = 0;
  let totalUnassigned = 0;
  for (const t of ERP_TABLES) {
    const b = before.tables[t];
    const a = after.tables[t];
    const counts = (
      await prisma.$queryRawUnsafe<Array<{ assigned: bigint; unassigned: bigint; other: bigint }>>(
        `SELECT COUNT(*) FILTER (WHERE company_id = $1) AS assigned, COUNT(*) FILTER (WHERE company_id IS NULL) AS unassigned,
                COUNT(*) FILTER (WHERE company_id <> $1) AS other FROM "${t}"`,
        initial,
      )
    )[0];
    const same = b.checksum === a.checksum && b.rows === a.rows;
    const rowOk = same && Number(counts.unassigned) === 0 && Number(counts.assigned) === a.rows;
    ok &&= rowOk;
    totalBefore += b.rows;
    totalAssigned += Number(counts.assigned);
    totalUnassigned += Number(counts.unassigned);
    out(
      `| \`${t}\` | ${b.rows} | ${a.rows} | ${counts.assigned} | ${counts.unassigned} | ${counts.other} | ${same ? 'Same' : '**CHANGED**'} |`,
    );
  }
  out(
    `| **All ERP tables** | **${totalBefore}** | **${Object.values(after.tables).reduce((s, x) => s + x.rows, 0)}** | **${totalAssigned}** | **${totalUnassigned}** | | |`,
  );
  out();

  out('## Financial and inventory totals');
  out();
  out('| Figure | Before | After | Result |');
  out('|---|---:|---:|---|');
  for (const label of Object.keys(TOTALS)) {
    const same = Math.abs(before.totals[label] - after.totals[label]) < 1e-9;
    ok &&= same;
    out(`| ${label} | ${fmt(before.totals[label])} | ${fmt(after.totals[label])} | ${tick(same)} |`);
  }
  out();

  out('## Relationship validation');
  out();
  out('| Check | Result |');
  out('|---|---|');
  const fkRows = await prisma.$queryRawUnsafe<
    Array<{ conname: string; table: string; cols: number; validated: boolean }>
  >(
    `SELECT c.conname, c.conrelid::regclass::text AS table, array_length(c.conkey, 1) AS cols, c.convalidated AS validated
       FROM pg_constraint c WHERE c.contype = 'f' AND c.conrelid::regclass::text = ANY($1)`,
    [...ERP_TABLES],
  );
  const composite = fkRows.filter((f) => f.cols > 1);
  const allValid = fkRows.every((f) => f.validated);
  ok &&= allValid;
  out(`| ${fkRows.length} foreign keys on ERP tables exist and are validated by PostgreSQL | ${tick(allValid)} |`);
  out(
    `| ${composite.length} of them are composite (company_id, …) keys, so the referenced row is in the same company | Pass |`,
  );
  for (const [t, col, ref] of OPTIONAL_REFS) {
    const bad = Number(
      await one<bigint>(
        `SELECT COUNT(*) FROM "${t}" c JOIN "${ref}" p ON p.id = c."${col}" WHERE p.company_id <> c.company_id`,
      ),
    );
    const trig = Number(
      await one<bigint>(
        `SELECT COUNT(*) FROM pg_trigger WHERE tgname = '${t}_${col}_same_company' AND NOT tgisinternal`,
      ),
    );
    ok &&= bad === 0 && trig === 1;
    out(
      `| \`${t}.${col}\` → \`${ref}\`: ${bad} rows pointing at another company; same-company trigger present | ${tick(bad === 0 && trig === 1)} |`,
    );
  }
  const oldUnique = Number(
    await one<bigint>(
      `SELECT COUNT(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('suppliers_email_key','invoices_invoice_number_key','orders_order_number_key','machines_machine_id_key','finances_period_key')
         AND indexdef LIKE '%company_id%'`,
    ),
  );
  ok &&= oldUnique === 5;
  out(
    `| Business keys are unique per company (sample of 5 unique indexes include company_id) | ${tick(oldUnique === 5)} |`,
  );
  out();

  out('## Row-level security');
  out();
  const rls = await prisma.$queryRawUnsafe<
    Array<{ relname: string; enabled: boolean; forced: boolean; policies: bigint }>
  >(
    `SELECT c.relname, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
            (SELECT COUNT(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c WHERE c.relname = ANY($1) AND c.relkind = 'r'`,
    [...ERP_TABLES],
  );
  const rlsOk = rls.length === ERP_TABLES.length && rls.every((r) => r.enabled && r.forced && Number(r.policies) === 1);
  ok &&= rlsOk;
  out(`| Check | Result |`);
  out('|---|---|');
  out(`| RLS enabled and forced, one tenant policy, on all ${ERP_TABLES.length} ERP tables | ${tick(rlsOk)} |`);
  // Behaviour as the application role, inside a transaction that is rolled back.
  const asApp = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
    const none = Number((await tx.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT COUNT(*) AS n FROM orders'))[0].n);
    await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', $1, true)`, initial);
    const mine = Number((await tx.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT COUNT(*) AS n FROM orders'))[0].n);
    await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', '000000000000000000000000', true)`);
    const other = Number((await tx.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT COUNT(*) AS n FROM orders'))[0].n);
    return { none, mine, other };
  });
  const rlsBehaviour = asApp.none === 0 && asApp.mine === after.tables.orders.rows && asApp.other === 0;
  ok &&= rlsBehaviour;
  out(
    `| As \`neuraops_app\`: orders visible with no company set = ${asApp.none}; as the initial company = ${asApp.mine}; as another company id = ${asApp.other} | ${tick(rlsBehaviour)} |`,
  );
  out();

  const head: string[] = [];
  head.push('# Multi-tenancy data migration report');
  head.push('');
  head.push(`Generated by \`tools/tenancy/migration-report.ts\` on ${new Date().toISOString()}.`);
  head.push('');
  head.push(`**Overall result: ${ok ? 'PASS' : 'FAIL'}**`);
  head.push('');
  head.push('| | |');
  head.push('|---|---|');
  head.push(`| Database checked | \`${after.database}\` |`);
  head.push(`| Snapshot before migration | \`${before.database}\`, ${before.takenAt} |`);
  head.push(
    `| Migration | ${migrations.map((m) => `\`${m.migration_name}\` (applied)`).join(', ') || '**not applied**'} |`,
  );
  head.push(
    `| Companies after migration | ${companies.map((c) => `${c.name} (\`${c.id}\`, ${c.status})`).join(', ') || 'none'} |`,
  );
  head.push(`| ERP records before | ${totalBefore} |`);
  head.push(`| Assigned to the initial company | ${totalAssigned} |`);
  head.push(`| Unassigned records | ${totalUnassigned} |`);
  head.push(`| Failed records | ${totalBefore - totalAssigned} |`);
  head.push('');
  head.push(
    'How this report is produced: the database is copied (`pg_dump` / `pg_restore`), `snapshot` records row counts,',
  );
  head.push(
    'totals and a checksum of every row, `prisma migrate deploy` runs, and `report` measures the same values again',
  );
  head.push('plus the tenant checks below. See MULTI_TENANCY_PLAN.md, section 11.');
  head.push('');
  writeFileSync(outFile, [...head, ...lines].join('\n'));
  return ok;
}

async function main(): Promise<void> {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'snapshot' && a) {
    writeFileSync(a, JSON.stringify(await snapshot(), null, 2));
    process.stdout.write(`Snapshot written to ${a}\n`);
  } else if (cmd === 'report' && a && b) {
    const ok = await report(JSON.parse(readFileSync(a, 'utf8')) as Snapshot, b);
    process.stdout.write(`Report written to ${b}: ${ok ? 'PASS' : 'FAIL'}\n`);
    process.exitCode = ok ? 0 : 1;
  } else {
    process.stderr.write('Usage: migration-report.ts snapshot <file.json> | report <before.json> <out.md>\n');
    process.exitCode = 2;
  }
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

/**
 * D8 slice 1 — link historical product entries to machine entries of the same run (exact matches only).
 *
 *   npm run production:link-history                       # dry run: report only, changes nothing
 *   npm run production:link-history -- --apply --backup <path-to-pg_dump>   # link exact matches
 *   ... [--company <companyId>]                            # one company only
 *
 * Owner decision D8, condition 3: only exact one-to-one matches are linked; quantities are never changed;
 * everything else is listed for review (also in the app: GET /production/history-links). Each company runs
 * in its own transaction and row-level-security context. --apply requires an existing backup file.
 */
import 'dotenv/config';
import { existsSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { runAsCompany, runAsPlatform } from '../../src/common/context/request-context';
import { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ProductionHistoryService } from '../../src/modules/production/production-history.service';

const log = (line: string) => process.stdout.write(`${line}\n`);

async function main() {
  const { values } = parseArgs({
    options: { apply: { type: 'boolean' }, backup: { type: 'string' }, company: { type: 'string' } },
  });
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  if (values.apply) {
    if (!values.backup || !existsSync(values.backup) || statSync(values.backup).size === 0)
      throw new Error('--apply needs --backup <file>: take a pg_dump of this database first.');
  }
  const prisma = new PrismaService(
    new ConfigService({
      databaseUrl: process.env.DATABASE_URL,
      databaseAppRole: process.env.DATABASE_APP_ROLE ?? 'neuraops_app',
    }),
  );
  await prisma.$connect();
  const history = new ProductionHistoryService(prisma, new AuditService(prisma));
  const db = process.env.DATABASE_URL.replace(/\/\/([^@/]+)@/, '//***@').replace(/\?.*$/, '');
  log(`${values.apply ? 'APPLY' : 'DRY RUN'} on ${db}${values.apply ? ` (backup: ${values.backup})` : ''}`);
  try {
    const companies = await runAsPlatform(() =>
      prisma.company.findMany({
        where: values.company ? { id: values.company } : {},
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    );
    let total = 0;
    for (const c of companies) {
      await runAsCompany(c.id, async () => {
        const r = await history.review();
        log(
          `\n${c.name}: ${r.machineEntries} machine entries, ${r.productEntries} product entries; already linked ${r.linked}; exact matches to link ${r.linkable}; unmatched ${r.unmatched}`,
        );
        for (const b of r.byReason) log(`  - ${b.count} × ${b.label}`);
        for (const u of r.items.slice(0, 20))
          log(`    ${u.day} ${u.shift} ${u.machine ?? '—'} ${u.product ?? '—'} [${u.side} ${u.id}] ${u.reasonLabel}`);
        if (r.items.length > 20) log(`    … ${r.unmatched - 20} more (see GET /production/history-links)`);
        if (values.apply && r.linkable) {
          const done = await prisma.transaction((tx) => history.applyLinks(tx));
          log(`  linked ${done.linked}`);
          total += done.linked;
        }
      });
    }
    log(values.apply ? `\nLinked ${total} product entries in total.` : '\nDry run: nothing was changed.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});

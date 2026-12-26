/**
 * Import of the first NeuraOps version's MongoDB data (standalone; not part of the API runtime).
 *
 *   npm run migrate:mongo -- [--mongo-uri <uri>] [--database-url <url>] [--batch-size 200]
 *                            [--dry-run] [--skip-verify] [--report <path>]
 *
 * Reads every collection (read-only), upserts into the current database layout by original _id (safe to re-run),
 * archives collections the app no longer uses, verifies the result and writes a Markdown report.
 * Exits with code 1 if any document failed or verification did not pass.
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MongoClient } from 'mongodb';
import { ConfigService } from '@nestjs/config';
import { runAsCompany } from '../../src/common/context/request-context';
import { PrismaService } from '../../src/database/prisma.service';
import { migrate } from './migrate';
import { renderReport } from './report';
import { verify } from './verify';

/** Strip credentials from a connection string before printing it. */
const redact = (uri: string) => uri.replace(/\/\/([^@/]+)@/, '//***@').replace(/\?.*$/, '');

const sameDatabase = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((uri) => new MongoClient(uri).options);
  const hosts = new Set(y.hosts.map(String));
  return x.dbName === y.dbName && x.hosts.some((h) => hosts.has(String(h)));
};

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'mongo-uri': { type: 'string' },
      'database-url': { type: 'string' },
      'batch-size': { type: 'string', default: '200' },
      // Since multi-tenancy, every ERP row belongs to a company. Defaults to the initial company.
      'company-id': { type: 'string', default: '000000000000000000000001' },
      'dry-run': { type: 'boolean', default: false },
      'skip-verify': { type: 'boolean', default: false },
      report: { type: 'string', default: resolve(__dirname, '../../../LEGACY_DATA_IMPORT_REPORT.md') },
    },
  });
  const mongoUri = values['mongo-uri'] ?? process.env.MONGO_URI;
  const databaseUrl = values['database-url'] ?? process.env.DATABASE_URL;
  if (!mongoUri) throw new Error('Set MONGO_URI or pass --mongo-uri');
  if (!databaseUrl) throw new Error('Set DATABASE_URL or pass --database-url');
  const batchSize = Math.max(1, parseInt(values['batch-size'] ?? '200', 10) || 200);
  const dryRun = values['dry-run'] ?? false;

  const log = (line: string) => process.stdout.write(`${line}\n`);
  const startedAt = new Date();
  const mongo = new MongoClient(mongoUri, { readPreference: 'primary' });
  const companyId = values['company-id'] ?? '000000000000000000000001';
  if (!/^[a-f0-9]{24}$/.test(companyId)) throw new Error('--company-id must be a 24-character hex id');
  const prisma = new PrismaService(new ConfigService({ databaseUrl }));

  try {
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
    if (!company) throw new Error(`Company ${companyId} does not exist. Create it first (npm run tenancy:bootstrap).`);
    await mongo.connect();
    const db = mongo.db();
    // The old and new layouts use some of the same collection names.
    if (sameDatabase(mongoUri, databaseUrl))
      throw new Error('The source and the target are the same database. Migrate into a new one.');
    log(`Source: ${redact(mongoUri)} (database "${db.databaseName}")`);
    log(`Target: ${redact(databaseUrl)}${dryRun ? '  [dry run — no writes]' : ''}\n`);

    // Every migrated record belongs to this company.
    const result = await runAsCompany(companyId, () => migrate(db, prisma, { batchSize, dryRun, log }));
    const verification =
      dryRun || values['skip-verify']
        ? null
        : await runAsCompany(companyId, () => verify(db, prisma, result.failures, result.warnings));

    const report = renderReport(
      {
        startedAt,
        finishedAt: new Date(),
        source: `${redact(mongoUri)} / ${db.databaseName}`,
        target: redact(databaseUrl),
        dryRun,
        batchSize,
      },
      result,
      verification,
    );
    writeFileSync(values.report, report);
    log(`\nReport written to ${values.report}`);
    log(
      `Failures: ${result.failures.length}, warnings: ${result.warnings.length}, verification: ${verification ? (verification.passed ? 'PASSED' : 'NOT PASSED') : 'NOT VERIFIED'}`,
    );
    return result.failures.length || (verification && !verification.passed) ? 1 : 0;
  } finally {
    await mongo.close();
    await prisma.$disconnect();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    process.stderr.write(`Migration aborted: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });

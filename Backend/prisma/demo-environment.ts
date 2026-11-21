/**
 * A complete test environment on an EMPTY database: a Super Admin, two onboarded companies with their
 * employees, and about three months of realistic plant activity, all produced by the application's own
 * services (see prisma/demo/simulate.ts).
 *
 *   npm run demo:environment -- --yes --password '<company users>' --super-admin-password '<super admin>'
 *     [--super-admin-email superadmin@neuraops.example] [--super-admin-name "NeuraOps Admin"]
 *
 * Refuses to run on a database that already has users or companies — create a fresh database, apply the
 * migrations (`npx prisma migrate deploy`) and point DATABASE_URL at it. No emails are sent.
 *
 * Companies:
 *   Shivneri Polypack Pvt Ltd (Pune)            PET preforms, caps and bottles; all modules
 *   Rajhans Closures & Containers LLP (Vapi)    paint containers and closures; finance module pending approval
 */
import './demo/clock'; // must be first: it installs the virtual clock before Prisma loads
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { passwordProblem } from '../src/common/auth/secrets';
import { runAsCompany, runAsPlatform } from '../src/common/context/request-context';
import { PrismaService } from '../src/database/prisma.service';
import { realClock } from './demo/clock';
import { pune } from './demo/plant-pune';
import { Platform } from './demo/platform';
import { vapi } from './demo/plant-vapi';
import { OperationsPlayer } from './demo/operations';
import { simulate } from './demo/simulate';

const log = (line: string) => process.stdout.write(`${line}\n`);

/** First simulated day (≈ three months ago). */
const START = -92;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      yes: { type: 'boolean' },
      password: { type: 'string' },
      'super-admin-email': { type: 'string', default: 'superadmin@neuraops.example' },
      'super-admin-name': { type: 'string', default: 'NeuraOps Admin' },
      'super-admin-password': { type: 'string' },
    },
  });
  const password = values.password ?? '';
  const saPassword = values['super-admin-password'] ?? '';
  if (!values.yes || !password || !saPassword) {
    log('Usage: npm run demo:environment -- --yes --password <pw> --super-admin-password <pw>');
    log('Runs only on an empty, migrated database. See the header of prisma/demo-environment.ts.');
    process.exitCode = 2;
    return;
  }
  for (const [label, pw, email] of [
    ['--password', password, pune.employees[0].email],
    ['--super-admin-password', saPassword, values['super-admin-email']],
  ] as const) {
    const problem = passwordProblem(pw, email);
    if (problem) throw new Error(`${label}: ${problem}`);
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  const prisma = new PrismaService(
    new ConfigService({
      databaseUrl: process.env.DATABASE_URL,
      databaseAppRole: process.env.DATABASE_APP_ROLE ?? 'neuraops_app',
    }),
  );
  await prisma.$connect();
  try {
    log(`Database: ${process.env.DATABASE_URL.replace(/\/\/([^@/]+)@/, '//***@').replace(/\?.*$/, '')}`);
    const [users, companies] = await runAsPlatform(() => Promise.all([prisma.user.count(), prisma.company.count()]));
    if (users || companies) {
      throw new Error(
        `This database already has ${users} users and ${companies} companies. The demo environment only loads into an empty database.`,
      );
    }

    const platform = new Platform(prisma);
    await platform.syncCatalog();
    await runAsPlatform(() =>
      platform.createSuperAdmin(values['super-admin-email'], values['super-admin-name'], saPassword, -111),
    );
    log(`Super Admin: ${values['super-admin-email']}`);

    for (const profile of [pune, vapi]) {
      const t0 = performance.now();
      log(`${profile.company.name}`);
      const company = await runAsPlatform(() => platform.onboard(profile, password));
      const oi = profile.operations ? new OperationsPlayer(prisma, profile, company, profile.operations) : null;
      await runAsCompany(company.companyId, () =>
        simulate(prisma, profile, company, START, log, oi ? (d) => oi.morning(d) : undefined),
      );
      if (oi) {
        const s = oi.stats;
        log(
          `  Operations Intelligence: ${s.scans} detection runs, ${s.problems} problems raised, ${s.validated} validated, ${s.dismissed} dismissed, ${s.projects} improvement projects`,
        );
      }
      await runAsPlatform(() => platform.lateEvents(profile, company));
      await runAsPlatform(() => platform.lastLogins(company, profile));
      realClock();
      log(`  done in ${Math.round((performance.now() - t0) / 1000)} s`);
    }
    await runAsPlatform(() => platform.superAdminLastLogin());
    realClock();

    log('\nAccounts');
    log(`  Super Admin   ${values['super-admin-email']}   (sign in at /super-admin/login)`);
    for (const p of [pune, vapi]) {
      log(`  ${p.company.name}   (sign in at /login)`);
      for (const e of p.employees) {
        log(
          `    ${e.email.padEnd(32)} ${e.role.padEnd(20)} ${e.jobTitle}${e.leftDay !== undefined ? '  [deactivated]' : ''}`,
        );
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
  process.exitCode = 1;
});

/**
 * First-time setup after the multi-tenancy migration. Uses the application's own services, so emails go
 * through Resend (or Backend/.dev-mailbox/ in development without RESEND_API_KEY).
 *
 * 1. Create the first Super Admin (they get an email to confirm the address and set a password):
 *      npm run tenancy:bootstrap -- --super-admin-email you@example.com --super-admin-name "Your Name"
 *
 * 2. Name the company created for the existing data and invite its first Company Admin:
 *      npm run tenancy:bootstrap -- --company 000000000000000000000001 --company-name "Acme Plastics" \
 *        --company-email office@acme.example --admin-email owner@acme.example --admin-name "Owner Name"
 *
 * Both steps can be combined in one call. Safe to re-run: existing accounts are reported, not duplicated.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { runAsPlatform } from '../../src/common/context/request-context';
import { configuration, validateEnv, type AppConfig } from '../../src/config/configuration';
import { PrismaService } from '../../src/database/prisma.service';
import { AccessService } from '../../src/modules/access/access.service';
import { ensureSystemRoles } from '../../src/modules/access/roles';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthService, normalizeEmail } from '../../src/modules/auth/auth.service';
import { EmailService } from '../../src/modules/email/email.service';
import { createEmailTransport } from '../../src/modules/email/email.transport';
import { InvitationsService } from '../../src/modules/invitations/invitations.service';

const out = (line: string) => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'super-admin-email': { type: 'string' },
      'super-admin-name': { type: 'string' },
      company: { type: 'string' },
      'company-name': { type: 'string' },
      'company-email': { type: 'string' },
      'admin-email': { type: 'string' },
      'admin-name': { type: 'string' },
    },
  });
  if (!values['super-admin-email'] && !values.company) {
    out('Nothing to do. Pass --super-admin-email/--super-admin-name and/or --company/--admin-email/--admin-name.');
    out('See the header of tools/tenancy/bootstrap.ts.');
    process.exitCode = 2;
    return;
  }

  validateEnv(process.env);
  const cfg = configuration();
  const config = new ConfigService<AppConfig, true>(cfg);
  // Explicit wiring (like the seed): the same services the API uses, without booting HTTP.
  const prisma = new PrismaService(config);
  await prisma.$connect();
  try {
    const audit = new AuditService(prisma);
    const email = new EmailService(prisma, config, createEmailTransport(cfg.email, cfg.nodeEnv));
    const auth = new AuthService(
      prisma,
      new JwtService({ secret: cfg.auth.accessSecret }),
      new AccessService(prisma),
      audit,
      email,
      config,
    );
    const invitations = new InvitationsService(prisma, email, audit, config);

    await runAsPlatform(async () => {
      if (values['super-admin-email']) {
        const email = normalizeEmail(values['super-admin-email']);
        const name = values['super-admin-name']?.trim();
        if (!name) throw new Error('--super-admin-name is required');
        const existing = await prisma.user.findUnique({ where: { email } });
        if (existing) {
          out(
            `Super Admin: ${email} already has an account (${existing.isSuperAdmin ? 'Super Admin' : 'company user'}); nothing changed.`,
          );
        } else {
          const user = await prisma.user.create({ data: { email, name, isSuperAdmin: true, status: 'PENDING' } });
          await audit.record({
            action: 'platform.admin_added',
            entityType: 'user',
            entityId: user.id,
            metadata: { email, via: 'bootstrap' },
          });
          await auth.sendVerification(user);
          out(
            `Super Admin: ${email} created. They must open the emailed link to confirm the address and set a password.`,
          );
        }
      }

      if (values.company) {
        const company = await prisma.company.findUnique({ where: { id: values.company } });
        if (!company) throw new Error(`Company ${values.company} does not exist`);
        const data = {
          ...(values['company-name'] ? { name: values['company-name'].trim() } : {}),
          ...(values['company-email'] ? { email: normalizeEmail(values['company-email']) } : {}),
        };
        if (Object.keys(data).length) {
          await prisma.company.update({ where: { id: company.id }, data });
          out(`Company ${company.id}: updated ${Object.keys(data).join(', ')}.`);
        }
        const roles = await prisma.$transaction((tx) => ensureSystemRoles(tx, company.id));
        if (values['admin-email']) {
          const name = values['admin-name']?.trim();
          if (!name) throw new Error('--admin-name is required with --admin-email');
          const view = await invitations.create({
            kind: 'COMPANY_ADMIN',
            companyId: company.id,
            email: values['admin-email'],
            name,
            roleId: roles.COMPANY_ADMIN,
            invitedBy: null,
          });
          out(
            `Company Admin: invitation to ${view.email} saved (expires ${view.expiresAt.toISOString()}); email ${view.delivery?.status ?? 'not sent'}.`,
          );
          if (view.delivery?.status === 'FAILED')
            out(`  Email error: ${view.delivery.lastError}. Resend it from the Super Admin portal.`);
        }
      }
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = 1;
});

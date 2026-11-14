import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';
import type { EmailTemplate } from '../email/email.constants';
import { EmailService } from '../email/email.service';
import type { TemplateData } from '../email/email.templates';

/** Notification emails to a company's admins or to every Super Admin. One email per recipient. */
@Injectable()
export class NotifyService {
  readonly appUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.appUrl = config.get('appUrl', { infer: true });
  }

  async companyAdmins(companyId: string, template: EmailTemplate, data: TemplateData, key: string): Promise<void> {
    const admins = await this.prisma.companyMembership.findMany({
      where: { companyId, status: 'ACTIVE', role: { key: 'COMPANY_ADMIN' }, user: { status: 'ACTIVE' } },
      select: { user: { select: { id: true, email: true, name: true } } },
    });
    for (const { user } of admins) {
      await this.email.send({
        template,
        to: user.email,
        data: { ...data, recipientName: user.name },
        dedupeKey: `${key}:${user.id}`,
        companyId,
      });
    }
  }

  async superAdmins(template: EmailTemplate, data: TemplateData, key: string, companyId?: string): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { isSuperAdmin: true, status: 'ACTIVE', emailVerifiedAt: { not: null } },
      select: { id: true, email: true, name: true },
    });
    for (const user of admins) {
      await this.email.send({
        template,
        to: user.email,
        data: { ...data, recipientName: user.name },
        dedupeKey: `${key}:${user.id}`,
        companyId: companyId ?? null,
      });
    }
  }
}

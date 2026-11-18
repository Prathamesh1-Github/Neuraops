import { HttpStatus, Injectable } from '@nestjs/common';
import { BadRequestError, CodedError, NotFoundError } from '../../common/errors/app-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Company, CompanyStatus } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotifyService } from './notify.service';

export type CompanyAction = 'activate' | 'suspend' | 'reactivate' | 'archive' | 'unarchive';

/**
 * Company status machine:
 *
 *   INVITED ──admin accepts──▶ ONBOARDING ──onboarding complete + a module approved──▶ ACTIVE
 *   ACTIVE ⇄ SUSPENDED (suspend / reactivate)        any ──archive──▶ ARCHIVED ──unarchive──▶ SUSPENDED
 *
 * Suspension and archiving block every sign-in and API call of the company immediately; no data is deleted.
 */
export const COMPANY_TRANSITIONS: Record<CompanyAction, { from: CompanyStatus[]; reasonRequired: boolean }> = {
  activate: { from: ['ONBOARDING'], reasonRequired: false },
  suspend: { from: ['ACTIVE', 'ONBOARDING'], reasonRequired: true },
  reactivate: { from: ['SUSPENDED'], reasonRequired: false },
  archive: { from: ['INVITED', 'ONBOARDING', 'ACTIVE', 'SUSPENDED'], reasonRequired: true },
  unarchive: { from: ['ARCHIVED'], reasonRequired: false },
};

/** Profile fields a company must fill before onboarding can be completed. */
export const REQUIRED_PROFILE_FIELDS = ['legalName', 'phone', 'address', 'city', 'state', 'postalCode'] as const;

export function missingProfileFields(c: Pick<Company, (typeof REQUIRED_PROFILE_FIELDS)[number]>): string[] {
  return REQUIRED_PROFILE_FIELDS.filter((f) => !String(c[f] ?? '').trim());
}

@Injectable()
export class CompanyLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
  ) {}

  private async approvedModules(companyId: string): Promise<number> {
    return this.prisma.companyModule.count({ where: { companyId, status: 'APPROVED', module: { isCore: false } } });
  }

  async change(companyId: string, action: CompanyAction, reason: string | null): Promise<Company> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundError('Company not found');
    const t = COMPANY_TRANSITIONS[action];
    if (!t.from.includes(company.status)) {
      throw new CodedError(
        HttpStatus.CONFLICT,
        `A company that is ${company.status.toLowerCase()} cannot be ${action}d.`,
        'INVALID_TRANSITION',
      );
    }
    if (t.reasonRequired && !reason?.trim())
      throw new BadRequestError('Give a reason', { reason: 'Reason is required' });
    let to: CompanyStatus;
    switch (action) {
      case 'activate':
        if (!company.onboardingCompletedAt) {
          throw new CodedError(
            HttpStatus.CONFLICT,
            'The Company Admin has not completed onboarding yet.',
            'ONBOARDING_INCOMPLETE',
          );
        }
        if (!(await this.approvedModules(companyId))) {
          throw new CodedError(
            HttpStatus.CONFLICT,
            'Approve at least one module before activating the company.',
            'ONBOARDING_INCOMPLETE',
          );
        }
        to = 'ACTIVE';
        break;
      case 'suspend':
        to = 'SUSPENDED';
        break;
      case 'reactivate':
        to = company.onboardingCompletedAt ? 'ACTIVE' : 'ONBOARDING';
        break;
      case 'archive':
        to = 'ARCHIVED';
        break;
      case 'unarchive':
        to = 'SUSPENDED';
        break;
    }
    const updated = await this.prisma.transaction(async (tx) => {
      // Only if the status is still the one checked above: two Super Admins acting at once
      // (e.g. suspend and archive) must not both pass the transition check.
      const { count } = await tx.company.updateMany({
        where: { id: companyId, status: company.status },
        data: {
          status: to,
          statusReason: reason?.trim() || null,
          ...(to === 'ACTIVE' ? { activatedAt: company.activatedAt ?? new Date(), suspendedAt: null } : {}),
          ...(to === 'SUSPENDED' ? { suspendedAt: new Date() } : {}),
          ...(to === 'ARCHIVED' ? { archivedAt: new Date() } : {}),
        },
      });
      if (!count) {
        throw new CodedError(
          HttpStatus.CONFLICT,
          'The company status changed while you were working. Reload and try again.',
          'INVALID_TRANSITION',
        );
      }
      const row = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
      if (to === 'ARCHIVED') {
        await tx.invitation.updateMany({
          where: { companyId, status: 'PENDING' },
          data: { status: 'REVOKED', revokedAt: new Date() },
        });
      }
      await this.audit.record(
        {
          action: `company.${action}`,
          entityType: 'company',
          entityId: companyId,
          companyId,
          metadata: { from: company.status, to, reason: reason ?? undefined },
        },
        tx,
      );
      return row;
    });
    if (to === 'ACTIVE') await this.sendActivated(updated);
    if (to === 'SUSPENDED' && action === 'suspend') {
      await this.notify.companyAdmins(
        companyId,
        'company-suspended',
        { companyName: company.name, reason: reason ?? undefined },
        `company-suspended:${companyId}:${Date.now()}`,
      );
    }
    return updated;
  }

  /** ONBOARDING → ACTIVE once onboarding is complete and at least one module is approved. */
  async activateIfReady(companyId: string): Promise<boolean> {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company || company.status !== 'ONBOARDING' || !company.onboardingCompletedAt) return false;
    if (!(await this.approvedModules(companyId))) return false;
    const { count } = await this.prisma.company.updateMany({
      where: { id: companyId, status: 'ONBOARDING' },
      data: { status: 'ACTIVE', activatedAt: new Date() },
    });
    if (!count) return false;
    await this.audit.record({
      action: 'company.activated',
      entityType: 'company',
      entityId: companyId,
      companyId,
      metadata: { automatic: true },
    });
    await this.sendActivated(company);
    return true;
  }

  private async sendActivated(company: Company): Promise<void> {
    await this.notify.companyAdmins(
      company.id,
      'company-activated',
      { companyName: company.name, actionUrl: `${this.notify.appUrl}/dashboard` },
      `company-activated:${company.id}:${Date.now()}`,
    );
  }
}

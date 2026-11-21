import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { PlatformOnly } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { PrismaService } from '../../database/prisma.service';
import { MODULE_KEYS, type ModuleKey } from '../access/catalog';
import { queryAudit } from '../audit/audit-query';
import { CompanyProfileDto } from '../company-admin/company-admin.dto';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { InvitationsService } from '../invitations/invitations.service';
import {
  AuditPlatformQueryDto,
  CompanyListQueryDto,
  CompanyModuleChangeDto,
  CompanyStatusDto,
  ProductionRecordingModeDto,
  CreateCompanyDto,
  DecideRequestsDto,
  EmailQueryDto,
  InvitationQueryDto,
  InviteAdminDto,
  ModuleRequestQueryDto,
  UpdateModuleDto,
} from './platform.dto';
import { PlatformService } from './platform.service';
import { BadRequestError } from '../../common/errors/app-errors';

const PAGE = { description: '{ items, total, page, pageSize }' };
const moduleKey = (key: string): ModuleKey => {
  if (!(MODULE_KEYS as string[]).includes(key)) throw new BadRequestError(`Unknown module "${key}"`);
  return key as ModuleKey;
};

/** Super Admin portal API (`/platform/...`). Every route requires a Super Admin session. */
@ApiTags('Platform (Super Admin)')
@PlatformOnly()
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly entitlements: EntitlementsService,
    private readonly invitations: InvitationsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('dashboard')
  @ApiOp('Platform metrics and charts', 'Counts and monthly series from the database (no operational company data).')
  dashboard() {
    return this.platform.dashboard();
  }

  // ───────────── Companies ─────────────

  @Get('companies')
  @ApiOp('List companies', 'Search (name, legal name, email, GSTIN, city), status filter, sort and pagination.')
  @ApiOkResponse(PAGE)
  companies(@Query() q: CompanyListQueryDto) {
    return this.platform.companies(q);
  }

  @Post('companies')
  @ApiOp(
    'Create a company and invite its Company Admin',
    'The company starts as INVITED with the system roles. The invitation is saved, then emailed through Resend; ' +
      'its delivery status is returned. The company becomes ONBOARDING when the admin accepts.',
  )
  @ApiValidationErrors()
  createCompany(@Session() s: AuthSession, @Body() dto: CreateCompanyDto) {
    return this.platform.createCompany(s, dto);
  }

  @Get('companies/:id')
  @ApiOp('Company details', 'Profile, admins, employee counts, module summary and onboarding state.')
  @ApiIdParam()
  @ApiNotFound('Company')
  company(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.company(id);
  }

  @Put('companies/:id')
  @ApiOp('Edit a company profile')
  @ApiIdParam()
  @ApiValidationErrors()
  updateCompany(@Param('id', ObjectIdPipe) id: string, @Body() dto: CompanyProfileDto) {
    return this.platform.updateCompany(id, dto);
  }

  @Post('companies/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Change company status',
    'activate (ONBOARDING → ACTIVE, needs completed onboarding and an approved module), suspend, reactivate, archive, unarchive. ' +
      'Suspending or archiving blocks the company’s sign-ins and API calls immediately; no data is deleted. 409 INVALID_TRANSITION otherwise.',
  )
  @ApiIdParam()
  @ApiValidationErrors()
  changeStatus(@Param('id', ObjectIdPipe) id: string, @Body() dto: CompanyStatusDto) {
    return this.platform.changeStatus(id, dto.action, dto.reason);
  }

  @Get('companies/:id/production-recording-mode')
  @ApiOp(
    'Production recording mode and its change history (D8 rollout)',
    'Current mode and every audited change (previous mode, new mode, who, when, reason). No company production data.',
  )
  @ApiIdParam()
  @ApiNotFound('Company')
  productionRecordingMode(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.productionRecordingMode(id);
  }

  @Post('companies/:id/production-recording-mode')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Change the production recording mode (D8 rollout)',
    'legacy ⇄ pilot, with a reason; audited. Moving to unified needs the pilot verification (not available yet). Returns only the mode — no company production data.',
  )
  @ApiIdParam()
  @ApiValidationErrors()
  setProductionRecordingMode(@Param('id', ObjectIdPipe) id: string, @Body() dto: ProductionRecordingModeDto) {
    return this.platform.setProductionRecordingMode(id, dto.mode, dto.reason);
  }

  @Get('companies/:id/employees')
  @ApiOp('Employees of a company', 'Names, roles and status only.')
  @ApiIdParam()
  companyEmployees(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.companyEmployees(id);
  }

  @Get('companies/:id/invitations')
  @ApiOp('Invitations of a company')
  @ApiIdParam()
  companyInvitations(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.companyInvitations(id);
  }

  @Post('companies/:id/invitations')
  @ApiOp('Invite another Company Admin')
  @ApiIdParam()
  @ApiValidationErrors()
  inviteAdmin(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: InviteAdminDto) {
    return this.platform.inviteCompanyAdmin(s, id, dto.name, dto.email);
  }

  @Get('companies/:id/modules')
  @ApiOp('Every module and this company’s entitlement', 'Status, dependencies, blocked-by and pending requests.')
  @ApiIdParam()
  companyModules(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.companyModules(id);
  }

  @Post('companies/:id/modules/:key')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Grant, suspend, restore or revoke a module for a company',
    'Grant needs the module’s dependencies approved (409 DEPENDENCY_MISSING). Suspending or revoking a module that others ' +
      'depend on does not change them; they are returned in `blockedDependants`.',
  )
  @ApiIdParam()
  @ApiParam({ name: 'key', enum: MODULE_KEYS })
  @ApiValidationErrors()
  changeModule(@Param('id', ObjectIdPipe) id: string, @Param('key') key: string, @Body() dto: CompanyModuleChangeDto) {
    return this.entitlements.change(id, moduleKey(key), dto.action, dto.reason ?? null);
  }

  @Get('companies/:id/module-history')
  @ApiOp('Entitlement history of a company (append-only)')
  @ApiIdParam()
  moduleHistory(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.moduleHistory(id);
  }

  // ───────────── Module catalogue & requests ─────────────

  @Get('modules')
  @ApiOp('Module catalogue', 'With the number of companies per entitlement status.')
  modules() {
    return this.platform.modules();
  }

  @Patch('modules/:key')
  @ApiOp(
    'Activate, deactivate, show or hide a catalogue module',
    'Deactivating makes it unusable for every company; entitlements are kept.',
  )
  @ApiParam({ name: 'key', enum: MODULE_KEYS })
  updateModule(@Param('key') key: string, @Body() dto: UpdateModuleDto) {
    return this.platform.updateModule(moduleKey(key), dto);
  }

  @Get('module-requests')
  @ApiOp('Module requests', 'Filter by status, company, module; search by company name. Includes the internal note.')
  @ApiOkResponse(PAGE)
  moduleRequests(@Query() q: ModuleRequestQueryDto) {
    return this.platform.moduleRequests(q);
  }

  @Post('module-requests/decide')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Approve or reject module requests (bulk)',
    'Approval checks dependencies against everything approved in the same call. Rejection needs `decisionNote` (the reason). ' +
      'Company Admins are emailed; an onboarding company becomes ACTIVE with its first approved module.',
  )
  @ApiValidationErrors()
  decide(@Body() dto: DecideRequestsDto) {
    return this.entitlements.decide(dto.requestIds, dto.decision, dto.decisionNote ?? null, dto.internalNote ?? null);
  }

  // ───────────── Invitations ─────────────

  @Get('invitations')
  @ApiOp('All invitations', 'Filter by state (PENDING, ACCEPTED, REVOKED, EXPIRED) and kind.')
  @ApiOkResponse(PAGE)
  invitationList(@Query() q: InvitationQueryDto) {
    return this.platform.invitationList(q);
  }

  @Post('invitations/:id/resend')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Resend an invitation (new link and expiry)')
  @ApiIdParam()
  resendInvitation(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.invitations.resend(id, null, { id: s.userId, name: s.name });
  }

  @Post('invitations/:id/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Revoke a pending invitation')
  @ApiIdParam()
  revokeInvitation(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.invitations.revoke(id, null, { id: s.userId });
  }

  // ───────────── Super Admins ─────────────

  @Get('admins')
  @ApiOp('Super Admin accounts')
  admins() {
    return this.platform.admins();
  }

  @Post('admins')
  @ApiOp('Add a Super Admin', 'They receive an email to confirm the address and set a password.')
  @ApiValidationErrors()
  addAdmin(@Body() dto: InviteAdminDto) {
    return this.platform.addAdmin(dto.name, dto.email);
  }

  @Post('admins/:id/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Suspend a Super Admin', 'Not yourself; at least one must stay active. Signs them out everywhere.')
  @ApiIdParam()
  suspendAdmin(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.platform.setAdminActive(s, id, false);
  }

  @Post('admins/:id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Reactivate a Super Admin')
  @ApiIdParam()
  activateAdmin(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.platform.setAdminActive(s, id, true);
  }

  // ───────────── Emails & audit ─────────────

  @Get('emails')
  @ApiOp('Email outbox', 'SENT = accepted by Resend; DELIVERED/BOUNCED/COMPLAINED come from Resend webhooks.')
  @ApiOkResponse(PAGE)
  emails(@Query() q: EmailQueryDto) {
    return this.platform.emails(q);
  }

  @Post('emails/:id/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Retry a failed notification email', 'Emails with one-time links cannot be retried; re-issue them instead.')
  @ApiIdParam()
  retryEmail(@Param('id', ObjectIdPipe) id: string) {
    return this.platform.retryEmail(id);
  }

  @Get('audit-logs')
  @ApiOp('Platform audit log', 'Every company’s administrative events and platform events.')
  @ApiOkResponse(PAGE)
  auditLogs(@Query() q: AuditPlatformQueryDto) {
    return queryAudit(this.prisma, q);
  }
}

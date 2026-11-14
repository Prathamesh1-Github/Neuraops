import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AllowDuringOnboarding, RequirePermission } from '../../common/auth/access.decorators';
import { companyOf, Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { PrismaService } from '../../database/prisma.service';
import { queryAudit } from '../audit/audit-query';
import {
  AuditQueryDto,
  CompanySettingsDto,
  InviteEmployeeDto,
  ModuleRequestDto,
  RoleDto,
  UpdateEmployeeDto,
} from './company-admin.dto';
import { CompanyAdminService } from './company-admin.service';

/**
 * Company administration (`/company/...`). The company is always the signed-in user's; ids in the path
 * that belong to another company answer 404. Available while the company is onboarding.
 */
@ApiTags('Company administration')
@AllowDuringOnboarding()
@Controller('company')
export class CompanyAdminController {
  constructor(
    private readonly svc: CompanyAdminService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @RequirePermission('settings.view')
  @ApiOp('Company profile and settings')
  settings(@Session() s: AuthSession) {
    return this.svc.getSettings(companyOf(s));
  }

  @Put()
  @RequirePermission('settings.edit')
  @ApiOp(
    'Update company profile and settings',
    'Only provided fields change. GSTIN, PAN, logo and invoice prefix are validated.',
  )
  @ApiValidationErrors()
  updateSettings(@Session() s: AuthSession, @Body() dto: CompanySettingsDto) {
    return this.svc.updateSettings(companyOf(s), dto);
  }

  @Get('onboarding')
  @RequirePermission('settings.view')
  @ApiOp('Onboarding checklist')
  onboarding(@Session() s: AuthSession) {
    return this.svc.onboarding(companyOf(s));
  }

  @Post('onboarding/complete')
  @RequirePermission('settings.edit')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Finish onboarding',
    'Needs the profile complete and at least one module requested. The company becomes ACTIVE as soon as a module is approved.',
  )
  @ApiValidationErrors()
  completeOnboarding(@Session() s: AuthSession) {
    return this.svc.completeOnboarding(companyOf(s));
  }

  // ───────────── Modules ─────────────

  @Get('modules')
  @RequirePermission('settings.modules')
  @ApiOp(
    'Module catalogue with this company’s status',
    'Status, dependencies, what blocks a module, and any pending request.',
  )
  modules(@Session() s: AuthSession) {
    return this.svc.modules(companyOf(s));
  }

  @Get('module-requests')
  @RequirePermission('settings.modules')
  @ApiOp('Module request history of the company')
  moduleRequests(@Session() s: AuthSession) {
    return this.svc.moduleRequests(companyOf(s));
  }

  @Post('module-requests')
  @RequirePermission('settings.modules')
  @ApiOp(
    'Request modules',
    'Allowed from NOT_REQUESTED, REJECTED or REVOKED. Dependencies must be approved, pending, or requested together ' +
      '(400 DEPENDENCY_MISSING). Super Admins are notified by email.',
  )
  @ApiValidationErrors()
  requestModules(@Session() s: AuthSession, @Body() dto: ModuleRequestDto) {
    return this.svc.requestModules(s, dto.moduleKeys, dto.reason);
  }

  @Post('module-requests/:id/cancel')
  @RequirePermission('settings.modules')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Cancel a pending module request')
  @ApiIdParam()
  @ApiNotFound('Module request')
  cancelModuleRequest(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.cancelModuleRequest(companyOf(s), id);
  }

  // ───────────── Roles & permissions ─────────────

  @Get('permissions')
  @RequirePermission('employees.view')
  @ApiOp('Permission catalogue, grouped by module')
  permissions() {
    return this.svc.permissionCatalog();
  }

  @Get('roles')
  @RequirePermission('employees.view')
  @ApiOp('Roles of the company with their permissions and member counts')
  roles(@Session() s: AuthSession) {
    return this.svc.roles(companyOf(s));
  }

  @Post('roles')
  @RequirePermission('employees.roles')
  @ApiOp('Create a custom role', 'You can only include permissions you hold (403 PRIVILEGE_ESCALATION).')
  @ApiValidationErrors()
  createRole(@Session() s: AuthSession, @Body() dto: RoleDto) {
    return this.svc.createRole(s, dto);
  }

  @Put('roles/:id')
  @RequirePermission('employees.roles')
  @ApiOp(
    'Change a role’s name, description or permissions',
    'The Company Admin role cannot be changed; system roles cannot be renamed.',
  )
  @ApiIdParam()
  @ApiValidationErrors()
  updateRole(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: RoleDto) {
    return this.svc.updateRole(s, id, dto);
  }

  @Delete('roles/:id')
  @RequirePermission('employees.roles')
  @ApiOp('Delete a custom role with no employees or pending invitations')
  @ApiIdParam()
  deleteRole(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.deleteRole(companyOf(s), id);
  }

  // ───────────── Employees ─────────────

  @Get('employees')
  @RequirePermission('employees.view')
  @ApiOp('Employees of the company')
  employees(@Session() s: AuthSession) {
    return this.svc.employees(companyOf(s));
  }

  @Patch('employees/:id')
  @RequirePermission('employees.edit')
  @ApiOp(
    'Edit an employee',
    'Name, phone, job title, role. You cannot change your own role, or demote the last Company Admin.',
  )
  @ApiIdParam('id', 'Membership id')
  @ApiValidationErrors()
  updateEmployee(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: UpdateEmployeeDto) {
    return this.svc.updateEmployee(s, id, dto);
  }

  @Post('employees/:id/deactivate')
  @RequirePermission('employees.deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Deactivate an employee', 'Signs them out everywhere immediately. Not yourself, not the last Company Admin.')
  @ApiIdParam('id', 'Membership id')
  deactivate(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.setEmployeeActive(s, id, false);
  }

  @Post('employees/:id/activate')
  @RequirePermission('employees.deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Reactivate an employee')
  @ApiIdParam('id', 'Membership id')
  activate(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.setEmployeeActive(s, id, true);
  }

  // ───────────── Invitations ─────────────

  @Get('invitations')
  @RequirePermission('employees.view')
  @ApiOp(
    'Invitations of the company',
    '`state` is PENDING, ACCEPTED, REVOKED or EXPIRED; `delivery.status` is the email status.',
  )
  invitations(@Session() s: AuthSession) {
    return this.svc.invitationList(companyOf(s));
  }

  @Post('invitations')
  @RequirePermission('employees.invite')
  @ApiOp(
    'Invite an employee',
    'The invitation is saved first, then emailed through Resend; if the email fails it stays valid and can be resent. ' +
      '409 when the email already has an account or a pending invitation.',
  )
  @ApiValidationErrors()
  invite(@Session() s: AuthSession, @Body() dto: InviteEmployeeDto) {
    return this.svc.invite(s, dto);
  }

  @Post('invitations/:id/resend')
  @RequirePermission('employees.invite')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Resend an invitation', 'Issues a new link with a new expiry; the previous link stops working.')
  @ApiIdParam()
  resend(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.resendInvitation(s, id);
  }

  @Post('invitations/:id/revoke')
  @RequirePermission('employees.invite')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Revoke a pending invitation')
  @ApiIdParam()
  revoke(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.revokeInvitation(s, id);
  }

  // ───────────── Audit ─────────────

  @Get('audit-logs')
  @RequirePermission('settings.audit')
  @ApiOp('Company audit log', 'Only this company’s events. Paginated: `{ items, total, page, pageSize }`.')
  @ApiOkResponse({ description: '{ items, total, page, pageSize }' })
  auditLogs(@Session() s: AuthSession, @Query() q: AuditQueryDto) {
    return queryAudit(this.prisma, q, { companyId: companyOf(s) });
  }
}

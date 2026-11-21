import { createHmac } from 'node:crypto';
import { TransportError } from '../../src/modules/email/email.transport';
import {
  PASSWORD,
  createCompany,
  createTestApp,
  createUser,
  resetDatabase,
  signIn,
  url,
  type TenantFixture,
  type TestApp,
} from './app';
import { WEBHOOK_SECRET } from './env';
import { day } from './fixtures';

const tokenFrom = (link: string | undefined, path: string) => {
  if (!link) throw new Error(`No ${path} link was emailed`);
  return link.split(path)[1];
};

/**
 * The full SaaS workflow: a Super Admin creates a company, its admin accepts the invitation and onboards,
 * modules are requested and decided, employees are invited with roles, and access follows
 * ACTIVE COMPANY + ACTIVE MODULE + APPROVED ENTITLEMENT + USER PERMISSION at every step.
 */
describe('Onboarding, module entitlements, roles and invitations (e2e)', () => {
  let t: TestApp;
  let other: TenantFixture;
  let root: string;
  let admin: string;
  let companyId: string;
  const adminEmail = 'priya@acme.test';

  const asRoot = () => t.api(root);
  const asAdmin = () => t.api(admin);
  const pendingRequests = async () =>
    (
      await asRoot()
        .get(url(`/platform/module-requests?status=PENDING&companyId=${companyId}`))
        .expect(200)
    ).body.items as Array<{ id: string; moduleKey: string }>;

  beforeAll(async () => {
    t = await createTestApp();
    other = await resetDatabase(t);
    await createUser(t, { email: 'root@neuraops.test', name: 'Root', superAdmin: true });
    root = await signIn(t, 'root@neuraops.test', 'platform');
  });
  afterAll(() => t.close());

  describe('company creation and Company Admin invitation', () => {
    it('validates the form', async () => {
      const res = await asRoot().post(url('/platform/companies')).send({ name: 'Acme', gstin: 'bad' }).expect(400);
      expect(Object.keys(res.body.fields)).toEqual(
        expect.arrayContaining(['email', 'adminName', 'adminEmail', 'gstin']),
      );
    });

    it('creates the company as INVITED and emails its admin through the email service', async () => {
      const res = await asRoot()
        .post(url('/platform/companies'))
        .send({
          name: 'Acme Plastics',
          email: 'office@acme.test',
          gstin: '27AAHCS4821K1Z3',
          city: 'Pune',
          adminName: 'Priya Sharma',
          adminEmail,
        })
        .expect(201);
      companyId = res.body.company.id;
      expect(res.body.company.status).toBe('INVITED');
      expect(res.body.invitation).toMatchObject({
        kind: 'COMPANY_ADMIN',
        email: adminEmail,
        state: 'PENDING',
        delivery: { status: 'SENT' },
      });
      const mail = t.mail.last(adminEmail)!;
      expect(mail.subject).toBe('Set up Acme Plastics on NeuraOps');
      expect(mail.html).toContain('Accept invitation');
      expect(mail.text).toContain('http://app.test/accept-invitation/');
      // Only the token's hash is stored.
      const token = tokenFrom(t.mail.link(adminEmail, '/accept-invitation/'), '/accept-invitation/');
      const stored = await t.owner.invitation.findFirstOrThrow({ where: { email: adminEmail } });
      expect(stored.tokenHash).not.toContain(token);
      expect(stored.tokenHash).toHaveLength(64);
      // Nine system roles were created (Maintenance added by owner decision D10).
      expect(await t.owner.role.count({ where: { companyId, isSystem: true } })).toBe(9);
    });

    it('a duplicate pending invitation is refused', async () => {
      const res = await asRoot()
        .post(url(`/platform/companies/${companyId}/invitations`))
        .send({ name: 'Priya', email: adminEmail })
        .expect(409);
      expect(res.body.message).toMatch(/already pending/);
    });

    it('the invitation page shows the company, email and that terms are required', async () => {
      const token = tokenFrom(t.mail.link(adminEmail, '/accept-invitation/'), '/accept-invitation/');
      const res = await t
        .api(null)
        .get(url(`/auth/invitations/${token}`))
        .expect(200);
      expect(res.body).toMatchObject({
        kind: 'COMPANY_ADMIN',
        email: adminEmail,
        company: { name: 'Acme Plastics' },
        role: { name: 'Company Admin' },
        requiresTerms: true,
      });
    });

    it('accepting needs a strong password and the terms; it then signs in and the company is ONBOARDING', async () => {
      const token = tokenFrom(t.mail.link(adminEmail, '/accept-invitation/'), '/accept-invitation/');
      const bad = await t.api(null).post(url('/auth/invitations/accept')).send({ token, password: 'weak' }).expect(400);
      expect(Object.keys(bad.body.fields).sort()).toEqual(['acceptTerms', 'password']);
      const res = await t
        .api(null)
        .post(url('/auth/invitations/accept'))
        .send({ token, password: 'Acme-Admin-Pass-1', acceptTerms: true })
        .expect(200);
      expect(res.body).toMatchObject({ signedIn: true, home: '/onboarding', scope: 'company' });
      admin = res.body.accessToken;
      expect((await t.owner.company.findUniqueOrThrow({ where: { id: companyId } })).status).toBe('ONBOARDING');
      // Single use.
      expect(
        (
          await t
            .api(null)
            .post(url('/auth/invitations/accept'))
            .send({ token, password: 'Acme-Admin-Pass-2', acceptTerms: true })
            .expect(410)
        ).body.code,
      ).toBe('INVITATION_ACCEPTED');
      // The inviting Super Admin is told.
      expect(t.mail.last('root@neuraops.test')?.subject).toBe('Priya Sharma joined Acme Plastics');
    });
  });

  describe('onboarding', () => {
    it('ERP routes are closed while onboarding; settings and module requests are open', async () => {
      expect((await asAdmin().get(url('/orders')).expect(403)).body.code).toBe('COMPANY_ONBOARDING');
      await asAdmin().get(url('/company/modules')).expect(200);
      const steps = (await asAdmin().get(url('/company/onboarding')).expect(200)).body.steps;
      expect(steps.find((s: { key: string }) => s.key === 'profile')).toMatchObject({ done: false });
    });

    it('cannot finish before the profile is complete and modules are requested', async () => {
      const res = await asAdmin().post(url('/company/onboarding/complete')).expect(400);
      expect(Object.keys(res.body.fields)).toEqual(expect.arrayContaining(['legalName', 'address', 'state']));
      await asAdmin()
        .put(url('/company'))
        .send({
          legalName: 'Acme Plastics Pvt Ltd',
          phone: '+91 20 1234 5678',
          address: 'Plot 7, Chakan MIDC',
          city: 'Pune',
          state: 'Maharashtra',
          postalCode: '410501',
          invoicePrefix: 'ACME',
        })
        .expect(200);
      expect((await asAdmin().post(url('/company/onboarding/complete')).expect(400)).body.message).toMatch(
        /Request at least one module/,
      );
    });

    it('validates settings (GSTIN, logo type)', async () => {
      const res = await asAdmin()
        .put(url('/company'))
        .send({ gstin: '123', logo: 'data:image/svg+xml;base64,PHN2Zz4=' })
        .expect(400);
      expect(Object.keys(res.body.fields).sort()).toEqual(['gstin', 'logo']);
    });

    it('requests must include dependencies', async () => {
      const res = await asAdmin()
        .post(url('/company/module-requests'))
        .send({ moduleKeys: ['sales'] })
        .expect(400);
      expect(res.body).toMatchObject({ code: 'DEPENDENCY_MISSING' });
      expect(res.body.message).toMatch(/Customers/);
    });

    it('requests modules with a reason; Super Admins are emailed', async () => {
      await asAdmin()
        .post(url('/company/module-requests'))
        .send({
          moduleKeys: ['sales', 'customers', 'products', 'inventory', 'finance'],
          reason: 'We sell preforms to bottlers',
        })
        .expect(201);
      expect(t.mail.last('root@neuraops.test')?.subject).toBe('Module request from Acme Plastics');
      expect((await pendingRequests()).map((r) => r.moduleKey).sort()).toEqual([
        'customers',
        'finance',
        'inventory',
        'products',
        'sales',
      ]);
      // A pending module is not usable.
      expect(
        (await asAdmin().get(url('/company/modules')).expect(200)).body.find(
          (m: { key: string }) => m.key === 'finance',
        ),
      ).toMatchObject({ status: 'PENDING', effective: false });
    });

    it('submits onboarding; the company stays ONBOARDING until a module is approved', async () => {
      const res = await asAdmin().post(url('/company/onboarding/complete')).expect(200);
      expect(res.body.activated).toBe(false);
      expect((await t.owner.company.findUniqueOrThrow({ where: { id: companyId } })).status).toBe('ONBOARDING');
      await asRoot()
        .post(url(`/platform/companies/${companyId}/status`))
        .send({ action: 'activate' })
        .expect(409);
    });
  });

  describe('Super Admin decisions', () => {
    it('a Company Admin cannot approve their own requests', async () => {
      const ids = (await pendingRequests()).map((r) => r.id);
      expect(
        (
          await asAdmin()
            .post(url('/platform/module-requests/decide'))
            .send({ requestIds: ids, decision: 'approve' })
            .expect(403)
        ).body.code,
      ).toBe('PLATFORM_ONLY');
    });

    it('approval checks dependencies within the same decision', async () => {
      const sales = (await pendingRequests()).find((r) => r.moduleKey === 'sales')!;
      const res = await asRoot()
        .post(url('/platform/module-requests/decide'))
        .send({ requestIds: [sales.id], decision: 'approve' })
        .expect(409);
      expect(res.body.code).toBe('DEPENDENCY_MISSING');
    });

    it('rejection needs a reason and is emailed to the company', async () => {
      const finance = (await pendingRequests()).find((r) => r.moduleKey === 'finance')!;
      await asRoot()
        .post(url('/platform/module-requests/decide'))
        .send({ requestIds: [finance.id], decision: 'reject' })
        .expect(400);
      await asRoot()
        .post(url('/platform/module-requests/decide'))
        .send({
          requestIds: [finance.id],
          decision: 'reject',
          decisionNote: 'Finance is on the annual plan only',
          internalNote: 'Upsell next quarter',
        })
        .expect(200);
      expect(t.mail.last(adminEmail)?.subject).toBe('Module request for Acme Plastics was not approved');
      const history = (await asAdmin().get(url('/company/module-requests')).expect(200)).body;
      const rejected = history.find((r: { moduleKey: string }) => r.moduleKey === 'finance');
      expect(rejected).toMatchObject({ status: 'REJECTED', decisionNote: 'Finance is on the annual plan only' });
      expect(rejected.internalNote).toBeUndefined(); // platform-only
    });

    it('bulk approval activates the onboarded company', async () => {
      const ids = (await pendingRequests()).map((r) => r.id);
      expect(ids).toHaveLength(4);
      await asRoot()
        .post(url('/platform/module-requests/decide'))
        .send({ requestIds: ids, decision: 'approve' })
        .expect(200);
      expect((await t.owner.company.findUniqueOrThrow({ where: { id: companyId } })).status).toBe('ACTIVE');
      expect(t.mail.sent.filter((m) => m.to === adminEmail).map((m) => m.subject)).toEqual(
        expect.arrayContaining(['Modules approved for Acme Plastics', 'Acme Plastics is active on NeuraOps']),
      );
    });
  });

  describe('effective access = active company + active module + approved entitlement + permission', () => {
    it('approved modules work; a rejected one does not, on its routes and in the dashboard', async () => {
      await asAdmin().get(url('/orders')).expect(200);
      await asAdmin().get(url('/businessCustomer')).expect(200);
      expect((await asAdmin().get(url('/finance')).expect(403)).body.code).toBe('MODULE_NOT_ENABLED');
      expect((await asAdmin().post(url('/finance')).send({ period: '2026-01' }).expect(403)).body.code).toBe(
        'MODULE_NOT_ENABLED',
      );
      expect((await asAdmin().get(url('/machine')).expect(403)).body.code).toBe('MODULE_NOT_ENABLED'); // never requested
      const me = (await asAdmin().get(url('/auth/me')).expect(200)).body;
      expect(me.permissions).not.toContain('finance.view');
      const dash = (await asAdmin().get(url('/dashboard/summary')).expect(200)).body;
      expect(dash.production).toBeNull();
      expect(dash.cost.costPerUnit).toBeNull();
    });

    it('a rejected module can be requested again; pending is still closed', async () => {
      await asAdmin()
        .post(url('/company/module-requests'))
        .send({ moduleKeys: ['finance'] })
        .expect(201);
      expect((await asAdmin().get(url('/finance')).expect(403)).body.code).toBe('MODULE_NOT_ENABLED');
      await asAdmin()
        .post(url('/company/module-requests'))
        .send({ moduleKeys: ['finance'] })
        .expect(409); // already pending
    });

    it('a Super Admin grant settles the pending request', async () => {
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/finance`))
        .send({ action: 'grant' })
        .expect(200);
      await asAdmin().get(url('/finance')).expect(200);
      expect(await pendingRequests()).toHaveLength(0);
    });

    it('suspending a dependency blocks dependants without changing their status; restoring brings them back', async () => {
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/customers`))
        .send({ action: 'suspend' })
        .expect(400);
      const res = await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/customers`))
        .send({ action: 'suspend', reason: 'Data review' })
        .expect(200);
      expect(res.body).toMatchObject({ from: 'APPROVED', to: 'SUSPENDED', blockedDependants: ['sales'] });
      expect((await asAdmin().get(url('/businessCustomer')).expect(403)).body.message).toMatch(/suspended/);
      const blocked = await asAdmin().get(url('/orders')).expect(403);
      expect(blocked.body.message).toMatch(/needs Customers/);
      const sales = (await asAdmin().get(url('/company/modules')).expect(200)).body.find(
        (m: { key: string }) => m.key === 'sales',
      );
      expect(sales).toMatchObject({ status: 'APPROVED', effective: false, blockedBy: ['customers'] });
      expect(t.mail.last(adminEmail)?.subject).toBe('Module access suspended for Acme Plastics');
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/customers`))
        .send({ action: 'restore' })
        .expect(200);
      await asAdmin().get(url('/orders')).expect(200);
    });

    it('revoked modules are closed; switching a module off in the catalogue closes it for everyone', async () => {
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/finance`))
        .send({ action: 'revoke', reason: 'Plan ended' })
        .expect(200);
      expect((await asAdmin().get(url('/finance')).expect(403)).body.code).toBe('MODULE_NOT_ENABLED');
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/finance`))
        .send({ action: 'grant' })
        .expect(200);
      await asRoot().patch(url('/platform/modules/finance')).send({ isActive: false }).expect(200);
      expect((await t.api(other.adminToken).get(url('/finance')).expect(403)).body.message).toMatch(/unavailable/);
      await asRoot().patch(url('/platform/modules/finance')).send({ isActive: true }).expect(200);
      await asAdmin().get(url('/finance')).expect(200);
      await asRoot().patch(url('/platform/modules/settings')).send({ isActive: false }).expect(403); // core
    });

    it('invalid transitions are refused; history is recorded', async () => {
      expect(
        (
          await asRoot()
            .post(url(`/platform/companies/${companyId}/modules/finance`))
            .send({ action: 'restore' })
            .expect(409)
        ).body.code,
      ).toBe('INVALID_TRANSITION');
      const history = (
        await asRoot()
          .get(url(`/platform/companies/${companyId}/module-history`))
          .expect(200)
      ).body;
      expect(
        history
          .filter((e: { moduleKey: string }) => e.moduleKey === 'finance')
          .map((e: { toStatus: string }) => e.toStatus),
      ).toEqual(['APPROVED', 'REVOKED', 'APPROVED', 'PENDING', 'REJECTED', 'PENDING']);
    });
  });

  describe('employees, roles and permissions', () => {
    let opRoleId: string;
    let viewerRoleId: string;
    let employeeToken: string;
    let employeeMembership: string;
    const employeeEmail = 'ravi@acme.test';

    beforeAll(async () => {
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/machines`))
        .send({ action: 'grant' })
        .expect(200);
      await asRoot()
        .post(url(`/platform/companies/${companyId}/modules/production`))
        .send({ action: 'grant' })
        .expect(200);
      const roles = (await asAdmin().get(url('/company/roles')).expect(200)).body as Array<{ id: string; key: string }>;
      opRoleId = roles.find((r) => r.key === 'PRODUCTION_OPERATOR')!.id;
      viewerRoleId = roles.find((r) => r.key === 'VIEWER')!.id;
    });

    it('invites an employee; the invitation belongs to the admin’s company whatever the body says', async () => {
      const res = await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: employeeEmail, name: 'Ravi', roleId: opRoleId, companyId: other.companyId })
        .expect(201);
      expect(res.body).toMatchObject({ companyId, role: { key: 'PRODUCTION_OPERATOR' }, delivery: { status: 'SENT' } });
      expect(t.mail.last(employeeEmail)?.subject).toBe('Join Acme Plastics on NeuraOps');
      await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: employeeEmail, name: 'Ravi', roleId: opRoleId })
        .expect(409);
      // A role of another company is refused.
      const otherRole = await t.owner.role.findFirstOrThrow({ where: { companyId: other.companyId } });
      await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: 'x@acme.test', name: 'X', roleId: otherRole.id })
        .expect(400);
    });

    it('another company cannot see, resend or revoke the invitation', async () => {
      const inv = await t.owner.invitation.findFirstOrThrow({ where: { email: employeeEmail } });
      await t
        .api(other.adminToken)
        .post(url(`/company/invitations/${inv.id}/resend`))
        .expect(404);
      await t
        .api(other.adminToken)
        .post(url(`/company/invitations/${inv.id}/revoke`))
        .expect(404);
      const list = (await t.api(other.adminToken).get(url('/company/invitations')).expect(200)).body;
      expect(list.some((i: { id: string }) => i.id === inv.id)).toBe(false);
    });

    it('resending issues a new link: the old one stops working', async () => {
      const first = tokenFrom(t.mail.link(employeeEmail, '/accept-invitation/'), '/accept-invitation/');
      const inv = await t.owner.invitation.findFirstOrThrow({ where: { email: employeeEmail } });
      await asAdmin()
        .post(url(`/company/invitations/${inv.id}/resend`))
        .expect(200);
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/invitations/${first}`))
            .expect(404)
        ).body.code,
      ).toBe('INVITATION_INVALID');
      const second = tokenFrom(t.mail.link(employeeEmail, '/accept-invitation/'), '/accept-invitation/');
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/invitations/${second}`))
            .expect(200)
        ).body,
      ).toMatchObject({ kind: 'EMPLOYEE', requiresTerms: false });
      const accepted = await t
        .api(null)
        .post(url('/auth/invitations/accept'))
        .send({ token: second, password: 'Moulding-Shift-Pass-1' })
        .expect(200);
      employeeToken = accepted.body.accessToken;
      employeeMembership = (
        await t.owner.companyMembership.findFirstOrThrow({ where: { user: { email: employeeEmail } } })
      ).id;
    });

    it('an operator uses production within their permissions only', async () => {
      await t.api(employeeToken).get(url('/production')).expect(200);
      await t
        .api(employeeToken)
        .post(url('/machine'))
        .send({})
        .expect(403)
        .expect((r) => expect(r.body.code).toBe('PERMISSION_DENIED'));
      expect((await t.api(employeeToken).get(url('/finance')).expect(403)).body.code).toBe('PERMISSION_DENIED');
      expect((await t.api(employeeToken).get(url('/orders')).expect(403)).body.code).toBe('PERMISSION_DENIED');
      expect((await t.api(employeeToken).get(url('/company/employees')).expect(403)).body.code).toBe(
        'PERMISSION_DENIED',
      );
      const dash = (await t.api(employeeToken).get(url('/dashboard/summary')).expect(200)).body;
      expect(dash.sales).toBeNull();
    });

    it('employees cannot change their own role; admins cannot change their own role or deactivate themselves', async () => {
      await t
        .api(employeeToken)
        .patch(url(`/company/employees/${employeeMembership}`))
        .send({ roleId: viewerRoleId })
        .expect(403);
      const me = await t.owner.companyMembership.findFirstOrThrow({ where: { user: { email: adminEmail } } });
      expect(
        (
          await asAdmin()
            .patch(url(`/company/employees/${me.id}`))
            .send({ roleId: viewerRoleId })
            .expect(403)
        ).body.code,
      ).toBe('SELF_CHANGE');
      expect(
        (
          await asAdmin()
            .post(url(`/company/employees/${me.id}/deactivate`))
            .expect(403)
        ).body.code,
      ).toBe('SELF_CHANGE');
    });

    it('role changes apply on the next request', async () => {
      await asAdmin()
        .patch(url(`/company/employees/${employeeMembership}`))
        .send({ roleId: viewerRoleId, jobTitle: 'Shift lead' })
        .expect(200);
      await t.api(employeeToken).get(url('/finance')).expect(200); // viewers can view finance
      await t.api(employeeToken).post(url('/production')).send({}).expect(403);
    });

    it('nobody can hand out permissions they do not have', async () => {
      const inviter = await asAdmin()
        .post(url('/company/roles'))
        .send({ name: 'HR assistant', permissions: ['employees.view', 'employees.invite'] })
        .expect(201);
      expect(inviter.body.permissions).toEqual(['employees.invite', 'employees.view']);
      await asAdmin().post(url('/company/roles')).send({ name: 'HR assistant' }).expect(409);
      const userId = await createUser(t, { email: 'hr@acme.test', name: 'HR', companyId, roleId: inviter.body.id });
      expect(userId).toBeTruthy();
      const hr = await signIn(t, 'hr@acme.test');
      const adminRole = (await asAdmin().get(url('/company/roles')).expect(200)).body.find(
        (r: { key: string }) => r.key === 'COMPANY_ADMIN',
      );
      expect(
        (
          await t
            .api(hr)
            .post(url('/company/invitations'))
            .send({ email: 'boss@acme.test', name: 'Boss', roleId: adminRole.id })
            .expect(403)
        ).body.code,
      ).toBe('PRIVILEGE_ESCALATION');
      await asAdmin()
        .put(url(`/company/roles/${adminRole.id}`))
        .send({ permissions: [] })
        .expect(403);
      await asAdmin()
        .delete(url(`/company/roles/${inviter.body.id}`))
        .expect(400); // still has a member
    });

    it('company audit log shows only this company’s events', async () => {
      const res = await asAdmin().get(url('/company/audit-logs?pageSize=100')).expect(200);
      expect(res.body.total).toBeLessThanOrEqual(100);
      const actions = res.body.items.map((e: { action: string }) => e.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'employee.invited',
          'invitation.accepted',
          'employee.role_changed',
          'module.approve',
          'role.created',
        ]),
      );
      expect(res.body.items.every((e: { companyId: string }) => e.companyId === companyId)).toBe(true);
      const platform = await asRoot()
        .get(url(`/platform/audit-logs?companyId=${companyId}&action=company.`))
        .expect(200);
      expect(platform.body.items.map((e: { action: string }) => e.action)).toEqual(
        expect.arrayContaining(['company.created', 'company.onboarding_completed']),
      );
    });
  });

  describe('invitation edge cases and email delivery', () => {
    let roleId: string;
    beforeAll(async () => {
      roleId = (await asAdmin().get(url('/company/roles')).expect(200)).body.find(
        (r: { key: string }) => r.key === 'VIEWER',
      ).id;
    });

    it('expired and revoked invitations cannot be opened or accepted', async () => {
      await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: 'late@acme.test', name: 'Late', roleId })
        .expect(201);
      const late = tokenFrom(t.mail.link('late@acme.test', '/accept-invitation/'), '/accept-invitation/');
      await t.owner.invitation.updateMany({
        where: { email: 'late@acme.test' },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/invitations/${late}`))
            .expect(410)
        ).body.code,
      ).toBe('INVITATION_EXPIRED');
      expect(
        (
          await t
            .api(null)
            .post(url('/auth/invitations/accept'))
            .send({ token: late, password: 'Late-Viewer-Pass-1' })
            .expect(410)
        ).body.code,
      ).toBe('INVITATION_EXPIRED');

      const inv = await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: 'gone@acme.test', name: 'Gone', roleId })
        .expect(201);
      const gone = tokenFrom(t.mail.link('gone@acme.test', '/accept-invitation/'), '/accept-invitation/');
      await asAdmin()
        .post(url(`/company/invitations/${inv.body.id}/revoke`))
        .expect(200);
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/invitations/${gone}`))
            .expect(410)
        ).body.code,
      ).toBe('INVITATION_REVOKED');
      await asAdmin()
        .post(url(`/company/invitations/${inv.body.id}/resend`))
        .expect(409);
    });

    it('a failed email keeps the invitation; it can be resent', async () => {
      t.mail.failures = [new TransportError('The from address is not verified', 'invalid_from_address', false)];
      const res = await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: 'retry@acme.test', name: 'Retry', roleId })
        .expect(201);
      expect(res.body).toMatchObject({
        state: 'PENDING',
        delivery: { status: 'FAILED', attempts: 1, lastError: expect.stringContaining('invalid_from_address') },
      });
      const again = await asAdmin()
        .post(url(`/company/invitations/${res.body.id}/resend`))
        .expect(200);
      expect(again.body.delivery).toMatchObject({ status: 'SENT' });
      expect(again.body.sendCount).toBe(2);
    });

    it('transient Resend errors are retried', async () => {
      t.mail.failures = [
        new TransportError('rate limited', 'rate_limit_exceeded', true),
        new TransportError('busy', 'internal_server_error', true),
      ];
      const res = await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: 'flaky@acme.test', name: 'Flaky', roleId })
        .expect(201);
      expect(res.body.delivery).toMatchObject({ status: 'SENT', attempts: 3 });
    });

    it('an email address that already has an account cannot be invited', async () => {
      await asAdmin()
        .post(url('/company/invitations'))
        .send({ email: other.adminEmail, name: 'Other', roleId })
        .expect(409);
    });

    it('Resend webhooks: only correctly signed events count, each once; SENT is not reported as DELIVERED', async () => {
      const msg = await t.owner.emailMessage.findFirstOrThrow({ where: { toEmail: 'flaky@acme.test' } });
      expect(msg.status).toBe('SENT');
      const payload = JSON.stringify({
        type: 'email.delivered',
        created_at: new Date().toISOString(),
        data: { email_id: msg.providerId },
      });
      const id = 'msg_e2e_1';
      const ts = String(Math.floor(Date.now() / 1000));
      const key = Buffer.from(WEBHOOK_SECRET.replace('whsec_', ''), 'base64');
      const sig = `v1,${createHmac('sha256', key).update(`${id}.${ts}.${payload}`).digest('base64')}`;
      const send = (signature: string, eventId = id) =>
        t
          .api(null)
          .post(url('/webhooks/resend'))
          .set('content-type', 'application/json')
          .set('svix-id', eventId)
          .set('svix-timestamp', ts)
          .set('svix-signature', signature)
          .send(payload);
      await send('v1,AAAA').expect(400);
      expect((await send(sig).expect(200)).body.result).toBe('applied');
      expect((await send(sig).expect(200)).body.result).toBe('duplicate');
      expect((await t.owner.emailMessage.findUniqueOrThrow({ where: { id: msg.id } })).status).toBe('DELIVERED');
    });

    it('the platform email outbox lists delivery status; one-time links cannot be blindly retried', async () => {
      const res = await asRoot().get(url('/platform/emails?status=FAILED')).expect(200);
      expect(res.body.transport).toBe('memory');
      for (const e of res.body.items) expect(e.retryable).toBe(false);
    });
  });

  describe('Super Admin portal data', () => {
    it('dashboard metrics come from the database', async () => {
      const res = await asRoot().get(url('/platform/dashboard')).expect(200);
      expect(res.body.companies).toMatchObject({ total: 2, active: 2 });
      expect(res.body.users.total).toBeGreaterThanOrEqual(4);
      expect(res.body.charts.companyGrowth).toHaveLength(12);
      expect(res.body.charts.companyGrowth.at(-1).total).toBe(2);
      expect(res.body.charts.modulePopularity.find((m: { key: string }) => m.key === 'sales').approved).toBe(2);
    });

    it('company list: search, filter, pagination', async () => {
      const res = await asRoot().get(url('/platform/companies?search=acme&status=ACTIVE&pageSize=1')).expect(200);
      expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 1 });
      expect(res.body.items[0]).toMatchObject({ id: companyId, name: 'Acme Plastics', employees: 3 });
    });

    it('company detail never includes operational data', async () => {
      const res = await asRoot()
        .get(url(`/platform/companies/${companyId}`))
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Acme Plastics',
        status: 'ACTIVE',
        admins: [expect.objectContaining({ email: adminEmail })],
      });
      expect(JSON.stringify(res.body)).not.toMatch(/orders|invoices|stock/i);
    });

    it('archiving blocks the company and revokes pending invitations', async () => {
      const pending = await t.owner.invitation.count({ where: { companyId, status: 'PENDING' } });
      expect(pending).toBeGreaterThan(0);
      await asRoot()
        .post(url(`/platform/companies/${companyId}/status`))
        .send({ action: 'archive', reason: 'Closed' })
        .expect(200);
      expect(await t.owner.invitation.count({ where: { companyId, status: 'PENDING' } })).toBe(0);
      expect((await asAdmin().get(url('/orders')).expect(403)).body.code).toBe('COMPANY_ARCHIVED');
      await asRoot()
        .post(url(`/platform/companies/${companyId}/status`))
        .send({ action: 'unarchive' })
        .expect(200);
      await asRoot()
        .post(url(`/platform/companies/${companyId}/status`))
        .send({ action: 'reactivate' })
        .expect(200);
      await asAdmin().get(url('/orders')).expect(200);
    });
  });

  it('company-specific invoice numbering uses the company prefix', async () => {
    await asRoot()
      .post(url(`/platform/companies/${companyId}/modules/invoicing`))
      .send({ action: 'grant' })
      .expect(200);
    const fresh = await createCompany(t, { name: 'Prefix Co' });
    await t.owner.company.update({ where: { id: fresh.companyId }, data: { invoicePrefix: 'PFX' } });
    t.token = fresh.adminToken;
    const { buildPlant } = await import('./fixtures');
    const p = await buildPlant(t);
    await t.api().post(url('/productproduction')).send({ productId: p.preformId, totalUnitsProduced: 100 }).expect(201);
    await t.api().post(url('/productproduction')).send({ productId: p.bottleId, totalUnitsProduced: 100 }).expect(201);
    const order = await t
      .api()
      .post(url('/orders'))
      .send({
        customerId: p.customerId,
        productId: p.bottleId,
        quantityOrdered: 100,
        sellingPrice: 6,
        deliveryDate: day(3),
      })
      .expect(201);
    const res = await t
      .api()
      .put(url(`/orders/deliver/${order.body.order._id}`))
      .send({ quantityDelivered: 100 })
      .expect(200);
    expect(res.body.invoice.invoiceNumber).toBe(`PFX-${new Date().getFullYear()}-0001`);
    expect(PASSWORD).toBeTruthy();
  });
});

import { JwtService } from '@nestjs/jwt';
import {
  PASSWORD,
  createTestApp,
  createUser,
  resetDatabase,
  signIn,
  url,
  type TenantFixture,
  type TestApp,
} from './app';

const CSRF = { 'X-NeuraOps-CSRF': '1' };

function refreshCookie(res: { headers: Record<string, unknown> }): string {
  const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  const c = cookies.find((x) => x.startsWith('neuraops_rt='));
  if (!c) throw new Error('No refresh cookie');
  return c.split(';')[0];
}

describe('Authentication (e2e)', () => {
  let t: TestApp;
  let A: TenantFixture;
  const superEmail = 'root@neuraops.test';
  const operatorEmail = 'operator@plant1.test';

  beforeAll(async () => {
    t = await createTestApp();
    A = await resetDatabase(t);
    await createUser(t, { email: superEmail, name: 'Root', superAdmin: true });
    await createUser(t, {
      email: operatorEmail,
      name: 'Operator',
      companyId: A.companyId,
      roleId: A.roles.PRODUCTION_OPERATOR,
    });
  });
  afterAll(() => t.close());

  const login = (email: string, password = PASSWORD, path = '/auth/login', extra: object = {}) =>
    t
      .api(null)
      .post(url(path))
      .send({ email, password, ...extra });

  describe('sign-in', () => {
    it('Super Admin signs in to the platform portal and lands on /super-admin', async () => {
      const res = await login(superEmail, PASSWORD, '/auth/platform/login').expect(200);
      expect(res.body).toEqual({
        accessToken: expect.any(String),
        expiresIn: 900,
        scope: 'platform',
        home: '/super-admin',
      });
      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('neuraops_rt='))!;
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).not.toMatch(/Expires=/); // session cookie unless "remember me"
      const me = await t.api(res.body.accessToken).get(url('/auth/me')).expect(200);
      expect(me.body).toMatchObject({ scope: 'platform', user: { email: superEmail, isSuperAdmin: true } });
    });

    it('Company Admin and employee sign in to the company portal and land on /dashboard', async () => {
      const admin = await login(A.adminEmail).expect(200);
      expect(admin.body).toMatchObject({ scope: 'company', home: '/dashboard' });
      const op = await login(operatorEmail).expect(200);
      const me = await t.api(op.body.accessToken).get(url('/auth/me')).expect(200);
      expect(me.body.role).toMatchObject({ key: 'PRODUCTION_OPERATOR' });
      expect(me.body.permissions).toContain('production.create');
      expect(me.body.permissions).not.toContain('finance.view');
      expect(me.body.company).toMatchObject({ id: A.companyId, status: 'ACTIVE' });
      expect(me.body.modules.find((m: { key: string }) => m.key === 'finance')).toMatchObject({
        status: 'APPROVED',
        effective: true,
      });
    });

    it('"remember me" keeps the session cookie for 30 days', async () => {
      const res = await login(A.adminEmail, PASSWORD, '/auth/login', { rememberMe: true }).expect(200);
      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('neuraops_rt='))!;
      const expires = new Date(/Expires=([^;]+)/.exec(cookie)![1]).getTime();
      expect(expires - Date.now()).toBeGreaterThan(29 * 86_400_000);
    });

    it('wrong password, unknown email and the wrong portal all get the same answer', async () => {
      const wrong = await login(A.adminEmail, 'Wrong-Password-123').expect(401);
      const unknown = await login('nobody@nowhere.test').expect(401);
      const adminOnPlatform = await login(A.adminEmail, PASSWORD, '/auth/platform/login').expect(401);
      const superOnCompany = await login(superEmail).expect(401);
      for (const r of [unknown, adminOnPlatform, superOnCompany]) expect(r.body).toEqual(wrong.body);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    });

    it('pauses sign-in after 5 failed attempts, even with the right password', async () => {
      const email = 'locked@plant1.test';
      await createUser(t, { email, name: 'Locked', companyId: A.companyId, roleId: A.roles.VIEWER });
      for (let i = 0; i < 5; i++) await login(email, 'Wrong-Password-123').expect(401);
      await login(email).expect(401);
      await t.owner.user.update({ where: { email }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      await login(email).expect(200);
    });

    it('validates the body', async () => {
      const res = await t.api(null).post(url('/auth/login')).send({ email: 'not-an-email' }).expect(400);
      expect(res.body.fields).toMatchObject({ email: expect.any(String), password: expect.any(String) });
    });
  });

  describe('protected routes', () => {
    it('reject missing, malformed, forged and expired tokens', async () => {
      expect((await t.api(null).get(url('/orders')).expect(401)).body.code).toBe('UNAUTHENTICATED');
      expect((await t.api('garbage').get(url('/orders')).expect(401)).body.code).toBe('INVALID_TOKEN');
      const user = await t.owner.user.findUniqueOrThrow({ where: { email: A.adminEmail } });
      const forged = new JwtService({ secret: 'another-secret-another-secret-another-secret' }).sign(
        { sub: user.id, scope: 'company', ver: user.tokenVersion },
        { issuer: 'neuraops', expiresIn: 600 },
      );
      expect((await t.api(forged).get(url('/orders')).expect(401)).body.code).toBe('INVALID_TOKEN');
      const expired = new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign({
        sub: user.id,
        scope: 'company',
        ver: user.tokenVersion,
        iss: 'neuraops',
        exp: Math.floor(Date.now() / 1000) - 5,
      });
      expect((await t.api(expired).get(url('/orders')).expect(401)).body.code).toBe('TOKEN_EXPIRED');
      const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, scope: 'company', ver: 0, iss: 'neuraops' })).toString('base64url')}.`;
      expect((await t.api(unsigned).get(url('/orders')).expect(401)).body.code).toBe('INVALID_TOKEN');
    });

    it('employees and Company Admins cannot use Super Admin APIs; Super Admins cannot use the ERP', async () => {
      const op = await signIn(t, operatorEmail);
      expect((await t.api(op).get(url('/platform/dashboard')).expect(403)).body.code).toBe('PLATFORM_ONLY');
      expect((await t.api(A.adminToken).get(url('/platform/companies')).expect(403)).body.code).toBe('PLATFORM_ONLY');
      const root = await signIn(t, superEmail, 'platform');
      expect((await t.api(root).get(url('/orders')).expect(403)).body.code).toBe('COMPANY_ONLY');
      expect((await t.api(root).get(url('/company/employees')).expect(403)).body.code).toBe('COMPANY_ONLY');
    });

    it('a company-scoped token cannot be replayed as a platform token for a super admin id', async () => {
      const root = await t.owner.user.findUniqueOrThrow({ where: { email: superEmail } });
      const asCompany = new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign(
        { sub: root.id, scope: 'company', ver: root.tokenVersion },
        { issuer: 'neuraops', expiresIn: 600 },
      );
      expect((await t.api(asCompany).get(url('/orders')).expect(403)).body.code).toBe('NO_COMPANY');
    });
  });

  describe('account and company status', () => {
    it('a suspended account cannot sign in, and its existing token stops working', async () => {
      const email = 'suspended@plant1.test';
      await createUser(t, { email, name: 'S', companyId: A.companyId, roleId: A.roles.VIEWER });
      const token = await signIn(t, email);
      await t.owner.user.update({ where: { email }, data: { status: 'SUSPENDED' } });
      expect((await login(email).expect(403)).body.code).toBe('ACCOUNT_SUSPENDED');
      expect((await t.api(token).get(url('/machine')).expect(403)).body.code).toBe('ACCOUNT_SUSPENDED');
      // The status is only revealed after a correct password.
      expect((await login(email, 'Wrong-Password-123').expect(401)).body.code).toBe('INVALID_CREDENTIALS');
    });

    it('a deactivated employee is locked out at once, even with an unexpired token', async () => {
      const email = 'leaver@plant1.test';
      const userId = await createUser(t, { email, name: 'Leaver', companyId: A.companyId, roleId: A.roles.VIEWER });
      const token = await signIn(t, email);
      await t.api(token).get(url('/machine')).expect(200);
      const m = await t.owner.companyMembership.findUniqueOrThrow({ where: { userId } });
      await t
        .api(A.adminToken)
        .post(url(`/company/employees/${m.id}/deactivate`))
        .expect(200);
      expect((await t.api(token).get(url('/machine')).expect(401)).body.code).toBe('SESSION_REVOKED');
      expect((await login(email).expect(403)).body.code).toBe('ACCOUNT_DEACTIVATED');
    });

    it('a suspended company cannot sign in or call any ERP API; reactivation restores access', async () => {
      const root = await signIn(t, superEmail, 'platform');
      const token = await signIn(t, operatorEmail);
      await t
        .api(root)
        .post(url(`/platform/companies/${A.companyId}/status`))
        .send({ action: 'suspend' })
        .expect(400);
      await t
        .api(root)
        .post(url(`/platform/companies/${A.companyId}/status`))
        .send({ action: 'suspend', reason: 'Unpaid invoice' })
        .expect(200);
      expect((await t.api(token).get(url('/production')).expect(403)).body.code).toBe('COMPANY_SUSPENDED');
      expect((await t.api(A.adminToken).get(url('/auth/me')).expect(403)).body.code).toBe('COMPANY_SUSPENDED');
      expect((await login(operatorEmail).expect(403)).body.code).toBe('COMPANY_SUSPENDED');
      expect(t.mail.last(A.adminEmail)?.subject).toMatch(/suspended/);
      const data = await t.owner.machine.count({ where: { companyId: A.companyId } });
      await t
        .api(root)
        .post(url(`/platform/companies/${A.companyId}/status`))
        .send({ action: 'reactivate' })
        .expect(200);
      await t.api(token).get(url('/production')).expect(200);
      expect(await t.owner.machine.count({ where: { companyId: A.companyId } })).toBe(data); // nothing deleted
    });
  });

  describe('sessions: refresh, rotation, logout', () => {
    it('refresh needs the CSRF header and rotates the cookie', async () => {
      const res = await login(A.adminEmail).expect(200);
      const cookie = refreshCookie(res);
      expect((await t.api(null).post(url('/auth/refresh')).set('Cookie', cookie).expect(403)).body.code).toBe('CSRF');
      await t
        .api(null)
        .post(url('/auth/refresh'))
        .set('Cookie', cookie)
        .set(CSRF)
        .set('Origin', 'http://evil.example')
        .expect(403);
      const next = await t
        .api(null)
        .post(url('/auth/refresh'))
        .set('Cookie', cookie)
        .set(CSRF)
        .set('Origin', 'http://app.test')
        .expect(200);
      expect(next.body.accessToken).toEqual(expect.any(String));
      expect(refreshCookie(next)).not.toBe(cookie);
      await t.api(next.body.accessToken).get(url('/auth/me')).expect(200);
    });

    it('reusing a rotated refresh token revokes the whole session', async () => {
      const res = await login(A.adminEmail).expect(200);
      const first = refreshCookie(res);
      const rotated = await t.api(null).post(url('/auth/refresh')).set('Cookie', first).set(CSRF).expect(200);
      const second = refreshCookie(rotated);
      // Outside the short grace period for parallel tabs:
      await t.owner.refreshToken.updateMany({
        where: { rotatedAt: { not: null } },
        data: { rotatedAt: new Date(Date.now() - 60_000) },
      });
      expect((await t.api(null).post(url('/auth/refresh')).set('Cookie', first).set(CSRF).expect(401)).body.code).toBe(
        'SESSION_REVOKED',
      );
      expect((await t.api(null).post(url('/auth/refresh')).set('Cookie', second).set(CSRF).expect(401)).body.code).toBe(
        'SESSION_REVOKED',
      );
    });

    it('an expired session cannot be refreshed', async () => {
      const res = await login(A.adminEmail).expect(200);
      const cookie = refreshCookie(res);
      await t.owner.refreshToken.updateMany({
        where: { rotatedAt: null, revokedAt: null },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await t.api(null).post(url('/auth/refresh')).set('Cookie', cookie).set(CSRF).expect(401)).body.code).toBe(
        'SESSION_EXPIRED',
      );
    });

    it('logout revokes the session', async () => {
      const res = await login(A.adminEmail).expect(200);
      const cookie = refreshCookie(res);
      await t.api(null).post(url('/auth/logout')).set('Cookie', cookie).set(CSRF).expect(200);
      await t.api(null).post(url('/auth/refresh')).set('Cookie', cookie).set(CSRF).expect(401);
    });

    it('changing the password signs out every other session', async () => {
      const email = 'changer@plant1.test';
      await createUser(t, { email, name: 'Changer', companyId: A.companyId, roleId: A.roles.VIEWER });
      const other = await signIn(t, email);
      const mine = await signIn(t, email);
      await t
        .api(mine)
        .post(url('/auth/password/change'))
        .send({ currentPassword: 'nope', newPassword: 'Another-Strong-Pass-1' })
        .expect(400);
      const res = await t
        .api(mine)
        .post(url('/auth/password/change'))
        .send({ currentPassword: PASSWORD, newPassword: 'Another-Strong-Pass-1' })
        .expect(200);
      expect((await t.api(other).get(url('/auth/me')).expect(401)).body.code).toBe('SESSION_REVOKED');
      await t.api(res.body.accessToken).get(url('/auth/me')).expect(200);
      expect(t.mail.last(email)?.subject).toMatch(/password was changed/);
    });
  });

  describe('password reset', () => {
    const email = 'forgetful@plant1.test';
    beforeAll(() => createUser(t, { email, name: 'Forgetful', companyId: A.companyId, roleId: A.roles.VIEWER }));
    const settle = () => new Promise((r) => setTimeout(r, 300)); // the email is sent in the background

    it('answers the same way for known and unknown emails', async () => {
      t.mail.clear();
      const known = await t.api(null).post(url('/auth/password/forgot')).send({ email }).expect(202);
      const unknown = await t
        .api(null)
        .post(url('/auth/password/forgot'))
        .send({ email: 'ghost@nowhere.test' })
        .expect(202);
      expect(unknown.body).toEqual(known.body);
      await settle();
      expect(t.mail.sent.map((m) => m.to)).toEqual([email]);
    });

    it('resets with a valid link once; old sessions end; the link cannot be reused', async () => {
      const oldToken = await signIn(t, email);
      const link = t.mail.link(email, '/reset-password/')!;
      const token = link.split('/reset-password/')[1];
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/password/reset/${token}`))
            .expect(200)
        ).body,
      ).toMatchObject({ valid: true, email });
      const weak = await t.api(null).post(url('/auth/password/reset')).send({ token, password: 'short' }).expect(400);
      expect(weak.body.fields.password).toEqual(expect.any(String));
      const done = await t
        .api(null)
        .post(url('/auth/password/reset'))
        .send({ token, password: 'Brand-New-Password-9' });
      expect(done.body).toMatchObject({ email });
      expect((await t.api(oldToken).get(url('/auth/me')).expect(401)).body.code).toBe('SESSION_REVOKED');
      await login(email).expect(401);
      await login(email, 'Brand-New-Password-9').expect(200);
      expect(
        (
          await t
            .api(null)
            .post(url('/auth/password/reset'))
            .send({ token, password: 'Brand-New-Password-10' })
            .expect(410)
        ).body.code,
      ).toBe('TOKEN_USED');
    });

    it('rejects expired and unknown links', async () => {
      await t.owner.user.update({ where: { email }, data: { lockedUntil: null } });
      await t.api(null).post(url('/auth/password/forgot')).send({ email }).expect(202);
      await settle();
      // At most one email a minute per account; make the previous one old enough.
      await t.owner.authToken.updateMany({ data: { createdAt: new Date(Date.now() - 120_000) } });
      await t.api(null).post(url('/auth/password/forgot')).send({ email }).expect(202);
      await settle();
      const token = t.mail.link(email, '/reset-password/')!.split('/reset-password/')[1];
      await t.owner.authToken.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/password/reset/${token}`))
            .expect(410)
        ).body.code,
      ).toBe('TOKEN_EXPIRED');
      expect((await t.api(null).get(url('/auth/password/reset/not-a-token')).expect(404)).body.code).toBe(
        'TOKEN_INVALID',
      );
    });
  });

  describe('email verification (new Super Admin)', () => {
    it('a new Super Admin confirms the address, sets a password, then signs in', async () => {
      const root = await signIn(t, superEmail, 'platform');
      const email = 'second.admin@neuraops.test';
      await t.api(root).post(url('/platform/admins')).send({ name: 'Second Admin', email }).expect(201);
      await login(email, PASSWORD, '/auth/platform/login').expect(401); // not usable yet
      const token = t.mail.link(email, '/verify-email/')!.split('/verify-email/')[1];
      expect(
        (
          await t
            .api(null)
            .get(url(`/auth/email/verify/${token}`))
            .expect(200)
        ).body,
      ).toMatchObject({ needsPassword: true, email });
      await t.api(null).post(url('/auth/email/verify')).send({ token }).expect(400);
      await t.api(null).post(url('/auth/email/verify')).send({ token, password: 'Second-Admin-Pass-1' }).expect(200);
      await login(email, 'Second-Admin-Pass-1', '/auth/platform/login').expect(200);
      expect(
        (await t.api(null).post(url('/auth/email/verify')).send({ token, password: 'x' }).expect(410)).body.code,
      ).toBe('TOKEN_USED');
    });

    it('an unverified account cannot sign in; resending answers generically', async () => {
      const email = 'unverified@plant1.test';
      await createUser(t, { email, name: 'U', companyId: A.companyId, roleId: A.roles.VIEWER });
      await t.owner.user.update({ where: { email }, data: { emailVerifiedAt: null } });
      expect((await login(email).expect(403)).body.code).toBe('EMAIL_NOT_VERIFIED');
      const a = await t.api(null).post(url('/auth/email/resend')).send({ email }).expect(202);
      const b = await t.api(null).post(url('/auth/email/resend')).send({ email: 'ghost@nowhere.test' }).expect(202);
      expect(a.body).toEqual(b.body);
      await new Promise((r) => setTimeout(r, 300));
      const token = t.mail.link(email, '/verify-email/')!.split('/verify-email/')[1];
      await t.api(null).post(url('/auth/email/verify')).send({ token }).expect(200);
      await login(email).expect(200);
    });
  });
});

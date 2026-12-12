/**
 * E2E tests always run against an isolated test database (never the development or production one).
 * TEST_DATABASE_URL wins; the default is a local `neuraops_test` database.
 *
 * The URL's role must be able to `SET ROLE neuraops_app` (the migration grants it to the role that ran
 * it), so the API runs under row-level security exactly as in production.
 */
import 'dotenv/config';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  `postgresql://${process.env.USER ?? 'postgres'}@localhost:5432/neuraops_test?schema=public`;

const dbName = new URL(TEST_DATABASE_URL).pathname.slice(1);
if (!/test/i.test(dbName)) {
  throw new Error(`Refusing to run e2e tests against "${dbName}": the test database name must contain "test".`);
}

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.DATABASE_APP_ROLE = 'neuraops_app';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX ?? '100000';
process.env.AUTH_RATE_LIMIT_SCALE = '1000';
process.env.SWAGGER_ENABLED = 'true';
process.env.JWT_ACCESS_SECRET = 'e2e-test-secret-e2e-test-secret-e2e-test-secret';
process.env.APP_URL = 'http://app.test';
process.env.CORS_ORIGIN = 'http://app.test';
// Emails go to the in-memory transport (tests read links from it); never to Resend. Set to empty rather
// than deleted: ConfigModule re-reads .env and would restore a deleted key from a developer's .env.
process.env.RESEND_API_KEY = '';
// The functional suites exercise every built module, including those released only with the owner's approval
// (src/modules/access/release.ts). The release default — nothing approved — is tested in
// release-availability.e2e-spec.ts, which overrides this before it boots its app.
process.env.RELEASE_APPROVED_MODULES = 'invoicing,grn';
// Known webhook secret so tests can sign Resend (Svix) webhook payloads.
export const WEBHOOK_SECRET = `whsec_${Buffer.from('neuraops-e2e-webhook-secret-32b!').toString('base64')}`;
process.env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;

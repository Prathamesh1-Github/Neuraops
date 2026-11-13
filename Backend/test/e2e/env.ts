/**
 * E2E tests always run against an isolated test database (never the development or production one).
 * TEST_DATABASE_URL wins; the default is a local `neuraops_test` database.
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
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX ?? '100000';
process.env.SWAGGER_ENABLED = 'true';
delete process.env.CORS_ORIGIN;

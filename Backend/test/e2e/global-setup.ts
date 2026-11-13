import { execSync } from 'node:child_process';
import { TEST_DATABASE_URL } from './env';

/** Apply all migrations to the test database once before the e2e run (idempotent). */
export default function globalSetup(): void {
  execSync('npx prisma migrate deploy', {
    cwd: `${__dirname}/../..`,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });
}

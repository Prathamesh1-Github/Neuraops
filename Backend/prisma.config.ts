import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// DATABASE_URL is needed by migrate/seed commands but not by `prisma generate` (run on npm install),
// so a fresh clone can install before a database is configured.
const url = process.env.DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  ...(url ? { datasource: { url } } : {}),
});

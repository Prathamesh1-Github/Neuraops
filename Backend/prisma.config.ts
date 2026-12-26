import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// The schema reads DATABASE_URL from the environment; `prisma generate` (run on npm install) does not need it.
// Collections, indexes and validators are created by `npm run db:setup`, not by Prisma.
export default defineConfig({ schema: 'prisma/schema.prisma' });

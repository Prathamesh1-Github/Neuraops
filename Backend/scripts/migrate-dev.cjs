#!/usr/bin/env node
/**
 * `npm run db:migrate`: `prisma migrate dev`, refused on the shared development database `neuraops`.
 *
 * On `neuraops`, `migrate dev` would apply every pending migration (today the seven D8 migrations, i.e. D8 Stage A)
 * without the freeze, backups, dry run and history link that docs/D8_STAGE_A_PREFLIGHT.md §6 requires, and on any
 * drift it offers to reset the database, wiping the demo data. Migrations reach `neuraops` only through
 * `prisma migrate deploy` inside an approved, backed-up procedure (docs/OWNER_DECISIONS_REQUIRED.md).
 *
 * Any other database (a fresh local one, a scratch copy) gets `prisma migrate dev` with the given arguments.
 */
'use strict';
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const { spawnSync } = require('child_process');

const PROTECTED = new Set(['neuraops']);

const raw = process.env.DATABASE_URL ?? '';
let dbName = '';
try {
  dbName = decodeURIComponent(new URL(raw).pathname.replace(/^\//, ''));
} catch {
  console.error('db:migrate: DATABASE_URL is not set or is not a URL.');
  process.exit(1);
}

if (PROTECTED.has(dbName)) {
  console.error(
    [
      `db:migrate refused: DATABASE_URL points at "${dbName}", the shared development database.`,
      '',
      '`prisma migrate dev` would apply every pending migration without a backup or the D8 Stage A checklist,',
      'and offers to reset the database on drift. Use instead:',
      '  npx prisma migrate status                      read-only: what is applied and pending',
      '  docs/D8_STAGE_A_PREFLIGHT.md §6                the approved procedure (backup, then `prisma migrate deploy`)',
      '  DATABASE_URL=…/<scratch db> npm run db:migrate  to create or test a migration on another database',
    ].join('\n'),
  );
  process.exit(1);
}

const r = spawnSync('npx', ['prisma', 'migrate', 'dev', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);

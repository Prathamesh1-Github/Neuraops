/**
 * Prepare a MongoDB database for the API: collections, indexes, validators and the module catalogue.
 *
 *   DATABASE_URL=mongodb://… npm run db:setup
 *
 * Run it once for a new database and after every upgrade, before starting the API. Safe to run again: it only adds
 * what is missing and updates validators. It never changes or deletes business data.
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { MongoClient } from 'mongodb';
import { PrismaService } from '../src/database/prisma.service';
import { AccessService } from '../src/modules/access/access.service';
import { setUpDatabase } from './setup/set-up-database';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const client = await MongoClient.connect(url);
  try {
    const { collections, indexes, version } = await setUpDatabase(client.db());
    process.stdout.write(
      `Database "${client.db().databaseName}" is ready: ${collections} collections, ${indexes} indexes, version ${version}\n`,
    );
  } finally {
    await client.close();
  }

  // Modules and permissions, which roles refer to. The API keeps them up to date when it starts.
  const prisma = new PrismaService(new ConfigService({ databaseUrl: url }));
  try {
    await new AccessService(prisma).syncCatalog();
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`Database setup failed: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});

import { MongoClient } from 'mongodb';
import { setUpDatabase } from '../../prisma/setup/set-up-database';
import { TEST_DATABASE_URL } from './env';

/** Create the collections, indexes and validators of the test database once before the e2e run (idempotent). */
export default async function globalSetup(): Promise<void> {
  const client = await MongoClient.connect(TEST_DATABASE_URL, { serverSelectionTimeoutMS: 10_000 });
  try {
    await setUpDatabase(client.db());
  } finally {
    await client.close();
  }
}

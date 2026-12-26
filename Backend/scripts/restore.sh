#!/usr/bin/env bash
# Restore an archive made by backup.sh into an EMPTY database.
#
#   TARGET_DATABASE_URL="mongodb://user:pass@host:27017/neuraops_restore?replicaSet=rs0&authSource=admin" \
#     ./scripts/restore.sh backups/neuraops-….archive.gz [source-database-name]
#
# Restoring into a fresh database (then switching the API's DATABASE_URL to it) means a failed or wrong restore
# never touches the live data. The script refuses a target that already has collections. The archive carries the
# indexes and validators; run `npm run db:setup` afterwards if this release is newer than the backup.
# Needs mongorestore, and Backend/node_modules (npm install) for the checks.
set -euo pipefail

ARCHIVE="$(realpath "${1:?Usage: restore.sh <archive> [source-database-name]}")"
: "${TARGET_DATABASE_URL:?Set TARGET_DATABASE_URL (an empty database)}"
SOURCE_DB="${2:-neuraops}"
cd "$(dirname "$0")/.."

query() {
  node -e "
    const { MongoClient } = require('mongodb');
    (async () => {
      const c = await MongoClient.connect(process.env.TARGET_DATABASE_URL);
      const db = c.db();
      console.log(await ($1)(db));
      await c.close();
    })().catch((e) => { console.error(e.message); process.exit(1); });"
}

TARGET_DB="$(query '(db) => db.databaseName')"
COLLECTIONS="$(query 'async (db) => (await db.listCollections().toArray()).length')"
if [ "$COLLECTIONS" != "0" ]; then
  echo "Refusing to restore: $TARGET_DB already has $COLLECTIONS collections. Use an empty database." >&2
  exit 1
fi

# The URI's database would filter the archive by the target's name, so connect without one.
SERVER_URL="$(node -e "const u=process.env.TARGET_DATABASE_URL; console.log(u.replace(/^(mongodb(?:\+srv)?:\/\/[^\/]+\/)[^?]*/, '\$1'))")"
mongorestore --quiet --uri="$SERVER_URL" --gzip --archive="$ARCHIVE" \
  --nsInclude="$SOURCE_DB.*" --nsFrom="$SOURCE_DB.*" --nsTo="$TARGET_DB.*" --stopOnError

COMPANIES="$(query "(db) => db.collection('companies').countDocuments()")"
if [ "$COMPANIES" = "0" ]; then
  echo "Nothing was restored from database \"$SOURCE_DB\". Pass the backed-up database's name as the second argument." >&2
  exit 1
fi
echo "Restored $ARCHIVE into $TARGET_DB ($COMPANIES companies). Check it, then point DATABASE_URL at it and restart the API."

#!/usr/bin/env bash
# Rebuilds the two DISPOSABLE regression databases from the same MongoDB source:
#   - a MongoDB copy for the legacy API (use a replica set so legacy transactions are real)
#   - a PostgreSQL database for the new API, migrated with the data-migration tool
# The source database is only read. Target names must end in "_regression".
set -euo pipefail

SOURCE_URI="${SOURCE_URI:-mongodb://127.0.0.1:27017}"
SOURCE_DB="${SOURCE_DB:-neuraop}"
LEGACY_URI="${LEGACY_URI:-mongodb://127.0.0.1:27018/?replicaSet=rs0}"
LEGACY_DB="${LEGACY_DB:-neuraop_regression}"
PG_DB="${PG_DB:-neuraops_regression}"
PG_URL="${PG_URL:-postgresql://${USER}@localhost:5432/${PG_DB}?schema=public}"

for name in "$LEGACY_DB" "$PG_DB"; do
  [[ "$name" == *_regression ]] || { echo "Refusing to reset '$name': name must end in _regression" >&2; exit 1; }
done

cd "$(dirname "$0")/../.."

echo "→ MongoDB copy: ${SOURCE_DB} → ${LEGACY_DB}"
mongodump --uri "${SOURCE_URI}" --db "${SOURCE_DB}" --archive --quiet |
  mongorestore --uri "${LEGACY_URI}" --archive --nsFrom "${SOURCE_DB}.*" --nsTo "${LEGACY_DB}.*" --drop --quiet

echo "→ PostgreSQL: recreate ${PG_DB}, apply migrations, migrate data"
dropdb --if-exists "${PG_DB}"
createdb "${PG_DB}"
DATABASE_URL="${PG_URL}" npx prisma migrate deploy >/dev/null
DATABASE_URL="${PG_URL}" npx tsx tools/mongo-migration/cli.ts \
  --mongo-uri "${SOURCE_URI}/${SOURCE_DB}" --database-url "${PG_URL}" \
  --report "${TMPDIR:-/tmp}/regression-migration-report.md" | tail -1

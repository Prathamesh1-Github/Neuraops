#!/usr/bin/env bash
# Restore a dump made by backup.sh into an EMPTY database.
#
#   TARGET_DATABASE_URL=postgresql://user:pass@host:5432/neuraops_restore ./scripts/restore.sh backups/neuraops-….dump
#
# Restoring into a fresh database (then switching the API's DATABASE_URL to it) means a failed or
# wrong restore never touches the live data. The script refuses a target that already has tables.
# Roles are not in the dump: the target server needs the `neuraops_app` role (created by the first
# migration on that server, or: CREATE ROLE neuraops_app NOLOGIN;). Grants are re-applied below.
set -euo pipefail

DUMP="${1:?Usage: restore.sh <dump-file>}"
: "${TARGET_DATABASE_URL:?Set TARGET_DATABASE_URL (an empty database)}"
URL="${TARGET_DATABASE_URL%%\?*}"

TABLES="$(psql "$URL" -tAc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
if [ "$TABLES" != "0" ]; then
  echo "Refusing to restore: the target database already has $TABLES tables. Use an empty database." >&2
  exit 1
fi

pg_restore --no-owner --no-privileges --exit-on-error --dbname="$URL" "$DUMP"

# Exactly the privileges the multi-tenancy migration grants (dumps are taken with --no-privileges).
# The append-only audit tables are protected by triggers, which the dump restores.
psql "$URL" -v ON_ERROR_STOP=1 <<'SQL'
GRANT USAGE ON SCHEMA public TO neuraops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO neuraops_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO neuraops_app;
REVOKE INSERT, UPDATE, DELETE ON "_prisma_migrations" FROM neuraops_app;
-- Append-only ledgers: the API role may append, never change or remove (triggers also enforce this).
DO $$ BEGIN
  IF to_regclass('public.stock_movements') IS NOT NULL THEN
    REVOKE UPDATE, DELETE ON "stock_movements" FROM neuraops_app;
  END IF;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO neuraops_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO neuraops_app;
SQL

echo "Restored $DUMP. Check it, then point DATABASE_URL at this database and restart the API."
psql "$URL" -tAc "SELECT 'companies: ' || count(*) FROM companies"

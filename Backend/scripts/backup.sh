#!/usr/bin/env bash
# Back up the NeuraOps database (all companies) to a compressed, restorable archive.
#
#   DATABASE_URL="mongodb://user:pass@host:27017/neuraops?replicaSet=rs0&authSource=admin" ./scripts/backup.sh [output-dir]
#
# - Needs the MongoDB Database Tools (mongodump, mongorestore).
# - Collections are read one after another, so writes made during the backup may be only partly in it. Take it when
#   nobody is saving (stop the API for an exact copy).
# - Writes to a temporary name and renames on success, so a failed run never leaves an archive that looks complete.
# - Verifies the archive by reading it back without restoring it.
# - Keeps the newest $KEEP archives in the output directory (default 14) and removes older
#   neuraops-*.archive.gz files in that directory only.
# Schedule it (cron / systemd timer / your host's scheduler) and copy the archives off the machine.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
OUT_DIR="${1:-$(dirname "$0")/../backups}"
KEEP="${KEEP:-14}"
mkdir -p "$OUT_DIR"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
FINAL="$OUT_DIR/neuraops-$STAMP.archive.gz"
PARTIAL="$FINAL.partial"

mongodump --quiet --uri="$DATABASE_URL" --gzip --archive="$PARTIAL"
mongorestore --quiet --uri="$DATABASE_URL" --gzip --archive="$PARTIAL" --dryRun
mv "$PARTIAL" "$FINAL"
echo "Backup written: $FINAL ($(du -h "$FINAL" | cut -f1))"

# Retention: newest $KEEP neuraops-*.archive.gz files stay.
ls -1t "$OUT_DIR"/neuraops-*.archive.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f -- "$old"
  echo "Removed old backup: $old"
done

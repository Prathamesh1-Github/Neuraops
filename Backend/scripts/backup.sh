#!/usr/bin/env bash
# Back up the NeuraOps database (all companies) to a compressed, restorable dump.
#
#   DATABASE_URL=postgresql://user:pass@host:5432/neuraops ./scripts/backup.sh [output-dir]
#
# - Custom format (-Fc): compressed, restores selectively, works with pg_restore --jobs.
# - Writes to a temporary name and renames on success, so a failed run never leaves a dump that
#   looks complete.
# - Verifies the dump by listing its table of contents.
# - Keeps the newest $KEEP dumps in the output directory (default 14) and removes older
#   neuraops-*.dump files in that directory only.
# Schedule it (cron / systemd timer / your host's scheduler) and copy the dumps off the machine.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
OUT_DIR="${1:-$(dirname "$0")/../backups}"
KEEP="${KEEP:-14}"
mkdir -p "$OUT_DIR"

# pg_dump does not understand Prisma's ?schema= parameter.
URL="${DATABASE_URL%%\?*}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
FINAL="$OUT_DIR/neuraops-$STAMP.dump"
PARTIAL="$FINAL.partial"

pg_dump --format=custom --no-owner --no-privileges --file="$PARTIAL" "$URL"
pg_restore --list "$PARTIAL" > /dev/null
mv "$PARTIAL" "$FINAL"
echo "Backup written: $FINAL ($(du -h "$FINAL" | cut -f1))"

# Retention: newest $KEEP neuraops-*.dump files stay.
ls -1t "$OUT_DIR"/neuraops-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f -- "$old"
  echo "Removed old backup: $old"
done

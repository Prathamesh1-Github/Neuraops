#!/usr/bin/env bash
# Production run smoke test (D8 slices 3 and 4): see README.md in this folder.
# Usage from the repository root:  Frontend/scripts/production-run-smoke/run.sh [--keep-db] [--headed] [--skip-backend-build]
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules/playwright-core ]; then
  echo "Installing the smoke test's own dependency (playwright-core) into $(pwd)/node_modules"
  npm ci --no-audit --no-fund --loglevel=error
fi
exec node run.cjs "$@"

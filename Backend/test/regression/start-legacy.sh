#!/usr/bin/env bash
# Runs the legacy Express + MongoDB API, taken from git history, for regression comparison.
# The legacy source is extracted to a temporary directory once (with its own node_modules).
#
#   LEGACY_MONGO_URI=... ./test/regression/start-legacy.sh
set -euo pipefail

REF="${LEGACY_REF:-c9b432f}"   # last commit with the Express + MongoDB backend
PORT="${LEGACY_PORT:-3900}"
MONGO_URI="${LEGACY_MONGO_URI:-mongodb://127.0.0.1:27018/neuraop_regression?replicaSet=rs0}"
DIR="${LEGACY_DIR:-${TMPDIR:-/tmp}/neuraops-legacy-${REF}}"
ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"

if [ ! -d "${DIR}/Backend/node_modules" ]; then
  echo "→ extracting legacy backend (${REF}) to ${DIR}"
  mkdir -p "${DIR}"
  git -C "${ROOT}" archive "${REF}" Backend | tar -x -C "${DIR}"
  (cd "${DIR}/Backend" && npm ci --silent --no-audit --no-fund)
fi

cd "${DIR}/Backend"
echo "→ legacy API on http://localhost:${PORT}/api/v1 (MongoDB: ${MONGO_URI%%\?*})"
MONGO_URI="${MONGO_URI}" PORT="${PORT}" exec node app.js

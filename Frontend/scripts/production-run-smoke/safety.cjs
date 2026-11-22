// Safety rules for the production run smoke test. Pure functions, covered by safety.test.cjs.
//
// The smoke test only ever works on a database it creates itself, on a PostgreSQL server on this machine,
// under a name that starts with `neuraops_smoke_`. It never resets, migrates or deletes a database that
// already exists, and it drops only the database it created in the same run (checked by a marker comment).
'use strict';

const fs = require('fs');

const DB_PREFIX = 'neuraops_smoke_';
const DB_NAME_PATTERN = /^neuraops_smoke_[a-z0-9_]{1,40}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
/** Databases the smoke test must never touch, whatever the configuration says. */
const ALWAYS_FORBIDDEN = ['neuraops', 'neuraops_test', 'postgres', 'template0', 'template1'];
const MARKER_PREFIX = 'production-run-smoke:';

/** Database name of a PostgreSQL URL, or '' if there is none. */
function databaseNameOf(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

/** Database names in Backend/.env (DATABASE_URL), so the configured dev database is refused by name too. */
function namesFromEnvFile(envPath) {
  let text = '';
  try {
    text = fs.readFileSync(envPath, 'utf8');
  } catch {
    return [];
  }
  const names = [];
  for (const line of text.split('\n')) {
    const m = /^\s*DATABASE_URL\s*=\s*["']?([^"'\s]+)/.exec(line);
    if (m) names.push(databaseNameOf(m[1]));
  }
  return names.filter(Boolean);
}

/**
 * Parses SMOKE_PG_URL (the server to create the throwaway database on). It must point at this machine and
 * name no database other than the maintenance database `postgres`.
 */
function parseServerUrl(raw, osUser) {
  const problems = [];
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { problems: [`SMOKE_PG_URL is not a valid URL: ${raw}`] };
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') problems.push('SMOKE_PG_URL must start with postgresql://');
  if (!LOCAL_HOSTS.has(url.hostname)) {
    problems.push(`SMOKE_PG_URL host "${url.hostname}" is not this machine; the smoke test only runs against a local PostgreSQL server`);
  }
  const db = databaseNameOf(url.href);
  if (db && db !== 'postgres') problems.push(`SMOKE_PG_URL must not name a database (found "${db}"); the smoke test creates its own`);
  if (url.search) problems.push('SMOKE_PG_URL must not carry query parameters');
  if (!url.username) url.username = osUser;
  url.pathname = '/postgres';
  return { problems, adminUrl: url.href, databaseUrl: (name) => Object.assign(new URL(url.href), { pathname: `/${name}` }).href };
}

/** Problems with the name of the database the smoke test is about to create. */
function databaseNameProblems(name, forbidden) {
  const problems = [];
  if (!DB_NAME_PATTERN.test(name)) problems.push(`database name "${name}" must match ${DB_NAME_PATTERN} (lower case, prefix ${DB_PREFIX})`);
  const blocked = new Set([...ALWAYS_FORBIDDEN, ...forbidden].map((n) => n.toLowerCase()));
  if (blocked.has(name.toLowerCase())) problems.push(`database "${name}" is a development, test or system database and is never used`);
  return problems;
}

/** Problems with the environment the smoke test was started from. */
function environmentProblems(env) {
  const problems = [];
  if ((env.NODE_ENV ?? '').toLowerCase() === 'production') problems.push('NODE_ENV is "production"; the smoke test never runs in production');
  return problems;
}

/** A fresh database name for one run, e.g. neuraops_smoke_20261122_153012_a1b2. */
function newDatabaseName(now, randomHex) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `${DB_PREFIX}${stamp}_${randomHex}`;
}

const markerFor = (runId) => `${MARKER_PREFIX}${runId}`;

/** True only when the database carries this run's marker, i.e. this run created it. */
function mayDrop(name, comment, runId) {
  return DB_NAME_PATTERN.test(name) && !ALWAYS_FORBIDDEN.includes(name) && comment === markerFor(runId);
}

module.exports = {
  DB_PREFIX,
  ALWAYS_FORBIDDEN,
  databaseNameOf,
  namesFromEnvFile,
  parseServerUrl,
  databaseNameProblems,
  environmentProblems,
  newDatabaseName,
  markerFor,
  mayDrop,
};

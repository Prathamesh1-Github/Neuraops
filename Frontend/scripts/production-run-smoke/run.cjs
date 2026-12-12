// Production run smoke test runner. Start it with ./run.sh (see README.md).
//
// 1. Safety checks (local server only, `neuraops_smoke_*` name, never the dev/e2e DB, never NODE_ENV=production,
//    ports free so no other server can answer the browser).
// 2. Creates a NEW database (refuses if the name exists), marks it with this run's id, migrates it and loads
//    the demo environment with random passwords.
// 3. Builds and starts its own backend and frontend on that database, and proves the backend is on it (the
//    random password only exists there).
// 4. Runs the 103-check browser walkthrough (walkthrough.cjs).
// 5. Stops the servers it started and drops the database it created (only if it carries this run's marker).
//    Screenshots, logs and results stay in the artifacts folder in every case.
'use strict';

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const safety = require('./safety.cjs');

const REPO = path.resolve(__dirname, '../../..');
const BACKEND = path.join(REPO, 'Backend');
const FRONTEND = path.join(REPO, 'Frontend');

const HELP = `Usage: Frontend/scripts/production-run-smoke/run.sh [--keep-db] [--headed] [--skip-backend-build]

  --keep-db              keep the throwaway database afterwards (credentials written to the artifacts folder)
  --headed               show the browser window
  --skip-backend-build   use the existing Backend/dist instead of running \`npm run build\`

Environment (all optional):
  SMOKE_PG_URL           local PostgreSQL server, no database name   [postgresql://<os user>@localhost:5432]
  SMOKE_DB_NAME          name for the new database (must start with neuraops_smoke_ and must not exist)
  SMOKE_API_PORT         backend port                                [3100]
  SMOKE_APP_PORT         frontend port                               [5179]
  SMOKE_ARTIFACTS_DIR    where logs/screenshots go                   [<this folder>/artifacts/<run id>]
  SMOKE_BROWSER_CHANNEL  Playwright browser channel                  [chrome]
  SMOKE_CHROME_PATH      browser executable (overrides the channel)
`;

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
  process.stdout.write(HELP);
  process.exit(0);
}
for (const a of args) {
  if (!['--keep-db', '--headed', '--skip-backend-build'].includes(a)) {
    process.stderr.write(`Unknown option ${a}\n\n${HELP}`);
    process.exit(2);
  }
}
const keepDb = args.has('--keep-db');

const env = process.env;
const osUser = os.userInfo().username;
const now = new Date();
const dbName = env.SMOKE_DB_NAME || safety.newDatabaseName(now, crypto.randomBytes(2).toString('hex'));
const runId = safety.newDatabaseName(now, crypto.randomBytes(4).toString('hex')).slice(safety.DB_PREFIX.length);
const apiPort = Number(env.SMOKE_API_PORT || 3100);
const appPort = Number(env.SMOKE_APP_PORT || 5179);
const artifactsDir = path.resolve(env.SMOKE_ARTIFACTS_DIR || path.join(__dirname, 'artifacts', runId));
const server = safety.parseServerUrl(env.SMOKE_PG_URL || `postgresql://${osUser}@localhost:5432`, osUser);

fs.mkdirSync(artifactsDir, { recursive: true });
const runLog = fs.createWriteStream(path.join(artifactsDir, 'run.log'), { flags: 'a' });
const secrets = [];
const redact = (text) => secrets.reduce((t, s) => t.split(s).join('***'), String(text));
const log = (msg) => {
  const line = redact(msg);
  console.log(line);
  runLog.write(`${new Date().toISOString()} ${line}\n`);
};
const fail = (msg) => {
  const e = new Error(msg);
  e.expected = true;
  throw e;
};

// ---- state for cleanup -------------------------------------------------------------------------------
const children = [];
let dbCreated = false;
let cleaning = null;

const psqlAdmin = (sql) => execFileSync('psql', [server.adminUrl, '-X', '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

/** Runs a setup command to completion, its (redacted) output appended to the artifacts folder. */
function runStep(title, cmd, cmdArgs, opts) {
  log(`→ ${title}`);
  const r = spawnSync(cmd, cmdArgs, { ...opts, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  fs.appendFileSync(path.join(artifactsDir, 'setup.log'), redact(`\n===== ${title}: ${cmd} ${cmdArgs.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}`));
  if (r.error) fail(`${title} could not start: ${r.error.message}`);
  if (r.status !== 0) fail(`${title} failed (exit ${r.status}); see ${path.join(artifactsDir, 'setup.log')}`);
}

/** Starts a long-running server in its own process group, output to <name>.log. */
function startServer(name, cmd, cmdArgs, opts) {
  const fd = fs.openSync(path.join(artifactsDir, `${name}.log`), 'a');
  const child = spawn(cmd, cmdArgs, { ...opts, detached: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  child.label = name;
  children.push(child);
  return child;
}

async function waitForHttp(url, child, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (child.exitCode !== null || child.signalCode) fail(`${child.label} exited (${child.exitCode ?? child.signalCode}); see ${path.join(artifactsDir, `${child.label}.log`)}`);
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`${child.label} did not answer ${url} within ${timeoutMs / 1000}s; see ${path.join(artifactsDir, `${child.label}.log`)}`);
}

function portInUse(port) {
  const probe = (host) =>
    new Promise((resolve) => {
      const s = net.connect({ port, host });
      s.once('connect', () => (s.destroy(), resolve(true)));
      s.once('error', () => resolve(false));
      s.setTimeout(1000, () => (s.destroy(), resolve(false)));
    });
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}

function childEnv(extra) {
  const e = { ...env };
  // Never let an inherited value point a child at another database or server.
  for (const k of ['DATABASE_URL', 'PORT', 'APP_URL', 'CORS_ORIGIN', 'NODE_ENV', 'VITE_API_URL', 'JWT_ACCESS_SECRET', 'RESEND_API_KEY']) delete e[k];
  return { ...e, ...extra };
}

async function stopChildren() {
  for (const c of children.reverse()) {
    if (c.exitCode !== null || c.signalCode) continue;
    try {
      process.kill(-c.pid, 'SIGTERM');
    } catch {
      continue;
    }
    const end = Date.now() + 8000;
    while (c.exitCode === null && !c.signalCode && Date.now() < end) await new Promise((r) => setTimeout(r, 200));
    if (c.exitCode === null && !c.signalCode) {
      try {
        process.kill(-c.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
    log(`  stopped ${c.label}`);
  }
}

function dropOwnDatabase() {
  const comment = psqlAdmin(`select coalesce(shobj_description(oid, 'pg_database'), '') from pg_database where datname = '${dbName}'`);
  if (!safety.mayDrop(dbName, comment, runId)) {
    log(`  NOT dropping ${dbName}: it does not carry this run's marker (found "${comment}")`);
    return;
  }
  psqlAdmin(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  log(`  dropped ${dbName} (created by this run)`);
}

async function cleanup() {
  if (cleaning) return cleaning;
  cleaning = (async () => {
    log('→ Cleanup');
    await stopChildren();
    if (!dbCreated) return;
    if (keepDb) {
      const creds = path.join(artifactsDir, 'credentials.env');
      fs.writeFileSync(creds, `USER_PW=${secrets[0]}\nSA_PW=${secrets[1]}\nDATABASE_URL=${server.databaseUrl(dbName)}\n`, { mode: 0o600 });
      console.log(`  kept ${dbName} (--keep-db). Sign-in passwords: ${creds}`);
      console.log(`  drop it later with: psql "${server.adminUrl}" -c 'DROP DATABASE "${dbName}"'`);
      return;
    }
    try {
      dropOwnDatabase();
    } catch (e) {
      log(`  could not drop ${dbName}: ${e.stderr || e.message}. Drop it by hand: DROP DATABASE "${dbName}";`);
    }
  })();
  return cleaning;
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log(`Interrupted (${sig})`);
    cleanup().finally(() => process.exit(130));
  });
}

// ---- main ----------------------------------------------------------------------------------------------
async function main() {
  log(`Production run smoke test — run ${runId}`);
  log(`  artifacts: ${artifactsDir}`);

  // 1. Safety checks. Any problem stops the run before anything is created.
  const forbidden = safety.namesFromEnvFile(path.join(BACKEND, '.env'));
  const problems = [
    ...safety.environmentProblems(env),
    ...(server.problems ?? []),
    ...safety.databaseNameProblems(dbName, forbidden),
  ];
  if (!Number.isInteger(apiPort) || !Number.isInteger(appPort) || apiPort === appPort) problems.push('SMOKE_API_PORT and SMOKE_APP_PORT must be two different port numbers');
  if (problems.length) fail(`Refusing to run:\n  - ${problems.join('\n  - ')}`);
  for (const [what, p] of [
    ['backend', apiPort],
    ['frontend', appPort],
  ]) {
    if (await portInUse(p)) fail(`Port ${p} (${what}) is already in use. Stop that server or set SMOKE_${what === 'backend' ? 'API' : 'APP'}_PORT; the smoke test only talks to servers it started itself.`);
  }
  for (const [file, hint] of [
    [path.join(BACKEND, 'node_modules', '.bin', 'prisma'), 'run `npm ci` in Backend/'],
    [path.join(FRONTEND, 'node_modules', '.bin', 'vite'), 'run `npm ci` in Frontend/'],
  ]) {
    if (!fs.existsSync(file)) fail(`Missing ${path.relative(REPO, file)}: ${hint}`);
  }
  for (const tool of ['psql', 'pg_dump']) {
    try {
      execFileSync(tool, ['--version'], { stdio: 'ignore' });
    } catch {
      fail(`${tool} is not on PATH`);
    }
  }
  const exists = psqlAdmin(`select count(*) from pg_database where datname = '${dbName}'`);
  if (exists !== '0') fail(`Database ${dbName} already exists. The smoke test never reuses, resets or migrates an existing database.`);
  log(`  safety checks passed: local server ${new URL(server.adminUrl).host}, new database ${dbName}, ports ${apiPort}/${appPort} free`);

  // 2. Throwaway database.
  const userPassword = `Demo-${crypto.randomBytes(6).toString('hex')}-Aa1!`;
  const saPassword = `Sa-${crypto.randomBytes(6).toString('hex')}-Aa1!`;
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  secrets.push(userPassword, saPassword, jwtSecret);
  const dbUrl = server.databaseUrl(dbName);
  const prismaUrl = `${dbUrl}?schema=public`;
  log(`→ Create database ${dbName}`);
  psqlAdmin(`CREATE DATABASE "${dbName}"`);
  dbCreated = true;
  psqlAdmin(`COMMENT ON DATABASE "${dbName}" IS '${safety.markerFor(runId)}'`);
  psqlAdmin(`ALTER DATABASE "${dbName}" SET timezone TO 'UTC'`);
  const dbEnv = childEnv({ DATABASE_URL: prismaUrl, NODE_ENV: 'development' });
  runStep('Apply migrations to the new database', path.join(BACKEND, 'node_modules', '.bin', 'prisma'), ['migrate', 'deploy'], { cwd: BACKEND, env: dbEnv });
  runStep('Load the demo environment', 'npm', ['run', 'demo:environment', '--', '--yes', '--password', userPassword, '--super-admin-password', saPassword], { cwd: BACKEND, env: dbEnv });
  // The walkthrough records today's Day and Night shifts. The demo environment replays up to the current time and
  // records today's Day shift at 20:15 local time, after which the walkthrough's first save is (rightly) a duplicate.
  const p2 = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
  const todays = execFileSync('psql', [dbUrl, '-X', '-tAc', `select count(*) from productions p join companies c on c.id = p.company_id where c.name like 'Shivneri%' and (p.production_date at time zone 'Asia/Kolkata')::date = '${today}'`]).toString().trim();
  if (todays !== '0') fail(`The demo environment already holds ${todays} production entries for today (${today}); it records the Day shift at 20:15 local time. Run the smoke test before 20:15.`);
  // D8 slice 1's history linker, for the pilot company only (the real tool, which needs a backup file first), so the
  // walkthrough also has history-linked runs, as a pilot company would after the planned rollout.
  const shivneri = execFileSync('psql', [dbUrl, '-X', '-tAc', "select id from companies where name like 'Shivneri%'"]).toString().trim();
  const dump = path.join(artifactsDir, 'before-history-link.dump');
  runStep('Back up the new database (the history linker requires it)', 'pg_dump', ['-Fc', '-f', dump, dbUrl], { env: childEnv({}) });
  runStep('Link the pilot company\'s history (D8 slice 1 tool)', 'npm', ['run', 'production:link-history', '--', '--apply', '--backup', dump, '--company', shivneri], { cwd: BACKEND, env: dbEnv });
  fs.rmSync(dump, { force: true }); // only needed by the linker; the database is dropped at the end anyway

  // 3. Servers.
  if (!args.has('--skip-backend-build')) runStep('Build the backend', 'npm', ['run', 'build'], { cwd: BACKEND, env: childEnv({}) });
  if (!fs.existsSync(path.join(BACKEND, 'dist', 'main.js'))) fail('Backend/dist/main.js is missing; run without --skip-backend-build');
  const appUrl = `http://localhost:${appPort}`;
  const apiUrl = `http://localhost:${apiPort}/api/v1`;
  log(`→ Start backend on ${apiPort}`);
  const backend = startServer('backend', process.execPath, ['dist/main'], {
    cwd: BACKEND,
    env: childEnv({ DATABASE_URL: prismaUrl, NODE_ENV: 'development', PORT: String(apiPort), APP_URL: appUrl, CORS_ORIGIN: appUrl, JWT_ACCESS_SECRET: jwtSecret, RESEND_API_KEY: '',
      // The release default (docs/RELEASE_SCOPE.md), whatever Backend/.env approves: the walkthrough checks it.
      RELEASE_APPROVED_MODULES: '' }),
  });
  await waitForHttp(`${apiUrl}/health`, backend, 90_000);
  // Proof the backend is on the new database: these random passwords exist nowhere else.
  const canary = await fetch(`${apiUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'hitesh@rajhansclosures.example', password: userPassword }) });
  if (canary.status !== 200 && canary.status !== 201) fail(`Backend on port ${apiPort} did not accept this run's password (HTTP ${canary.status}); it is not on ${dbName}. Stopping.`);
  log('  backend is on the new database (sign-in with this run’s password succeeded)');
  log(`→ Start frontend on ${appPort}`);
  const frontend = startServer('frontend', path.join(FRONTEND, 'node_modules', '.bin', 'vite'), ['--port', String(appPort), '--strictPort', '--clearScreen', 'false'], {
    cwd: FRONTEND,
    env: childEnv({ VITE_API_URL: apiUrl }),
  });
  await waitForHttp(appUrl, frontend, 60_000);

  // 4. Walkthrough.
  log('→ Browser walkthrough');
  const { runWalkthrough, EXPECTED_CHECKS } = require('./walkthrough.cjs');
  const launch = { headless: !args.has('--headed'), ...(env.SMOKE_CHROME_PATH ? { executablePath: env.SMOKE_CHROME_PATH } : { channel: env.SMOKE_BROWSER_CHANNEL || 'chrome' }) };
  const results = await runWalkthrough({ appUrl, apiUrl, dbUrl, userPassword, saPassword, artifactsDir, launch });
  fs.writeFileSync(path.join(artifactsDir, 'results.json'), redact(JSON.stringify(results, null, 2)));
  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;
  const complete = failed.length === 0 && results.length === EXPECTED_CHECKS;
  log(`\n${passed}/${results.length} checks passed (expected ${EXPECTED_CHECKS})`);
  if (results.length !== EXPECTED_CHECKS && failed.length === 0) log(`  the walkthrough ran ${results.length} checks, not ${EXPECTED_CHECKS}`);
  for (const f of failed) log(`  FAIL ${f.name}${f.detail ? ` — ${f.detail.split('\n')[0]}` : ''}`);
  return complete;
}

main()
  .then(async (ok) => {
    await cleanup();
    log(`${ok ? 'PASSED' : 'FAILED'} — artifacts kept in ${artifactsDir}`);
    runLog.end(() => process.exit(ok ? 0 : 1));
  })
  .catch(async (e) => {
    log(e.expected ? `\n${e.message}` : `\n${e.stack}`);
    await cleanup();
    log(`FAILED — artifacts kept in ${artifactsDir}`);
    runLog.end(() => process.exit(1));
  });

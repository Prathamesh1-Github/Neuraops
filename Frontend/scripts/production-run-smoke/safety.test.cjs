// Self-test of the safety rules: `node --test` from this folder (no database or browser needed).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const s = require('./safety.cjs');

test('the dev, e2e and system databases are always refused', () => {
  for (const name of ['neuraops', 'neuraops_test', 'postgres', 'template1']) {
    assert.notDeepEqual(s.databaseNameProblems(name, []), [], name);
  }
});

test('only neuraops_smoke_* names are accepted', () => {
  assert.deepEqual(s.databaseNameProblems('neuraops_smoke_20261122_101500_ab12', []), []);
  for (const name of ['neuraops_demo_oi', 'neuraops_smoke_', 'neuraops_smoke_X', 'neuraops_smoke_a;drop', 'smoke']) {
    assert.notDeepEqual(s.databaseNameProblems(name, []), [], name);
  }
});

test('the database named in Backend/.env is refused even if it looked like a smoke database', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-safety-'));
  const env = path.join(dir, '.env');
  fs.writeFileSync(env, 'NODE_ENV=development\nDATABASE_URL="postgresql://u@localhost:5432/neuraops_smoke_mine?schema=public"\n');
  const forbidden = s.namesFromEnvFile(env);
  assert.deepEqual(forbidden, ['neuraops_smoke_mine']);
  assert.notDeepEqual(s.databaseNameProblems('neuraops_smoke_mine', forbidden), []);
  fs.rmSync(dir, { recursive: true });
});

test('a remote server, a named database or query parameters are refused', () => {
  assert.deepEqual(s.parseServerUrl('postgresql://localhost:5432', 'me').problems, []);
  assert.deepEqual(s.parseServerUrl('postgresql://u@127.0.0.1:5432/postgres', 'me').problems, []);
  assert.notDeepEqual(s.parseServerUrl('postgresql://u@db.example.com:5432', 'me').problems, []);
  assert.notDeepEqual(s.parseServerUrl('postgresql://u@localhost:5432/neuraops', 'me').problems, []);
  assert.notDeepEqual(s.parseServerUrl('postgresql://u@localhost:5432?sslmode=require', 'me').problems, []);
  assert.notDeepEqual(s.parseServerUrl('mysql://localhost', 'me').problems, []);
});

test('the server URL gains the OS user and points the run at its own database', () => {
  const p = s.parseServerUrl('postgresql://localhost:5432', 'me');
  assert.equal(p.adminUrl, 'postgresql://me@localhost:5432/postgres');
  assert.equal(p.databaseUrl('neuraops_smoke_x'), 'postgresql://me@localhost:5432/neuraops_smoke_x');
});

test('NODE_ENV=production is refused', () => {
  assert.notDeepEqual(s.environmentProblems({ NODE_ENV: 'production' }), []);
  assert.deepEqual(s.environmentProblems({ NODE_ENV: 'development' }), []);
  assert.deepEqual(s.environmentProblems({}), []);
});

test('generated names pass the name rules', () => {
  const name = s.newDatabaseName(new Date(2026, 10, 22, 9, 5, 7), 'a1b2');
  assert.equal(name, 'neuraops_smoke_20261122_090507_a1b2');
  assert.deepEqual(s.databaseNameProblems(name, []), []);
});

test('a database is dropped only with this run’s marker', () => {
  const name = 'neuraops_smoke_20261122_090507_a1b2';
  assert.equal(s.mayDrop(name, s.markerFor('run-1'), 'run-1'), true);
  assert.equal(s.mayDrop(name, s.markerFor('run-2'), 'run-1'), false);
  assert.equal(s.mayDrop(name, null, 'run-1'), false);
  assert.equal(s.mayDrop('neuraops', s.markerFor('run-1'), 'run-1'), false);
});

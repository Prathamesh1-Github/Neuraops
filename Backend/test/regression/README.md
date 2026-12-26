# Regression harness: legacy API vs new API

Proves the NestJS API answers exactly like the legacy Express/MongoDB API, on the same data.

| Script | Compares |
|---|---|
| `run.ts` | Every GET route (68 cases) on both APIs; with `--writes`, a 118-step write scenario (creates, updates, deliveries, payments, error cases, deletes) replayed on both, followed by the resulting state |
| `seed-parity.ts` | The state produced by the legacy seed vs the new seed (29 aggregate endpoints, ids normalised) |

Known, documented differences (MIGRATION.md §4) are accounted for: `__v` is ignored, ties between equal sort keys are compared as unordered, BOM line ids are not compared, and timestamps set to "now" by each server are compared with a small tolerance.

## Setup

The legacy API must run in its intended transactional mode, i.e. on a MongoDB **replica set** (on a standalone server it silently skips transactions, so failed batches leave partial writes). A throwaway single-node replica set is enough:

```bash
mkdir -p /tmp/mongo-rs && mongod --replSet rs0 --port 27018 --dbpath /tmp/mongo-rs --bind_ip 127.0.0.1 --fork --logpath /tmp/mongo-rs.log
mongosh --port 27018 --eval 'rs.initiate({_id:"rs0", members:[{_id:0, host:"127.0.0.1:27018"}]})'
```

## Run

```bash
# 1. Disposable copies of the same data for both sides (names must end in _regression)
SOURCE_URI=mongodb://127.0.0.1:27017 SOURCE_DB=neuraop ./test/regression/reset-dbs.sh

# 2. Legacy API from git history on :3900, new API on :3901
./test/regression/start-legacy.sh &
npm run build && DATABASE_URL='mongodb://127.0.0.1:27018/neuraops_regression?replicaSet=rs0' PORT=3901 node dist/main &

# 3. Compare (re-run step 1 before each --writes run: the scenario changes both databases)
npm run test:regression -- --writes
```

Seed parity: seed an empty MongoDB database with the legacy seed (`node scripts/seed.js --yes` in the extracted legacy folder) and another empty MongoDB database (after `npm run db:setup`) with `npm run seed -- --yes`, start both APIs on them, then:

```bash
npx tsx test/regression/seed-parity.ts --legacy http://localhost:3902/api/v1 --next http://localhost:3903/api/v1
```

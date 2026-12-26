#!/usr/bin/env bash
# Rebuilds the two DISPOSABLE regression databases from the same MongoDB source:
#   - a MongoDB copy for the legacy API (use a replica set so legacy transactions are real)
#   - a MongoDB database for the new API, filled with the legacy import tool
# The source database is only read. Target names must end in "_regression".
set -euo pipefail

SOURCE_URI="${SOURCE_URI:-mongodb://127.0.0.1:27017}"
SOURCE_DB="${SOURCE_DB:-neuraop}"
LEGACY_URI="${LEGACY_URI:-mongodb://127.0.0.1:27018/?replicaSet=rs0}"
LEGACY_DB="${LEGACY_DB:-neuraop_regression}"
NEXT_DB="${NEXT_DB:-neuraops_regression}"
NEXT_URL="${NEXT_URL:-mongodb://127.0.0.1:27018/${NEXT_DB}?replicaSet=rs0}"

for name in "$LEGACY_DB" "$NEXT_DB"; do
  [[ "$name" == *_regression ]] || { echo "Refusing to reset '$name': name must end in _regression" >&2; exit 1; }
done

cd "$(dirname "$0")/../.."

echo "→ MongoDB copy: ${SOURCE_DB} → ${LEGACY_DB}"
mongodump --uri "${SOURCE_URI}" --db "${SOURCE_DB}" --archive --quiet |
  mongorestore --uri "${LEGACY_URI}" --archive --nsFrom "${SOURCE_DB}.*" --nsTo "${LEGACY_DB}.*" --drop --quiet

echo "→ New database: recreate ${NEXT_DB}, set it up, import the data"
NEXT_URL="${NEXT_URL}" node -e "const{MongoClient}=require('mongodb');(async()=>{const c=await MongoClient.connect(process.env.NEXT_URL);await c.db().dropDatabase();await c.close()})()"
DATABASE_URL="${NEXT_URL}" npx tsx prisma/setup.ts
NEXT_URL="${NEXT_URL}" node -e "const{MongoClient,ObjectId}=require('mongodb');(async()=>{const c=await MongoClient.connect(process.env.NEXT_URL);const now=new Date();await c.db().collection('companies').insertOne({_id:new ObjectId('000000000000000000000001'),name:'Regression',email:'r@r.test',country:'India',status:'ACTIVE',financial_year_start_month:4,currency:'INR',gst_registered:true,default_gst_rate:18,invoice_prefix:'INV',invoice_number_padding:4,invoice_year_basis:'CALENDAR',preferences:{},production_recording_mode:'legacy',created_at:now,updated_at:now});await c.close()})()"
DATABASE_URL="${NEXT_URL}" npx tsx tools/mongo-migration/cli.ts \
  --mongo-uri "${SOURCE_URI}/${SOURCE_DB}" --database-url "${NEXT_URL}" \
  --report "${TMPDIR:-/tmp}/regression-migration-report.md" | tail -1

# MongoDB

NeuraOps stores everything in MongoDB 7, through Prisma 6 (Prisma 7 and later have no MongoDB connector).

## Run it locally

The API uses transactions, which MongoDB offers only on a **replica set**. One node is enough. A default Windows or Linux installation is standalone, so switch it once:

1. Back up any databases on that server.
2. Add to `mongod.cfg` (Windows: `C:\Program Files\MongoDB\Server\7.0\bin\mongod.cfg`, Linux: `/etc/mongod.conf`):

   ```yaml
   replication:
     replSetName: rs0
   ```

3. Restart the service (Windows, as administrator: `Restart-Service MongoDB`).
4. Start the replica set once, from `Backend/` after `npm install`:

   ```bash
   node -e "const{MongoClient}=require('mongodb');(async()=>{const c=await MongoClient.connect('mongodb://127.0.0.1:27017/?directConnection=true');console.log(await c.db('admin').command({replSetInitiate:{_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]}}));await c.close()})()"
   ```

Existing databases on the server stay as they are. MongoDB Atlas is always a replica set and needs none of this.

Then, in `Backend/`:

```bash
npm run db:setup          # collections, indexes, validators, module catalogue
npm run seed -- --yes     # optional demo company
npm run start:dev
```

Run `db:setup` again after every upgrade. The API refuses to start until it has run.

## How the data is protected

PostgreSQL enforced many rules itself. MongoDB does not, so `Backend/src/database` does:

| PostgreSQL | Now |
|---|---|
| Row-level security | `PrismaService` adds the company to every ERP query and document, and refuses ERP access without one |
| Foreign keys, same-company triggers | Checked before each write, in its transaction (`guarded-client.ts`) |
| Triggers (append-only history, production runs, corrections, recording mode) | `integrity-rules.ts`, in the same transaction as the write |
| `CHECK` constraints | Collection validators, enforced by MongoDB (`collection-checks.ts`) |
| Unique constraints on optional fields | Partial unique indexes, enforced by MongoDB |
| `SELECT … FOR UPDATE`, advisory locks | A write to the record or to a document in `locks` (`locks.ts`) |
| Waiting for a lock | The transaction is aborted and runs again, for up to 30 seconds (`runTransaction`) |

## What is weaker than before

- Company separation, reference checks and append-only history hold for everything that goes through the database layer. Someone with direct database access, or code using a bare `PrismaClient`, can bypass them. Give the database credentials to the API only.
- A record can, in theory, be deleted at the same moment another request adds a reference to it. PostgreSQL blocked that; here the reference would be left dangling.

## Changing the schema

Edit `schema.prisma` (and `collection-checks.ts` for rules), raise `SCHEMA_VERSION` in `src/database/schema-version.ts`, run `npm run prisma:generate` and `npm run db:setup`. New ERP models also go in `src/database/tenant-models.ts`. Setup does not rename or fill fields in existing documents: write a script for that.

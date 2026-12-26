/**
 * Raise this when schema.prisma changes a collection or an index, or collection-checks.ts changes a rule. The API
 * then refuses to start until `npm run db:setup` has applied the change.
 */
export const SCHEMA_VERSION = 1;

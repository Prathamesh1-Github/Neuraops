import type { Tx } from '../../database/prisma.service';
import { SYSTEM_ROLES, type SystemRoleKey } from './catalog';

/** Create the system roles of a company that are missing (idempotent). Returns role ids by key. */
export async function ensureSystemRoles(tx: Tx, companyId: string): Promise<Record<SystemRoleKey, string>> {
  const ids = {} as Record<SystemRoleKey, string>;
  for (const def of SYSTEM_ROLES) {
    const existing = await tx.role.findFirst({ where: { companyId, key: def.key }, select: { id: true } });
    if (existing) {
      ids[def.key] = existing.id;
      continue;
    }
    const role = await tx.role.create({
      data: {
        companyId,
        key: def.key,
        name: def.name,
        description: def.description,
        isSystem: true,
        permissions: { create: def.permissions.map((permissionKey) => ({ permissionKey })) },
      },
    });
    ids[def.key] = role.id;
  }
  return ids;
}

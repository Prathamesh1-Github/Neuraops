import { paging, type Page } from '../../common/pagination';
import type { PrismaService } from '../../database/prisma.service';
import type { AuditLog, Prisma } from '../../generated/prisma/client';
import type { AuditQueryDto } from '../company-admin/company-admin.dto';

export type AuditView = Omit<AuditLog, 'companyId'> & { companyId: string | null; companyName?: string | null };

/** Paged audit log. `scope` fixes the company for company admins; the platform may pass any filter. */
export async function queryAudit(
  prisma: PrismaService,
  q: AuditQueryDto & { companyId?: string },
  scope: { companyId?: string } = {},
): Promise<Page<AuditView>> {
  const { skip, take, page, pageSize } = paging(q);
  const where: Prisma.AuditLogWhereInput = {
    ...(scope.companyId ? { companyId: scope.companyId } : q.companyId ? { companyId: q.companyId } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.action ? { action: { startsWith: q.action } } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    ...(q.search
      ? {
          OR: [
            { action: { contains: q.search, mode: 'insensitive' } },
            { actorEmail: { contains: q.search, mode: 'insensitive' } },
            { entityType: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: q.order === 'asc' ? 'asc' : 'desc' },
      skip,
      take,
      include: scope.companyId ? undefined : { company: { select: { name: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  const items = rows.map((r) => {
    const { company, ...rest } = r as AuditLog & { company?: { name: string } | null };
    // Company admins never see request IPs of the platform team.
    return {
      ...rest,
      ...(scope.companyId
        ? { ip: rest.actorRole === 'SUPER_ADMIN' ? null : rest.ip }
        : { companyName: company?.name ?? null }),
    };
  });
  return { items, total, page, pageSize };
}

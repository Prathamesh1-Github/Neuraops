import { advisoryLock } from './locks';
import type { Tx } from './prisma.service';

export type NumberedDocument = 'order' | 'invoice' | 'grn';

async function lastNumber(tx: Tx, kind: NumberedDocument, prefix: string): Promise<string | null | undefined> {
  switch (kind) {
    case 'order':
      return (
        await tx.order.findFirst({
          where: { orderNumber: { startsWith: prefix } },
          orderBy: { orderNumber: 'desc' },
          select: { orderNumber: true },
        })
      )?.orderNumber;
    case 'invoice':
      return (
        await tx.invoice.findFirst({
          where: { invoiceNumber: { startsWith: prefix } },
          orderBy: { invoiceNumber: 'desc' },
          select: { invoiceNumber: true },
        })
      )?.invoiceNumber;
    case 'grn':
      return (
        await tx.stockIntake.findFirst({
          where: { grnNumber: { startsWith: prefix } },
          orderBy: { grnNumber: 'desc' },
          select: { grnNumber: true },
        })
      )?.grnNumber;
  }
}

/**
 * Next sequential document number, e.g. `SO-2026-0007`: highest existing number with the same
 * prefix + 1. An advisory lock (held until the transaction commits) makes it safe under concurrency.
 */
export async function nextNumber(tx: Tx, kind: NumberedDocument, prefix: string, pad = 4): Promise<string> {
  await advisoryLock(tx, `doc-number:${prefix}`);
  const last = await lastNumber(tx, kind, prefix);
  const lastSeq = last ? parseInt(last.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSeq + 1).padStart(pad, '0')}`;
}

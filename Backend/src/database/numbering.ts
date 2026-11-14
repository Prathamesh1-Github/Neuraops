import { currentCompanyId } from '../common/context/request-context';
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
 * prefix + 1, within the current company (the lookup is tenant-scoped, so two companies can both
 * have INV-2026-0001). An advisory lock per company and prefix, held until the transaction commits,
 * makes it safe under concurrency.
 */
export async function nextNumber(tx: Tx, kind: NumberedDocument, prefix: string, pad = 4): Promise<string> {
  const companyId = currentCompanyId();
  if (!companyId) throw new Error('Document numbers can only be generated inside a company');
  await advisoryLock(tx, `doc-number:${companyId}:${prefix}`);
  const last = await lastNumber(tx, kind, prefix);
  const lastSeq = last ? parseInt(last.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSeq + 1).padStart(pad, '0')}`;
}

export interface InvoiceNumbering {
  invoicePrefix: string;
  invoiceNumberPadding: number;
  invoiceYearBasis: 'CALENDAR' | 'FINANCIAL';
  financialYearStartMonth: number;
}

/**
 * Prefix of the company's invoice series for a date. Defaults give `INV-2026-` (calendar year), as before;
 * with the financial-year basis (e.g. April start) an invoice dated Feb 2027 is in `INV-2026-27-`.
 */
export function invoicePrefixFor(settings: InvoiceNumbering, date: Date): string {
  const year = date.getFullYear();
  if (settings.invoiceYearBasis !== 'FINANCIAL' || settings.financialYearStartMonth === 1) {
    return `${settings.invoicePrefix}-${year}-`;
  }
  const start = date.getMonth() + 1 >= settings.financialYearStartMonth ? year : year - 1;
  return `${settings.invoicePrefix}-${start}-${String((start + 1) % 100).padStart(2, '0')}-`;
}

/** Next invoice number of the current company, following its invoice settings. */
export async function nextInvoiceNumber(tx: Tx, date: Date): Promise<string> {
  const companyId = currentCompanyId();
  if (!companyId) throw new Error('Invoice numbers can only be generated inside a company');
  const settings = await tx.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { invoicePrefix: true, invoiceNumberPadding: true, invoiceYearBasis: true, financialYearStartMonth: true },
  });
  return nextNumber(tx, 'invoice', invoicePrefixFor(settings, date), settings.invoiceNumberPadding);
}

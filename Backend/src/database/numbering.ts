import { currentCompanyId } from '../common/context/request-context';
import { advisoryLock } from './locks';
import type { Tx } from './prisma.service';

export type NumberedDocument =
  | 'order'
  | 'invoice'
  | 'grn'
  | 'problem'
  | 'project'
  | 'fmea'
  | 'pokayoke'
  | 'maintenance'
  | 'fives'
  | 'productionOrder';

/** The numbers of a kind of document that start with `prefix`, within the current company. */
const NUMBERS: Record<NumberedDocument, (tx: Tx, prefix: string) => Promise<Array<string | null>>> = {
  order: async (tx, startsWith) =>
    (await tx.order.findMany({ where: { orderNumber: { startsWith } }, select: { orderNumber: true } })).map(
      (r) => r.orderNumber,
    ),
  invoice: async (tx, startsWith) =>
    (await tx.invoice.findMany({ where: { invoiceNumber: { startsWith } }, select: { invoiceNumber: true } })).map(
      (r) => r.invoiceNumber,
    ),
  grn: async (tx, startsWith) =>
    (await tx.stockIntake.findMany({ where: { grnNumber: { startsWith } }, select: { grnNumber: true } })).map(
      (r) => r.grnNumber,
    ),
  problem: async (tx, startsWith) => numbers(await tx.oiProblem.findMany(numbered(startsWith))),
  project: async (tx, startsWith) => numbers(await tx.oiProject.findMany(numbered(startsWith))),
  fmea: async (tx, startsWith) => numbers(await tx.oiFmeaItem.findMany(numbered(startsWith))),
  pokayoke: async (tx, startsWith) => numbers(await tx.oiPokaYoke.findMany(numbered(startsWith))),
  maintenance: async (tx, startsWith) => numbers(await tx.maintenanceJob.findMany(numbered(startsWith))),
  fives: async (tx, startsWith) => numbers(await tx.fiveSAudit.findMany(numbered(startsWith))),
  productionOrder: async (tx, startsWith) => numbers(await tx.productionOrder.findMany(numbered(startsWith))),
};
const numbered = (startsWith: string) => ({ where: { number: { startsWith } }, select: { number: true } }) as const;
const numbers = (rows: Array<{ number: string }>) => rows.map((r) => r.number);

/**
 * Highest sequence number already used after `prefix`, compared as a NUMBER. Comparing the strings
 * (the previous approach) breaks as soon as a sequence outgrows its padding: "GRN-202611-999" sorts
 * after "GRN-202611-1000", so 1000 was handed out again and every later document failed.
 */
async function lastSequence(tx: Tx, kind: NumberedDocument, prefix: string): Promise<number> {
  let last = 0;
  for (const n of await NUMBERS[kind](tx, prefix)) {
    const sequence = n?.startsWith(prefix) ? n.slice(prefix.length) : '';
    if (/^[0-9]+$/.test(sequence)) last = Math.max(last, Number(sequence));
  }
  return last;
}

/**
 * Next sequential document number, e.g. `SO-2026-0007`: highest existing number with the same
 * prefix + 1, within the current company (the lookup is tenant-scoped, so two companies can both
 * have INV-2026-0001). A lock per company and prefix, held until the transaction commits,
 * makes it safe under concurrency.
 */
export async function nextNumber(tx: Tx, kind: NumberedDocument, prefix: string, pad = 4): Promise<string> {
  const companyId = currentCompanyId();
  if (!companyId) throw new Error('Document numbers can only be generated inside a company');
  await advisoryLock(tx, `doc-number:${companyId}:${prefix}`);
  const lastSeq = await lastSequence(tx, kind, prefix);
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

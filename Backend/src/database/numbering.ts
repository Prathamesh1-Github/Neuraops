import { currentCompanyId } from '../common/context/request-context';
import { advisoryLock } from './locks';
import { Prisma } from '../generated/prisma/client';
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

/** Where each numbered document keeps its number (fixed identifiers, never user input). */
const NUMBER_COLUMNS = {
  order: Prisma.sql`SELECT order_number AS n FROM orders`,
  invoice: Prisma.sql`SELECT invoice_number AS n FROM invoices`,
  grn: Prisma.sql`SELECT grn_number AS n FROM stock_intakes`,
  problem: Prisma.sql`SELECT number AS n FROM oi_problems`,
  project: Prisma.sql`SELECT number AS n FROM oi_projects`,
  fmea: Prisma.sql`SELECT number AS n FROM oi_fmea_items`,
  pokayoke: Prisma.sql`SELECT number AS n FROM oi_poka_yokes`,
  maintenance: Prisma.sql`SELECT number AS n FROM maintenance_jobs`,
  fives: Prisma.sql`SELECT number AS n FROM five_s_audits`,
  productionOrder: Prisma.sql`SELECT number AS n FROM production_orders`,
} as const satisfies Record<NumberedDocument, Prisma.Sql>;

/**
 * Highest sequence number already used after `prefix`, compared as a NUMBER. Comparing the strings
 * (the previous approach) breaks as soon as a sequence outgrows its padding: "GRN-202611-999" sorts
 * after "GRN-202611-1000", so 1000 was handed out again and every later document failed.
 * The prefix is matched with left() rather than LIKE, so "_" or "%" in a company prefix are literal.
 */
async function lastSequence(tx: Tx, kind: NumberedDocument, prefix: string, companyId: string): Promise<number> {
  const [row] = await tx.$queryRaw<Array<{ seq: string | null }>>`
    SELECT max(substr(n, char_length(${prefix}) + 1)::numeric)::text AS seq
      FROM (${NUMBER_COLUMNS[kind]} WHERE company_id = ${companyId}::char(24)) docs
     WHERE n IS NOT NULL
       AND left(n, char_length(${prefix})) = ${prefix}
       AND substr(n, char_length(${prefix}) + 1) ~ '^[0-9]+$'`;
  return row?.seq ? Number(row.seq) : 0;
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
  const lastSeq = await lastSequence(tx, kind, prefix, companyId);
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

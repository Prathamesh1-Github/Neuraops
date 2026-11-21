import type {
  CostType,
  CreditNoteReason,
  CreditNoteStatus,
  CreditOfPayment,
  DefectDisposition,
  FinancialStatus,
  Impact,
  InvoiceStatus,
  InvoiceType,
  JobType,
  LedgerStatus,
  MachineStatus,
  MaterialType,
  OrderFrequency,
  OrderStatus,
  PaymentMode,
  PaymentTerm,
  Shift,
  Uom,
  WorkflowStepType,
} from '../generated/prisma/enums';

/**
 * Two-way mapping between Prisma enum keys (e.g. `IN_PROGRESS`) and the labels the API has always
 * used (e.g. `"In Progress"`). Label order is the legacy order, which also drives the
 * "Choose one of: …" validation message.
 */
export interface EnumCodec<K extends string, L extends string> {
  readonly labels: readonly L[];
  toApi(key: K): L;
  toApi(key: K | null | undefined): L | undefined;
  fromApi(label: string): K | undefined;
  isLabel(value: unknown): value is L;
  readonly choiceMessage: string;
}

function codec<K extends string, const M extends Record<K, string>>(map: M): EnumCodec<K, M[K]> {
  type L = M[K];
  const labels = Object.values(map) as L[];
  const byLabel = new Map<string, K>((Object.keys(map) as K[]).map((k) => [map[k], k]));
  function toApi(key: K): L;
  function toApi(key: K | null | undefined): L | undefined;
  function toApi(key: K | null | undefined): L | undefined {
    return key == null ? undefined : map[key];
  }
  return {
    labels,
    toApi,
    fromApi: (label: string) => byLabel.get(label),
    isLabel: (value: unknown): value is L => typeof value === 'string' && byLabel.has(value),
    choiceMessage: `Choose one of: ${labels.join(', ')}`,
  };
}

export const PaymentModes = codec<
  PaymentMode,
  {
    UPI: 'UPI';
    NEFT: 'NEFT';
    RTGS: 'RTGS';
    BANK_TRANSFER: 'Bank Transfer';
    CASH: 'Cash';
    CHEQUE: 'Cheque';
  }
>({ UPI: 'UPI', NEFT: 'NEFT', RTGS: 'RTGS', BANK_TRANSFER: 'Bank Transfer', CASH: 'Cash', CHEQUE: 'Cheque' });

export const Uoms = codec<
  Uom,
  {
    KG: 'Kg';
    LITERS: 'Liters';
    METERS: 'Meters';
    PIECES: 'Pieces';
    ROLLS: 'Rolls';
    BOXES: 'Boxes';
    OTHER: 'Other';
  }
>({ KG: 'Kg', LITERS: 'Liters', METERS: 'Meters', PIECES: 'Pieces', ROLLS: 'Rolls', BOXES: 'Boxes', OTHER: 'Other' });

export const PaymentTerms = codec<
  PaymentTerm,
  {
    ADVANCE_PAYMENT: 'Advance Payment';
    COD: 'COD';
    NET_15: 'Net 15';
    NET_30: 'Net 30';
    NET_45: 'Net 45';
    NET_60: 'Net 60';
  }
>({
  ADVANCE_PAYMENT: 'Advance Payment',
  COD: 'COD',
  NET_15: 'Net 15',
  NET_30: 'Net 30',
  NET_45: 'Net 45',
  NET_60: 'Net 60',
});

/** Credit days implied by each payment term. */
export const TERM_DAYS: Readonly<Record<PaymentTerm, number>> = {
  ADVANCE_PAYMENT: 0,
  COD: 0,
  NET_15: 15,
  NET_30: 30,
  NET_45: 45,
  NET_60: 60,
};

export const Shifts = codec<Shift, { GENERAL: 'General'; DAY: 'Day'; NIGHT: 'Night' }>({
  GENERAL: 'General',
  DAY: 'Day',
  NIGHT: 'Night',
});

export const MachineStatuses = codec<
  MachineStatus,
  {
    RUNNING: 'Running';
    IDLE: 'Idle';
    UNDER_MAINTENANCE: 'Under Maintenance';
    BREAKDOWN: 'Breakdown';
  }
>({ RUNNING: 'Running', IDLE: 'Idle', UNDER_MAINTENANCE: 'Under Maintenance', BREAKDOWN: 'Breakdown' });

export const CreditOfPayments = codec<
  CreditOfPayment,
  {
    IN_ADVANCE: 'In Advance';
    WITHIN_15_DAYS: 'Within 15 Days';
    WITHIN_30_DAYS: 'Within 30 Days';
    WITHIN_45_DAYS: 'Within 45 Days';
    WITHIN_60_DAYS: 'Within 60 Days';
    CUSTOM: 'Custom';
  }
>({
  IN_ADVANCE: 'In Advance',
  WITHIN_15_DAYS: 'Within 15 Days',
  WITHIN_30_DAYS: 'Within 30 Days',
  WITHIN_45_DAYS: 'Within 45 Days',
  WITHIN_60_DAYS: 'Within 60 Days',
  CUSTOM: 'Custom',
});

export const OrderFrequencies = codec<
  OrderFrequency,
  {
    WEEKLY: 'Weekly';
    FORTNIGHTLY: 'Fortnightly';
    MONTHLY: 'Monthly';
    QUARTERLY: 'Quarterly';
    YEARLY: 'Yearly';
  }
>({ WEEKLY: 'Weekly', FORTNIGHTLY: 'Fortnightly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' });

export const JobTypes = codec<
  JobType,
  {
    PROCESS: 'Process';
    QUALITY_CHECK: 'Quality Check';
    PACKAGING: 'Packaging';
    OTHER: 'Other';
  }
>({ PROCESS: 'Process', QUALITY_CHECK: 'Quality Check', PACKAGING: 'Packaging', OTHER: 'Other' });

export const CostTypes = codec<CostType, { FIXED: 'Fixed'; PER_UNIT: 'Per Unit'; HOURLY: 'Hourly' }>({
  FIXED: 'Fixed',
  PER_UNIT: 'Per Unit',
  HOURLY: 'Hourly',
});

export const WorkflowStepTypes = codec<WorkflowStepType, { MACHINE: 'machine'; MANUAL: 'manual' }>({
  MACHINE: 'machine',
  MANUAL: 'manual',
});

export const MaterialTypes = codec<MaterialType, { RAW: 'raw'; PACKAGING: 'packaging' }>({
  RAW: 'raw',
  PACKAGING: 'packaging',
});

export const OrderStatuses = codec<
  OrderStatus,
  {
    IN_PROGRESS: 'In Progress';
    COMPLETED: 'Completed';
    PARTIALLY_CANCELLED: 'Partially Cancelled';
    FULLY_CANCELLED: 'Fully Cancelled';
  }
>({
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  PARTIALLY_CANCELLED: 'Partially Cancelled',
  FULLY_CANCELLED: 'Fully Cancelled',
});

export const FinancialStatuses = codec<
  FinancialStatus,
  {
    PENDING: 'Pending';
    ADVANCE_RECEIVED: 'Advance Received';
    PARTIALLY_PAID: 'Partially Paid';
    FULLY_PAID: 'Fully Paid';
    OVERDUE: 'Overdue';
    CREDIT_NOTE_PENDING: 'Credit Note Pending';
  }
>({
  PENDING: 'Pending',
  ADVANCE_RECEIVED: 'Advance Received',
  PARTIALLY_PAID: 'Partially Paid',
  FULLY_PAID: 'Fully Paid',
  OVERDUE: 'Overdue',
  CREDIT_NOTE_PENDING: 'Credit Note Pending',
});

export const CreditNoteReasons = codec<
  CreditNoteReason,
  {
    CANCELLATION: 'Cancellation';
    RETURN: 'Return';
    RATE_DIFFERENCE: 'Rate Difference';
    QUALITY_ISSUE: 'Quality Issue';
  }
>({
  CANCELLATION: 'Cancellation',
  RETURN: 'Return',
  RATE_DIFFERENCE: 'Rate Difference',
  QUALITY_ISSUE: 'Quality Issue',
});

export const CreditNoteStatuses = codec<
  CreditNoteStatus,
  { PENDING: 'Pending'; ADJUSTED: 'Adjusted'; REFUNDED: 'Refunded' }
>({
  PENDING: 'Pending',
  ADJUSTED: 'Adjusted',
  REFUNDED: 'Refunded',
});

export const InvoiceTypes = codec<InvoiceType, { PARTIAL: 'Partial'; FINAL: 'Final' }>({
  PARTIAL: 'Partial',
  FINAL: 'Final',
});

export const InvoiceStatuses = codec<
  InvoiceStatus,
  { DRAFT: 'Draft'; ISSUED: 'Issued'; PAID: 'Paid'; CANCELLED: 'Cancelled' }
>({
  DRAFT: 'Draft',
  ISSUED: 'Issued',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
});

export const LedgerStatuses = codec<
  LedgerStatus,
  { PENDING: 'Pending'; PARTIALLY_PAID: 'Partially Paid'; PAID: 'Paid' }
>({
  PENDING: 'Pending',
  PARTIALLY_PAID: 'Partially Paid',
  PAID: 'Paid',
});

export const Impacts = codec<Impact, { HIGH: 'High'; MEDIUM: 'Medium'; LOW: 'Low' }>({
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
});

/** Whether the units on a defect line were scrapped or reworked (production_defects). */
export const DefectDispositions = codec<DefectDisposition, { SCRAP: 'Scrap'; REWORK: 'Rework' }>({
  SCRAP: 'Scrap',
  REWORK: 'Rework',
});

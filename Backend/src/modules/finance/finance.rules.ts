import { Impacts } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { PERIOD_PATTERN } from '../../common/utils/dates';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { Finance, FinanceCostReduction, FinanceUpcomingPayment, Prisma } from '../../generated/prisma/client';
import { calculateFinance, FINANCE_INPUT_FIELDS, type FinanceInputField } from './finance.calc';
import type { CostReductionDto, FinanceDto, UpcomingPaymentDto } from './finance.dto';

export type FinanceRow = Finance & {
  upcomingPayments: FinanceUpcomingPayment[];
  costReductionSuggestions: FinanceCostReduction[];
};

export const FINANCE_INCLUDE = {
  upcomingPayments: { orderBy: { position: 'asc' } },
  costReductionSuggestions: { orderBy: { position: 'asc' } },
} as const;

const MONEY_FIELDS = new Set<FinanceInputField>([
  'rawMaterialCost',
  'packagingCost',
  'laborCost',
  'utilityCost',
  'shippingLogisticsCost',
  'overheadCosts',
  'machineMaintenanceCost',
  'machineDepreciationCost',
  'marketingAdvertisingExpense',
  'warehousingStorageCost',
  'otherFixedCost',
  'totalRevenue',
  'openingInventoryValue',
  'closingInventoryValue',
  'monthlyInflow',
  'monthlyOutflow',
]);

export interface ValidFinance {
  data: Omit<Prisma.FinanceUncheckedCreateInput, 'upcomingPayments' | 'costReductionSuggestions'>;
  upcoming: Array<Omit<Prisma.FinanceUpcomingPaymentCreateManyInput, 'financeId'>>;
  reductions: Array<Omit<Prisma.FinanceCostReductionCreateManyInput, 'financeId'>>;
}

/** Validate a merged finance record and calculate its P&L fields. */
export function validateFinance(d: FinanceDto): ValidFinance {
  const v = new RecordValidator(d);
  const period = v.requiredString('period', 'Period is required');
  if (period && !PERIOD_PATTERN.test(period)) v.invalidate('period', 'Use YYYY-MM');
  const inputs = Object.fromEntries(
    FINANCE_INPUT_FIELDS.map((k) => [k, v.number(k, 0, { min: MONEY_FIELDS.has(k) ? [0, 'Cannot be negative'] : 0 })]),
  ) as Record<FinanceInputField, number>;
  const upcoming = validateList(
    v,
    'upcomingPayments',
    d.upcomingPayments,
    (lv: RecordValidator<UpcomingPaymentDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      name: lv.requiredString('name'),
      amount: lv.requiredNumber('amount', undefined, { min: 0 }),
      dueInDays: lv.requiredNumber('dueInDays', undefined, { min: 0 }),
      position,
    }),
  );
  const reductions = validateList(
    v,
    'costReductionSuggestions',
    d.costReductionSuggestions,
    (lv: RecordValidator<CostReductionDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      area: lv.requiredString('area'),
      savingPerUnit: lv.requiredNumber('savingPerUnit', undefined, { min: 0 }),
      impact: lv.requiredEnum('impact', Impacts),
      description: lv.requiredString('description'),
      position,
    }),
  );
  v.finish();
  return { data: { period, ...inputs, ...calculateFinance(inputs) }, upcoming, reductions };
}

export function financeToDraft(f: FinanceRow): FinanceDto {
  const inputs = Object.fromEntries(FINANCE_INPUT_FIELDS.map((k) => [k, f[k]]));
  return {
    period: f.period,
    ...inputs,
    upcomingPayments: f.upcomingPayments.map((p) => ({
      _id: p.id,
      name: p.name,
      amount: p.amount,
      dueInDays: p.dueInDays,
    })),
    costReductionSuggestions: f.costReductionSuggestions.map((s) => ({
      _id: s.id,
      area: s.area,
      savingPerUnit: s.savingPerUnit,
      impact: Impacts.toApi(s.impact),
      description: s.description,
    })),
  };
}

/** Finance JSON (no virtuals on this model). */
export function serializeFinance(f: FinanceRow): JsonObject {
  const { upcomingPayments, costReductionSuggestions, id, createdAt, updatedAt, ...fields } = f;
  return compact({
    _id: id,
    ...fields,
    upcomingPayments: upcomingPayments.map((p) => ({
      name: p.name,
      amount: p.amount,
      dueInDays: p.dueInDays,
      _id: p.id,
    })),
    costReductionSuggestions: costReductionSuggestions.map((s) => ({
      area: s.area,
      savingPerUnit: s.savingPerUnit,
      impact: Impacts.toApi(s.impact),
      description: s.description,
      _id: s.id,
    })),
    createdAt,
    updatedAt,
  });
}

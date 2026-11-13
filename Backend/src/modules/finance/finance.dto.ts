import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Impacts } from '../../common/enums';
import { EnumField, IdField, NestedArrayField, NumberField, StringField } from '../../common/validation/fields';

export class UpcomingPaymentDto {
  @IdField({ description: 'Existing line id (kept when re-sent)' }) _id?: string | null;
  @StringField({}) name?: string | null;
  @NumberField() amount?: number | null;
  @NumberField() dueInDays?: number | null;
}

export class CostReductionDto {
  @IdField({ description: 'Existing line id (kept when re-sent)' }) _id?: string | null;
  @StringField({}) area?: string | null;
  @NumberField() savingPerUnit?: number | null;
  @EnumField(Impacts) impact?: string | null;
  @StringField({}) description?: string | null;
}

/** Monthly finance record. Calculated P&L fields in the body are ignored (always recalculated). */
export class FinanceDto {
  @StringField({}, { description: 'YYYY-MM (one record per month)', example: '2026-10' }) period?: string | null;
  @NumberField() rawMaterialCost?: number | null;
  @NumberField() packagingCost?: number | null;
  @NumberField() laborCost?: number | null;
  @NumberField() utilityCost?: number | null;
  @NumberField() shippingLogisticsCost?: number | null;
  @NumberField() overheadCosts?: number | null;
  @NumberField() machineMaintenanceCost?: number | null;
  @NumberField() machineDepreciationCost?: number | null;
  @NumberField() marketingAdvertisingExpense?: number | null;
  @NumberField() warehousingStorageCost?: number | null;
  @NumberField() otherFixedCost?: number | null;
  @NumberField({ description: 'Ex-GST sales for the month' }) totalRevenue?: number | null;
  @NumberField({ description: 'Units produced' }) totalProductionVolume?: number | null;
  @NumberField() unitsSold?: number | null;
  @NumberField({ description: 'Finished goods ₹' }) openingInventoryValue?: number | null;
  @NumberField({ description: 'Finished goods ₹' }) closingInventoryValue?: number | null;
  @NumberField({ description: 'Days' }) leadTimeForMaterialProcurement?: number | null;
  @NumberField() monthlyInflow?: number | null;
  @NumberField() monthlyOutflow?: number | null;
  @NestedArrayField(() => UpcomingPaymentDto) upcomingPayments?: UpcomingPaymentDto[] | null;
  @NestedArrayField(() => CostReductionDto) costReductionSuggestions?: CostReductionDto[] | null;
}

export class PeriodQueryDto {
  @ApiPropertyOptional({ description: 'YYYY-MM (default: current month)' })
  @IsOptional()
  @IsString()
  period?: string;
}

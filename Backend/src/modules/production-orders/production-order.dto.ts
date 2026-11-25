import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ORDER_PRIORITIES } from './production-order.rules';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Create (all required fields) or edit (only the fields sent change; what may change depends on the status). */
export class ProductionOrderDto {
  @ApiPropertyOptional({ description: 'Product to make (its _id)' })
  @IsOptional()
  @Matches(ID)
  productId?: string;

  @ApiPropertyOptional({ description: 'Customer (optional; taken from the sales order when one is given)' })
  @IsOptional()
  @Matches(ID)
  customerId?: string | null;

  @ApiPropertyOptional({ description: 'Sales order this production order makes (optional; same product)' })
  @IsOptional()
  @Matches(ID)
  salesOrderId?: string | null;

  @ApiPropertyOptional({ description: "Customer's reference, e.g. their PO number" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerReference?: string | null;

  @ApiPropertyOptional({ description: 'Good units ordered (the over-order limit), whole units ≥ 1' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  quantity?: number;

  @ApiPropertyOptional({ description: 'Units planned to run incl. expected scrap (≥ quantity; default = quantity)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  plannedQuantity?: number | null;

  @ApiPropertyOptional({ enum: ORDER_PRIORITIES })
  @IsOptional()
  @IsIn(ORDER_PRIORITIES)
  priority?: (typeof ORDER_PRIORITIES)[number];

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @IsOptional()
  @Matches(DAY)
  plannedStartDate?: string | null;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD (≥ start)' })
  @IsOptional()
  @Matches(DAY)
  plannedEndDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class ProductionOrderActionDto {
  @ApiPropertyOptional({ description: 'Required to close short or cancel' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ProductionOrderNoteDto {
  @ApiPropertyOptional({ description: 'Note added to the order history' })
  @IsString()
  @MaxLength(2000)
  note!: string;
}

export class ProductionOrderQueryDto {
  @ApiPropertyOptional({ description: 'Comma list of statuses; default all' })
  @IsOptional()
  @IsString()
  status?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) productId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) customerId?: string;
  @ApiPropertyOptional({ description: 'Search: number, product, customer, customer reference' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
  @ApiPropertyOptional({ description: 'true: open orders past their planned end date' })
  @IsOptional()
  @IsIn(['true', 'false'])
  overdue?: string;
  @ApiPropertyOptional({ enum: ['number', 'plannedEndDate', 'priority', 'status', 'createdAt', 'completion'] })
  @IsOptional()
  @IsIn(['number', 'plannedEndDate', 'priority', 'status', 'createdAt', 'completion'])
  sort?: string;
  @ApiPropertyOptional({ enum: ['asc', 'desc'] }) @IsOptional() @IsIn(['asc', 'desc']) dir?: string;
  @ApiPropertyOptional({ description: 'Page number from 1' }) @IsOptional() @Matches(/^\d{1,6}$/) page?: string;
  @ApiPropertyOptional({ description: '1–200, default 50' }) @IsOptional() @Matches(/^\d{1,3}$/) pageSize?: string;
}

export class OpenOrdersQueryDto {
  @ApiPropertyOptional({ description: 'Only orders for this product' }) @IsOptional() @Matches(ID) productId?: string;
}

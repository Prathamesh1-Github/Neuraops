import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { filterDashboard } from './dashboard.access';
import { IsOptional, IsString } from 'class-validator';
import { ApiOp } from '../../common/swagger';
import { DashboardService } from './dashboard.service';

class InventoryQueryDto {
  @ApiPropertyOptional({ description: '₹ per purchase order (default 2000)' })
  @IsOptional()
  @IsString()
  orderingCost?: string;

  @ApiPropertyOptional({ description: '₹ per production setup (default 5000)' })
  @IsOptional()
  @IsString()
  setupCost?: string;

  @ApiPropertyOptional({ description: 'Annual holding cost, % of unit cost (default 20)' })
  @IsOptional()
  @IsString()
  holdingRate?: string;

  @ApiPropertyOptional({ description: 'Usage window in days (default 30)' })
  @IsOptional()
  @IsString()
  days?: string;
}

@ApiTags('Dashboard')
@ModuleAccess('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @ApiOp(
    'Overview page data',
    'Production (latest vs previous day, 14-day trend), inventory health, unit cost, sales, machines and alerts.',
  )
  @ApiOkResponse({ description: '{ production, inventory, cost, sales, machines, alerts }' })
  async summary(@Session() s: AuthSession, @Query() q: InventoryQueryDto) {
    // Sections the user cannot see (module not enabled or no permission) come back as null.
    return filterDashboard(await this.dashboard.summary(q), s.company!.permissions);
  }

  @Get('inventory')
  @RequirePermission('inventory.view')
  @ApiOp('Inventory analytics', 'Per material/product: usage, days of cover, suggested reorder point, EOQ and status.')
  @ApiOkResponse({ description: '{ assumptions, materials, products, totals }' })
  inventory(@Query() q: InventoryQueryDto) {
    return this.dashboard.inventory(q);
  }
}

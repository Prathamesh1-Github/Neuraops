import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { configuration, validateEnv, type AppConfig } from './config/configuration';
import { AccessGuard } from './common/auth/access.guard';
import { PrismaModule } from './database/prisma.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HealthController } from './modules/health/health.controller';
import { IntelligenceModule } from './modules/intelligence/intelligence.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { ProductionOrderModule } from './modules/production-orders/production-order.module';
import { OperationsModule } from './modules/operations/operations.module';
import { CustomersModule } from './modules/customers/customers.module';
import { LedgersModule } from './modules/ledgers/ledgers.module';
import { MachinesModule } from './modules/machines/machines.module';
import { ManualJobsModule } from './modules/manual-jobs/manual-jobs.module';
import { MaterialsModule } from './modules/materials/materials.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ProductProductionModule } from './modules/product-production/product-production.module';
import { ProductionModule } from './modules/production/production.module';
import { ProductsModule } from './modules/products/products.module';
import { StockIntakeModule } from './modules/stock-intake/stock-intake.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { TenancyModule } from './modules/tenancy.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, load: [configuration], validate: validateEnv }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => [
        { ttl: config.get('rateLimit', { infer: true }).ttlMs, limit: config.get('rateLimit', { infer: true }).limit },
      ],
    }),
    PrismaModule,
    TenancyModule,
    MachinesModule,
    MaterialsModule,
    InventoryModule,
    SuppliersModule,
    CustomersModule,
    ManualJobsModule,
    ProductsModule,
    ProductionModule,
    MaintenanceModule,
    ProductionOrderModule,
    ProductProductionModule,
    StockIntakeModule,
    OrdersModule,
    LedgersModule,
    FinanceModule,
    DashboardModule,
    IntelligenceModule,
    OperationsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: rate limiting first, then authentication + authorization + tenant context.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AppModule {}

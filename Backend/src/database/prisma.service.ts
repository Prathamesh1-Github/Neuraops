import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import type { AppConfig } from '../config/configuration';

/** Client used inside an interactive transaction. */
export type Tx = Prisma.TransactionClient;

/** Anything that can run queries: the root client or a transaction client. */
export type Db = PrismaClient | Tx;

const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService<AppConfig, true>) {
    super({ adapter: new PrismaPg({ connectionString: config.get('databaseUrl', { infer: true }) }) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Run `fn` atomically. Every multi-step write in the API goes through here. */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(fn, TX_OPTIONS);
  }
}

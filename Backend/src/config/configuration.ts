import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { IsBooleanString, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, validateSync } from 'class-validator';

/** Environment variables the API reads. Validated once at startup; the app refuses to boot on errors. */
class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number;

  @IsString()
  @Matches(/^postgres(ql)?:\/\//, { message: 'DATABASE_URL must be a postgresql:// connection string' })
  DATABASE_URL!: string;

  @IsOptional()
  @IsString()
  CORS_ORIGIN?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  RATE_LIMIT_TTL_SECONDS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  RATE_LIMIT_MAX?: number;

  @IsOptional()
  @IsBooleanString()
  SWAGGER_ENABLED?: string;
}

export function validateEnv(raw: Record<string, unknown>): Record<string, unknown> {
  const env = plainToInstance(EnvironmentVariables, raw, { enableImplicitConversion: true });
  const errors = validateSync(env, { skipMissingProperties: false, whitelist: false });
  if (errors.length) {
    const lines = errors.flatMap((e) => Object.values(e.constraints ?? {}).map((m) => `  - ${e.property}: ${m}`));
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}\nSee Backend/.env.example.`);
  }
  return raw;
}

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  /** `'*'` = any origin (legacy default), otherwise the allowed origins. */
  corsOrigins: '*' | string[];
  rateLimit: { ttlMs: number; limit: number };
  swaggerEnabled: boolean;
}

export function configuration(): AppConfig {
  const env = process.env;
  const nodeEnv = (env.NODE_ENV as AppConfig['nodeEnv'] | undefined) ?? 'development';
  const origins = (env.CORS_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL ?? '',
    corsOrigins: origins.length && !origins.includes('*') ? origins : '*',
    rateLimit: {
      ttlMs: (Number(env.RATE_LIMIT_TTL_SECONDS) || 60) * 1000,
      limit: Number(env.RATE_LIMIT_MAX) || 1000,
    },
    swaggerEnabled: env.SWAGGER_ENABLED ? env.SWAGGER_ENABLED === 'true' : nodeEnv !== 'production',
  };
}

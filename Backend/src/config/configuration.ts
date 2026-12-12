import 'reflect-metadata';
import { plainToInstance, Type } from 'class-transformer';
import {
  IsBooleanString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import { RELEASE_APPROVAL_ENV, parseReleaseApprovals } from '../modules/access/release';

/** Environment variables the API reads. Validated once at startup; the app refuses to boot on errors. */
class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number;

  @IsString()
  @Matches(/^postgres(ql)?:\/\//, { message: 'DATABASE_URL must be a postgresql:// connection string' })
  DATABASE_URL!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z_][a-z0-9_]*$|^$/, { message: 'DATABASE_APP_ROLE must be a plain PostgreSQL role name' })
  DATABASE_APP_ROLE?: string;

  @IsOptional()
  @IsString()
  CORS_ORIGIN?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_TTL_SECONDS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_MAX?: number;

  @IsOptional()
  @IsBooleanString()
  SWAGGER_ENABLED?: string;

  @IsString()
  @MinLength(32, { message: 'JWT_ACCESS_SECRET must be at least 32 characters (use `openssl rand -base64 48`)' })
  JWT_ACCESS_SECRET!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_REMEMBER_DAYS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(72)
  REFRESH_SESSION_HOURS?: number;

  @IsOptional()
  @IsBooleanString()
  COOKIE_SECURE?: string;

  @IsOptional()
  @IsString()
  @Matches(/^https?:\/\/[^/]+(\/.*)?$/, { message: 'APP_URL must be the frontend URL, e.g. https://app.example.com' })
  APP_URL?: string;

  @IsOptional()
  @IsString()
  RESEND_API_KEY?: string;

  @IsOptional()
  @IsEmail({}, { message: 'RESEND_FROM_EMAIL must be an email address on a domain verified in Resend' })
  RESEND_FROM_EMAIL?: string;

  @IsOptional()
  @IsString()
  RESEND_FROM_NAME?: string;

  @IsOptional()
  @IsString()
  RESEND_WEBHOOK_SECRET?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  INVITATION_TTL_DAYS?: number;

  /** Owner approval of modules released with limitations (docs/RELEASE_SCOPE.md), e.g. `invoicing,grn`. */
  @IsOptional()
  @IsString()
  RELEASE_APPROVED_MODULES?: string;
}

/** Variables that must be set in production (development and test have safe fallbacks). */
const REQUIRED_IN_PRODUCTION = ['APP_URL', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'CORS_ORIGIN'] as const;

export function validateEnv(raw: Record<string, unknown>): Record<string, unknown> {
  const env = plainToInstance(EnvironmentVariables, raw, { enableImplicitConversion: true });
  const errors = validateSync(env, { skipMissingProperties: false, whitelist: false });
  const lines = errors.flatMap((e) => Object.values(e.constraints ?? {}).map((m) => `  - ${e.property}: ${m}`));
  for (const e of parseReleaseApprovals(raw[RELEASE_APPROVAL_ENV] as string | undefined).errors) {
    lines.push(`  - ${RELEASE_APPROVAL_ENV}: ${e}`);
  }
  if (raw.NODE_ENV === 'production') {
    for (const key of REQUIRED_IN_PRODUCTION) if (!raw[key]) lines.push(`  - ${key}: required in production`);
    if (raw.CORS_ORIGIN === '*') lines.push('  - CORS_ORIGIN: must name the frontend origin(s) in production, not *');
  }
  if (lines.length) {
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}\nSee Backend/.env.example.`);
  }
  return raw;
}

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  /** Role every pooled connection switches to (`SET ROLE`); empty = connect-as role is used as is. */
  databaseAppRole: string;
  /** Allowed browser origins. Credentials (the refresh cookie) require explicit origins. */
  corsOrigins: string[];
  rateLimit: { ttlMs: number; limit: number };
  swaggerEnabled: boolean;
  /** Frontend base URL used in email links. */
  appUrl: string;
  auth: {
    accessSecret: string;
    accessTtlSeconds: number;
    rememberDays: number;
    sessionHours: number;
    cookieSecure: boolean;
    invitationTtlDays: number;
  };
  email: {
    apiKey: string;
    fromEmail: string;
    fromName: string;
    webhookSecret: string;
  };
}

export function configuration(): AppConfig {
  const env = process.env;
  const nodeEnv = (env.NODE_ENV as AppConfig['nodeEnv'] | undefined) ?? 'development';
  const isProduction = nodeEnv === 'production';
  const appUrl = (env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  const origins = (env.CORS_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*');
  return {
    nodeEnv,
    isProduction,
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL ?? '',
    databaseAppRole: env.DATABASE_APP_ROLE ?? 'neuraops_app',
    corsOrigins: origins.length ? origins : [appUrl],
    rateLimit: {
      ttlMs: (Number(env.RATE_LIMIT_TTL_SECONDS) || 60) * 1000,
      limit: Number(env.RATE_LIMIT_MAX) || 1000,
    },
    swaggerEnabled: env.SWAGGER_ENABLED ? env.SWAGGER_ENABLED === 'true' : !isProduction,
    appUrl,
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET ?? '',
      accessTtlSeconds: Number(env.JWT_ACCESS_TTL_SECONDS) || 900,
      rememberDays: Number(env.REFRESH_REMEMBER_DAYS) || 30,
      sessionHours: Number(env.REFRESH_SESSION_HOURS) || 12,
      cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProduction,
      invitationTtlDays: Number(env.INVITATION_TTL_DAYS) || 7,
    },
    email: {
      apiKey: env.RESEND_API_KEY ?? '',
      fromEmail: env.RESEND_FROM_EMAIL ?? '',
      fromName: env.RESEND_FROM_NAME ?? 'NeuraOps',
      webhookSecret: env.RESEND_WEBHOOK_SECRET ?? '',
    },
  };
}

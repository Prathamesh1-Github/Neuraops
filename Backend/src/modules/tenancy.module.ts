import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { AppConfig } from '../config/configuration';
import { AccessService } from './access/access.service';
import { AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { CompanyAdminController } from './company-admin/company-admin.controller';
import { CompanyAdminService } from './company-admin/company-admin.service';
import { CompanyLifecycleService } from './companies/company-lifecycle.service';
import { NotifyService } from './companies/notify.service';
import { EmailWebhookController } from './email/email-webhook.controller';
import { EmailService } from './email/email.service';
import { createEmailTransport, EMAIL_TRANSPORT, type EmailTransport } from './email/email.transport';
import { EntitlementsService } from './entitlements/entitlements.service';
import { InvitationsService } from './invitations/invitations.service';
import { PlatformController } from './platform/platform.controller';
import { PlatformService } from './platform/platform.service';

/**
 * Multi-tenancy: authentication, companies, roles and permissions, module entitlements, invitations,
 * email (Resend) and audit. Global so the access guard and ERP modules can use its services.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => ({
        secret: config.get('auth', { infer: true }).accessSecret,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController, CompanyAdminController, PlatformController, EmailWebhookController],
  providers: [
    {
      provide: EMAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>): EmailTransport =>
        createEmailTransport(config.get('email', { infer: true }), config.get('nodeEnv', { infer: true })),
    },
    AccessService,
    AuditService,
    EmailService,
    NotifyService,
    CompanyLifecycleService,
    EntitlementsService,
    InvitationsService,
    AuthService,
    CompanyAdminService,
    PlatformService,
  ],
  exports: [AccessService, AuditService, EmailService, AuthService, InvitationsService, JwtModule, EMAIL_TRANSPORT],
})
export class TenancyModule {}

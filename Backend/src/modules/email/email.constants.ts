/** Transactional emails NeuraOps sends. Each one has an HTML and a plain-text template. */
export const EMAIL_TEMPLATES = [
  'company-invitation',
  'employee-invitation',
  'invitation-accepted',
  'password-reset',
  'email-verification',
  'password-changed',
  'module-request-submitted',
  'module-approved',
  'module-rejected',
  'module-suspended',
  'module-restored',
  'module-revoked',
  'company-activated',
  'company-suspended',
] as const;

export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** Attempts per send before the outbox row is marked FAILED (it can still be retried later). */
export const MAX_SEND_ATTEMPTS = 3;

/** Resend error names that will not succeed on retry (bad key, bad sender, bad payload). */
export const NON_RETRYABLE_ERRORS = new Set([
  'missing_api_key',
  'invalid_api_key',
  'restricted_api_key',
  'invalid_from_address',
  'validation_error',
  'missing_required_field',
  'invalid_parameter',
  'invalid_access',
  'monthly_quota_exceeded',
  'daily_quota_exceeded',
]);

/** Resend webhook event → outbox status. Only these events change status. */
export const WEBHOOK_STATUS: Record<string, 'DELIVERED' | 'DELAYED' | 'BOUNCED' | 'COMPLAINED' | 'FAILED'> = {
  'email.delivered': 'DELIVERED',
  'email.delivery_delayed': 'DELAYED',
  'email.bounced': 'BOUNCED',
  'email.complained': 'COMPLAINED',
  'email.failed': 'FAILED',
  'email.suppressed': 'FAILED',
};

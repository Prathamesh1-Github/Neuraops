import type { EmailTemplate } from './email.constants';

/**
 * Branded, responsive transactional emails. Table layout and inline styles for email clients;
 * every email has a plain-text version with the same content. All values are HTML-escaped.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface TemplateData {
  recipientName?: string;
  companyName?: string;
  /** Call-to-action link (invitation, reset, verification, login). Contains the token: never logged. */
  actionUrl?: string;
  expiresAt?: Date;
  roleName?: string;
  invitedBy?: string;
  modules?: string[];
  reason?: string;
  note?: string;
  acceptedBy?: string;
  appUrl?: string;
}

const BRAND = '#0f766e';
const INK = '#0f172a';
const MUTED = '#475569';

const esc = (s: string | number | null | undefined): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const formatDate = (d: Date) =>
  d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) + ' IST';

interface Content {
  subject: string;
  preheader: string;
  heading: string;
  paragraphs: string[];
  list?: string[];
  action?: { label: string; url: string };
  footnote?: string;
}

function layout(c: Content): RenderedEmail {
  const paragraphs = c.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${INK}">${esc(p)}</p>`)
    .join('');
  const list = c.list?.length
    ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:24px;color:${INK}">${c.list.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`
    : '';
  const action = c.action
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 24px"><tr><td style="border-radius:6px;background:${BRAND}">
<a href="${esc(c.action.url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px">${esc(c.action.label)}</a>
</td></tr></table>
<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${MUTED}">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;color:${BRAND}">${esc(c.action.url)}</span></p>`
    : '';
  const footnote = c.footnote
    ? `<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:${MUTED}">${esc(c.footnote)}</p>`
    : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(c.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1f5f9"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px">
<tr><td style="padding:0 0 16px"><span style="display:inline-block;width:32px;height:32px;line-height:32px;text-align:center;border-radius:6px;background:${BRAND};color:#ffffff;font-weight:700;font-size:18px">N</span>
<span style="margin-left:8px;font-size:18px;font-weight:600;color:${INK};vertical-align:middle">NeuraOps</span></td></tr>
<tr><td style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:32px 28px">
<h1 style="margin:0 0 20px;font-size:21px;line-height:28px;font-weight:600;color:${INK}">${esc(c.heading)}</h1>
${paragraphs}${list}${action}${footnote}
</td></tr>
<tr><td style="padding:16px 4px 0;font-size:12px;line-height:18px;color:${MUTED}">NeuraOps — manufacturing ERP for plastics plants. This is a transactional message about your account; you cannot unsubscribe from it.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    c.heading,
    '',
    ...c.paragraphs.flatMap((p) => [p, '']),
    ...(c.list?.length ? [...c.list.map((i) => `- ${i}`), ''] : []),
    ...(c.action ? [`${c.action.label}: ${c.action.url}`, ''] : []),
    ...(c.footnote ? [c.footnote, ''] : []),
    '— NeuraOps',
  ].join('\n');
  return { subject: c.subject, html, text };
}

const hello = (d: TemplateData) => (d.recipientName ? `Hello ${d.recipientName},` : 'Hello,');
const expiry = (d: TemplateData) => (d.expiresAt ? `This link expires on ${formatDate(d.expiresAt)}.` : undefined);
const notYou = 'If you were not expecting this email, you can ignore it — nothing happens unless the link is used.';

const RENDERERS: Record<EmailTemplate, (d: TemplateData) => Content> = {
  'company-invitation': (d) => ({
    subject: `Set up ${d.companyName} on NeuraOps`,
    preheader: `You have been invited as Company Admin of ${d.companyName}.`,
    heading: `You're invited to run ${d.companyName} on NeuraOps`,
    paragraphs: [
      hello(d),
      `${d.invitedBy ?? 'The NeuraOps team'} has invited you to be the Company Admin of ${d.companyName}.`,
      'To get started: accept the invitation and create your password, confirm your company details, then choose the ERP modules your plant needs (production, inventory, sales, finance…). The NeuraOps team reviews module requests and you can invite your employees straight away.',
    ],
    action: d.actionUrl ? { label: 'Accept invitation', url: d.actionUrl } : undefined,
    footnote: [expiry(d), notYou].filter(Boolean).join(' '),
  }),
  'employee-invitation': (d) => ({
    subject: `Join ${d.companyName} on NeuraOps`,
    preheader: `${d.invitedBy ?? 'Your company'} invited you to NeuraOps as ${d.roleName}.`,
    heading: `Join ${d.companyName} on NeuraOps`,
    paragraphs: [
      hello(d),
      `${d.invitedBy ?? 'Your Company Admin'} has invited you to ${d.companyName} on NeuraOps with the role ${d.roleName}.`,
      'Accept the invitation and create a password to sign in.',
    ],
    action: d.actionUrl ? { label: 'Accept invitation', url: d.actionUrl } : undefined,
    footnote: [expiry(d), notYou].filter(Boolean).join(' '),
  }),
  'invitation-accepted': (d) => ({
    subject: `${d.acceptedBy} joined ${d.companyName}`,
    preheader: `${d.acceptedBy} accepted your invitation.`,
    heading: `${d.acceptedBy} has joined ${d.companyName}`,
    paragraphs: [
      hello(d),
      `${d.acceptedBy} accepted the invitation and can now sign in${d.roleName ? ` as ${d.roleName}` : ''}.`,
    ],
    action: d.appUrl ? { label: 'Open NeuraOps', url: d.appUrl } : undefined,
  }),
  'password-reset': (d) => ({
    subject: 'Reset your NeuraOps password',
    preheader: 'Use this link to choose a new password.',
    heading: 'Reset your password',
    paragraphs: [
      hello(d),
      'We received a request to reset the password of your NeuraOps account. The link works once.',
    ],
    action: d.actionUrl ? { label: 'Choose a new password', url: d.actionUrl } : undefined,
    footnote: [expiry(d), 'If you did not ask for this, ignore this email: your password stays the same.']
      .filter(Boolean)
      .join(' '),
  }),
  'email-verification': (d) => ({
    subject: 'Confirm your email address for NeuraOps',
    preheader: 'Confirm your email address to finish setting up your account.',
    heading: 'Confirm your email address',
    paragraphs: [hello(d), 'Confirm that this is your email address to finish setting up your NeuraOps account.'],
    action: d.actionUrl ? { label: 'Confirm email address', url: d.actionUrl } : undefined,
    footnote: [expiry(d), notYou].filter(Boolean).join(' '),
  }),
  'password-changed': (d) => ({
    subject: 'Your NeuraOps password was changed',
    preheader: 'Security notice: your password was changed.',
    heading: 'Your password was changed',
    paragraphs: [
      hello(d),
      'The password of your NeuraOps account was just changed, and every other session was signed out.',
      'If this was not you, reset your password now and tell your Company Admin.',
    ],
    action: d.actionUrl ? { label: 'Reset password', url: d.actionUrl } : undefined,
  }),
  'module-request-submitted': (d) => ({
    subject: `Module request from ${d.companyName}`,
    preheader: `${d.companyName} requested ${d.modules?.length ?? 0} module(s).`,
    heading: `${d.companyName} requested modules`,
    paragraphs: [hello(d), `${d.invitedBy ?? 'A Company Admin'} of ${d.companyName} requested access to:`],
    list: d.modules,
    ...(d.reason ? { footnote: `Reason given: ${d.reason}` } : {}),
    action: d.actionUrl ? { label: 'Review requests', url: d.actionUrl } : undefined,
  }),
  'module-approved': (d) => ({
    subject: `Modules approved for ${d.companyName}`,
    preheader: 'New modules are available in NeuraOps.',
    heading: 'Your module request was approved',
    paragraphs: [
      hello(d),
      `These modules are now available to ${d.companyName}. Assign them to employees through roles and permissions.`,
    ],
    list: d.modules,
    ...(d.note ? { footnote: d.note } : {}),
    action: d.actionUrl ? { label: 'Open NeuraOps', url: d.actionUrl } : undefined,
  }),
  'module-rejected': (d) => ({
    subject: `Module request for ${d.companyName} was not approved`,
    preheader: 'Your module request was not approved.',
    heading: 'Your module request was not approved',
    paragraphs: [hello(d), `The following modules were not approved for ${d.companyName}:`],
    list: d.modules,
    footnote: d.reason
      ? `Reason: ${d.reason}. You can submit a new request from Settings › Modules.`
      : 'You can submit a new request from Settings › Modules.',
    action: d.actionUrl ? { label: 'Open module settings', url: d.actionUrl } : undefined,
  }),
  'module-suspended': (d) => ({
    subject: `Module access suspended for ${d.companyName}`,
    preheader: 'Access to some NeuraOps modules was suspended.',
    heading: 'Module access suspended',
    paragraphs: [
      hello(d),
      `Access to these modules is suspended for ${d.companyName}. Your data is kept and returns when access is restored.`,
    ],
    list: d.modules,
    ...(d.reason ? { footnote: `Reason: ${d.reason}` } : {}),
  }),
  'module-restored': (d) => ({
    subject: `Module access restored for ${d.companyName}`,
    preheader: 'Module access was restored.',
    heading: 'Module access restored',
    paragraphs: [hello(d), `Access to these modules is available again for ${d.companyName}:`],
    list: d.modules,
    action: d.actionUrl ? { label: 'Open NeuraOps', url: d.actionUrl } : undefined,
  }),
  'module-revoked': (d) => ({
    subject: `Module access removed for ${d.companyName}`,
    preheader: 'Access to some NeuraOps modules was removed.',
    heading: 'Module access removed',
    paragraphs: [
      hello(d),
      `${d.companyName} no longer has these modules. Existing records are kept. You can request them again from Settings › Modules.`,
    ],
    list: d.modules,
    ...(d.reason ? { footnote: `Reason: ${d.reason}` } : {}),
  }),
  'company-activated': (d) => ({
    subject: `${d.companyName} is active on NeuraOps`,
    preheader: 'Your company is active.',
    heading: `${d.companyName} is active`,
    paragraphs: [
      hello(d),
      `${d.companyName} is now active on NeuraOps. You and your employees can use every approved module.`,
    ],
    action: d.actionUrl ? { label: 'Open NeuraOps', url: d.actionUrl } : undefined,
  }),
  'company-suspended': (d) => ({
    subject: `${d.companyName} has been suspended on NeuraOps`,
    preheader: 'Access to NeuraOps is suspended.',
    heading: `${d.companyName} is suspended`,
    paragraphs: [
      hello(d),
      `Access to NeuraOps for ${d.companyName} is suspended. No data has been deleted; access returns when the company is reactivated.`,
    ],
    ...(d.reason ? { footnote: `Reason: ${d.reason}` } : {}),
  }),
};

export function renderEmail(template: EmailTemplate, data: TemplateData): RenderedEmail {
  return layout(RENDERERS[template](data));
}

/** Shapes returned by GET /auth/me, plus helpers. */

export type ModuleKey =
  | 'dashboard' | 'machines' | 'products' | 'inventory' | 'production' | 'suppliers' | 'grn' | 'customers'
  | 'sales' | 'invoicing' | 'ledgers' | 'finance' | 'employees' | 'settings';

export type EntitlementStatus = 'NOT_REQUESTED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'REVOKED';
export type CompanyStatus = 'INVITED' | 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';

/** Whether this release of NeuraOps offers a module at all (server: src/modules/access/release.ts). */
export type ReleaseStatus =
  | 'RELEASE_READY' | 'RELEASE_READY_WITH_LIMITATIONS' | 'UNDER_CONSTRUCTION' | 'NOT_AVAILABLE' | 'BLOCKED_PENDING_APPROVAL';

export interface ModuleRelease {
  status: ReleaseStatus;
  /** Offered in this release (release-ready, or released with limitations and approved by the owner). */
  available: boolean;
  approved: boolean;
  /** What the finished module will do; set for modules this release does not offer. */
  planned: string | null;
}

export interface ModuleView {
  key: ModuleKey;
  name: string;
  category: string;
  icon: string;
  isCore: boolean;
  isActive: boolean;
  isVisible: boolean;
  status: EntitlementStatus;
  statusReason: string | null;
  dependsOn: ModuleKey[];
  blockedBy: ModuleKey[];
  release: ModuleRelease;
  effective: boolean;
  description?: string;
  pendingRequest?: { id: string; createdAt: string; reason: string | null } | null;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  isSuperAdmin: boolean;
  lastLoginAt: string | null;
}

export interface CompanyProfile {
  id: string;
  name: string;
  legalName: string | null;
  status: CompanyStatus;
  email: string;
  phone: string | null;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  logo: string | null;
  currency: string;
  financialYearStartMonth: number;
  gstRegistered: boolean;
  defaultGstRate: number;
  invoicePrefix: string;
  invoiceTerms: string | null;
  onboardingCompletedAt: string | null;
}

export interface CompanySession {
  scope: 'company';
  user: SessionUser;
  company: CompanyProfile;
  role: { id: string; key: string | null; name: string };
  permissions: string[];
  modules: ModuleView[];
  home: string;
}

export interface PlatformSession {
  scope: 'platform';
  user: SessionUser;
  home: string;
}

export type Session = CompanySession | PlatformSession;

export const moduleOf = (permission: string) => permission.split('.')[0] as ModuleKey;

export const STATUS_LABEL: Record<EntitlementStatus, string> = {
  NOT_REQUESTED: 'Not requested',
  PENDING: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
  REVOKED: 'Revoked',
};

export const STATUS_TONE: Record<EntitlementStatus, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  NOT_REQUESTED: 'muted',
  PENDING: 'warn',
  APPROVED: 'good',
  REJECTED: 'bad',
  SUSPENDED: 'warn',
  REVOKED: 'bad',
};

export const COMPANY_STATUS_TONE: Record<CompanyStatus, 'good' | 'warn' | 'bad' | 'muted' | 'info'> = {
  INVITED: 'info',
  ONBOARDING: 'warn',
  ACTIVE: 'good',
  SUSPENDED: 'bad',
  ARCHIVED: 'muted',
};

export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

/**
 * Release availability: which modules this release of NeuraOps offers at all.
 *
 * This is separate from, and checked before, the company's module entitlement and the user's permissions:
 * a role holding `invoicing.view` in a company with Invoicing approved still cannot use Invoicing while the
 * release does not offer it. The guard refuses such requests with `MODULE_NOT_RELEASED`, and the session
 * marks the module unavailable so the web app shows its Under Construction page instead of the screens.
 *
 * Classification and evidence: docs/RELEASE_SCOPE.md. Change a status only with that document.
 *
 * - RELEASE_READY: offered.
 * - RELEASE_READY_WITH_LIMITATIONS: built and tested, but an exposed workflow can produce a wrong legal
 *   document or an accounting record the app cannot correct. Offered only when the owner approves it, by
 *   listing the module in the RELEASE_APPROVED_MODULES environment variable (e.g. `invoicing,grn`).
 * - UNDER_CONSTRUCTION, NOT_AVAILABLE, BLOCKED_PENDING_APPROVAL: never offered by this switch.
 *
 * Features inside an offered module that wait for their own approval are gated where they live, not here:
 * the D8 production run entry, production orders and pilot verification by the company's production
 * recording mode (changed only by a Super Admin), and unbuilt reports by the report catalogue.
 */
import { MODULES, type ModuleKey } from './catalog';

export const RELEASE_STATUSES = [
  'RELEASE_READY',
  'RELEASE_READY_WITH_LIMITATIONS',
  'UNDER_CONSTRUCTION',
  'NOT_AVAILABLE',
  'BLOCKED_PENDING_APPROVAL',
] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export interface ModuleReleaseDefinition {
  status: ReleaseStatus;
  /** Shown on the Under Construction page while the module is not offered: what the finished module will do. */
  planned?: string;
  /** Why the module is not RELEASE_READY (for the owner and the Super Admin, not shown to company users). */
  limitations?: string[];
}

export const MODULE_RELEASE: Readonly<Record<ModuleKey, ModuleReleaseDefinition>> = {
  dashboard: { status: 'RELEASE_READY' },
  reports: { status: 'RELEASE_READY' },
  operations: { status: 'RELEASE_READY' },
  machines: { status: 'RELEASE_READY' },
  maintenance: { status: 'RELEASE_READY' },
  products: { status: 'RELEASE_READY' },
  inventory: { status: 'RELEASE_READY' },
  production: { status: 'RELEASE_READY' },
  suppliers: { status: 'RELEASE_READY' },
  grn: {
    status: 'RELEASE_READY_WITH_LIMITATIONS',
    planned:
      'Receiving material from suppliers against goods received notes, with reversal of a mistaken receipt and purchase returns, so that stock and the supplier balance can always be corrected.',
    limitations: [
      'A goods receipt cannot be reversed and there is no purchase return (decision D14): a mistaken receipt leaves a supplier payable the app cannot reduce.',
    ],
  },
  customers: { status: 'RELEASE_READY' },
  sales: { status: 'RELEASE_READY' },
  invoicing: {
    status: 'RELEASE_READY_WITH_LIMITATIONS',
    planned:
      'GST tax invoices raised on delivery: IGST for inter-state supply, place of supply, HSN codes and the company and customer particulars frozen at issue.',
    limitations: [
      'Every invoice is printed as intra-state (CGST + SGST): no IGST, place of supply or HSN (A1; GST milestone 1 awaits decisions G2–G7, G9, T1).',
      'A printed invoice shows today’s company and customer details, not those at issue (G3).',
      'Freight is added after tax (G5).',
    ],
  },
  ledgers: { status: 'RELEASE_READY' },
  finance: { status: 'RELEASE_READY' },
  employees: { status: 'RELEASE_READY' },
  settings: { status: 'RELEASE_READY' },
};

export const RELEASE_APPROVAL_ENV = 'RELEASE_APPROVED_MODULES';

/** Modules the owner may approve for exposure: only those built with limitations. */
export const APPROVABLE_MODULES: ReadonlySet<ModuleKey> = new Set(
  MODULES.filter((m) => MODULE_RELEASE[m.key].status === 'RELEASE_READY_WITH_LIMITATIONS').map((m) => m.key),
);

/** Parse the approval list. Returns the problems instead of throwing, so configuration can report them all. */
export function parseReleaseApprovals(raw: string | undefined): { approved: Set<ModuleKey>; errors: string[] } {
  const approved = new Set<ModuleKey>();
  const errors: string[] = [];
  for (const key of (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const def = MODULE_RELEASE[key as ModuleKey];
    if (!def) errors.push(`"${key}" is not a module`);
    else if (def.status === 'RELEASE_READY') errors.push(`"${key}" is release-ready and needs no approval`);
    else if (def.status !== 'RELEASE_READY_WITH_LIMITATIONS')
      errors.push(`"${key}" is ${def.status} and cannot be approved for this release`);
    else approved.add(key as ModuleKey);
  }
  return { approved, errors };
}

export interface ModuleReleaseView {
  status: ReleaseStatus;
  /** Offered in this release: RELEASE_READY, or RELEASE_READY_WITH_LIMITATIONS approved by the owner. */
  available: boolean;
  /** WITH_LIMITATIONS modules: the owner approved exposure. */
  approved: boolean;
  planned: string | null;
}

/** A key outside the catalogue (an old row left in the `modules` table) is NOT_AVAILABLE. */
export function moduleRelease(key: string, approved: ReadonlySet<ModuleKey>): ModuleReleaseView {
  const def: ModuleReleaseDefinition = MODULE_RELEASE[key as ModuleKey] ?? { status: 'NOT_AVAILABLE' };
  const isApproved = def.status === 'RELEASE_READY_WITH_LIMITATIONS' && approved.has(key as ModuleKey);
  return {
    status: def.status,
    available: def.status === 'RELEASE_READY' || isApproved,
    approved: isApproved,
    planned: def.planned ?? null,
  };
}

/** The approvals in the environment now (invalid entries are rejected at boot by validateEnv). */
export function currentReleaseApprovals(): Set<ModuleKey> {
  return parseReleaseApprovals(process.env[RELEASE_APPROVAL_ENV]).approved;
}

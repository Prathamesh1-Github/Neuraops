/**
 * A plant profile: everything that makes one demo company different (masters, people, customers,
 * buying and paying habits, breakdowns, holidays). The simulation in simulate.ts is shared.
 *
 * Day numbers are offsets from today (0 = today, -1 = yesterday).
 */
import type { ModuleKey, SystemRoleKey } from '../../src/modules/access/catalog';
import type { OperationsProfile } from './operations';

export type Body = Record<string, unknown>;

export interface EmployeeSpec {
  name: string;
  email: string;
  /** A system role key (SystemRoleKey), or the name of one of the profile's custom roles. */
  role: string;
  jobTitle: string;
  phone: string;
  /** Day the invitation was accepted. */
  joinedDay: number;
  /** Set for someone who has left: membership deactivated on that day. */
  leftDay?: number;
}

export interface CustomRoleSpec {
  name: string;
  description: string;
  permissions: string[];
}

/** Who does what in the company (employee emails). Every record is attributed to one of them. */
export interface Actors {
  admin: string;
  production: string;
  operator: string;
  stores: string;
  purchase: string;
  sales: string;
  accounts: string;
}

export interface MaterialSpec {
  kind: 'raw' | 'packaging';
  /** Create body for the master (rawMaterialCode, price, opening stock, reorder point, lead time…). */
  data: Body;
  /** Usual order quantity (one truck / one lot). */
  lot: number;
  /** Purchase price change per month (0.01 = +1 % a month). */
  drift: number;
  /** Supplier names; the first is preferred, the second gets about one order in five. */
  suppliers: string[];
  /** Prefix of the supplier's batch numbers. */
  batch: string;
}

export interface MachineSpec {
  data: Body;
  /** Runs a night shift when stock is well below target. */
  nightShift: boolean;
}

export interface ProductSpec {
  key: string;
  build: (ctx: { jobs: string[]; ids: Record<string, string> }) => Body;
  /** Stock the planner aims for; machines stop when it is reached. */
  target: number;
  /** Machines the product can run on (first = usual). */
  makesOn: string[];
  /** Scrap share range of each run. */
  scrap: [number, number];
}

export interface CustomerLine {
  product: string;
  /** Average order quantity. */
  qty: number;
  /** Price before / from the revision day. */
  price: number;
  revisedPrice?: number;
  /** Days between orders. */
  every: number;
  /** Day of the first order. */
  first: number;
  /** Quantities are rounded to this. */
  roundTo: number;
  /** Requested delivery, days after the order. */
  leadDays: number;
}

export interface CustomerSpec {
  key: string;
  data: Body;
  lines: CustomerLine[];
  /** Days late (+) or early (−) the customer pays relative to the invoice due date. */
  lateness: number;
  /** Pays a part first and the rest later. */
  partPayer?: boolean;
  mode: 'NEFT' | 'RTGS' | 'UPI' | 'Cheque' | 'Bank Transfer';
  /** Advance % taken with each order (advance customers pay the balance after the last delivery). */
  advancePct: number;
  deliveryCost: number;
}

export interface MachineEvent {
  machine: string;
  from: number;
  to: number;
  kind: 'breakdown' | 'maintenance' | 'slowdown';
  /** Extra downtime minutes per shift (slowdown only). */
  downtime?: number;
  note: string;
}

/**
 * Defect capture (Operations Intelligence phase 3, optional operator fields): from `startDay` the
 * production manager has a defect list and operators classify the scrap on most machine entries.
 */
export interface DefectProfile {
  startDay: number;
  types: Array<{ code: string; name: string; category: string; description?: string }>;
  /** Usual defect mix by product key: defect code → weight. */
  mix: Record<string, Record<string, number>>;
  /** Share of entries on which the operator records defect lines. */
  coverage: number;
  /** A defect that dominates on a machine for a while (e.g. a worn nozzle), as extra weight. */
  episodes?: Array<{ machine: string; from: number; to: number; code: string; weight: number; note: string }>;
}

export interface Profile {
  key: string;
  company: Body & { name: string; email: string };
  /** Day the Super Admin created the company. */
  createdDay: number;
  employees: EmployeeSpec[];
  customRoles?: CustomRoleSpec[];
  actors: Actors;
  /** Shop-floor operators named on machine entries. */
  operators: { day: string[]; night: string[] };
  modules: {
    approved: ModuleKey[];
    /** Requested at onboarding and rejected, then requested again (still pending). */
    rejectedThenPending?: { module: ModuleKey; rejectNote: string; reason: string; day: number };
  };
  pendingInvite?: { name: string; email: string; role: SystemRoleKey; jobTitle: string; day: number };
  suppliers: Body[];
  materials: MaterialSpec[];
  machines: MachineSpec[];
  jobs: Body[];
  products: ProductSpec[];
  packagingUse: Array<{ material: string; products: Array<[string, number]> }>;
  customers: CustomerSpec[];
  /** Truck-load per dispatch, by product key. */
  dispatchLot: Record<string, number>;
  /** Plant closed (no production, dispatch, orders or payments). ISO dates. */
  holidays: string[];
  /** Day prices of customer lines change (revisedPrice). */
  priceRevisionDay: number;
  /** Quantity multiplier by calendar month (0 = January). */
  seasonality: Record<number, number>;
  machineEvents: MachineEvent[];
  /** Days after the due date the company pays its suppliers. */
  supplierPayDelay: number;
  /** Suppliers paid in two instalments. */
  halfPaySuppliers: string[];
  creditNotes: Array<{
    customer: string;
    /** Which order of the customer (0 = first). */
    nth: number;
    /** Days after that order's first delivery. */
    after: number;
    amount: number;
    reason: 'Quality Issue' | 'Rate Difference' | 'Return';
    notes: string;
  }>;
  /** Cancel what remains of an order after its first delivery. */
  cancellations: Array<{ customer: string; nth: number; after: number; note: string }>;
  /** Month-end physical counts: counted = book × factor. */
  stockCounts: Array<{
    day: number;
    kind: 'raw' | 'packaging' | 'product';
    code: string;
    factor: number;
    reason: string;
  }>;
  /** Days the purchase manager sets standard prices to the last purchase price (re-costs products). */
  standardPriceUpdates: Array<{ day: number; codes: string[] }>;
  /** Monthly finance entries (only if the company has the finance module). */
  finance?: {
    marketing: number;
    warehousing: number;
    otherFixed: number;
    costReductions: Array<{
      area: string;
      savingPerUnit: number;
      impact: 'High' | 'Medium' | 'Low';
      description: string;
    }>;
  };
  /** Operations Intelligence: detection routine, triage and improvement projects. */
  operations?: OperationsProfile;
  /** Optional defect lines on machine entries. */
  defects?: DefectProfile;
  /** Downtime reasons (owner decision D9): from `startDay` operators give reasons on `coverage` of entries. */
  downtimeReasons?: { startDay: number; coverage: number };
  /**
   * Maintenance jobs (owner decision D10): from `startDay` machine events run through jobs — reported,
   * worked, approved by the production manager, machine released after inspection — instead of the
   * machine status and dates being set directly.
   */
  maintenanceJobs?: { startDay: number; /** Email of the Maintenance-role employee who does the work. */ tech: string };
  /** Changeover detail (owner decision D11): from `startDay` operators describe `coverage` of changeovers. */
  changeoverDetail?: { startDay: number; coverage: number };
  /** Machine status at the end (today). */
  finalStatus: Record<string, 'RUNNING' | 'IDLE' | 'UNDER_MAINTENANCE' | 'BREAKDOWN'>;
  seed: number;
}

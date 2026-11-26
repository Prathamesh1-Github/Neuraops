import { matchHistory, type MachineRow, type ProductRow } from './history-link';

/**
 * D8 slice 7 (owner decision 2026-11-25): the verification a company must pass before a Super Admin may move it from
 * the pilot to unified production recording. Every check is computed from the company's records by the server;
 * none is typed in. Check 7 is the Production Manager's sign-off of the report the other checks make up.
 */
export const PILOT_MIN_DAYS = 10;

export type CheckId =
  | 'pilot_days'
  | 'unlinked_entries'
  | 'stock_ledger'
  | 'production_stock'
  | 'correction_audit'
  | 'reports_reconcile'
  | 'critical_defects'
  | 'signoff';

export const CHECKS: ReadonlyArray<{ id: CheckId; label: string }> = [
  { id: 'pilot_days', label: `At least ${PILOT_MIN_DAYS} working days of pilot operation` },
  { id: 'unlinked_entries', label: 'Zero unresolved unlinked production entries' },
  { id: 'stock_ledger', label: 'Stock ledger reconciles with inventory balances' },
  { id: 'production_stock', label: 'No production-to-stock discrepancies' },
  { id: 'correction_audit', label: 'Every production correction has a complete audit history' },
  { id: 'reports_reconcile', label: 'Production quantities, OEE and inventory reports reconcile' },
  { id: 'critical_defects', label: 'No unresolved critical production workflow defects' },
  { id: 'signoff', label: 'Verification report reviewed and approved by a Production Manager' },
];

export interface ReadinessCheck {
  id: CheckId;
  label: string;
  passed: boolean;
  /** What was measured, in counts only (the Super Admin sees this too; never record contents). */
  detail: string;
}

/** Quantities are compared to 4 decimals, as stock is stored (`round4`). */
export const QTY_TOLERANCE = 1e-4;
const same = (a: number, b: number) => Math.abs(a - b) < QTY_TOLERANCE;
const n = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 4 });
const plural = (k: number, one: string, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`;

export function check(id: CheckId, passed: boolean, detail: string): ReadinessCheck {
  const label = CHECKS.find((c) => c.id === id)?.label ?? id;
  return { id, label, passed, detail };
}

/** Check 0: distinct production days of active unified runs since the pilot started (`days` = day keys). */
export function pilotDaysCheck(days: readonly string[]): ReadinessCheck {
  const distinct = new Set(days).size;
  return check(
    'pilot_days',
    distinct >= PILOT_MIN_DAYS,
    `${plural(distinct, 'production day')} with unified runs since the pilot started (${PILOT_MIN_DAYS} needed)`,
  );
}

/**
 * Check 1: the Run links review over every record in force. Unresolved = exact matches not linked yet, plus every
 * unmatched entry, except product entries without a machine for products that are not machine-made (manual or
 * assembly work, which is never linked).
 */
export function unlinkedCheck(
  machines: readonly MachineRow[],
  products: readonly ProductRow[],
  machineMade: ReadonlySet<string>,
): ReadinessCheck {
  const r = matchHistory(machines, products);
  const unmatched = r.unmatched.filter(
    (u) => !(u.reason === 'product-entry-without-machine' && u.productId && !machineMade.has(u.productId)),
  );
  const open = r.links.length + unmatched.length;
  return check(
    'unlinked_entries',
    open === 0,
    open === 0
      ? `Every machine entry and machine-made product entry is linked (${plural(r.alreadyLinked, 'linked run')})`
      : `${plural(unmatched.length, 'unmatched entry', 'unmatched entries')} to review on Run links${r.links.length ? `; ${plural(r.links.length, 'exact match')} waiting for the link tool` : ''}`,
  );
}

/** Check 2: `/inventory/reconciliation`. */
export function stockLedgerCheck(items: number, mismatches: number): ReadinessCheck {
  return check(
    'stock_ledger',
    mismatches === 0,
    mismatches === 0
      ? `All ${plural(items, 'stock item')} equal the sum of their ledger movements`
      : `${plural(mismatches, 'stock item')} of ${n(items)} differ from their ledger movements`,
  );
}

export interface StockRecordFacts {
  id: string;
  productId: string;
  good: number;
  /** Not superseded by a correction. */
  active: boolean;
  /** The linked machine entry's good units, when linked. */
  machineGood: number | null;
}

/**
 * Check 3: every product entry's net finished-goods movements (output, less reversals, of its own product) equal its
 * good units while it is in force and 0 once superseded; a linked pair's two records have equal good units.
 * `net` is keyed `${entryId}:${productId}`.
 */
export function productionStockCheck(entries: readonly StockRecordFacts[], net: ReadonlyMap<string, number>) {
  const ledger = entries.filter((e) => !same(net.get(`${e.id}:${e.productId}`) ?? 0, e.active ? e.good : 0));
  const pairs = entries.filter((e) => e.active && e.machineGood !== null && !same(e.machineGood, e.good));
  const bad = ledger.length + pairs.length;
  return check(
    'production_stock',
    bad === 0,
    bad === 0
      ? `${plural(entries.length, 'stock record')} since the pilot started match their finished-goods movements and machine entries`
      : [
          ledger.length ? `${plural(ledger.length, 'stock record')} whose finished-goods movements differ` : '',
          pairs.length
            ? `${plural(pairs.length, 'linked run')} whose machine and stock records differ in good units`
            : '',
        ]
          .filter(Boolean)
          .join('; '),
  );
}

export interface CorrectionFacts {
  id: string;
  audited: boolean;
  originalSupersededByReplacement: boolean;
  originalEntrySupersededByReplacement: boolean;
  /** Stock reversal movements recorded against the original stock record. */
  reversed: boolean;
}

/** Check 4. */
export function correctionAuditCheck(corrections: readonly CorrectionFacts[]): ReadinessCheck {
  const bad = corrections.filter(
    (c) => !c.audited || !c.originalSupersededByReplacement || !c.originalEntrySupersededByReplacement || !c.reversed,
  );
  return check(
    'correction_audit',
    bad.length === 0,
    bad.length === 0
      ? corrections.length
        ? `All ${plural(corrections.length, 'correction')} have their audit record, superseded originals and stock reversal`
        : 'No corrections recorded'
      : `${plural(bad.length, 'correction')} of ${n(corrections.length)} miss an audit record, a superseded original or a stock reversal`,
  );
}

/**
 * Check 5: over the pilot period, good units on machine entries (OEE and production reports) = good units on stock
 * records of machine-made products = net finished goods posted to the ledger for them; and every active run's
 * stored OEE equals the shared formula recomputed.
 */
export function reportsCheck(t: {
  machineGood: number;
  stockGood: number;
  ledgerGood: number;
  oeeMismatches: number;
  runs: number;
}) {
  const unitsAgree = same(t.machineGood, t.stockGood) && same(t.stockGood, t.ledgerGood);
  return check(
    'reports_reconcile',
    unitsAgree && t.oeeMismatches === 0,
    [
      unitsAgree
        ? `${n(t.machineGood)} good units since the pilot started on machine entries, stock records and the stock ledger alike`
        : `Good units since the pilot started differ: machine entries ${n(t.machineGood)}, stock records ${n(t.stockGood)}, stock ledger ${n(t.ledgerGood)}`,
      t.oeeMismatches
        ? `${plural(t.oeeMismatches, 'run')} of ${n(t.runs)} whose stored OEE differs from the recomputed figure`
        : `OEE of ${plural(t.runs, 'run')} recomputes to the stored figure`,
    ].join('; '),
  );
}

/** Check 6: high-severity production data-quality findings since the pilot started (`findings` = id → count). */
export function criticalDefectsCheck(findings: ReadonlyArray<{ title: string; count: number }>): ReadinessCheck {
  const open = findings.filter((f) => f.count > 0);
  return check(
    'critical_defects',
    open.length === 0,
    open.length === 0
      ? 'No high-severity production data-quality finding since the pilot started; the Production Manager attests the rest at sign-off'
      : open.map((f) => `${f.title}: ${n(f.count)}`).join('; '),
  );
}

/** Check 7. */
export function signoffCheck(s: { at: Date; by: string | null } | null): ReadinessCheck {
  return check(
    'signoff',
    !!s,
    s ? `Signed off ${s.at.toISOString()} by ${s.by ?? 'unknown'}` : 'Not signed off during the current pilot',
  );
}

/** The checks a sign-off needs to pass (every check except the sign-off itself). */
export const beforeSignoff = (checks: readonly ReadinessCheck[]) => checks.filter((c) => c.id !== 'signoff');

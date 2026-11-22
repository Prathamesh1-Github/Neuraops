/**
 * D8 slice 4 (owner decision 6): the one shared, explicit filter for production records replaced by a correction.
 *
 * An authorised correction keeps the original machine entry and stock record and marks them superseded; the
 * replacement pair holds the corrected figures. A reader that counted both would double count, so:
 *
 * - every analytic read (lists, summaries, dashboard, reports, finance, quality, Operations Intelligence) and every
 *   write-path guard (duplicate, overlap, double-posting checks) spreads `ACTIVE` into its `where`;
 * - correction history, superseded-record inspection, lookups by id and delete-protection counts spread
 *   `INCLUDING_CORRECTED`, which changes nothing but says so on purpose.
 *
 * `active-records.spec.ts` scans the source and fails if a production or product-entry read names neither.
 */

/** Records still in force: not replaced by a correction. */
export const ACTIVE = { supersededAt: null } as const;

/** Explicit historical access: active and superseded records alike. */
export const INCLUDING_CORRECTED = {} as const;

/** `ACTIVE`, or every record when `includeCorrected` is set (the "Show corrected originals" lists). */
export const activeUnless = (includeCorrected: boolean | undefined) =>
  includeCorrected ? INCLUDING_CORRECTED : ACTIVE;

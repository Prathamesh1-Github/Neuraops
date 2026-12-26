/**
 * Rules every stored document must satisfy, enforced by MongoDB itself (collection validators, installed by
 * `npm run db:setup`). They hold whatever writes to the database: the API, a script or a shell.
 *
 * Keys are collection names; expressions are MongoDB aggregation expressions over the stored field names. An
 * optional field may be null or missing, so expressions never assume it is present.
 */
export type Expression = Record<string, unknown>;

const value = (field: string): Expression => ({ $ifNull: [`$${field}`, null] });
const isNull = (field: string): Expression => ({ $eq: [value(field), null] });
const present = (field: string): Expression => ({ $ne: [value(field), null] });
const all = (...conditions: Expression[]): Expression => ({ $and: conditions });
const any = (...conditions: Expression[]): Expression => ({ $or: conditions });
const not = (condition: Expression): Expression => ({ $not: [condition] });
const oneOf = (field: string, values: string[]): Expression => ({ $in: [`$${field}`, values] });
/** `then` must hold for documents matching `when`. */
const implies = (when: Expression, then: Expression): Expression => any(not(when), then);
const textLength = (field: string): Expression => ({
  $strLenCP: { $trim: { input: { $ifNull: [`$${field}`, ''] } } },
});
const filled = (field: string): Expression => ({ $gt: [textLength(field), 0] });
const textBetween = (field: string, min: number, max: number): Expression =>
  all({ $gte: [textLength(field), min] }, { $lte: [textLength(field), max] });
const between = (field: string, min: number, max: number): Expression =>
  all({ $gte: [`$${field}`, min] }, { $lte: [`$${field}`, max] });
const positive = (field: string): Expression => ({ $gt: [`$${field}`, 0] });
const isArray = (field: string): Expression => ({ $isArray: [`$${field}`] });
/** Both dates set → the second is not before the first. */
const ordered = (from: string, to: string): Expression =>
  any(isNull(from), isNull(to), { $gte: [`$${to}`, `$${from}`] });

/** Superseded flag and pointer are set together, and never point at the record itself. */
const supersededPair = all(
  { $eq: [isNull('superseded_at'), isNull('superseded_by_id')] },
  { $ne: [value('superseded_by_id'), '$_id'] },
);

export const COLLECTION_CHECKS: Record<string, Record<string, Expression>> = {
  machines: {
    machines_maintenance_interval_positive: any(
      isNull('maintenance_interval_days'),
      positive('maintenance_interval_days'),
    ),
  },
  production_defects: { production_defects_quantity_positive: positive('quantity') },
  production_downtimes: { production_downtimes_minutes_positive: positive('minutes') },
  production_changeovers: {
    production_changeovers_times: all(
      { $gte: ['$internal_minutes', 0] },
      { $gte: ['$external_minutes', 0] },
      positive('total_minutes'),
      {
        $lt: [
          { $abs: { $subtract: ['$total_minutes', { $add: ['$internal_minutes', '$external_minutes'] }] } },
          0.0001,
        ],
      },
    ),
    production_changeovers_products_differ: { $ne: ['$from_product_id', '$to_product_id'] },
    production_changeovers_activities_array: isArray('activities'),
  },
  maintenance_jobs: {
    maintenance_jobs_status_facts: all(
      implies(oneOf('status', ['completed', 'approved']), all(present('completed_at'), filled('work_done'))),
      implies(oneOf('status', ['approved']), all(present('approved_at'), present('approved_by_email'))),
      implies(oneOf('status', ['cancelled']), filled('cancel_reason')),
      implies(present('released_at'), all(oneOf('status', ['approved']), filled('release_note'))),
    ),
  },
  productions: { productions_superseded_pair: supersededPair },
  product_productions: { product_productions_superseded_pair: supersededPair },
  production_corrections: { production_corrections_reason: textBetween('reason', 1, 500) },
  production_orders: {
    production_orders_quantities: all(positive('quantity'), { $gte: ['$planned_quantity', '$quantity'] }),
    production_orders_dates: ordered('planned_start_date', 'planned_end_date'),
    production_orders_status_facts: all(
      any(oneOf('status', ['draft', 'cancelled']), all(present('planned_start_date'), present('planned_end_date'))),
      implies(oneOf('status', ['released', 'in_progress', 'completed', 'partially_completed']), present('released_at')),
      implies(oneOf('status', ['in_progress', 'completed', 'partially_completed']), present('started_at')),
      implies(oneOf('status', ['completed', 'partially_completed']), present('closed_at')),
      implies(oneOf('status', ['partially_completed']), filled('close_reason')),
      implies(oneOf('status', ['cancelled']), all(present('cancelled_at'), filled('cancel_reason'))),
    ),
  },
  production_order_overruns: {
    production_order_overruns_facts: all(
      positive('excess'),
      { $gt: ['$good_after', '$ordered_quantity'] },
      oneOf('source', ['run_save', 'correction']),
      textBetween('reason', 1, 500),
    ),
  },
  production_pilot_signoffs: {
    production_pilot_signoffs_facts: all({ $eq: ['$no_critical_defects', true] }, textBetween('note', 1, 1000)),
    production_pilot_signoffs_readiness: { $eq: ['$operational_readiness', true] },
  },
  oi_why_chains: { oi_why_chains_steps_is_array: isArray('steps') },
  oi_fmea_ratings: {
    oi_fmea_ratings_scales: all(between('severity', 1, 10), between('occurrence', 1, 10), between('detection', 1, 10)),
    oi_fmea_ratings_method_version_positive: { $gte: ['$method_version', 1] },
    oi_fmea_ratings_result_is_object: { $eq: [{ $type: '$result' }, 'object'] },
  },
  oi_poka_yokes: {
    oi_poka_yokes_verified_has_evidence: implies(
      oneOf('status', ['verified']),
      all(filled('verification_evidence'), present('verified_by'), present('verified_at')),
    ),
    oi_poka_yokes_trial_has_start: implies(oneOf('status', ['trial', 'verified']), present('trial_from')),
    oi_poka_yokes_trial_dates_ordered: ordered('trial_from', 'trial_to'),
  },
  five_s_audit_scores: { five_s_audit_scores_range: any(isNull('score'), between('score', 0, 4)) },
  five_s_items: { five_s_items_standard_has_code: { $eq: ['$standard', present('code')] } },
  five_s_audits: { five_s_audits_pillar_scores_array: isArray('pillar_scores') },
};

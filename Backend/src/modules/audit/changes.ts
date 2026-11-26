/**
 * Fields whose value differs between two versions of a record, with `from` and `to`, for audit metadata.
 * Values are compared as JSON, so arrays (BOM lines, payment lines) and dates compare by content.
 */
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[k] === undefined ? null : before[k];
    const b = after[k] === undefined ? null : after[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { from: a, to: b };
  }
  return out;
}
